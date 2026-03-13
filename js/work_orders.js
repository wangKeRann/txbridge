/* 维修工单派发页 */
const API_BASE = window.API_BASE || 'http://127.0.0.1:8080';

const projectSelect = document.getElementById('woProjectSelect');
const cycleSelect = document.getElementById('woCycleSelect');
const prefillBox = document.getElementById('prefillBox');
const deadlineWrap = document.getElementById('woDeadlineWrap');
const deadlineHourSelect = document.getElementById('woDeadlineHour');
const remarksInput = document.getElementById('woRemarks');
const btnDispatch = document.getElementById('btnDispatch');
const candidateBody = document.getElementById('candidateBody');
const candidateCount = document.getElementById('candidateCount');
const historyBody = document.getElementById('historyBody');
const historyCount = document.getElementById('historyCount');

let projectsData = [];
let candidates = [];
let preselectedIds = [];
let deadlinePicker = null;
let historyOrders = [];

function toAbsUrl(maybeUrl) {
    const u = String(maybeUrl ?? '').trim();
    if (!u) return '';
    if (/^https?:\/\//i.test(u)) return u;
    if (u.startsWith('/')) return API_BASE + u;
    return API_BASE + '/' + u;
}

function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function parseSelectedIds(raw) {
    if (!raw) return [];
    return String(raw)
        .split(',')
        .map(s => parseInt(s.trim(), 10))
        .filter(Number.isFinite);
}

function formatDateTimeToHour(val) {
    if (!val) return '-';
    const s = String(val);
    // 兼容 "YYYY-MM-DD HH:MM:SS" / ISO 字符串，只取到小时
    const idxT = s.indexOf('T');
    const base = idxT >= 0 ? s.replace('T', ' ') : s;
    return base.slice(0, 13) + ':00';
}

function formatStatus(status) {
    // 兜底：兼容旧版本没有 status_text 的情况
    const n = Number(status);
    if (n === 1) return '待审核';
    if (n === 2) return '已完成';
    return '待办';
}

function fillCycles(projectId) {
    const p = projectsData.find(x => x.id === projectId);
    cycleSelect.innerHTML = '<option value="">请选择周期</option>';
    if (p && Array.isArray(p.cycles) && p.cycles.length > 0) {
        p.cycles.forEach(c => {
            const opt = document.createElement('option');
            opt.value = c.id;
            const label = (c.start_date && c.end_date)
                ? (c.start_date === c.end_date ? c.start_date : `${c.start_date} ~ ${c.end_date}`)
                : (c.cycle_date || c.id);
            opt.textContent = label;
            cycleSelect.appendChild(opt);
        });
        cycleSelect.disabled = false;
    } else {
        cycleSelect.disabled = true;
        cycleSelect.innerHTML = '<option value="">该项目暂无周期</option>';
    }
}

async function loadPrefill(projectId, cycleId) {
    if (!prefillBox) return;
    prefillBox.textContent = '加载中...';
    try {
        const r = await fetch(API_BASE + `/api/work-orders/prefill?project_id=${projectId}&cycle_id=${cycleId}`);
        const data = await r.json();
        if (!r.ok) {
            const msg = Array.isArray(data.detail) ? (data.detail[0]?.msg || '加载失败') : (data.detail || '加载失败');
            throw new Error(msg);
        }
        prefillBox.innerHTML = `
            <div>桥梁：${escapeHtml(data.bridge_name || '-')}</div>
            <div>地址：${escapeHtml(data.bridge_address || '-')}</div>
            <div>负责人：${escapeHtml(data.unit || '-')}</div>
            <div>周期：${escapeHtml(data.cycle_start_date || '-')} ~ ${escapeHtml(data.cycle_end_date || '-')}</div>
            <div>可派发高危数量：${data.high_risk_count ?? 0}</div>
        `;
        // 将负责人信息用于 create payload（字段仍为 unit）
        prefillBox.dataset.unit = data.unit || '';
    } catch (e) {
        prefillBox.textContent = e.message || '加载失败';
    }
}

function renderCandidates() {
    if (!candidateBody) return;
    if (!candidates || candidates.length === 0) {
        candidateBody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:rgba(255,255,255,0.35);padding:2rem;">暂无可派发候选</td></tr>';
        if (candidateCount) candidateCount.textContent = '0 条';
        return;
    }
    if (candidateCount) candidateCount.textContent = `${candidates.length} 条`;

    const set = new Set(preselectedIds.map(x => String(x)));
    candidateBody.innerHTML = candidates.map((item, idx) => {
        const img = toAbsUrl(item.result_url || item.raw_url);
        const checked = set.has(String(item.id)) ? 'checked' : '';
        return `
            <tr>
                <td><input type="checkbox" class="cand-check" data-id="${item.id}" ${checked}></td>
                <td>${idx + 1}</td>
                <td>${img ? `<img src="${img}" style="width:70px;height:52px;object-fit:cover;border-radius:6px;">` : '<span style="opacity:0.6;">无图</span>'}</td>
                <td><span style="color:#f38ba8;">${escapeHtml(item.defect_type || '-')}</span></td>
                <td>${escapeHtml(item.geom_params || '-')}</td>
                <td>${escapeHtml(item.severity || '-')}</td>
            </tr>
        `;
    }).join('');
}

async function loadCandidates(projectId, cycleId) {
    candidates = [];
    if (candidateBody) candidateBody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:rgba(255,255,255,0.35);padding:2rem;">加载中...</td></tr>';
    try {
        const r = await fetch(API_BASE + `/api/work-orders/candidates?project_id=${projectId}&cycle_id=${cycleId}`);
        const data = await r.json();
        if (!r.ok) {
            const msg = Array.isArray(data.detail) ? (data.detail[0]?.msg || '加载失败') : (data.detail || '加载失败');
            throw new Error(msg);
        }
        candidates = Array.isArray(data) ? data : [];
        renderCandidates();
    } catch (e) {
        if (candidateBody) candidateBody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:#f38ba8;padding:2rem;">加载候选失败</td></tr>';
        if (window.showToast) showToast(e.message || '加载候选失败', { type: 'error' });
    }
}

async function loadHistory(projectId) {
    if (!historyBody) return;
    historyBody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:rgba(255,255,255,0.35);padding:2rem;">加载中...</td></tr>';
    try {
        const qs = projectId ? `?project_id=${projectId}` : '';
        const r = await fetch(API_BASE + `/api/work-orders/list${qs}`);
        const data = await r.json();
        if (!r.ok) {
            const msg = Array.isArray(data.detail) ? (data.detail[0]?.msg || '加载失败') : (data.detail || '加载失败');
            throw new Error(msg);
        }
        historyOrders = Array.isArray(data) ? data : [];
        if (!historyOrders.length) {
            historyBody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:rgba(255,255,255,0.35);padding:2rem;">暂无历史工单</td></tr>';
            if (historyCount) historyCount.textContent = '0 条';
            return;
        }
        if (historyCount) historyCount.textContent = `${historyOrders.length} 条`;
        historyBody.innerHTML = historyOrders.map(item => {
            const dispatchTime = formatDateTimeToHour(item.dispatch_time);
            const deadline = formatDateTimeToHour(item.deadline);
            const statusText = item.status_text || formatStatus(item.status);
            return `
                <tr>
                    <td title="${escapeHtml(item.order_no || '')}">${escapeHtml(item.order_no || '-')}</td>
                    <td>${escapeHtml(item.bridge_name || '-')}</td>
                    <td>${escapeHtml(item.unit || '-')}</td>
                    <td>${dispatchTime}</td>
                    <td>${deadline}</td>
                    <td>${item.defect_count ?? 0}</td>
                    <td>${escapeHtml(statusText)}</td>
                </tr>
            `;
        }).join('');
    } catch (e) {
        historyBody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:#f38ba8;padding:2rem;">加载历史工单失败</td></tr>';
        if (window.showToast) showToast(e.message || '加载历史工单失败', { type: 'error' });
    }
}

function getSelectedDefectIds() {
    return Array.from(document.querySelectorAll('.cand-check:checked'))
        .map(el => parseInt(el.getAttribute('data-id'), 10))
        .filter(Number.isFinite);
}

async function dispatchWorkOrder(projectId, cycleId) {
    const defectIds = getSelectedDefectIds();
    if (defectIds.length === 0) {
        showToast('请先勾选至少一个高危病害', { type: 'warning' });
        return;
    }
    const unit = (prefillBox?.dataset?.unit || '').trim();
    const datePart = (deadlinePicker?.getValue?.() || '').trim();
    const hourPart = (deadlineHourSelect?.value || '').trim();
    const deadline = datePart && hourPart ? `${datePart} ${hourPart}:00:00` : '';
    const remarks = (remarksInput?.value || '').trim();
    if (!datePart) {
        showToast('请先选择要求完成日期', { type: 'warning' });
        return;
    }
    if (!hourPart) {
        showToast('请先选择要求完成时间（小时）', { type: 'warning' });
        return;
    }

    btnDispatch.disabled = true;
    btnDispatch.style.opacity = '0.7';
    try {
        const r = await fetch(API_BASE + '/api/work-orders/create', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                project_id: projectId,
                cycle_id: cycleId,
                unit,
                deadline,
                remarks,
                defect_ids: defectIds
            })
        });
        const data = await r.json().catch(() => ({}));
        if (!r.ok) {
            const msg = Array.isArray(data.detail) ? (data.detail[0]?.msg || '派发失败') : (data.detail || '派发失败');
            throw new Error(msg);
        }
        showToast(`工单派发成功：${data.order_no || data.order_id || ''}`, { type: 'success' });
        // 派发后刷新候选与历史工单
        await loadPrefill(projectId, cycleId);
        preselectedIds = [];
        await loadCandidates(projectId, cycleId);
        await loadHistory(projectId);
    } catch (e) {
        showToast(e.message || '派发失败', { type: 'error' });
    } finally {
        btnDispatch.disabled = false;
        btnDispatch.style.opacity = '1';
    }
}

async function init() {
    // 初始化“下拉日历”选择器（与项目页一致）
    if (deadlineWrap && typeof window.createDateDropdown === 'function') {
        const today = new Date();
        const pad = (n) => String(n).padStart(2, '0');
        const minDate = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
        deadlinePicker = createDateDropdown(deadlineWrap, {
            placeholder: '点击选择日期',
            minDate
        });
    }

    const params = new URLSearchParams(location.search);
    const urlProjectId = params.get('projectId');
    const urlCycleId = params.get('cycleId');
    preselectedIds = parseSelectedIds(params.get('selectedIds'));

    try {
        const r = await fetch(API_BASE + '/api/projects-and-cycles');
        projectsData = await r.json();
        if (!projectsData || projectsData.length === 0) {
            projectSelect.innerHTML = '<option value="">暂无项目</option>';
            projectSelect.disabled = true;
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
            fillCycles(parseInt(urlProjectId, 10));
            if (urlCycleId) {
                setTimeout(async () => {
                    cycleSelect.value = urlCycleId;
                    const pid = parseInt(urlProjectId, 10);
                    const cid = parseInt(urlCycleId, 10);
                    if (pid && cid) {
                        await loadPrefill(pid, cid);
                        await loadCandidates(pid, cid);
                    }
                }, 80);
            }
            const pidInt = parseInt(urlProjectId, 10);
            if (pidInt) {
                await loadHistory(pidInt);
            }
        } else {
            // 默认加载全部历史工单
            await loadHistory(null);
        }
    } catch (e) {
        projectSelect.innerHTML = '<option value="">无法连接后端</option>';
        projectSelect.disabled = true;
        if (window.showToast) {
            showToast('无法连接后端 API', { type: 'error', persistent: true });
        }
    }

    projectSelect.addEventListener('change', () => {
        const pid = projectSelect.value ? parseInt(projectSelect.value, 10) : null;
        preselectedIds = [];
        candidates = [];
        if (pid) fillCycles(pid);
        else {
            cycleSelect.disabled = true;
            cycleSelect.innerHTML = '<option value="">先选择项目</option>';
        }
        if (candidateBody) candidateBody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:rgba(255,255,255,0.35);padding:2rem;">请选择项目与周期</td></tr>';
        if (prefillBox) prefillBox.textContent = '请选择项目与周期以加载自动填充信息。';
        // 切换项目时同步刷新历史工单
        loadHistory(pid || null);
    });

    cycleSelect.addEventListener('change', async () => {
        const pid = projectSelect.value ? parseInt(projectSelect.value, 10) : null;
        const cid = cycleSelect.value ? parseInt(cycleSelect.value, 10) : null;
        preselectedIds = [];
        if (!pid || !cid) return;
        await loadPrefill(pid, cid);
        await loadCandidates(pid, cid);
    });

    if (btnDispatch) {
        btnDispatch.addEventListener('click', async () => {
            const pid = projectSelect.value ? parseInt(projectSelect.value, 10) : null;
            const cid = cycleSelect.value ? parseInt(cycleSelect.value, 10) : null;
            if (!pid || !cid) {
                showToast('请先选择项目与周期', { type: 'warning' });
                return;
            }
            await dispatchWorkOrder(pid, cid);
        });
    }

    // 键盘快捷键：Ctrl+A 在候选表中全选/取消全选
    document.addEventListener('keydown', (e) => {
        if (!e.ctrlKey) return;
        const key = e.key || e.code;
        const k = String(key).toLowerCase();
        if (k !== 'a') return;
        const target = e.target;
        const tag = target && target.tagName ? target.tagName.toLowerCase() : '';
        if (tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable) {
            return;
        }
        e.preventDefault();
        const boxes = Array.from(document.querySelectorAll('.cand-check'));
        if (!boxes.length) return;
        const hasUnchecked = boxes.some(b => !b.checked);
        boxes.forEach(b => { b.checked = hasUnchecked; });
    });
}

init();

