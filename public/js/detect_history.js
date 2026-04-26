(function () {
    const API_BASE = window.API_BASE;

    const tableBody = document.getElementById('historyTableBody');
    const titleEl = document.getElementById('historyTitle');
    const subtitleEl = document.getElementById('historySubtitle');
    const originalEl = document.getElementById('historyOriginalPlaceholder');
    const resultEl = document.getElementById('historyResultPlaceholder');
    const filterViewModeEl = document.getElementById('filterViewMode');
    const filterFastHighConfEl = document.getElementById('filterFastHighConf');
    const filterReviewEl = document.getElementById('filterReview');
    const filterSeverityEl = document.getElementById('filterSeverity');
    const clearFiltersBtn = document.getElementById('btnClearFilters');
    const filterCountEl = document.getElementById('filterCount');
    const woOverlay = document.getElementById('woOverlay');
    const woDialog = document.getElementById('woDialog');
    const woDialogClose = document.getElementById('woDialogClose');
    const woDialogSubtitle = document.getElementById('woDialogSubtitle');
    const woDialogMeta = document.getElementById('woDialogMeta');
    const woDefectCount = document.getElementById('woDefectCount');
    const woDefectList = document.getElementById('woDefectList');

    let allItems = [];
    let shownItems = [];
    let activeIndex = -1;

    function mapReviewStatus(v) {
        if (v === 1 || v === '1') return '确认为高危';
        if (v === 2 || v === '2') return '模型误判';
        return '待复检';
    }

    function buildImgCell(item) {
        const rawUrl = toAbsUrl(getRawImagePath(item));
        const resultUrl = toAbsUrl(getResultImagePath(item));
        const thumb = resultUrl || rawUrl;
        if (!thumb) return '<span style="opacity:0.6;">无图像</span>';
        return `<img src="${thumb}" alt="检测结果" style="width:80px;height:60px;object-fit:cover;border-radius:4px;">`;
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
        const direct = item?.disease_type ?? item?.defect_type ?? item?.disease_name ?? item?.class ?? item?.defectType ?? item?.type ?? item?.name;
        if (direct) return String(direct);

        const counts = parseDefectCounts(item?.defect_counts ?? item?.defects);
        if (counts && typeof counts === 'object') {
            const labels = Object.entries(counts)
                .map(([k, v]) => `${k}:${v}`)
                .filter(Boolean);
            if (labels.length) return labels.join(', ');
        }
        return '-';
    }

    function getRawImagePath(item) {
        return item?.raw_path ?? item?.raw_url ?? '';
    }

    function getResultImagePath(item) {
        if (item?.segment_path) return item.segment_path;
        return item?.result_path ?? item?.result_url ?? '';
    }

    function parseDetectionItems(raw) {
        if (!raw) return [];
        if (Array.isArray(raw)) return raw;
        if (typeof raw !== 'string') return [];
        try {
            const arr = JSON.parse(raw);
            return Array.isArray(arr) ? arr : [];
        } catch (_) {
            return [];
        }
    }

    function pickSegmentPath(item) {
        const raw = item?.segment_paths;
        if (!raw) return '';
        if (Array.isArray(raw)) {
            return raw[0] || '';
        }
        if (typeof raw === 'string') {
            try {
                const arr = JSON.parse(raw);
                if (Array.isArray(arr) && arr.length) return arr[0];
            } catch (_) { /* ignore */ }
            return '';
        }
        return '';
    }

    function toPreciseRows(sourceItems) {
        const rows = [];
        (sourceItems || []).forEach((item) => {
            // 精准定位仅展示二次处理后的数据，避免混入快速识别结果
            const isSecondary = Number(item?.is_secondary_processed) === 1 || Number(item?.op) === 1;
            if (!isSecondary) return;

            const detections = parseDetectionItems(item?.detection_items);
            if (!detections.length) return;
            const fallbackSegmentPath = pickSegmentPath(item);
            detections.forEach((det, detIdx) => {
                const geometryText = det?.geometry_text
                    || (det?.geometry_params ? JSON.stringify(det.geometry_params) : '')
                    || (det?.geometry ? JSON.stringify(det.geometry) : '')
                    || item?.geometry_text
                    || item?.geom_params
                    || '-';
                const detSegPath = det?.single_image_path || fallbackSegmentPath || '';
                rows.push({
                    ...item,
                    __rowMode: 'precise',
                    __sourceId: item?.id,
                    __detIdx: detIdx,
                    defect_type: det?.disease_type || item?.defect_type || '-',
                    confidence: det?.confidence ?? item?.confidence ?? item?.max_confidence,
                    severity: det?.risk_level || det?.severity || item?.severity || '',
                    geom_params: geometryText,
                    geometry_text: geometryText,
                    geometry_params: det?.geometry_params || det?.geometry || null,
                    segment_path: detSegPath
                });
            });
        });
        return rows;
    }

    /** 与 detect.js 保持一致：将相对路径补全为后端域名绝对地址。 */
    function toAbsUrl(maybeUrl) {
        const u = String(maybeUrl ?? '').trim();
        if (!u) return '';
        if (u.startsWith('data:image')) return u;
        if (/^https?:\/\//i.test(u)) return u;

        const backendDomain = String(API_BASE || '').replace(/\/api\/?$/, '');
        if (!backendDomain) return u.startsWith('/') ? u : ('/' + u);
        return u.startsWith('/') ? (backendDomain + u) : (backendDomain + '/' + u);
    }

    function renderPreview(item) {
        if (!item || !originalEl || !resultEl) return;
        const rawUrl = toAbsUrl(getRawImagePath(item));
        const resultUrl = toAbsUrl(getResultImagePath(item));

        originalEl.innerHTML = rawUrl
            ? `<img src="${rawUrl}" alt="原始图像" style="max-width:100%;max-height:100%;object-fit:contain;">`
            : '<span style="opacity:0.6;">无原始图像</span>';

        const meta = `
            <div style="position:absolute;left:1rem;bottom:1rem;font-size:0.8rem;color:#e2e8f0;background:rgba(15,23,42,0.78);padding:0.35rem 0.75rem;border-radius:999px;">
                <span style="color:#f38ba8;margin-right:0.5rem;">${getDefectTypeText(item)}</span>
                <span style="margin-right:0.5rem;">${item.geom_params || '-'}</span>
                <span style="margin-right:0.5rem;">等级：${item.severity || '-'}</span>
                <span style="opacity:0.85;">${mapReviewStatus(item.review_status)}</span>
            </div>
        `;

        resultEl.innerHTML = resultUrl
            ? `<img src="${resultUrl}" alt="检测结果" style="max-width:100%;max-height:100%;object-fit:contain;">${meta}`
            : '<span style="opacity:0.6;">无检测结果图像</span>';
    }

    function renderRows(items) {
        if (!items || items.length === 0) {
            tableBody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:rgba(255,255,255,0.4);">暂无符合筛选条件的记录</td></tr>';
            return;
        }
        tableBody.innerHTML = items.map((item, idx) => {
            const workOrderBtn = item.work_order_id
                ? `
                    <button type="button" class="wo-pill-btn" data-work-id="${item.work_order_id}">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M9 9h6M9 13h3" stroke-linecap="round" stroke-linejoin="round"></path>
                            <path d="M5 5a2 2 0 0 1 2-2h7.172a2 2 0 0 1 1.414.586l3.828 3.828A2 2 0 0 1 20 8.828V19a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5z" stroke-linecap="round" stroke-linejoin="round"></path>
                        </svg>
                        <span>查看工单</span>
                    </button>`
                : '<span style="opacity:0.5;">暂无</span>';
            const conf = getConfidenceValue(item);
            const sev = getSeverityLevel(getSeverityRaw(item));
            return `
                <tr class="result-row" data-idx="${idx}">
                    <td class="col-pick"><span class="row-pick" aria-hidden="true"></span>${idx + 1}</td>
                    <td>${buildImgCell(item)}</td>
                    <td><span style="color:#f38ba8;">${escapeHtml(getDefectTypeText(item))}</span></td>
                    <td>${conf}</td>
                    <td><span class="severity-badge ${sev.cls}">${escapeHtml(sev.label)}</span></td>
                    <td>${workOrderBtn}</td>
                </tr>
            `;
        }).join('');
    }

    function escapeHtml(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function getSeverityLevel(raw) {
        const s = String(raw ?? '').trim();
        if (!s) return { label: '-', cls: 'sev-default' };
        if (s.includes('高') || /high/i.test(s) || s === '3') return { label: s, cls: 'sev-high' };
        if (s.includes('中') || /medium/i.test(s) || s === '2') return { label: s, cls: 'sev-med' };
        if (s.includes('轻') || /low/i.test(s) || s === '1') return { label: s, cls: 'sev-low' };
        return { label: s, cls: 'sev-default' };
    }

    function getSeverityRaw(item) {
        return item?.severity ?? item?.danger_level ?? item?.risk_level ?? item?.level ?? '';
    }

    function getConfidenceValue(item) {
        const raw = item?.confidence ?? item?.max_confidence ?? item?.score ?? item?.probability;
        const n = Number(raw);
        if (Number.isFinite(n)) return n.toFixed(2);
        return raw ? String(raw) : '-';
    }

    function formatDateTimeToHour(val) {
        if (!val) return '-';
        const s = String(val);
        const idxT = s.indexOf('T');
        const base = idxT >= 0 ? s.replace('T', ' ') : s;
        return base.slice(0, 16);
    }

    function openWorkOrderModal(orderId) {
        if (!woOverlay || !woDialogMeta || !woDefectList || !woDialogSubtitle || !woDefectCount) return;
        woOverlay.classList.add('visible');
        woDialogSubtitle.textContent = `工单 ID：${orderId} · 正在加载...`;
        woDialogMeta.innerHTML = '';
        woDefectList.innerHTML = '';
        woDefectCount.textContent = '-';

        fetch(API_BASE + '/work-orders/' + encodeURIComponent(String(orderId)))
            .then(r => r.json().then(data => ({ ok: r.ok, data })))
            .then(({ ok, data }) => {
                if (!ok) {
                    const msg = Array.isArray(data.detail)
                        ? (data.detail[0]?.msg || '加载工单失败')
                        : (data.detail || '加载工单失败');
                    throw new Error(msg);
                }
                const metaHtml = `
                    <div><span class="wo-dialog-meta-label">工单号</span>${escapeHtml(data.order_no || '-')}</div>
                    <div><span class="wo-dialog-meta-label">状态</span><span class="wo-dialog-status-chip"><span class="wo-dialog-status-dot"></span>${escapeHtml(data.status_text || '')}</span></div>
                    <div><span class="wo-dialog-meta-label">桥梁</span>${escapeHtml(data.bridge_name || '-')}</div>
                    <div><span class="wo-dialog-meta-label">地址</span>${escapeHtml(data.bridge_address || '-')}</div>
                    <div><span class="wo-dialog-meta-label">负责单位</span>${escapeHtml(data.unit || '-')}</div>
                    <div><span class="wo-dialog-meta-label">派发时间</span>${formatDateTimeToHour(data.dispatch_time)}</div>
                    <div><span class="wo-dialog-meta-label">要求完成</span>${formatDateTimeToHour(data.deadline)}</div>
                    <div><span class="wo-dialog-meta-label">备注</span>${escapeHtml(data.remarks || '无')}</div>
                `;
                woDialogMeta.innerHTML = metaHtml;
                const defects = Array.isArray(data.defects) ? data.defects : [];
                woDefectCount.textContent = defects.length;
                if (!defects.length) {
                    woDefectList.innerHTML = '<div style="color:rgba(148,163,184,0.9);padding-top:0.25rem;">暂无关联病害记录</div>';
                } else {
                    woDefectList.innerHTML = defects.map((d, idx) => {
                        const sev = getSeverityLevel(getSeverityRaw(d));
                        const conf = getConfidenceValue(d);
                        return `
                            <div class="wo-dialog-defect-item">
                                <div>
                                    <strong>#${idx + 1} ${escapeHtml(getDefectTypeText(d))}</strong><br>
                                    <span>置信度：${escapeHtml(conf)}</span>
                                </div>
                                <div>
                                    <span style="display:inline-block;margin-bottom:0.15rem;">
                                        <span class="severity-badge ${sev.cls}">${escapeHtml(sev.label)}</span>
                                    </span>
                                </div>
                            </div>
                        `;
                    }).join('');
                }
                woDialogSubtitle.textContent = `工单号：${data.order_no || '-'} · 病害 ${defects.length} 条`;
            })
            .catch(e => {
                woDialogSubtitle.textContent = e.message || '加载工单失败';
                woDialogMeta.innerHTML = '<div style="color:#fca5a5;">加载工单详情失败</div>';
                if (window.showToast) {
                    showToast(e.message || '加载工单详情失败', { type: 'error' });
                }
            });
    }

    function closeWorkOrderModal() {
        if (!woOverlay) return;
        woOverlay.classList.remove('visible');
    }

    function isReviewed(item) {
        const v = item?.review_status;
        // 约定：0/空 = 待复检；1/2 = 已复检
        if (v === 1 || v === '1' || v === 2 || v === '2') return true;
        return false;
    }

    function applyFilters() {
        const viewMode = filterViewModeEl ? filterViewModeEl.value : 'fast';
        const fastHighConf = filterFastHighConfEl ? filterFastHighConfEl.value : 'all';
        const reviewFilter = filterReviewEl ? filterReviewEl.value : 'all';
        const sevFilter = filterSeverityEl ? filterSeverityEl.value : 'all';

        const modeItems = viewMode === 'precise'
            ? toPreciseRows(allItems)
            : (allItems || []).map(item => ({ ...item, __rowMode: 'fast' }));

        shownItems = modeItems.filter(item => {
            if (viewMode === 'fast' && fastHighConf !== 'all') {
                const hasHigh = Number(item?.has_high_conf) === 1;
                if (fastHighConf === 'high' && !hasHigh) return false;
                if (fastHighConf === 'normal' && hasHigh) return false;
            }

            if (reviewFilter === 'unreviewed' && isReviewed(item)) return false;
            if (reviewFilter === 'reviewed' && !isReviewed(item)) return false;

            if (sevFilter !== 'all') {
                const sev = getSeverityLevel(getSeverityRaw(item));
                if (sevFilter === 'high' && sev.cls !== 'sev-high') return false;
                if (sevFilter === 'med' && sev.cls !== 'sev-med') return false;
                if (sevFilter === 'low' && sev.cls !== 'sev-low') return false;
            }
            return true;
        });

        if (filterFastHighConfEl) {
            filterFastHighConfEl.style.display = viewMode === 'fast' ? '' : 'none';
        }

        if (filterCountEl) {
            filterCountEl.textContent = `显示 ${shownItems.length} / ${modeItems.length}`;
        }

        activeIndex = -1;
        renderRows(shownItems);

        // 默认选中第一条（若有）
        if (shownItems.length > 0) {
            activeIndex = 0;
            const first = tableBody.querySelector('tr.result-row[data-idx="0"]');
            if (first) first.classList.add('active');
            renderPreview(shownItems[0]);
        } else {
            if (originalEl) originalEl.innerHTML = '<span style="opacity:0.6;">无原始图像</span>';
            if (resultEl) resultEl.innerHTML = '<span style="opacity:0.6;">无检测结果图像</span>';
        }
    }

    function bindFilterEvents() {
        if (filterViewModeEl) filterViewModeEl.addEventListener('change', applyFilters);
        if (filterFastHighConfEl) filterFastHighConfEl.addEventListener('change', applyFilters);
        if (filterReviewEl) filterReviewEl.addEventListener('change', applyFilters);
        if (filterSeverityEl) filterSeverityEl.addEventListener('change', applyFilters);
        if (clearFiltersBtn) {
            clearFiltersBtn.addEventListener('click', () => {
                if (filterViewModeEl) filterViewModeEl.value = 'fast';
                if (filterFastHighConfEl) filterFastHighConfEl.value = 'all';
                if (filterReviewEl) filterReviewEl.value = 'all';
                if (filterSeverityEl) filterSeverityEl.value = 'all';
                applyFilters();
            });
        }
    }

    async function init() {
        const params = new URLSearchParams(location.search);
        const cycleId = params.get('cycle_id');
        const projectId = params.get('project_id');

        if (!cycleId) {
            if (subtitleEl) subtitleEl.textContent = '缺少 cycle_id 参数，无法加载记录';
            if (tableBody) {
                tableBody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:#f38ba8;">缺少 cycle_id 参数</td></tr>';
            }
            return;
        }

        if (subtitleEl) {
            subtitleEl.textContent = `项目 ID：${projectId || '-'} · 周期 ID：${cycleId}`;
        }

        try {
            const r = await fetch(API_BASE + '/detection-results?cycle_id=' + encodeURIComponent(cycleId));
            const data = await r.json();
            if (!r.ok) {
                const msg = Array.isArray(data.detail)
                    ? (data.detail[0]?.msg || '加载失败')
                    : (data.detail || '加载失败');
                throw new Error(msg);
            }
            allItems = Array.isArray(data) ? data : [];
            bindFilterEvents();
            applyFilters();
        } catch (e) {
            console.error(e);
            if (subtitleEl) subtitleEl.textContent = e.message || '加载失败';
            if (tableBody) {
                tableBody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:#f38ba8;">加载历史检测记录失败</td></tr>';
            }
            if (window.showToast) {
                showToast(e.message || '加载历史检测记录失败', { type: 'error' });
            }
        }
    }

    // 绑定行点击事件（只绑定一次）
    if (tableBody) {
        tableBody.addEventListener('click', (e) => {
            const btn = e.target.closest('.wo-pill-btn');
            if (btn && btn.dataset.workId) {
                e.stopPropagation();
                openWorkOrderModal(btn.dataset.workId);
                return;
            }
            const tr = e.target.closest('tr.result-row');
            if (!tr) return;
            const idx = parseInt(tr.getAttribute('data-idx'), 10);
            if (!Number.isFinite(idx) || !shownItems[idx]) return;
            activeIndex = idx;
            Array.from(tableBody.querySelectorAll('tr.result-row')).forEach(row => {
                const rIdx = parseInt(row.getAttribute('data-idx'), 10);
                if (rIdx === activeIndex) row.classList.add('active');
                else row.classList.remove('active');
            });
            renderPreview(shownItems[idx]);
        });
    }

    if (woDialogClose) {
        woDialogClose.addEventListener('click', closeWorkOrderModal);
    }
    if (woOverlay) {
        woOverlay.addEventListener('click', (e) => {
            if (e.target === woOverlay) {
                closeWorkOrderModal();
            }
        });
    }

    init();
})();

