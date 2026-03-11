(function () {
    const API_BASE = window.API_BASE;

    const tableBody = document.getElementById('historyTableBody');
    const titleEl = document.getElementById('historyTitle');
    const subtitleEl = document.getElementById('historySubtitle');
    const originalEl = document.getElementById('historyOriginalPlaceholder');
    const resultEl = document.getElementById('historyResultPlaceholder');
    const filterReviewEl = document.getElementById('filterReview');
    const filterSeverityEl = document.getElementById('filterSeverity');
    const clearFiltersBtn = document.getElementById('btnClearFilters');
    const filterCountEl = document.getElementById('filterCount');

    let allItems = [];
    let shownItems = [];
    let activeIndex = -1;

    function mapReviewStatus(v) {
        if (v === 1 || v === '1') return '确认为高危';
        if (v === 2 || v === '2') return '模型误判';
        return '待复检';
    }

    function buildImgCell(item) {
        const rawUrl = toAbsUrl(item.raw_url);
        const resultUrl = toAbsUrl(item.result_url);
        const thumb = resultUrl || rawUrl;
        if (!thumb) return '<span style="opacity:0.6;">无图像</span>';
        return `<img src="${thumb}" alt="检测结果" style="width:80px;height:60px;object-fit:cover;border-radius:4px;">`;
    }

    function toAbsUrl(maybeUrl) {
        const u = String(maybeUrl ?? '').trim();
        if (!u) return '';
        if (/^https?:\/\//i.test(u)) return u;
        if (u.startsWith('/')) return API_BASE + u;
        return API_BASE + '/' + u;
    }

    function renderPreview(item) {
        if (!item || !originalEl || !resultEl) return;
        const rawUrl = toAbsUrl(item.raw_url);
        const resultUrl = toAbsUrl(item.result_url);

        originalEl.innerHTML = rawUrl
            ? `<img src="${rawUrl}" alt="原始图像" style="max-width:100%;max-height:100%;object-fit:contain;">`
            : '<span style="opacity:0.6;">无原始图像</span>';

        const meta = `
            <div style="position:absolute;left:1rem;bottom:1rem;font-size:0.8rem;color:#e2e8f0;background:rgba(15,23,42,0.78);padding:0.35rem 0.75rem;border-radius:999px;">
                <span style="color:#f38ba8;margin-right:0.5rem;">${item.defect_type || '-'}</span>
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
            tableBody.innerHTML = '<tr><td colspan="8" style="text-align:center;color:rgba(255,255,255,0.4);">暂无符合筛选条件的记录</td></tr>';
            return;
        }
        tableBody.innerHTML = items.map((item, idx) => {
            const reviewText = mapReviewStatus(item.review_status);
            const workOrderBtn = item.work_order_id
                ? `<button type="button" class="btn-small" data-work-id="${item.work_order_id}">查看工单</button>`
                : '<span style="opacity:0.5;">暂无</span>';
            const remarks = item.remarks || '-';
            const sev = getSeverityLevel(item.severity);
            return `
                <tr class="result-row" data-idx="${idx}">
                    <td>${idx + 1}</td>
                    <td>${buildImgCell(item)}</td>
                    <td><span style="color:#f38ba8;">${item.defect_type || '-'}</span></td>
                    <td>${item.geom_params || '-'}</td>
                    <td><span class="severity-badge ${sev.cls}">${escapeHtml(sev.label)}</span></td>
                    <td>${reviewText}</td>
                    <td>${remarks}</td>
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

    function isReviewed(item) {
        const v = item?.review_status;
        // 约定：0/空 = 待复检；1/2 = 已复检
        if (v === 1 || v === '1' || v === 2 || v === '2') return true;
        return false;
    }

    function applyFilters() {
        const reviewFilter = filterReviewEl ? filterReviewEl.value : 'all';
        const sevFilter = filterSeverityEl ? filterSeverityEl.value : 'all';

        shownItems = (allItems || []).filter(item => {
            if (reviewFilter === 'unreviewed' && isReviewed(item)) return false;
            if (reviewFilter === 'reviewed' && !isReviewed(item)) return false;

            if (sevFilter !== 'all') {
                const sev = getSeverityLevel(item.severity);
                if (sevFilter === 'high' && sev.cls !== 'sev-high') return false;
                if (sevFilter === 'med' && sev.cls !== 'sev-med') return false;
                if (sevFilter === 'low' && sev.cls !== 'sev-low') return false;
            }
            return true;
        });

        if (filterCountEl) {
            filterCountEl.textContent = `显示 ${shownItems.length} / ${allItems.length}`;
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
        if (filterReviewEl) filterReviewEl.addEventListener('change', applyFilters);
        if (filterSeverityEl) filterSeverityEl.addEventListener('change', applyFilters);
        if (clearFiltersBtn) {
            clearFiltersBtn.addEventListener('click', () => {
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
                tableBody.innerHTML = '<tr><td colspan="8" style="text-align:center;color:#f38ba8;">缺少 cycle_id 参数</td></tr>';
            }
            return;
        }

        if (subtitleEl) {
            subtitleEl.textContent = `项目 ID：${projectId || '-'} · 周期 ID：${cycleId}`;
        }

        try {
            const r = await fetch(API_BASE + '/api/detection-results?cycle_id=' + encodeURIComponent(cycleId));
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
                tableBody.innerHTML = '<tr><td colspan="8" style="text-align:center;color:#f38ba8;">加载历史检测记录失败</td></tr>';
            }
            if (window.showToast) {
                showToast(e.message || '加载历史检测记录失败', { type: 'error' });
            }
        }
    }

    // 绑定行点击事件（只绑定一次）
    if (tableBody) {
        tableBody.addEventListener('click', (e) => {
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

    init();
})();

