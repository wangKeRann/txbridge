/* 桥梁病害像素分割页 - 任务中心模式 */
const API_BASE = window.API_BASE;

let projectsData = [];
let allResultRows = [];      // 所有的重点病害记录
let pendingTaskCount = 0;    // 待处理的数量
let isProcessing = false;    // 是否正在后台处理
let pollTimer = null;        // 轮询定时器
let lastAutoPreviewRowIdx = -1;

const projectSelect = document.getElementById('projectSelect');
const cycleSelect = document.getElementById('cycleSelect');
const startBtn = document.getElementById('startDetectBtn');
const originalPlaceholder = document.getElementById('originalPlaceholder');
const resultPlaceholder = document.getElementById('resultPlaceholder');
const resultTableBody = document.getElementById('resultTableBody');
const pendingCountEl = document.getElementById('pendingCount');
const taskStatusTextEl = document.getElementById('taskStatusText');
const batchProgressWrap = document.getElementById('batchProgressWrap');
const batchProgressText = document.getElementById('batchProgressText');
const batchProgressName = document.getElementById('batchProgressName');

// 工具函数
function toAbsUrl(maybeUrl) {
    const u = String(maybeUrl ?? '').trim();
    if (!u) return '';
    if (/^https?:\/\//i.test(u) || u.startsWith('data:image')) return u;
    const backendDomain = API_BASE.replace(/\/api\/?$/, '');
    return u.startsWith('/') ? (backendDomain + u) : (backendDomain + '/' + u);
}

function escapeHtml(str) {
    return String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function formatCycleLabel(cycle) {
    const s = cycle?.start_date;
    const e = cycle?.end_date;
    if (!s) return '-';
    if (!e || e === s) return String(s);
    return `${String(s)} ~ ${String(e)}`;
}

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

function formatGeometryText(row) {
    const text = String(row?.geometry_text || '').trim();
    if (text) return text;

    let gp = row?.geometry_params;
    if (typeof gp === 'string') {
        const s = gp.trim();
        if (!s) return '-';
        try { gp = JSON.parse(s); } catch (_) { return '-'; }
    }
    if (!gp || typeof gp !== 'object') return '-';

    if (Number.isFinite(Number(gp.length_m)) || Number.isFinite(Number(gp.width_mm))) {
        const len = Number(gp.length_m);
        const wid = Number(gp.width_mm);
        const lenText = Number.isFinite(len) ? `长:${len.toFixed(2)}m` : '';
        const widText = Number.isFinite(wid) ? `宽:${wid.toFixed(1)}mm` : '';
        return [lenText, widText].filter(Boolean).join('; ') || '-';
    }
    if (Number.isFinite(Number(gp.area_m2))) {
        return `面积:${Number(gp.area_m2).toFixed(4)}m²`;
    }
    return '-';
}

/** 与表格「待分割」一致：高危、尚未二次分割、且非 op=1 直出结果 */
function isAwaitingSegmentation(r) {
    if (Number(r.has_high_conf) !== 1) return false;
    if (r.op === 1 || r.op === '1') return false;
    return Number(r.is_secondary_processed) !== 1;
}

function getFinalResultPath(record) {
    if (Number(record.is_secondary_processed) === 1 && record.segment_paths) {
        const segPaths = parseSegmentPaths(record.segment_paths);
        if (segPaths.length > 0) return segPaths[0];
    }
    if (record.op === 1 || record.op === '1') return record.result_path;
    return null;
}

/**
 * @param scrollMode {string} always — 每次滚动；if-changed — 仅行变化时滚动（轮询用）
 */
function showRecordPreview(record, rowIdx, scrollMode = 'always') {
    if (!record) return;

    if (Number.isFinite(rowIdx) && rowIdx >= 0) {
        resultTableBody.querySelectorAll('.result-row').forEach(r => r.classList.remove('active'));
        const tr = resultTableBody.querySelector(`tr.result-row[data-idx="${rowIdx}"]`);
        if (tr) {
            tr.classList.add('active');
            if (scrollMode === 'if-changed') {
                if (rowIdx !== lastAutoPreviewRowIdx) {
                    lastAutoPreviewRowIdx = rowIdx;
                    tr.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
                }
            } else {
                lastAutoPreviewRowIdx = rowIdx;
                tr.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
            }
        }
    }

    if (record.raw_path) {
        originalPlaceholder.innerHTML =
            `<img src="${toAbsUrl(record.raw_path)}" alt="" style="max-width:100%;max-height:100%;object-fit:contain;">`;
    } else {
        originalPlaceholder.innerHTML = '<span style="opacity:0.6;">无原图路径</span>';
    }

    const finalPath = getFinalResultPath(record);
    if (finalPath) {
        resultPlaceholder.innerHTML =
            `<img src="${toAbsUrl(finalPath)}" alt="" style="max-width:100%;max-height:100%;object-fit:contain;">`;
    } else {
        const busyHint = isProcessing
            ? '<div style="margin-top:0.5rem;font-size:0.85rem;color:rgba(251,191,36,0.9);">后台分割中，完成后将自动显示</div>'
            : '<div style="margin-top:0.5rem;font-size:0.8rem;opacity:0.75;">可使用一键批量分割</div>';
        resultPlaceholder.innerHTML = `
            <div style="text-align:center;opacity:0.88;">
                <div style="font-size:1.65rem;margin-bottom:0.35rem;">⏳</div>
                <div>尚未生成分割图</div>
                ${busyHint}
            </div>`;
    }

    if (isProcessing && batchProgressName && record.filename) {
        batchProgressName.textContent = record.filename;
        batchProgressName.title = record.filename;
    }
}

// 渲染表格 (只展示高危或者已经被分割过的重点数据)
function renderResultTable(rows) {
    if (!rows || rows.length === 0) {
        resultTableBody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:rgba(255,255,255,0.3);">当前周期暂无高危病害记录</td></tr>';
        return;
    }
    
    resultTableBody.innerHTML = rows.map((r, i) => {
        const diseaseName = String(r.disease_name || r.disease_type || '未知');
        const confNum = Number(r.confidence ?? r.max_confidence);
        const diseaseText = Number.isFinite(confNum) && confNum > 0
            ? `${diseaseName}（${confNum.toFixed(2)}）`
            : diseaseName;
        const geometryText = formatGeometryText(r);
        const riskLevel = String(r.risk_level || r.severity || '未知');
        
        // 【核心修正】op=1 才是直接生成的分割图
        const isDone = Number(r.is_secondary_processed) === 1 || Number(r.op) === 1;
        const statusHtml = isDone
            ? `<span style="color:#a6e3a1;">已分割</span>`
            : `<span style="color:#fab387;">待分割</span>`;

        return `
            <tr data-idx="${i}" class="result-row${isDone ? ' result-row--done' : ''}">
                <td class="col-pick"><span class="row-pick" aria-hidden="true"></span>${String(i + 1).padStart(2, '0')}</td>
                <td>${escapeHtml(r.filename || '-')}</td>
                <td style="color:#f38ba8;">${escapeHtml(diseaseText)}</td>
                <td>${escapeHtml(geometryText)}</td>
                <td>${escapeHtml(riskLevel)}</td>
                <td>${statusHtml}</td>
            </tr>
        `;
    }).join('');
}

// 核心逻辑：加载并分析当前周期的数据
async function loadCycleResults(cycleId) {
    try {
        const r = await fetch(`${API_BASE}/detection-results?cycle_id=${cycleId}`);
        const rows = await r.json();
        
        // 【核心修正】过滤：只保留“高危的” 或 “已二次分割的” 或 “原本就是直接传op=1分割的”
        allResultRows = (Array.isArray(rows) ? rows : []).filter(row => 
            Number(row.has_high_conf) === 1 || Number(row.is_secondary_processed) === 1 || Number(row.op) === 1
        );
        
        // 【核心修正】计算待处理：只要是高危且没被分割过的，就是待办
        pendingTaskCount = allResultRows.filter(row => 
            Number(row.has_high_conf) === 1 && Number(row.is_secondary_processed) === 0 && Number(row.op) !== 1
        ).length;

        // 更新左侧看板 UI
        pendingCountEl.innerText = pendingTaskCount;
        if (pendingTaskCount > 0) {
            taskStatusTextEl.innerText = "建议立即进行精细化分割";
            taskStatusTextEl.style.color = "#f38ba8";
            startBtn.disabled = isProcessing; 
            startBtn.innerText = isProcessing ? "后台处理中..." : "一键批量分割";
        } else {
            taskStatusTextEl.innerText = "当前无可分割任务";
            taskStatusTextEl.style.color = "rgba(255,255,255,0.6)";
            startBtn.disabled = true;
            startBtn.innerText = "暂无任务";
            
            // 如果轮询正在进行，且任务归零，说明后台跑完了，停止轮询
            if (isProcessing) {
                isProcessing = false;
                if (pollTimer) clearInterval(pollTimer);
                batchProgressWrap.style.display = 'none';
                lastAutoPreviewRowIdx = -1;
                if (batchProgressText) batchProgressText.textContent = '后台处理中...';
                if (batchProgressName) {
                    batchProgressName.textContent = '自动刷新';
                    batchProgressName.removeAttribute('title');
                }
                showToast('所有高危病害均已精细分割完成！', { type: 'success' });
            }
        }

        renderResultTable(allResultRows);

        if (isProcessing && batchProgressText) {
            batchProgressText.textContent = pendingTaskCount > 0
                ? `处理中 · 剩余 ${pendingTaskCount} 张`
                : '处理中…';
        }

        // 批量分割进行中：自动展示当前队列首张待分割原图，无需手动点选
        if (isProcessing) {
            const pIdx = allResultRows.findIndex(isAwaitingSegmentation);
            if (pIdx >= 0) {
                showRecordPreview(allResultRows[pIdx], pIdx, 'if-changed');
            }
        }
        
    } catch (e) { 
        console.error('加载列表失败', e); 
    }
}

// 触发后台批量任务
startBtn.addEventListener('click', async () => {
    if (pendingTaskCount === 0) return;
    
    try {
        startBtn.disabled = true;
        isProcessing = true;
        lastAutoPreviewRowIdx = -1;
        startBtn.innerText = '任务下发中...';
        
        const r = await fetch(`${API_BASE}/trigger_secondary_segmentation`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' }
        });
        
        if (!r.ok) throw new Error('触发失败');
        
        showToast('已下发至后台算力节点，请观察表格状态更新', { type: 'success' });
        
        // UI 变身为“处理中”状态，并开启每 3 秒一次的静默刷新
        batchProgressWrap.style.display = 'block';
        if (pollTimer) clearInterval(pollTimer);
        pollTimer = setInterval(() => {
            if (cycleSelect.value) loadCycleResults(cycleSelect.value);
        }, 3000);

        if (cycleSelect.value) void loadCycleResults(cycleSelect.value);
        
    } catch (err) {
        showToast(err.message, { type: 'error' });
        isProcessing = false;
        startBtn.disabled = false;
        startBtn.innerText = '一键批量分割';
    }
});

// 点击表格行展示原图和分割图
resultTableBody.addEventListener('click', (e) => {
    const row = e.target.closest('.result-row');
    if (!row) return;

    const idx = row.getAttribute('data-idx');
    const record = allResultRows[idx];

    if (record) {
        const idx = parseInt(row.getAttribute('data-idx'), 10);
        showRecordPreview(record, Number.isFinite(idx) ? idx : -1, 'always');
    }
});

// 初始化数据
async function init() {
    try {
        const r = await fetch(`${API_BASE}/projects-and-cycles`);
        projectsData = await r.json();
        projectSelect.innerHTML = '<option value="">请选择项目</option>' +
            projectsData.map(p => `<option value="${p.id}">${p.name}</option>`).join('');
    } catch (e) { showToast('后端连接失败', { type: 'error' }); }
}

projectSelect.addEventListener('change', () => {
    const p = projectsData.find(x => x.id == projectSelect.value);
    cycleSelect.innerHTML = '<option value="">请选择周期</option>' +
        (p?.cycles || []).map(c => `<option value="${c.id}">${formatCycleLabel(c)}</option>`).join('');
    cycleSelect.disabled = !p;
    
    // 清空状态
    pendingCountEl.innerText = '-';
    taskStatusTextEl.innerText = "请选择周期";
    startBtn.disabled = true;
    startBtn.innerText = "一键批量分割";
    if (pollTimer) clearInterval(pollTimer);
    batchProgressWrap.style.display = 'none';
    isProcessing = false;
    lastAutoPreviewRowIdx = -1;
    renderResultTable([]);
});

cycleSelect.addEventListener('change', () => {
    lastAutoPreviewRowIdx = -1;
    if (cycleSelect.value) loadCycleResults(cycleSelect.value);
});

init();