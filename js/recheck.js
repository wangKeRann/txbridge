/* 人工复检校验页 - 查看检测前 vs 检测后对比图 */
/** API 基础地址，由 config.js 统一配置 */
const API_BASE = window.API_BASE || 'http://127.0.0.1:8080';

let projectsData = [];
let currentResults = [];
let currentIndex = 0;

const projectSelect = document.getElementById('projectSelect');
const cycleSelect = document.getElementById('cycleSelect');
const recheckSidebarForm = document.getElementById('recheckSidebarForm');

const beforePlaceholder = document.getElementById('beforePlaceholder');
const afterPlaceholder = document.getElementById('afterPlaceholder');
const viewerTitle = document.getElementById('viewerTitle');
const viewerMeta = document.getElementById('viewerMeta');
const thumbList = document.getElementById('thumbList');

// 防止表单提交导致整页刷新
if (recheckSidebarForm) {
    recheckSidebarForm.addEventListener('submit', function (e) {
        e.preventDefault();
        e.stopPropagation();
        return false;
    });
}

function resetViewer(message) {
    const msg = message || '请选择项目与巡检周期';
    beforePlaceholder.innerHTML = `<span style="opacity:0.6;">${msg}</span>`;
    afterPlaceholder.innerHTML = `<span style="opacity:0.6;">${msg}</span>`;
    viewerTitle.textContent = msg;
    viewerMeta.textContent = '';
    if (thumbList) {
        thumbList.innerHTML = `<div class="thumb-empty">${msg}</div>`;
    }
}

function renderCurrent() {
    if (!currentResults || currentResults.length === 0) {
        resetViewer('当前周期暂无检测结果');
        return;
    }
    if (currentIndex < 0) currentIndex = 0;
    if (currentIndex >= currentResults.length) currentIndex = currentResults.length - 1;

    const item = currentResults[currentIndex];
    const total = currentResults.length;

    const rawUrl = item.raw_url ? (API_BASE + item.raw_url) : '';
    const resultUrl = item.result_url ? (API_BASE + item.result_url) : '';

    beforePlaceholder.innerHTML = rawUrl
        ? `<img src="${rawUrl}" alt="检测前原始画面">`
        : '<span style="opacity:0.6;">无原始图像</span>';
    afterPlaceholder.innerHTML = resultUrl
        ? `<img src="${resultUrl}" alt="检测后识别结果">`
        : '<span style="opacity:0.6;">无检测结果图像</span>';

    viewerTitle.textContent = item.filename || '病害图像';
    const defectType = item.defect_type || '-';
    const severity = item.severity || '-';
    const confidence = (item.confidence !== undefined && item.confidence !== null)
        ? item.confidence
        : '-';

    viewerMeta.innerHTML = `
        <span class="tag">类别：<span style="color:#f38ba8;">${defectType}</span></span>
        <span class="tag">等级：${severity}</span>
        <span class="tag">置信度：${confidence}</span>
    `;

    if (thumbList && thumbList.children.length) {
        Array.from(thumbList.querySelectorAll('.thumb-item')).forEach((el, idx) => {
            if (idx === currentIndex) {
                el.classList.add('active');
            } else {
                el.classList.remove('active');
            }
        });
    }
}

function renderThumbnails() {
    if (!thumbList) return;
    if (!currentResults || currentResults.length === 0) {
        thumbList.innerHTML = '<div class="thumb-empty">当前周期暂无检测结果</div>';
        return;
    }
    thumbList.innerHTML = '';
    currentResults.forEach((item, idx) => {
        const relUrl = item.result_url || item.raw_url;
        const imgUrl = relUrl ? (API_BASE + relUrl) : '';
        const name = item.filename || `病害图像 ${idx + 1}`;
        const div = document.createElement('div');
        div.className = 'thumb-item' + (idx === currentIndex ? ' active' : '');
        div.innerHTML = `
            <div class="thumb-image">
                ${imgUrl ? `<img src="${imgUrl}" alt="${name}">` : '<span class="thumb-name">无图像</span>'}
            </div>
            <div class="thumb-info">
                <div class="thumb-name" title="${name}">${name}</div>
            </div>
        `;
        div.addEventListener('click', () => {
            currentIndex = idx;
            renderCurrent();
        });
        thumbList.appendChild(div);
    });
}

async function loadCycleResults(cycleId) {
    if (!cycleId) {
        resetViewer('请选择有检测结果的巡检周期');
        return;
    }
    try {
        viewerTitle.textContent = '正在加载该周期的检测结果...';
        viewerMeta.textContent = '';

        const r = await fetch(API_BASE + '/api/detection-results?cycle_id=' + cycleId);
        currentResults = await r.json();
        currentIndex = 0;
        renderThumbnails();
        renderCurrent();
        if (!currentResults || currentResults.length === 0) {
            showToast('当前周期暂无检测结果', { type: 'info' });
        }
    } catch (e) {
        console.error(e);
        resetViewer('加载检测结果失败，请检查后端服务');
        showToast('加载检测结果失败，请检查后端是否已启动', { type: 'error' });
    }
}

function fillCycles(projectId) {
    const project = projectsData.find(p => p.id === projectId);
    cycleSelect.innerHTML = '<option value="">请选择有检测结果的周期</option>';

    if (project && project.cycles) {
        const cyclesWithResults = project.cycles.filter(c => (c.result_count || 0) > 0);
        if (cyclesWithResults.length === 0) {
            cycleSelect.disabled = true;
            cycleSelect.innerHTML = '<option value="">该项目下暂无检测结果</option>';
            resetViewer('该项目下暂无检测结果，请先在「桥梁病害检测」模块进行检测');
            return;
        }
        cyclesWithResults.forEach(c => {
            const opt = document.createElement('option');
            opt.value = c.id;
            const label = (c.start_date && c.end_date)
                ? (c.start_date === c.end_date ? c.start_date : `${c.start_date} ~ ${c.end_date}`)
                : (c.cycle_date || c.id);
            const count = c.result_count || 0;
            opt.textContent = `${label}（${count} 条结果）`;
            cycleSelect.appendChild(opt);
        });
        cycleSelect.disabled = false;
    } else {
        cycleSelect.disabled = true;
        cycleSelect.innerHTML = '<option value="">该项目暂无周期</option>';
        resetViewer('该项目暂无周期，请先在「巡检项目管理」中创建巡检周期');
    }
}

projectSelect.addEventListener('change', () => {
    const id = projectSelect.value ? parseInt(projectSelect.value) : null;
    fillCycles(id || 0);
});

cycleSelect.addEventListener('change', () => {
    const cycleId = cycleSelect.value ? parseInt(cycleSelect.value) : null;
    if (cycleId) loadCycleResults(cycleId);
    else resetViewer('请选择有检测结果的巡检周期');
});

// 键盘左右键切换
window.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') {
        if (currentResults && currentIndex > 0) {
            currentIndex -= 1;
            renderCurrent();
        }
    } else if (e.key === 'ArrowRight') {
        if (currentResults && currentIndex < currentResults.length - 1) {
            currentIndex += 1;
            renderCurrent();
        }
    }
});

async function init() {
    resetViewer();
    const params = new URLSearchParams(location.search);
    const urlProjectId = params.get('project_id');
    const urlCycleId = params.get('cycle_id');

    try {
        const r = await fetch(API_BASE + '/api/projects-and-cycles');
        projectsData = await r.json();
        if (!projectsData || projectsData.length === 0) {
            projectSelect.innerHTML = '<option value="">暂无项目，请先创建</option>';
            projectSelect.disabled = true;
            resetViewer('暂无项目，请先在「巡检项目管理」模块创建项目');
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
                setTimeout(() => {
                    cycleSelect.value = urlCycleId;
                    const cid = cycleSelect.value ? parseInt(cycleSelect.value) : null;
                    if (cid) loadCycleResults(cid);
                }, 100);
            }
        }
    } catch (e) {
        console.error(e);
        projectSelect.innerHTML = '<option value="">无法连接后端</option>';
        projectSelect.disabled = true;
        resetViewer('无法连接后端 API，请确认 backend 服务已启动');
        showToast('无法连接后端 API，请确保已启动：cd backend && python -m uvicorn main:app --reload --port 8080', {
            type: 'error',
            persistent: true
        });
    }
}

init();

