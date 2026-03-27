/* 桥梁病害像素分割页 - 任务中心模式 */
const API_BASE = window.API_BASE;

let projectsData = [];
let allResultRows = [];      // 所有的重点病害记录
let pendingTaskCount = 0;    // 待处理的数量
let isProcessing = false;    // 是否正在后台处理
let pollTimer = null;        // 轮询定时器

const projectSelect = document.getElementById('projectSelect');
const cycleSelect = document.getElementById('cycleSelect');
const startBtn = document.getElementById('startDetectBtn');
const originalPlaceholder = document.getElementById('originalPlaceholder');
const resultPlaceholder = document.getElementById('resultPlaceholder');
const resultTableBody = document.getElementById('resultTableBody');
const pendingCountEl = document.getElementById('pendingCount');
const taskStatusTextEl = document.getElementById('taskStatusText');
const batchProgressWrap = document.getElementById('batchProgressWrap');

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

// 渲染表格 (只展示高危或者已经被分割过的重点数据)
function renderResultTable(rows) {
    if (!rows || rows.length === 0) {
        resultTableBody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:rgba(255,255,255,0.3);">当前周期暂无高危病害记录</td></tr>';
        return;
    }
    
    resultTableBody.innerHTML = rows.map((r, i) => {
        let counts = r.defect_counts;
        if (typeof counts === 'string') {
            try { counts = JSON.parse(counts.replace(/'/g, '"')); } catch(_) { counts = {}; }
        }
        const defectStr = Object.entries(counts || {}).map(([name, num]) => `${name}:${num}`).join(', ') || '无';
        
        // 【核心修正】op=1 才是直接生成的分割图
        const isDone = r.is_secondary_processed === 1 || r.op === 1;
        const statusHtml = isDone 
            ? `<span style="color: #a6e3a1; font-weight:bold;">✅ 已分割</span>` 
            : `<span style="color: #fab387; font-weight:bold;">⏳ 待分割</span>`;

        return `
            <tr data-idx="${i}" class="result-row" style="cursor: pointer; ${isDone ? 'opacity: 0.8;' : ''}">
                <td>${String(i + 1).padStart(2, '0')}</td>
                <td>${r.filename}</td>
                <td style="color:#f38ba8;">${defectStr}</td>
                <td>${(r.max_confidence || 0).toFixed(2)}</td>
                <td>${statusHtml}</td>
                <td>${escapeHtml(r.remarks || '-')}</td>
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
            row.has_high_conf === 1 || row.is_secondary_processed === 1 || row.op === 1
        );
        
        // 【核心修正】计算待处理：只要是高危且没被分割过的，就是待办
        pendingTaskCount = allResultRows.filter(row => 
            row.has_high_conf === 1 && row.is_secondary_processed === 0
        ).length;

        // 更新左侧看板 UI
        pendingCountEl.innerText = pendingTaskCount;
        if (pendingTaskCount > 0) {
            taskStatusTextEl.innerText = "建议立即下发精细分割任务";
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
                showToast('所有高危病害均已精细分割完成！', { type: 'success' });
            }
        }

        renderResultTable(allResultRows);
        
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
        document.querySelectorAll('.result-row').forEach(r => r.style.background = '');
        row.style.background = 'rgba(255, 255, 255, 0.05)';

        // 左侧原图
        if (record.raw_path) {
            originalPlaceholder.innerHTML = `<img src="${toAbsUrl(record.raw_path)}" style="max-width:100%;max-height:100%;object-fit:contain;">`;
        }

        // 右侧分割图
        let finalResultPath = null;
        if (record.is_secondary_processed === 1 && record.segment_paths) {
            const segPaths = parseSegmentPaths(record.segment_paths);
            if (segPaths.length > 0) finalResultPath = segPaths[0];
        } else if (record.op === 1) { // 【核心修正】如果原本就是传的op=1直接分割
            finalResultPath = record.result_path; 
        }

        if (finalResultPath) {
            resultPlaceholder.innerHTML = `<img src="${toAbsUrl(finalResultPath)}" style="max-width:100%;max-height:100%;object-fit:contain;">`;
        } else {
            resultPlaceholder.innerHTML = `
                <div style="text-align:center; opacity:0.6;">
                    <div style="font-size: 2rem; margin-bottom: 0.5rem;">⏳</div>
                    <div>尚未分割<br><small>请点击左侧按钮进行批量处理</small></div>
                </div>`;
        }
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
        (p?.cycles || []).map(c => `<option value="${c.id}">${c.start_date}</option>`).join('');
    cycleSelect.disabled = !p;
    
    // 清空状态
    pendingCountEl.innerText = '-';
    taskStatusTextEl.innerText = "请选择周期";
    startBtn.disabled = true;
    startBtn.innerText = "一键批量分割";
    if (pollTimer) clearInterval(pollTimer);
    batchProgressWrap.style.display = 'none';
    isProcessing = false;
    renderResultTable([]);
});

cycleSelect.addEventListener('change', () => { 
    if (cycleSelect.value) loadCycleResults(cycleSelect.value); 
});

init();