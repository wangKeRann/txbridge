/* 人工复检校验页 - 待复检(status=0) + 提交复检结果 + 高危列表(status=1)联动工单 */
/** API 基础地址，由 config.js 统一配置 */
const API_BASE = window.API_BASE;

let projectsData = [];
let pendingItems = []; // status=0
let highRiskItems = []; // status=1
let currentIndex = 0;

const projectSelect = document.getElementById('projectSelect');
const cycleSelect = document.getElementById('cycleSelect');
const recheckSidebarForm = document.getElementById('recheckSidebarForm');

const beforePlaceholder = document.getElementById('beforePlaceholder');
const afterPlaceholder = document.getElementById('afterPlaceholder');
const thumbList = document.getElementById('thumbList');
const btnConfirmHigh = document.getElementById('btnConfirmHigh');
const btnConfirmMisjudge = document.getElementById('btnConfirmMisjudge');
const highRiskTableBody = document.getElementById('highRiskTableBody');
const btnCreateWorkOrder = document.getElementById('btnCreateWorkOrder');
const selectedCountText = document.getElementById('selectedCountText');

/** 图片/上传资源 URL：同源，避免混合内容。path 如 /uploads/xxx.jpg 直接使用，请求当前站点。 */
function toAbsUrl(maybeUrl) {
    const u = String(maybeUrl ?? '').trim();
    if (!u) return '';
    if (u.startsWith('data:image')) return u;
    if (/^https?:\/\//i.test(u)) return u;

    const backendDomain = String(API_BASE || '').replace(/\/api\/?$/, '');
    if (!backendDomain) return u.startsWith('/') ? u : ('/' + u);
    return u.startsWith('/') ? (backendDomain + u) : (backendDomain + '/' + u);
}

function normalizeApiUploadPath(maybeUrl, defaultSubdir) {
    const u = String(maybeUrl ?? '').trim();
    if (!u) return '';
    if (u.startsWith('data:image')) return u;
    if (/^https?:\/\//i.test(u)) return u;

    // 已是标准 API uploads 路径
    if (u.startsWith('/api/uploads/')) return u;

    // 兼容老数据可能返回 /uploads/xxx 的情况
    if (u.startsWith('/uploads/')) return '/api' + u;
    if (u.startsWith('uploads/')) return '/api/' + u;

    // 返回类似：results_detect/xxx.jpg 或 archive_raw/xxx.jpg（不以 / 开头）
    if (u.includes('/')) return `/api/uploads/${u.replace(/^\/+/, '')}`;

    // 返回纯文件名：xxx.jpg
    if (defaultSubdir) return `/api/uploads/${defaultSubdir}/${u}`;
    return u;
}

function getRawImagePath(item) {
    return normalizeApiUploadPath(item?.raw_path ?? item?.raw_url ?? '', 'archive_raw');
}

function getResultImagePath(item) {
    return normalizeApiUploadPath(item?.result_path ?? item?.result_url ?? '', 'results_detect');
}

function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function parseDefectCounts(raw) {
    if (!raw) return null;
    if (typeof raw === 'object') return raw;
    if (typeof raw !== 'string') return null;
    try {
        return JSON.parse(raw.replace(/'/g, '"'));
    } catch (_) {
        return null;
    }
}

function getDefectTypeText(item) {
    const direct = item?.defect_type ?? item?.defectType ?? item?.type ?? item?.name;
    if (direct !== undefined && direct !== null && String(direct).trim() !== '') return String(direct);

    // 1) 缺陷列表（1条记录可能返回 defects: [{defect_type,...}, ...]）
    const defectsArr = item?.defects ?? item?.defect_list ?? item?.defectList;
    if (Array.isArray(defectsArr) && defectsArr.length > 0) {
        const labels = defectsArr
            .map(d => d?.defect_type ?? d?.defectType ?? d?.type ?? d?.name)
            .filter(v => v !== undefined && v !== null && String(v).trim() !== '');
        if (labels.length) return Array.from(new Set(labels)).join(', ');
    }

    // 2) 缺陷统计（聚合字段）
    const countsRaw = item?.defect_counts ?? item?.defects_counts ?? item?.defectCount ?? item?.defect_count ?? item?.defectCounts;
    if (countsRaw !== undefined && countsRaw !== null && String(countsRaw).trim() !== '') {
        const counts = parseDefectCounts(countsRaw);
        if (counts && typeof counts === 'object' && !Array.isArray(counts)) {
            const labels = Object.entries(counts)
                .map(([k, v]) => `${k}:${v}`)
                .filter(Boolean);
            if (labels.length) return labels.join(', ');
        }
        // 解析不出来也不要空：直接把后端返回的原始字符串展示出来便于排查
        if (typeof countsRaw === 'string') return countsRaw;
    }

    return '-';
}

function isHighRisk(item) {
    const s = String(item?.severity ?? '').trim();
    if (!s) return false;
    if (s.includes('高') || /high/i.test(s) || s === '3') return true;
    // 兼容后端若用“高危”/“严重”等
    if (s.includes('危') || s.includes('严重')) return true;
    return false;
}

// 防止表单提交导致整页刷新
if (recheckSidebarForm) {
    recheckSidebarForm.addEventListener('submit', function (e) {
        e.preventDefault();
        e.stopPropagation();
        return false;
    });
}

function resetViewer(message) {
    const msg = message || '请选择项目与巡检周期';
    beforePlaceholder.innerHTML = `<span style="opacity:0.6;">${msg}</span>`;
    afterPlaceholder.innerHTML = `<span style="opacity:0.6;">${msg}</span>`;
    if (thumbList) {
        thumbList.innerHTML = `<div class="thumb-empty">${msg}</div>`;
    }
    if (highRiskTableBody) {
        highRiskTableBody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:rgba(255,255,255,0.35);padding:1.5rem;">${msg}</td></tr>`;
    }
}

function renderCurrent() {
    if (!pendingItems || pendingItems.length === 0) {
        resetViewer('当前周期暂无待复检记录');
        return;
    }
    if (currentIndex < 0) currentIndex = 0;
    if (currentIndex >= pendingItems.length) currentIndex = pendingItems.length - 1;

    const item = pendingItems[currentIndex];
    const total = pendingItems.length;

    const rawUrl = toAbsUrl(getRawImagePath(item));
    const resultUrl = toAbsUrl(getResultImagePath(item));

    beforePlaceholder.innerHTML = rawUrl
        ? `<img src="${rawUrl}" alt="检测前原始画面">`
        : '<span style="opacity:0.6;">无原始图像</span>';
    afterPlaceholder.innerHTML = resultUrl
        ? `<img src="${resultUrl}" alt="检测后识别结果">`
        : '<span style="opacity:0.6;">无检测结果图像</span>';

    if (thumbList && thumbList.children.length) {
        Array.from(thumbList.querySelectorAll('.thumb-item')).forEach((el, idx) => {
            if (idx === currentIndex) {
                el.classList.add('active');
            } else {
                el.classList.remove('active');
            }
        });
    }
}

function renderThumbnails() {
    if (!thumbList) return;
    if (!pendingItems || pendingItems.length === 0) {
        thumbList.innerHTML = '<div class="thumb-empty">当前周期暂无待复检记录</div>';
        return;
    }
    thumbList.innerHTML = '';
    pendingItems.forEach((item, idx) => {
        const relUrl = getResultImagePath(item) || getRawImagePath(item);
        const imgUrl = toAbsUrl(relUrl);
        const name = getDefectTypeText(item);
        const div = document.createElement('div');
        div.className = 'thumb-item' + (idx === currentIndex ? ' active' : '');
        div.innerHTML = `
            <div class="thumb-image">
                ${imgUrl ? `<img src="${imgUrl}" alt="${name}">` : '<span class="thumb-name">无图像</span>'}
            </div>
            <div class="thumb-info">
                <div class="thumb-name" title="${escapeHtml(name)}">${escapeHtml(name)}</div>
            </div>
        `;
        div.addEventListener('click', () => {
            currentIndex = idx;
            renderCurrent();
        });
        thumbList.appendChild(div);
    });
}

async function loadReviewLists(cycleId) {
    if (!cycleId) {
        resetViewer('请选择有检测结果的巡检周期');
        return;
    }
    try {

        const [pendingRes, highRes] = await Promise.all([
            fetch(API_BASE + '/reviews/list?cycle_id=' + cycleId + '&status=0'),
            fetch(API_BASE + '/reviews/list?cycle_id=' + cycleId + '&status=1')
        ]);

        const rawPending = await pendingRes.json();
        // 只展示“模型判为高危”且未人工复检的记录
        pendingItems = (Array.isArray(rawPending) ? rawPending : []).filter(isHighRisk);
        highRiskItems = await highRes.json();
        currentIndex = 0;
        renderThumbnails();
        renderCurrent();
        renderHighRiskTable();
        if (!pendingItems || pendingItems.length === 0) {
            showToast('当前周期暂无待复检记录', { type: 'info' });
        }
    } catch (e) {
        console.error(e);
        resetViewer('加载复检列表失败，请检查后端服务');
        showToast('加载复检列表失败，请检查后端是否已启动', { type: 'error' });
    }
}

function fillCycles(projectId) {
    const project = projectsData.find(p => p.id === projectId);
    cycleSelect.innerHTML = '<option value="">请选择有检测结果的周期</option>';

    if (project && project.cycles) {
        const cyclesWithResults = project.cycles.filter(c => (c.result_count || 0) > 0);
        if (cyclesWithResults.length === 0) {
            cycleSelect.disabled = true;
            cycleSelect.innerHTML = '<option value="">该项目下暂无检测结果</option>';
            resetViewer('该项目下暂无检测结果，请先在「桥梁病害检测」模块进行检测');
            return;
        }
        cyclesWithResults.forEach(c => {
            const opt = document.createElement('option');
            opt.value = c.id;
            const label = (c.start_date && c.end_date)
                ? (c.start_date === c.end_date ? c.start_date : `${c.start_date} ~ ${c.end_date}`)
                : (c.cycle_date || c.id);
            const count = c.result_count || 0;
            opt.textContent = `${label}（${count} 条结果）`;
            cycleSelect.appendChild(opt);
        });
        cycleSelect.disabled = false;
    } else {
        cycleSelect.disabled = true;
        cycleSelect.innerHTML = '<option value="">该项目暂无周期</option>';
        resetViewer('该项目暂无周期，请先在「巡检项目管理」中创建巡检周期');
    }
}

projectSelect.addEventListener('change', () => {
    const id = projectSelect.value ? parseInt(projectSelect.value) : null;
    fillCycles(id || 0);
});

cycleSelect.addEventListener('change', () => {
    const cycleId = cycleSelect.value ? parseInt(cycleSelect.value) : null;
    if (cycleId) loadReviewLists(cycleId);
    else resetViewer('请选择有检测结果的巡检周期');
});

// 键盘：左右切换、Space 确认高危、Del 模型误判、Ctrl+A 全选/取消全选高危列表
window.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') {
        if (pendingItems && currentIndex > 0) {
            currentIndex -= 1;
            renderCurrent();
        }
    } else if (e.key === 'ArrowRight') {
        if (pendingItems && currentIndex < pendingItems.length - 1) {
            currentIndex += 1;
            renderCurrent();
        }
    } else if (e.key === ' ') {
        e.preventDefault();
        if (document.activeElement?.tagName === 'INPUT' || document.activeElement?.tagName === 'TEXTAREA') return;
        btnConfirmHigh?.click();
    } else if (e.key === 'Delete') {
        e.preventDefault();
        if (document.activeElement?.tagName === 'INPUT' || document.activeElement?.tagName === 'TEXTAREA') return;
        btnConfirmMisjudge?.click();
    } else if (e.ctrlKey && (e.key === 'a' || e.key === 'A')) {
        // 在输入框里保留默认全选行为
        const tag = document.activeElement?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        e.preventDefault();
        toggleSelectAllHighRisk();
    }
});

// 一键全选/取消全选 高危列表中的复选框
function toggleSelectAllHighRisk() {
    const checks = Array.from(document.querySelectorAll('.hr-check'));
    if (checks.length === 0) return;
    const allChecked = checks.every(c => c.checked);
    const target = !allChecked;
    checks.forEach(c => {
        c.checked = target;
    });
    updateSelectedCount();
}

function getCurrentCycleId() {
    return cycleSelect.value ? parseInt(cycleSelect.value, 10) : null;
}

function getCurrentProjectId() {
    return projectSelect.value ? parseInt(projectSelect.value, 10) : null;
}

function getCurrentItem() {
    if (!pendingItems || pendingItems.length === 0) return null;
    if (currentIndex < 0 || currentIndex >= pendingItems.length) return null;
    return pendingItems[currentIndex];
}

async function submitReviewStatus(ids, status) {
    const r = await fetch(API_BASE + '/reviews/status', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, status })
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
        const msg = Array.isArray(data.detail) ? (data.detail[0]?.msg || '提交失败') : (data.detail || '提交失败');
        throw new Error(msg);
    }
    return data;
}

function renderHighRiskTable() {
    if (!highRiskTableBody) return;
    const cycleId = getCurrentCycleId();
    if (!cycleId) {
        highRiskTableBody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:rgba(255,255,255,0.35);padding:1.5rem;">请选择周期后加载高危列表</td></tr>`;
        updateSelectedCount();
        return;
    }
    const visible = (highRiskItems || []).filter(x => x && x.work_order_id == null);
    if (visible.length === 0) {
        highRiskTableBody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:rgba(255,255,255,0.35);padding:1.5rem;">当前周期暂无已确认高危记录</td></tr>`;
        updateSelectedCount();
        return;
    }
    highRiskTableBody.innerHTML = visible.map((item, idx) => {
        const canSelect = true;
        const relUrl = getResultImagePath(item) || getRawImagePath(item);
        const imgUrl = toAbsUrl(relUrl);
        const sev = escapeHtml(item.severity || '-');
        const rawConf = item?.confidence ?? item?.max_confidence ?? item?.confidence_value ?? item?.score;
        const confText = (rawConf === undefined || rawConf === null || String(rawConf).trim() === '')
            ? '-'
            : (Number.isFinite(Number(rawConf)) ? Number(rawConf).toFixed(2) : String(rawConf));
        const wo = '未派单';
        return `
            <tr>
                <td>
                    <input type="checkbox" class="hr-check" data-id="${item.id}" />
                </td>
                <td>${idx + 1}</td>
                <td>${imgUrl ? `<img src="${imgUrl}" alt="">` : '<span style="opacity:0.6;">无图</span>'}</td>
                <td><span style="color:#f38ba8;">${escapeHtml(getDefectTypeText(item))}</span></td>
                <td>${escapeHtml(confText)}</td>
                <td>${sev}</td>
                <td>${wo}</td>
            </tr>
        `;
    }).join('');
    updateSelectedCount();
}

function updateSelectedCount() {
    const checks = document.querySelectorAll('.hr-check:checked');
    const n = checks.length;
    if (selectedCountText) selectedCountText.textContent = `已选中 ${n} 项高危病害，准备派单`;
    if (btnCreateWorkOrder) {
        btnCreateWorkOrder.disabled = n === 0;
    }
}

document.addEventListener('change', (e) => {
    if (e.target && e.target.classList.contains('hr-check')) {
        updateSelectedCount();
    }
});

function setActionButtonsEnabled(enabled) {
    if (btnConfirmHigh) btnConfirmHigh.disabled = !enabled;
    if (btnConfirmMisjudge) btnConfirmMisjudge.disabled = !enabled;
}

if (btnConfirmHigh) {
    btnConfirmHigh.addEventListener('click', async () => {
        const cycleId = getCurrentCycleId();
        const item = getCurrentItem();
        if (!cycleId || !item) {
            showToast('请先选择周期并选中一条待复检记录', { type: 'warning' });
            return;
        }
        setActionButtonsEnabled(false);
        try {
            await submitReviewStatus([item.id], 1);
            showToast('已确认为高危病害', { type: 'success' });
            await loadReviewLists(cycleId);
        } catch (e) {
            showToast(e.message || '提交失败', { type: 'error' });
        } finally {
            setActionButtonsEnabled(true);
        }
    });
}

if (btnConfirmMisjudge) {
    btnConfirmMisjudge.addEventListener('click', async () => {
        const cycleId = getCurrentCycleId();
        const item = getCurrentItem();
        if (!cycleId || !item) {
            showToast('请先选择周期并选中一条待复检记录', { type: 'warning' });
            return;
        }
        setActionButtonsEnabled(false);
        try {
            await submitReviewStatus([item.id], 2);
            showToast('已标记为模型误判', { type: 'success' });
            await loadReviewLists(cycleId);
        } catch (e) {
            showToast(e.message || '提交失败', { type: 'error' });
        } finally {
            setActionButtonsEnabled(true);
        }
    });
}

if (btnCreateWorkOrder) {
    btnCreateWorkOrder.addEventListener('click', async () => {
        const projectId = getCurrentProjectId();
        const cycleId = getCurrentCycleId();
        if (!projectId || !cycleId) {
            showToast('请先选择项目与周期', { type: 'warning' });
            return;
        }
        const checks = Array.from(document.querySelectorAll('.hr-check:checked'));
        const ids = checks.map(c => parseInt(c.getAttribute('data-id'), 10)).filter(Number.isFinite);
        if (ids.length === 0) {
            showToast('请先勾选要生成工单的高危病害（未派单）', { type: 'warning' });
            return;
        }
        window.location.href = `../static/work_orders.html?projectId=${projectId}&cycleId=${cycleId}&selectedIds=${ids.join(',')}`;
    });
}

async function init() {
    resetViewer();
    const params = new URLSearchParams(location.search);
    const urlProjectId = params.get('project_id');
    const urlCycleId = params.get('cycle_id');

    try {
        const r = await fetch(API_BASE + '/projects-and-cycles');
        projectsData = await r.json();
        if (!projectsData || projectsData.length === 0) {
            projectSelect.innerHTML = '<option value="">暂无项目，请先创建</option>';
            projectSelect.disabled = true;
            resetViewer('暂无项目，请先在「巡检项目管理」模块创建项目');
            return;
        }

        projectSelect.innerHTML = '<option value="">请选择项目</option>';
        projectsData.forEach(p => {
            const opt = document.createElement('option');
            opt.value = p.id;
            opt.textContent = p.name;
            projectSelect.appendChild(opt);
        });
        projectSelect.disabled = false;

        if (urlProjectId) {
            projectSelect.value = urlProjectId;
            fillCycles(parseInt(urlProjectId));
            if (urlCycleId) {
                setTimeout(() => {
                    cycleSelect.value = urlCycleId;
                    const cid = cycleSelect.value ? parseInt(cycleSelect.value) : null;
                    if (cid) loadReviewLists(cid);
                }, 100);
            }
        }
    } catch (e) {
        console.error(e);
        projectSelect.innerHTML = '<option value="">无法连接后端</option>';
        projectSelect.disabled = true;
        resetViewer('无法连接后端 API，请确认 backend 服务已启动');
        showToast('无法连接后端 API，请确保已启动：cd backend && python -m uvicorn main:app --reload --port 8080', {
            type: 'error',
            persistent: true
        });
    }
}

init();

