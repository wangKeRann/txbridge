/* 桥梁病害检测页 - 对接 FastAPI 后端 */
/** API 基础地址，由 config.js 统一配置 */
const API_BASE = window.API_BASE || 'http://127.0.0.1:8080';
let projectsData = [];
let selectedFile = null;
let batchFiles = [];
let batchRunning = false;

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
const batchProgressName = document.getElementById('batchProgressName');
const batchProgressBar = document.getElementById('batchProgressBar');

// 防止侧栏内任何表单提交导致整页刷新（如按 Enter）
const detectSidebarForm = document.getElementById('detectSidebarForm');
if (detectSidebarForm) {
    detectSidebarForm.addEventListener('submit', function (e) {
        e.preventDefault();
        e.stopPropagation();
        return false;
    });
}

function isJpegLike(file) {
    const name = (file?.name || '').toLowerCase();
    return name.endsWith('.jpg') || name.endsWith('.jpeg') || file?.type === 'image/jpeg';
}

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function getOpFromUI() {
    const outModeRadio = document.querySelector('input[name="outMode"]:checked');
    let op = 2; // 默认矩形框 Box
    if (outModeRadio && outModeRadio.value === 'mask') op = 1; // Mask
    return op;
}

function setBatchProgress(current, total, filename) {
    if (!batchProgressWrap) return;
    batchProgressWrap.style.display = total > 0 ? 'block' : 'none';
    if (batchProgressText) batchProgressText.textContent = `${current}/${total}`;
    if (batchProgressName) batchProgressName.textContent = filename || '';
    if (batchProgressBar) {
        const pct = total > 0 ? Math.min(100, Math.max(0, (current / total) * 100)) : 0;
        batchProgressBar.style.width = `${pct}%`;
    }
}

function setControlsDisabled(disabled) {
    if (btnPickInput) btnPickInput.disabled = disabled;
    if (startBtn) startBtn.disabled = disabled;
    if (projectSelect) projectSelect.disabled = disabled;
    if (cycleSelect) cycleSelect.disabled = disabled;
}

async function previewLocalImage(file) {
    if (!file || !file.type?.startsWith('image/')) return;
    try {
        const reader = new FileReader();
        const dataUrl = await new Promise((resolve, reject) => {
            reader.onerror = () => reject(new Error('读取图片失败'));
            reader.onload = (ev) => resolve(ev.target.result);
            reader.readAsDataURL(file);
        });
        originalPlaceholder.innerHTML = `<img src="${dataUrl}" style="max-width:100%;max-height:100%;object-fit:contain;">`;
    } catch (_) {
        // 预览失败不影响检测
    }
}

async function detectOneFile(file, projectId, cycleId) {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('project_id', projectId);
    fd.append('cycle_id', cycleId);
    fd.append('confidence', 0.5);
    fd.append('iou', 0.45);
    fd.append('op', getOpFromUI());

    const r = await fetch(API_BASE + '/api/detect', { method: 'POST', body: fd });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
        const msg = Array.isArray(data.detail)
            ? (data.detail[0]?.msg || '检测失败')
            : (data.detail || '检测失败');
        throw new Error(msg);
    }

    const rawImgUrl = data.raw_url ? (API_BASE + data.raw_url) : '';
    const resultImgUrl = data.result_url ? (API_BASE + data.result_url) : '';
    if (rawImgUrl) {
        originalPlaceholder.innerHTML = `<img src="${rawImgUrl}" alt="原图" style="max-width:100%;max-height:100%;object-fit:contain;">`;
    }
    if (resultImgUrl) {
        resultPlaceholder.innerHTML = `<img src="${resultImgUrl}" alt="检测结果" style="max-width:100%;max-height:100%;object-fit:contain;">`;
    }
}

// 初始化：加载项目与周期
async function init() {
    const params = new URLSearchParams(location.search);
    const urlProjectId = params.get('project_id');
    const urlCycleId = params.get('cycle_id');

    try {
        const r = await fetch(API_BASE + '/api/projects-and-cycles');
        projectsData = await r.json();
        if (!projectsData || projectsData.length === 0) {
            const go = await showConfirm('检测到您还未创建任何巡检项目，<br>是否前往【项目管理】创建？', {
                confirmText: '前往创建',
                cancelText: '暂不'
            });
            if (go) {
                window.location.href = '../static/project.html';
            } else {
                projectSelect.innerHTML = '<option value="">暂无项目，请先创建</option>';
                projectSelect.disabled = true;
            }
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
                setTimeout(() => { cycleSelect.value = urlCycleId; loadCycleResults(parseInt(urlCycleId)); }, 100);
            }
        }
    } catch (e) {
        console.error(e);
        projectSelect.innerHTML = '<option value="">无法连接后端</option>';
        showToast('无法连接后端 API，请确保已启动：cd backend && python -m uvicorn main:app --reload --port 8080', { type: 'error', persistent: true });
    }
}

function fillCycles(projectId) {
    const project = projectsData.find(p => p.id === projectId);
    cycleSelect.innerHTML = '<option value="">请选择周期</option>';
    if (project && project.cycles) {
        project.cycles.forEach(c => {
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
    }
}

projectSelect.addEventListener('change', () => {
    const id = projectSelect.value ? parseInt(projectSelect.value) : null;
    fillCycles(id || 0);
    resultTableBody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:rgba(255,255,255,0.3);">请选择周期并上传图片</td></tr>';
    resultPlaceholder.innerHTML = '等待检测...';
    originalPlaceholder.innerHTML = '<span style="font-size: 3rem; opacity: 0.5;">🖼️</span>';
});

cycleSelect.addEventListener('change', () => {
    const cycleId = cycleSelect.value ? parseInt(cycleSelect.value) : null;
    if (cycleId) loadCycleResults(cycleId);
});

async function loadCycleResults(cycleId) {
    try {
        const r = await fetch(API_BASE + '/api/detection-results?cycle_id=' + cycleId);
        const rows = await r.json();
        renderResultTable(rows);
    } catch (e) {
        console.error(e);
    }
}

function renderResultTable(rows) {
    if (!rows || rows.length === 0) {
        resultTableBody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:rgba(255,255,255,0.3);">暂无检测数据</td></tr>';
        return;
    }
    resultTableBody.innerHTML = rows.map((r, i) => `
        <tr>
            <td>${String(i + 1).padStart(2, '0')}</td>
            <td>${r.filename}</td>
            <td><span style="color:#f38ba8;">${r.defect_type || '-'}</span></td>
            <td>${r.geom_params || '-'}</td>
            <td>${r.severity || '-'}</td>
            <td>${r.confidence || '-'}</td>
        </tr>
    `).join('');
}

function getFileTypeFromUI() {
    const r = document.querySelector('input[name="fileType"]:checked');
    return r?.value === 'folder' ? 'folder' : 'single';
}

function clearSelectionState() {
    selectedFile = null;
    batchFiles = [];
    setBatchProgress(0, 0, '');
    if (fileInput) fileInput.value = '';
    if (folderInput) folderInput.value = '';
}

function updatePickButtonText() {
    if (!btnPickInput) return;
    btnPickInput.textContent = getFileTypeFromUI() === 'folder' ? '选择文件夹' : '选择图片';
}

// 文件选择（仅负责“选择”，真正检测入口只有「开始智能检测」）
updatePickButtonText();
document.querySelectorAll('input[name="fileType"]').forEach(el => {
    el.addEventListener('change', () => {
        clearSelectionState();
        updatePickButtonText();
        resultPlaceholder.innerHTML = '等待检测...';
        originalPlaceholder.innerHTML = '<span style="font-size: 3rem; opacity: 0.5;">🖼️</span>';
    });
});

if (btnPickInput) {
    btnPickInput.addEventListener('click', () => {
        const t = getFileTypeFromUI();
        if (t === 'folder') folderInput?.click();
        else fileInput?.click();
    });
}
fileInput.addEventListener('change', (e) => {
    const f = e.target.files[0];
    if (!f || !f.type.startsWith('image/')) return;
    selectedFile = f;
    batchFiles = [];
    setBatchProgress(0, 0, '');
    const reader = new FileReader();
    reader.onload = (ev) => {
        originalPlaceholder.innerHTML = `<img src="${ev.target.result}" style="max-width:100%;max-height:100%;object-fit:contain;">`;
    };
    reader.readAsDataURL(f);
    resultPlaceholder.innerHTML = '已选择图片，点击「开始智能检测」进行分析';
});

if (folderInput) {
    folderInput.addEventListener('change', (e) => {
        const files = Array.from(e.target.files || []);
        const jpegs = files.filter(f => f && f.type?.startsWith('image/') && isJpegLike(f));
        if (jpegs.length === 0) {
            batchFiles = [];
            selectedFile = null;
            setBatchProgress(0, 0, '');
            showToast('该文件夹内未找到 JPEG 图片（.jpg/.jpeg）', { type: 'warning' });
            return;
        }
        batchFiles = jpegs;
        selectedFile = null; // 明确进入批量模式
        setBatchProgress(0, batchFiles.length, '');
        resultPlaceholder.innerHTML = '已选择文件夹，点击「开始智能检测」将逐张处理';
        originalPlaceholder.innerHTML = '<span style="font-size: 3rem; opacity: 0.5;">🖼️</span>';
        showToast(`已加载 ${batchFiles.length} 张 JPEG`, { type: 'success' });
    });
}

// 开始检测（阻止默认行为，避免整页刷新）
startBtn.addEventListener('click', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    const projectId = projectSelect.value ? parseInt(projectSelect.value) : null;
    const cycleId = cycleSelect.value ? parseInt(cycleSelect.value) : null;
    if (!projectId || !cycleId) {
        showToast('请先选择项目和巡检周期！', { type: 'warning' });
        return;
    }
    const isBatch = Array.isArray(batchFiles) && batchFiles.length > 0;
    if (!selectedFile && !isBatch) {
        showToast('请先选择并上传图片，或选择文件夹！', { type: 'warning' });
        return;
    }
    if (batchRunning) return;

    startBtn.innerText = isBatch ? '批量检测中...' : '检测中...';
    startBtn.style.opacity = '0.7';
    scanLine.style.display = 'block';
    setControlsDisabled(true);
    batchRunning = true;

    try {
        if (!isBatch) {
            await previewLocalImage(selectedFile);
            await detectOneFile(selectedFile, projectId, cycleId);
            await loadCycleResults(cycleId);
            setBatchProgress(0, 0, '');
        } else {
            const total = batchFiles.length;
            for (let i = 0; i < total; i++) {
                const f = batchFiles[i];
                setBatchProgress(i + 1, total, f?.name || '');
                resultPlaceholder.innerHTML = '检测中...';
                await previewLocalImage(f);
                try {
                    await detectOneFile(f, projectId, cycleId);
                    await loadCycleResults(cycleId);
                } catch (err) {
                    showToast(`第 ${i + 1}/${total} 张失败：${err.message || '检测失败'}（将自动继续）`, { type: 'error' });
                }
                if (i < total - 1) await sleep(6000);
            }
            showToast('批量检测完成', { type: 'success' });
        }
    } catch (e) {
        showToast(e.message || '检测失败', { type: 'error' });
    } finally {
        startBtn.innerText = '开始智能检测';
        startBtn.style.opacity = '1';
        scanLine.style.display = 'none';
        setControlsDisabled(false);
        batchRunning = false;
    }
});

init();
