/* 桥梁病害检测页 - 100M 带宽 WebSocket 实时版 */
const API_BASE = window.API_BASE;
let projectsData = [];
let selectedFile = null;
let batchFiles = [];
let batchRunning = false;
let allResultRows = [];      
const pendingRemarkSave = new Map(); 

// 🌟 核心变更：此变量现在存储 WebSocket 实例
let streamWS = null;  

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
const modeSwitchNav = document.querySelector('.page-switch');
const modeLinkFast = modeSwitchNav ? modeSwitchNav.querySelector('a[href*="detect.html"]') : null;
const modeLinkPrecise = modeSwitchNav ? modeSwitchNav.querySelector('a[href*="detect_mask.html"]') : null;

// ==========================================
// 1. WebSocket 视频流处理 (核心升级)
// ==========================================
function closeCurrentStream() {
    if (streamWS) {
        streamWS.close(); // 关闭连接会触发 onclose 逻辑
        streamWS = null;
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
    // 🌟 Base64 不需要处理
    if (u.startsWith('data:image')) return u;
    
    // 处理物理 URL 并增加随机时间戳防止 100M 带宽下命中浏览器缓存
    const timestamp = new Date().getTime();
    let finalUrl = u;
    if (/^https?:\/\//i.test(u)) {
        finalUrl = u;
    } else {
        let backendDomain = API_BASE.replace(/\/api\/?$/, '');
        finalUrl = u.startsWith('/') ? (backendDomain + u) : (backendDomain + '/' + u);
    }
    return finalUrl.includes('?') ? `${finalUrl}&t=${timestamp}` : `${finalUrl}?t=${timestamp}`;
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

function getFileTypeFromUI() {
    return document.querySelector('input[name="fileType"]:checked')?.value || 'single';
}

function updateModeSwitchLinks() {
    if (!modeLinkFast && !modeLinkPrecise) return;
    const pid = String(projectSelect?.value || '').trim();
    const cid = String(cycleSelect?.value || '').trim();
    const qs = (pid && cid) ? `?project_id=${encodeURIComponent(pid)}&cycle_id=${encodeURIComponent(cid)}` : '';
    if (modeLinkFast) modeLinkFast.href = `./detect.html${qs}`;
    if (modeLinkPrecise) modeLinkPrecise.href = `./detect_mask.html${qs}`;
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
// 3. 表格渲染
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
// 4. 核心接口调用
// ==========================================
async function detectOneFile(file, projectId, cycleId) {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('project_id', projectId);
    fd.append('cycle_id', cycleId);
    fd.append('op', 2); 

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
        const list = Array.isArray(rows) ? rows : [];

        // 一张图片一行：按文件名分组，并把 defect_counts 聚合到同一行
        const grouped = new Map();

        function normalizeCounts(raw) {
            if (!raw) return {};
            if (typeof raw === 'object') return { ...raw };
            if (typeof raw === 'string') {
                try {
                    const parsed = JSON.parse(raw.replace(/'/g, '"'));
                    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                        return { ...parsed };
                    }
                } catch (_) { /* ignore */ }
            }
            return {};
        }

        list.forEach((item) => {
            const name = item?.filename || '';
            const key = name || String(item.id || '');
            if (!key) return;

            const counts = normalizeCounts(item.defect_counts);
            const maxConf = Number(item.max_confidence ?? item.confidence ?? 0);

            if (!grouped.has(key)) {
                const base = { ...item };
                base.filename = name || item.filename || '';
                base.defect_counts = { ...counts };
                base.max_confidence = Number.isFinite(maxConf) ? maxConf : 0;
                grouped.set(key, base);
            } else {
                const acc = grouped.get(key);
                const accCounts = acc.defect_counts || {};
                Object.entries(counts).forEach(([k, v]) => {
                    const num = Number(v);
                    if (!Number.isFinite(num)) return;
                    accCounts[k] = (accCounts[k] || 0) + num;
                });
                acc.defect_counts = accCounts;
                if (Number.isFinite(maxConf) && maxConf > acc.max_confidence) {
                    acc.max_confidence = maxConf;
                }
            }
        });

        allResultRows = Array.from(grouped.values());
        renderResultTable(allResultRows);
    } catch (e) { console.error('加载列表失败', e); }
}

// ==========================================
// 5. 事件监听 (WebSocket 架构升级)
// ==========================================
startBtn.addEventListener('click', async (e) => {
    const projectId = projectSelect.value;
    const cycleId = cycleSelect.value;
    const type = getFileTypeFromUI();

    if (!projectId || !cycleId) return showToast('请先选择项目和周期', { type: 'warning' });

    // 🌟 WebSocket 实时模式
    if (type === 'stream') {
        if (streamWS) return closeCurrentStream();
        
        startBtn.innerText = '🛑 停止视频流检测';
        scanLine.style.display = 'block';
        setControlsDisabled(true);
        startBtn.disabled = false;

        // 🌟 建立加密 WebSocket 连接 (WSS)
        // 逻辑：将 https://txbridge.cn/api 转换为 wss://txbridge.cn/api
        const wsProtocol = API_BASE.startsWith('https') ? 'wss' : 'ws';
        const wsUrl = API_BASE.replace(/^https?/, wsProtocol) + `/ws/stream/detect?project_id=${projectId}&cycle_id=${cycleId}`;
        
        console.log("📡 正在连接 WSS:", wsUrl);
        streamWS = new WebSocket(wsUrl);

        streamWS.onmessage = (event) => {
            const data = JSON.parse(event.data);
            if (data.status === 'success') {
                // 渲染实时原图
                if (data.raw_image) {
                    originalPlaceholder.innerHTML = `<img src="${data.raw_image}" style="width:100%;height:100%;object-fit:contain;">`;
                }
                // 渲染 AI 检测图
                if (data.result_image) {
                    // 如果置信度 > 0.9，增加红色高亮边框和阴影
                    const isHigh = data.has_high_conf; // 后端已根据 0.9 逻辑赋值
                    const borderStyle = isHigh ? 'border: 4px solid #f38ba8; box-shadow: 0 0 20px rgba(243,139,168,0.6);' : '';
                    resultPlaceholder.innerHTML = `<img src="${data.result_image}" style="width:100%;height:100%;object-fit:contain; ${borderStyle}">`;
                    
                    // 🌟 满足条件自动刷新下方表格
                    if (isHigh) {
                        loadCycleResults(cycleId);
                        showToast(`发现高危病害！置信度: ${data.max_confidence.toFixed(2)}`, { type: 'warning' });
                    }
                }
            }
        };

        streamWS.onclose = () => {
            console.log("WSS 连接已断开");
            closeCurrentStream();
        };

        streamWS.onerror = (err) => {
            console.error("WSS 错误:", err);
            showToast('实时流连接失败，请检查 WSS 配置', { type: 'error' });
            closeCurrentStream();
        };

        return;
    }

    // 单图/文件夹逻辑保持不变...
    const isBatch = (type === 'folder' && batchFiles.length > 0);
    if (!selectedFile && !isBatch) return showToast('请选择上传内容', { type: 'warning' });

    batchRunning = true;
    startBtn.innerText = isBatch ? '批量处理中...' : '检测中...';
    setControlsDisabled(true);

    try {
        if (!isBatch) {
            await detectOneFile(selectedFile, projectId, cycleId);
            await loadCycleResults(cycleId); 
            showToast('检测完成', { type: 'success' });
        } else {
            let successCount = 0;
            for (let i = 0; i < batchFiles.length; i++) {
                batchProgressWrap.style.display = 'block';
                batchProgressText.textContent = `${i + 1}/${batchFiles.length}`;
                batchProgressBar.style.width = `${((i + 1) / batchFiles.length) * 100}%`;
                
                try {
                    await detectOneFile(batchFiles[i], projectId, cycleId);
                    successCount++;
                    await loadCycleResults(cycleId); 
                } catch (err) {
                    console.error(`失败:`, err);
                }
                await sleep(500); // 100M 带宽下缩短等待时间
            }
            showToast(`批量结束，成功 ${successCount}/${batchFiles.length}`, { type: 'success' });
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

// 备注自动保存逻辑不变...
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

// 初始化项目逻辑不变...
async function init() {
    try {
        const r = await fetch(`${API_BASE}/projects-and-cycles`);
        projectsData = await r.json();
        projectSelect.innerHTML = '<option value="">请选择项目</option>' + 
            projectsData.map(p => `<option value="${p.id}">${p.name}</option>`).join('');

        // 支持从 URL 自动回填 project/cycle，避免切换页面重复选择
        const params = new URLSearchParams(location.search);
        const pid = params.get('project_id');
        const cid = params.get('cycle_id');
        if (pid) {
            projectSelect.value = pid;
            const p = projectsData.find(x => String(x.id) === String(pid));
            cycleSelect.innerHTML = '<option value="">请选择周期</option>' +
                (p?.cycles || []).map(c => `<option value="${c.id}">${formatCycleLabel(c)}</option>`).join('');
            cycleSelect.disabled = !p;
            if (cid) {
                cycleSelect.value = cid;
                if (cycleSelect.value) loadCycleResults(cycleSelect.value);
            }
        }
        updateModeSwitchLinks();
    } catch (e) { showToast('后端连接失败', { type: 'error' }); }
}

projectSelect.addEventListener('change', () => {
    const p = projectsData.find(x => x.id == projectSelect.value);
    cycleSelect.innerHTML = '<option value="">请选择周期</option>' + 
        (p?.cycles || []).map(c => `<option value="${c.id}">${formatCycleLabel(c)}</option>`).join('');
    cycleSelect.disabled = !p;
    updateModeSwitchLinks();
});

cycleSelect.addEventListener('change', () => { 
    updateModeSwitchLinks();
    if(cycleSelect.value) loadCycleResults(cycleSelect.value); 
});

document.querySelectorAll('input[name="fileType"]').forEach(el => el.addEventListener('change', updatePickButtonText));
btnPickInput.addEventListener('click', () => getFileTypeFromUI() === 'folder' ? folderInput.click() : fileInput.click());

fileInput.addEventListener('change', (e) => { 
    selectedFile = e.target.files[0]; 
    if (selectedFile) {
        const objectUrl = URL.createObjectURL(selectedFile);
        originalPlaceholder.innerHTML = `<img src="${objectUrl}" style="max-width:100%;max-height:100%;object-fit:contain;">`;
        resultPlaceholder.innerHTML = '<span style="opacity: 0.5;">等待检测...</span>';
    }
});

folderInput.addEventListener('change', (e) => { 
    batchFiles = Array.from(e.target.files).filter(isJpegLike); 
    showToast(`已加载 ${batchFiles.length} 张图片`); 
});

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