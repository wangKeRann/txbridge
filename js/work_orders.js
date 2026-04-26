/* 维修工单派发页 */
const API_BASE = window.API_BASE;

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
const WO_DEBUG = false;

/** 图片/上传资源 URL：与 detect/detect_history 对齐，统一走后端域名，避免在本地静态预览时 404。 */
function toAbsUrl(maybeUrl) {
    const u = String(maybeUrl ?? '').trim();
    if (!u) return '';
    if (u.startsWith('data:image')) return u;
    if (/^https?:\/\//i.test(u)) return u;

    // 从 API_BASE 推导后端根域名，例如 https://txbridge.cn/api -> https://txbridge.cn
    const backendDomain = String(API_BASE || '').replace(/\/api\/?$/, '');
    if (!backendDomain) {
        // 没有配置 API_BASE 时，退回原来的相对路径逻辑
        return u.startsWith('/') ? u : ('/' + u);
    }
    return u.startsWith('/') ? (backendDomain + u) : (backendDomain + '/' + u);
}

function normalizeApiUploadPath(maybeUrl, defaultSubdir) {
    const u = String(maybeUrl ?? '').trim();
    if (!u) return '';
    if (u.startsWith('data:image')) return u;
    if (/^https?:\/\//i.test(u)) return u;

    // 已是标准后端挂载路径
    if (u.startsWith('/api/uploads/')) return u;

    // 兼容老数据：/uploads/xxx.jpg -> /api/uploads/xxx.jpg
    if (u.startsWith('/uploads/')) return '/api' + u;
    if (u.startsWith('uploads/')) return '/api/' + u;

    // 可能是 results_detect/xxx.jpg 这种相对带目录的形式
    if (u.includes('/')) return `/api/uploads/${u.replace(/^\/+/, '')}`;

    // 纯文件名：根据语义补齐目录
    if (defaultSubdir) return `/api/uploads/${defaultSubdir}/${u}`;
    return u;
}

function getRawImageUrl(item) {
    return normalizeApiUploadPath(item?.raw_url ?? item?.raw_path ?? '', 'archive_raw');
}

function getResultImageUrl(item) {
    // 病害级优先：精准定位单病害图
    if (item?.single_image_path) {
        return normalizeApiUploadPath(item.single_image_path, 'results_segment');
    }
    // 优先使用二次分割产出的单病害图
    const segPaths = parseSegmentPaths(item?.segment_paths);
    if (segPaths.length > 0) {
        return normalizeApiUploadPath(segPaths[0], 'segmentation');
    }
    return normalizeApiUploadPath(item?.result_url ?? item?.result_path ?? '', 'results_detect');
}

function getRepairPicUrl(item) {
    return normalizeApiUploadPath(item?.repair_pic_url ?? item?.repair_pic_path ?? '', 'repairs');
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

function parseSegmentPaths(raw) {
    if (!raw) return [];
    if (Array.isArray(raw)) return raw.filter(Boolean);
    if (typeof raw !== 'string') return [];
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

function getDefectTypeText(item) {
    const direct = item?.defect_type ?? item?.defectType ?? item?.type ?? item?.name;
    if (direct !== undefined && direct !== null && String(direct).trim() !== '') return String(direct);

    const countsRaw = item?.defect_counts ?? item?.defects_counts ?? item?.defectCount ?? item?.defect_count ?? item?.defectCounts;
    if (countsRaw !== undefined && countsRaw !== null && String(countsRaw).trim() !== '') {
        const counts = parseDefectCounts(countsRaw);
        if (counts && typeof counts === 'object' && !Array.isArray(counts)) {
            const labels = Object.entries(counts)
                .map(([k, v]) => `${k}:${v}`)
                .filter(Boolean);
            if (labels.length) return labels.join(', ');
        }
        if (typeof countsRaw === 'string') return countsRaw;
    }
    return '-';
}

function getConfidenceText(item) {
    const raw = item?.confidence ?? item?.max_confidence ?? item?.confidence_value ?? item?.score ?? item?.probability;
    if (raw === undefined || raw === null || String(raw).trim() === '') return '-';
    const n = Number(raw);
    return Number.isFinite(n) ? n.toFixed(2) : String(raw);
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

function parseSelectedIds(raw) {
    if (!raw) return [];
    return String(raw)
        .split(',')
        .map(s => String(s).trim())
        .filter(Boolean);
}

function getDefectVirtualId(item) {
    if (item?.virtual_id != null && String(item.virtual_id).trim() !== '') {
        return String(item.virtual_id);
    }
    // 兼容后端未显式返回 virtual_id 的场景：用 source_result_id + defect_index 组装病害级 ID
    const sid = item?.source_result_id ?? item?.id;
    const dIdx = Number(item?.defect_index);
    if (sid != null && Number.isFinite(dIdx) && dIdx >= 1) {
        return `${sid}_${dIdx - 1}`;
    }
    return '';
}

function isReviewedForDispatch(item) {
    const v = item?.review_status;
    // 约定：0/空=待复检；1/2=已复检，派单列表仅展示已复检病害
    return v === 1 || v === '1' || v === 2 || v === '2';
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
        const r = await fetch(API_BASE + `/work-orders/prefill?project_id=${projectId}&cycle_id=${cycleId}`);
        const data = await r.json();
        if (!r.ok) {
            const msg = Array.isArray(data.detail) ? (data.detail[0]?.msg || '加载失败') : (data.detail || '加载失败');
            throw new Error(msg);
        }
        prefillBox.innerHTML = `
            <div>桥梁：${escapeHtml(data.bridge_name || '-')}</div>
            <div>地址：${escapeHtml(data.bridge_address || '-')}</div>
            <div>负责单位：${escapeHtml(data.unit || '-')}</div>
            <div>周期：${escapeHtml(data.cycle_start_date || '-')} ~ ${escapeHtml(data.cycle_end_date || '-')}</div>
            <div>可派发高危数量：${data.high_risk_count ?? 0}</div>
        `;
        prefillBox.dataset.unit = data.unit || '';
    } catch (e) {
        prefillBox.textContent = e.message || '加载失败';
    }
}

function renderCandidates() {
    if (!candidateBody) return;
    if (!candidates || candidates.length === 0) {
        candidateBody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:rgba(255,255,255,0.35);padding:2rem;">暂无可派发候选</td></tr>';
        if (candidateCount) candidateCount.textContent = '0 条';
        return;
    }
    if (candidateCount) candidateCount.textContent = `${candidates.length} 条`;

    const set = new Set(preselectedIds.map(x => String(x)));
    candidateBody.innerHTML = candidates.map((item) => {
        const img = toAbsUrl(getResultImageUrl(item) || getRawImageUrl(item));
        const checkboxId = getDefectVirtualId(item);
        const checked = set.has(String(checkboxId)) ? 'checked' : '';
        const disabled = checkboxId ? '' : 'disabled';
        const defectType = getDefectTypeText(item);
        const geometryText = getGeometryText(item);
        const riskText = item?.risk_level ?? item?.riskLevel ?? item?.severity ?? '-';
        return `
            <tr>
                <td><input type="checkbox" class="cand-check" data-id="${checkboxId}" ${checked} ${disabled}></td>
                <td>${img ? `<img src="${img}" style="width:70px;height:52px;object-fit:cover;border-radius:6px;">` : '<span style="opacity:0.6;">无图</span>'}</td>
                <td><span style="color:#f38ba8;">${escapeHtml(defectType)}</span></td>
                <td>${escapeHtml(geometryText)}</td>
                <td>${escapeHtml(riskText)}</td>
            </tr>
        `;
    }).join('');
}

async function loadCandidates(projectId, cycleId) {
    candidates = [];
    if (candidateBody) candidateBody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:rgba(255,255,255,0.35);padding:2rem;">加载中...</td></tr>';
    try {
        const r = await fetch(API_BASE + `/work-orders/candidates?project_id=${projectId}&cycle_id=${cycleId}`);
        const data = await r.json();
        if (!r.ok) {
            const msg = Array.isArray(data.detail) ? (data.detail[0]?.msg || '加载失败') : (data.detail || '加载失败');
            throw new Error(msg);
        }
        const raw = Array.isArray(data) ? data : [];
        let filtered = raw;
        const rawIds = raw.map(item => getDefectVirtualId(item)).filter(Boolean);
        // 默认场景兜底：仅展示“已人工复检”的可派单病害
        filtered = filtered.filter(item => isReviewedForDispatch(item));
        // 从 recheck 跳转并带 selectedIds 时：仅按勾选 ID 展示，不叠加其它前端筛选
        if (Array.isArray(preselectedIds) && preselectedIds.length > 0) {
            const selectedSet = new Set(preselectedIds.map(x => String(x)));
            filtered = filtered.filter(item => {
                const candidateId = getDefectVirtualId(item);
                return selectedSet.has(candidateId);
            });
        }
        const filteredIds = filtered.map(item => getDefectVirtualId(item)).filter(Boolean);
        const missingIds = (Array.isArray(preselectedIds) ? preselectedIds : [])
            .map(x => String(x))
            .filter(id => !filteredIds.includes(id));
        if (WO_DEBUG) {
            console.log(
                `[work_orders][loadCandidates] 后端返回${raw.length}条 / 过滤后${filtered.length}条 / 缺失ID:`,
                missingIds
            );
            console.log('[work_orders][loadCandidates] rawIds =', rawIds);
            console.log('[work_orders][loadCandidates] filteredIds =', filteredIds);
            console.log('[work_orders][loadCandidates] preselectedIds =', preselectedIds);
        }
        candidates = filtered;
        renderCandidates();
    } catch (e) {
        if (candidateBody) candidateBody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:#f38ba8;padding:2rem;">加载候选失败</td></tr>';
        if (window.showToast) showToast(e.message || '加载候选失败', { type: 'error' });
    }
}

async function loadHistory(projectId) {
    if (!historyBody) return;
    historyBody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:rgba(255,255,255,0.35);padding:2rem;">加载中...</td></tr>';
    try {
        const qs = projectId ? `?project_id=${projectId}` : '';
        const r = await fetch(API_BASE + `/work-orders/list${qs}`);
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
            const rowClass = item.status === 2 ? 'wo-history-row status-done' : 'wo-history-row';
            return `
                <tr class="${rowClass}" data-order-id="${item.id}" title="点击查看汇报详情">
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

function openOrderDetail(orderId) {
    const overlay = document.getElementById('woDetailOverlay');
    const titleEl = document.getElementById('woDetailTitle');
    const subtitleEl = document.getElementById('woDetailSubtitle');
    const metaEl = document.getElementById('woDetailMeta');
    const listEl = document.getElementById('woDetailDefectsList');
    if (!overlay || !titleEl || !listEl) return;

    overlay.classList.remove('visible');
    overlay.setAttribute('aria-hidden', 'true');
    titleEl.textContent = '加载中...';
    subtitleEl.textContent = '';
    metaEl.innerHTML = '';
    listEl.innerHTML = '<div style="padding:1rem;text-align:center;color:rgba(255,255,255,0.5);">加载中...</div>';

    overlay.classList.add('visible');
    overlay.setAttribute('aria-hidden', 'false');

    fetch(API_BASE + `/work-orders/${orderId}`)
        .then(r => r.json())
        .then(data => {
            if (!data.id) {
                titleEl.textContent = '加载失败';
                listEl.innerHTML = '<div style="padding:1rem;color:#f38ba8;">未获取到工单详情</div>';
                return;
            }
            titleEl.textContent = escapeHtml(data.order_no || '工单详情');
            subtitleEl.textContent = [data.bridge_name, data.status_text].filter(Boolean).join(' · ') || '—';

            metaEl.innerHTML = `
                <span class="wo-dialog-meta-label">桥梁</span><span>${escapeHtml(data.bridge_name || '-')}</span>
                <span class="wo-dialog-meta-label">地址</span><span>${escapeHtml(data.bridge_address || '-')}</span>
                <span class="wo-dialog-meta-label">负责单位</span><span>${escapeHtml(data.unit || '-')}</span>
                <span class="wo-dialog-meta-label">要求完成</span><span>${escapeHtml(data.deadline || '-')}</span>
                <span class="wo-dialog-meta-label">派发时间</span><span>${escapeHtml(data.dispatch_time || '-')}</span>
                <span class="wo-dialog-meta-label">备注</span><span>${escapeHtml(data.remarks || '-')}</span>
            `;

            const defects = Array.isArray(data.defects) ? data.defects : [];
            if (defects.length === 0) {
                listEl.innerHTML = '<div style="padding:0.75rem;color:rgba(255,255,255,0.5);">该工单暂无病害明细</div>';
                return;
            }
            listEl.innerHTML = defects.map(d => {
                const repaired = Number(d.repair_status) === 1;
                const statusClass = repaired ? 'repaired' : 'pending';
                const statusText = repaired ? '已修复' : '待修复';
                const defectType = getDefectTypeText(d);
                const defectImgUrl = toAbsUrl(getResultImageUrl(d));
                const repairPicUrl = toAbsUrl(getRepairPicUrl(d));
                const beforeImg = defectImgUrl ? `<img src="${defectImgUrl}" alt="病害图">` : '<span class="wo-defect-pic-placeholder">无图</span>';
                const afterImg = repairPicUrl ? `<img src="${repairPicUrl}" alt="处理后">` : '<span class="wo-defect-pic-placeholder">未上传修复图</span>';
                const picsHtml = `
                    <div class="wo-defect-pic-wrap"><span class="wo-defect-pic-label">病害图</span>${beforeImg}</div>
                    <div class="wo-defect-pic-wrap"><span class="wo-defect-pic-label">处理后</span>${afterImg}</div>
                `;
                const remark = escapeHtml(d.repair_remark || '—');
                const repairedAt = d.repaired_at ? escapeHtml(d.repaired_at) : '—';
                return `
                    <div class="wo-dialog-defect-item">
                        <strong>${escapeHtml(defectType)}</strong>
                        <span class="wo-dialog-status-chip ${statusClass}">${statusText}</span>
                        <span style="grid-column:1/-1;color:rgba(148,163,184,0.9);">${escapeHtml(d.severity || '-')}</span>
                        <div class="wo-defect-report-pics" style="grid-column:1/-1;">${picsHtml}</div>
                        <div class="wo-defect-report-remark" style="grid-column:1/-1;">备注：${remark} · 处理时间：${repairedAt}</div>
                    </div>
                `;
            }).join('');
        })
        .catch(() => {
            titleEl.textContent = '加载失败';
            listEl.innerHTML = '<div style="padding:1rem;color:#f38ba8;">网络错误，请稍后重试</div>';
        });
}

function closeOrderDetail() {
    const overlay = document.getElementById('woDetailOverlay');
    if (overlay) {
        overlay.classList.remove('visible');
        overlay.setAttribute('aria-hidden', 'true');
    }
}

function getSelectedDefectIds() {
    return Array.from(document.querySelectorAll('.cand-check:checked'))
        .map(el => el.getAttribute('data-id'))
        .filter(Boolean);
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
        const r = await fetch(API_BASE + '/work-orders/create', {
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
        // 派发成功后：将本次已派发病害从当前候选列表中即时移除，避免再次显示
        const dispatchedSet = new Set(defectIds.map(x => String(x)));
        candidates = (Array.isArray(candidates) ? candidates : []).filter(item => {
            const candidateId = getDefectVirtualId(item);
            return !dispatchedSet.has(candidateId);
        });
        preselectedIds = (Array.isArray(preselectedIds) ? preselectedIds : []).filter(id => !dispatchedSet.has(String(id)));
        renderCandidates();
        // 清理 URL 里的 selectedIds，避免刷新页面后又回填旧选择
        try {
            const url = new URL(window.location.href);
            url.searchParams.delete('selectedIds');
            window.history.replaceState({}, '', url.toString());
        } catch (_) {}

        // 派发后刷新预填信息与历史工单
        await loadPrefill(projectId, cycleId);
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
    if (WO_DEBUG) {
        console.log('[work_orders][init] preselectedIds =', preselectedIds);
    }

    try {
        const r = await fetch(API_BASE + '/projects-and-cycles');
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

        const pidInt = urlProjectId ? parseInt(urlProjectId, 10) : null;
        if (pidInt) {
            projectSelect.value = urlProjectId;
            fillCycles(pidInt);

            // 从 recheck 直接跳转时，带了 cycleId：把历史加载放到候选加载之后，
            // 避免偶发的时序/竞态问题导致你“看起来历史没出来”。
            if (urlCycleId) {
                setTimeout(async () => {
                    cycleSelect.value = urlCycleId;
                    const cid = parseInt(urlCycleId, 10);
                    if (pidInt && cid) {
                        await loadPrefill(pidInt, cid);
                        await loadCandidates(pidInt, cid);
                        await loadHistory(pidInt);
                    }
                }, 80);
            } else {
                await loadHistory(pidInt);
            }
        } else {
            // 默认加载全部历史工单（不带项目参数）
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
        if (candidateBody) candidateBody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:rgba(255,255,255,0.35);padding:2rem;">请选择项目与周期</td></tr>';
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

    if (historyBody) {
        historyBody.addEventListener('click', (e) => {
            const row = e.target.closest('.wo-history-row');
            if (row && row.dataset.orderId) openOrderDetail(row.dataset.orderId);
        });
    }
    const woDetailClose = document.getElementById('woDetailClose');
    if (woDetailClose) woDetailClose.addEventListener('click', closeOrderDetail);
    const woDetailOverlay = document.getElementById('woDetailOverlay');
    if (woDetailOverlay) {
        woDetailOverlay.addEventListener('click', (e) => {
            if (e.target === woDetailOverlay) closeOrderDetail();
        });
    }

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

