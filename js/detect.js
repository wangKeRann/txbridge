/* 桥梁病害检测页 - 完整全功能集成版 (纯矩形检测) */
const API_BASE = window.API_BASE;
let projectsData = [];
let selectedFile = null;
let batchFiles = [];
let batchRunning = false;
let allResultRows = [];      
const pendingRemarkSave = new Map(); 

let streamPollTimer = null;  

// --- UI 元素获取 ---
const projectSelect = document.getElementById('projectSelect');
const cycleSelect = document.getElementById('cycleSelect');
const fileInput = document.getElementById('fileInput');
const folderInput = document.getElementById('folderInput');
const btnPickInput = document.getElementById('btnPickInput');
const startBtn = document.getElementById('startDetectBtn');
const scanLine = document.getElementById('scanLine');
const originalPlaceholder = document.getElementById('originalPlaceholder');
const resultPlaceholder = document.getElementById('resultPlaceholder');
const resultTableBody = document.getElementById('resultTableBody');
const batchProgressWrap = document.getElementById('batchProgressWrap');
const batchProgressText = document.getElementById('batchProgressText');
const batchProgressBar = document.getElementById('batchProgressBar');
const streamUrlInput = document.getElementById('streamUrlInput');

// ==========================================
// 1. HTTP 轮询视频流处理
// ==========================================
function closeCurrentStream() {
    if (streamPollTimer) {
        clearInterval(streamPollTimer);
        streamPollTimer = null;
    }
    startBtn.innerText = '开始矩形检测';
    startBtn.style.opacity = '1';
    scanLine.style.display = 'none';
    setControlsDisabled(false);
}

// ==========================================
// 2. 辅助函数与工具
// ==========================================
function isJpegLike(file) {
    const name = (file?.name || '').toLowerCase();
    return name.endsWith('.jpg') || name.endsWith('.jpeg') || file?.type === 'image/jpeg';
}

function sleep(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }

function toAbsUrl(maybeUrl) {
    const u = String(maybeUrl ?? '').trim();
    if (!u) return '';
    if (/^https?:\/\//i.test(u) || u.startsWith('data:image')) {
        return u;
    }
    let backendDomain = API_BASE.replace(/\/api\/?$/, '');
    return u.startsWith('/') ? (backendDomain + u) : (backendDomain + '/' + u);
}

function escapeHtml(str) {
    return String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function getFileTypeFromUI() {
    return document.querySelector('input[name="fileType"]:checked')?.value || 'single';
}

function setControlsDisabled(disabled) {
    [projectSelect, cycleSelect, btnPickInput, startBtn].forEach(el => el && (el.disabled = disabled));
}

function updatePickButtonText() {
    const t = getFileTypeFromUI();
    if (btnPickInput) btnPickInput.style.display = (t === 'stream') ? 'none' : 'inline-block';
    if (streamUrlInput) streamUrlInput.style.display = (t === 'stream') ? 'block' : 'none';
    if (btnPickInput) btnPickInput.textContent = (t === 'folder') ? '选择文件夹' : '选择图片';
}

// ==========================================
// 3. 表格渲染与数据处理 (移除了精细分析按钮)
// ==========================================
function renderResultTable(rows) {
    if (!rows || rows.length === 0) {
        resultTableBody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:rgba(255,255,255,0.3);">暂无检测数据</td></tr>';
        return;
    }
    resultTableBody.innerHTML = rows.map((r, i) => {
        let counts = r.defect_counts;
        if (typeof counts === 'string') {
            try { counts = JSON.parse(counts.replace(/'/g, '"')); } catch(_) { counts = {}; }
        }
        const defectStr = Object.entries(counts || {}).map(([name, num]) => `${name}:${num}`).join(', ') || '无';

        return `
            <tr data-idx="${i}" class="result-row" style="cursor: pointer;">
                <td>${String(i + 1).padStart(2, '0')}</td>
                <td>${r.filename}</td>
                <td style="color:#f38ba8;">${defectStr}</td>
                <td>${(r.max_confidence || 0).toFixed(2)}</td>
                <td>
                    <input class="remarks-input" data-result-id="${r.id}" type="text" 
                           placeholder="填写备注..." value="${escapeHtml(r.remarks)}" style="width:100%;" />
                </td>
            </tr>
        `;
    }).join('');
}

// ==========================================
// 4. 核心接口调用：单图检测与列表加载
// ==========================================
async function detectOneFile(file, projectId, cycleId) {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('project_id', projectId);
    fd.append('cycle_id', cycleId);
    fd.append('op', 2); // 强制传入 2 (矩形检测)

    const r = await fetch(`${API_BASE}/detect`, { method: 'POST', body: fd });
    const data = await r.json();
    if (!r.ok) throw new Error(data.detail || '检测失败');

    if (data.raw_path) originalPlaceholder.innerHTML = `<img src="${toAbsUrl(data.raw_path)}" style="max-width:100%;max-height:100%;object-fit:contain;">`;
    if (data.result_path) resultPlaceholder.innerHTML = `<img src="${toAbsUrl(data.result_path)}" style="max-width:100%;max-height:100%;object-fit:contain;">`;
}

async function loadCycleResults(cycleId) {
    try {
        const r = await fetch(`${API_BASE}/detection-results?cycle_id=${cycleId}`);
        const rows = await r.json();
        allResultRows = Array.isArray(rows) ? rows : [];
        renderResultTable(allResultRows);
    } catch (e) { console.error('加载列表失败', e); }
}

// ==========================================
// 5. 事件监听 (彻底修复批量检测逻辑)
// ==========================================
startBtn.addEventListener('click', async (e) => {
    const projectId = projectSelect.value;
    const cycleId = cycleSelect.value;
    const type = getFileTypeFromUI();

    if (!projectId || !cycleId) return showToast('请先选择项目和周期', { type: 'warning' });

    // 视频流逻辑
    if (type === 'stream') {
        if (streamPollTimer) return closeCurrentStream();
        
        startBtn.innerText = '🛑 停止视频流检测';
        scanLine.style.display = 'block';
        setControlsDisabled(true);
        startBtn.disabled = false;

        const fetchLatestFrame = async () => {
            try {
                const r = await fetch(`${API_BASE}/stream/latest?project_id=${projectId}&cycle_id=${cycleId}`);
                const data = await r.json();
                
                if (data.status === 'success') {
                    if (data.raw_image) {
                        originalPlaceholder.innerHTML = `<img src="${data.raw_image}" style="width:100%;height:100%;object-fit:contain;">`;
                    }
                    if (data.result_image) {
                        const style = data.has_high_conf ? 'border: 3px solid #f38ba8;' : '';
                        resultPlaceholder.innerHTML = `<img src="${data.result_image}" style="width:100%;height:100%;object-fit:contain;${style}">`;
                    }
                    if (data.has_high_conf) {
                        loadCycleResults(cycleId);
                    }
                } else if (data.status === 'waiting') {
                    originalPlaceholder.innerHTML = `<span style="opacity:0.5">${data.msg}</span>`;
                    resultPlaceholder.innerHTML = `<span style="opacity:0.5">${data.msg}</span>`;
                }
            } catch (err) { console.error("视频流轮询失败:", err); }
        };

        fetchLatestFrame();
        streamPollTimer = setInterval(fetchLatestFrame, 5000);
        return;
    }

    // 单图/文件夹逻辑
    const isBatch = (type === 'folder' && batchFiles.length > 0);
    if (!selectedFile && !isBatch) return showToast('请选择上传内容', { type: 'warning' });

    batchRunning = true;
    startBtn.innerText = isBatch ? '批量处理中...' : '检测中...';
    setControlsDisabled(true);

    try {
        if (!isBatch) {
            await detectOneFile(selectedFile, projectId, cycleId);
            await loadCycleResults(cycleId); // 单图处理完刷新
            showToast('检测完成', { type: 'success' });
        } else {
            let successCount = 0;
            // 批量检测：边测边刷新，单张失败不中断
            for (let i = 0; i < batchFiles.length; i++) {
                batchProgressWrap.style.display = 'block';
                batchProgressText.textContent = `${i + 1}/${batchFiles.length}`;
                batchProgressBar.style.width = `${((i + 1) / batchFiles.length) * 100}%`;
                
                try {
                    await detectOneFile(batchFiles[i], projectId, cycleId);
                    successCount++;
                    await loadCycleResults(cycleId); // 成功一张，刷新一次表格
                } catch (err) {
                    console.error(`文件 ${batchFiles[i].name} 检测失败:`, err);
                    showToast(`${batchFiles[i].name} 检测失败`, { type: 'error' });
                }
                await sleep(1000); // 间隔一秒，减轻服务器瞬间并发压力
            }
            showToast(`批量处理结束，成功 ${successCount}/${batchFiles.length} 张`, { type: 'success' });
        }
    } catch (e) { 
        showToast(e.message, { type: 'error' }); 
    } finally { 
        batchRunning = false; 
        startBtn.innerText = '开始矩形检测'; 
        setControlsDisabled(false); 
        setTimeout(() => { batchProgressWrap.style.display = 'none'; }, 2000);
    }
});

// 备注自动保存
resultTableBody.addEventListener('blur', (e) => {
    if (!e.target.classList.contains('remarks-input')) return;
    const id = e.target.dataset.resultId;
    const val = e.target.value;
    
    if (pendingRemarkSave.has(id)) clearTimeout(pendingRemarkSave.get(id));
    pendingRemarkSave.set(id, setTimeout(async () => {
        await fetch(`${API_BASE}/detection-results/${id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ remarks: val })
        });
        showToast('备注已同步', { type: 'success' });
    }, 800));
}, true);

// 初始化与交互事件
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
});

cycleSelect.addEventListener('change', () => { if(cycleSelect.value) loadCycleResults(cycleSelect.value); });

document.querySelectorAll('input[name="fileType"]').forEach(el => el.addEventListener('change', updatePickButtonText));
btnPickInput.addEventListener('click', () => getFileTypeFromUI() === 'folder' ? folderInput.click() : fileInput.click());

fileInput.addEventListener('change', (e) => { 
    selectedFile = e.target.files[0]; 
    if (selectedFile) {
        const objectUrl = URL.createObjectURL(selectedFile);
        originalPlaceholder.innerHTML = `<img src="${objectUrl}" style="max-width:100%;max-height:100%;object-fit:contain;">`;
        resultPlaceholder.innerHTML = '<span style="opacity: 0.5;">等待点击开始检测...</span>';
    }
});

folderInput.addEventListener('change', (e) => { batchFiles = Array.from(e.target.files).filter(isJpegLike); showToast(`已加载 ${batchFiles.length} 张图片`); });

resultTableBody.addEventListener('click', (e) => {
    if (e.target.tagName.toLowerCase() === 'input') return;

    const row = e.target.closest('.result-row');
    if (!row) return;

    const idx = row.getAttribute('data-idx');
    const record = allResultRows[idx];

    if (record) {
        document.querySelectorAll('.result-row').forEach(r => r.style.background = '');
        row.style.background = 'rgba(255, 255, 255, 0.05)';

        if (record.raw_path) {
            originalPlaceholder.innerHTML = `<img src="${toAbsUrl(record.raw_path)}" style="max-width:100%;max-height:100%;object-fit:contain;">`;
        }

        let finalResultPath = record.result_path;
        if (record.is_secondary_processed && record.segment_paths) {
            try {
                const segPaths = JSON.parse(record.segment_paths);
                if (segPaths && segPaths.length > 0) finalResultPath = segPaths[0]; 
            } catch (err) {}
        }

        if (finalResultPath) {
            resultPlaceholder.innerHTML = `<img src="${toAbsUrl(finalResultPath)}" style="max-width:100%;max-height:100%;object-fit:contain;">`;
        } else {
            resultPlaceholder.innerHTML = '<span style="opacity: 0.5;">暂无结果图</span>';
        }
    }
});

init();