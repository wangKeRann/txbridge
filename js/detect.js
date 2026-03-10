/* 桥梁病害检测页 - 对接 FastAPI 后端 */
/** API 基础地址，由 config.js 统一配置 */
const API_BASE = window.API_BASE || 'http://127.0.0.1:8080';
let projectsData = [];
let selectedFile = null;

const projectSelect = document.getElementById('projectSelect');
const cycleSelect = document.getElementById('cycleSelect');
const fileInput = document.getElementById('fileInput');
const btnSelectFile = document.getElementById('btnSelectFile');
const startBtn = document.getElementById('startDetectBtn');
const scanLine = document.getElementById('scanLine');
const originalPlaceholder = document.getElementById('originalPlaceholder');
const resultPlaceholder = document.getElementById('resultPlaceholder');
const resultTableBody = document.getElementById('resultTableBody');

// 防止侧栏内任何表单提交导致整页刷新（如按 Enter）
const detectSidebarForm = document.getElementById('detectSidebarForm');
if (detectSidebarForm) {
    detectSidebarForm.addEventListener('submit', function (e) {
        e.preventDefault();
        e.stopPropagation();
        return false;
    });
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

// 文件选择
btnSelectFile.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', (e) => {
    const f = e.target.files[0];
    if (!f || !f.type.startsWith('image/')) return;
    selectedFile = f;
    const reader = new FileReader();
    reader.onload = (ev) => {
        originalPlaceholder.innerHTML = `<img src="${ev.target.result}" style="max-width:100%;max-height:100%;object-fit:contain;">`;
    };
    reader.readAsDataURL(f);
    resultPlaceholder.innerHTML = '点击「开始智能检测」进行分析';
});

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
    if (!selectedFile) {
        showToast('请先选择并上传图片！', { type: 'warning' });
        return;
    }

    startBtn.innerText = '检测中...';
    startBtn.style.opacity = '0.7';
    scanLine.style.display = 'block';

    try {
        const fd = new FormData();
        fd.append('file', selectedFile);
        fd.append('project_id', projectId);
        fd.append('cycle_id', cycleId);
        fd.append('confidence', 0.5);
        fd.append('iou', 0.45);

        // 输出模式：Mask / Box -> op=1 / op=2 传后端
        const outModeRadio = document.querySelector('input[name="outMode"]:checked');
        // 约定：op=1 -> Mask（分割），op=2 -> Box（矩形框）
        let op = 2; // 默认矩形框 Box
        if (outModeRadio && outModeRadio.value === 'mask') {
            op = 1;
        }
        fd.append('op', op);

        const r = await fetch(API_BASE + '/api/detect', { method: 'POST', body: fd });
        const data = await r.json();
        if (!r.ok) throw new Error(Array.isArray(data.detail) ? (data.detail[0]?.msg || '检测失败') : (data.detail || '检测失败'));

        // 原图、结果图均用后端返回的 URL 展示，避免一闪而过且与已保存文件一致
        const rawImgUrl = data.raw_url ? (API_BASE + data.raw_url) : '';
        const resultImgUrl = data.result_url ? (API_BASE + data.result_url) : '';
        originalPlaceholder.innerHTML = rawImgUrl
            ? `<img src="${rawImgUrl}" alt="原图" style="max-width:100%;max-height:100%;object-fit:contain;">`
            : originalPlaceholder.innerHTML;
        resultPlaceholder.innerHTML = resultImgUrl
            ? `<img src="${resultImgUrl}" alt="检测结果" style="max-width:100%;max-height:100%;object-fit:contain;">`
            : resultPlaceholder.innerHTML;
        loadCycleResults(cycleId);
    } catch (e) {
        showToast(e.message || '检测失败', { type: 'error' });
    } finally {
        startBtn.innerText = '开始智能检测';
        startBtn.style.opacity = '1';
        scanLine.style.display = 'none';
    }
});

// AI 助手面板
const aiFab = document.querySelector('.ai-fab');
const aiPanel = document.getElementById('aiPanel');
const aiPanelClose = document.getElementById('aiPanelClose');
if (aiFab && aiPanel && aiPanelClose) {
    aiFab.addEventListener('click', () => aiPanel.classList.add('active'));
    aiPanelClose.addEventListener('click', () => aiPanel.classList.remove('active'));
}

init();
