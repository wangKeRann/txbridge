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

// 解析 segment_paths（可能是数组，也可能是 JSON 字符串）
function parseSegmentPaths(raw) {
    if (!raw) return [];
    if (Array.isArray(raw)) return raw.filter(Boolean);
    if (typeof raw === 'string') {
        const s = raw.trim();
        if (!s) return [];
        try {
            const parsed = JSON.parse(s);
            return Array.isArray(parsed) ? parsed.filter(Boolean) : [];
        } catch (_) {
            try {
                const parsed = JSON.parse(s.replace(/'/g, '"'));
                return Array.isArray(parsed) ? parsed.filter(Boolean) : [];
            } catch (_) {
                return [];
            }
        }
    }
    return [];
}

function getResultImagePath(item) {
    // 1) 优先使用二次分割生成的专属病害图
    if (item?.segment_paths) {
        const segPaths = parseSegmentPaths(item.segment_paths);
        if (segPaths.length > 0) {
            return normalizeApiUploadPath(segPaths[0], 'segmentation');
        }
    }

    // 2) 兜底使用原始检测结果图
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

function getGeometryText(item) {
    const direct = String(item?.geometry_text ?? item?.geometryText ?? '').trim();
    if (direct) return direct;

    let gp = item?.geometry_params ?? item?.geometryParams;
    if (typeof gp === 'string') {
        const s = gp.trim();
        if (!s) return '-';
        try { gp = JSON.parse(s); } catch (_) { return '-'; }
    }
    if (!gp || typeof gp !== 'object') return '-';

    const lengthM = Number(gp.length_m);
    const widthMm = Number(gp.width_mm);
    if (Number.isFinite(lengthM) || Number.isFinite(widthMm)) {
        const parts = [];
        if (Number.isFinite(lengthM)) parts.push(`长:${lengthM.toFixed(2)}m`);
        if (Number.isFinite(widthMm)) parts.push(`宽:${widthMm.toFixed(1)}mm`);
        return parts.join('; ') || '-';
    }
    const areaM2 = Number(gp.area_m2);
    if (Number.isFinite(areaM2)) return `面积:${areaM2.toFixed(4)}m²`;
    return '-';
}

function isHighRisk(item) {
    const risk = String(item?.risk_level ?? item?.riskLevel ?? '').trim();
    const severity = String(item?.severity ?? '').trim();
    const lv = risk || severity;
    if (!lv) return false;
    // 仅按风险等级/严重度判断，不按置信度数值筛选
    if (lv.includes('高危') || lv.includes('高')) return true;
    if (lv.includes('严重') || /high/i.test(lv)) return true;
    if (lv === '3') return true;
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
        highRiskTableBody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:rgba(255,255,255,0.35);padding:1.5rem;">${msg}</td></tr>`;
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
        const geom = getGeometryText(item);
        const div = document.createElement('div');
        div.className = 'thumb-item' + (idx === currentIndex ? ' active' : '');
        div.innerHTML = `
            <div class="thumb-image">
                ${imgUrl ? `<img src="${imgUrl}" alt="${name}">` : '<span class="thumb-name">无图像</span>'}
            </div>
            <div class="thumb-info">
                <div class="thumb-name" title="${escapeHtml(name)}">${escapeHtml(name)}</div>
                <div class="thumb-geom" title="${escapeHtml(geom)}" style="font-size:0.8rem;color:rgba(226,232,240,0.7);margin-top:2px;">
                    ${escapeHtml(geom)}
                </div>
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
        const res = await fetch(API_BASE + '/detection-results?cycle_id=' + cycleId);
        const allRows = await res.json();
        const rows = Array.isArray(allRows) ? allRows : [];

        // review_status: 0=待复检, 1=确认为高危, 2=模型误判
        pendingItems = rows.filter((row) => Number(row?.review_status) === 0 && isHighRisk(row));
        highRiskItems = rows.filter((row) => Number(row?.review_status) === 1 && isHighRisk(row));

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
        highRiskTableBody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:rgba(255,255,255,0.35);padding:1.5rem;">请选择周期后加载高危列表</td></tr>`;
        updateSelectedCount();
        return;
    }
    // 仅展示“已确认为高危 + 尚未派单”的病害，派过单的不再出现在派单列表里
    // 支持后端的虚拟标识：defect_work_order_id（缺陷级别派单）或 work_order_id（图片级别派单）
    const visible = (highRiskItems || [])
        .filter(Boolean)
        .filter(item => (item?.defect_work_order_id == null && item?.work_order_id == null));
    if (visible.length === 0) {
        highRiskTableBody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:rgba(255,255,255,0.35);padding:1.5rem;">当前周期暂无可派发的高危病害记录</td></tr>`;
        updateSelectedCount();
        return;
    }
    highRiskTableBody.innerHTML = visible.map((item, idx) => {
        const relUrl = getResultImagePath(item) || getRawImagePath(item);
        const imgUrl = toAbsUrl(relUrl);
        const riskText = escapeHtml(item.risk_level || item.riskLevel || item.severity || '-');
        const geometryText = escapeHtml(getGeometryText(item));
        const dispatched = item?.defect_work_order_id != null || item?.work_order_id != null;
        const checkboxId = item?.virtual_id || item?.id;
        return `
            <tr>
                <td>${idx + 1}</td>
                <td>${imgUrl ? `<img src="${imgUrl}" alt="">` : '<span style="opacity:0.6;">无图</span>'}</td>
                <td><span style="color:#f38ba8;">${escapeHtml(getDefectTypeText(item))}</span></td>
                <td>${geometryText}</td>
                <td>${riskText}</td>
                <td>
                    <label class="dispatch-select">
                        <input type="checkbox" class="hr-check" data-id="${checkboxId}" ${dispatched ? 'disabled' : ''} />
                        <span>${dispatched ? '已派单' : '选择派单'}</span>
                    </label>
                </td>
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
        // 注意：virtual_id 里可能包含 '_'，不能 parseInt，否则会被截断成 DB_ID
        const ids = checks.map(c => c.getAttribute('data-id')).filter(Boolean);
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

// 处理浏览器后退/返回时的 bfcache：页面可能不会重新执行 init()，
// 导致“已派单”的 disabled 勾选状态不会刷新。
let lastRefreshTs = 0;
async function refreshReviewListsIfCycleSelected() {
    const cycleId = getCurrentCycleId();
    if (!cycleId) return;
    const now = Date.now();
    // 节流：避免频繁 focus 时重复拉取
    if (now - lastRefreshTs < 1500) return;
    lastRefreshTs = now;
    try {
        await loadReviewLists(cycleId);
    } catch (e) {
        console.error('refreshReviewListsIfCycleSelected error:', e);
    }
}

// bfcache 场景：使用 pageshow 的 persisted 标记判断“从缓存恢复”
window.addEventListener('pageshow', (e) => {
    if (e?.persisted) {
        refreshReviewListsIfCycleSelected();
    }
});

// 兜底：切回该页时刷新（节流已避免过于频繁）
window.addEventListener('focus', () => {
    if (document.visibilityState === 'visible') {
        refreshReviewListsIfCycleSelected();
    }
});

