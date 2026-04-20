/**
 * 巡检项目管理页 - 逻辑
 * 依赖: toast.js, calendar-picker.js (createDateDropdown, showToast, showConfirm)
 */
/** API 基础地址，由 config.js 统一配置 */
const API_BASE = window.API_BASE;
let currentProjectId = null;

function computeBridgeTags(project) {
    // 优先使用后端返回的自定义 tags（JSON 字符串或数组）
    let customTags = [];
    if (Array.isArray(project.tags)) {
        customTags = project.tags;
    } else if (typeof project.tags === 'string' && project.tags.trim() !== '') {
        const raw = project.tags.trim();
        try {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
                customTags = parsed;
            } else {
                customTags = raw.split(/[,，]/).map(s => s.trim()).filter(Boolean);
            }
        } catch (_) {
            customTags = raw.split(/[,，]/).map(s => s.trim()).filter(Boolean);
        }
    }
    if (customTags.length > 0) return customTags;

    const tags = ['桥梁档案'];
    const name = (project.name || '');
    const addr = (project.address || '');
    if (name.includes('高架') || name.includes('立交')) tags.push('城市高架');
    if (addr.includes('高速') || name.includes('高速')) tags.push('高速公路');
    if (addr.includes('铁路') || name.includes('铁路')) tags.push('铁路桥');
    if (name.includes('大桥') || name.includes('长江') || name.includes('黄河')) tags.push('跨江/跨河桥');
    if (tags.length === 1) tags.push('公路桥');
    return tags;
}

function openModal(id) {
    document.getElementById(id).classList.add('active');

    // 新建桥梁档案：默认填写“天巡桥梁养护中心”
    if (id === 'projectModal') {
        const unitEl = document.getElementById('p_unit');
        if (unitEl && unitEl.value.trim() === '') {
            unitEl.value = '天巡桥梁养护中心';
        }
    }
}

function closeModal(id) {
    document.getElementById(id).classList.remove('active');
}

function openReportPip(projectId, cycleId) {
    const modal = document.getElementById('reportPipModal');
    const frame = document.getElementById('reportPipFrame');
    if (!modal || !frame) return;
    const params = new URLSearchParams({
        project_id: String(projectId),
        cycle_id: String(cycleId),
        mode: 'merged'
    });
    frame.src = '../static/cycle_report.html?' + params.toString();
    modal.classList.add('active');
}

function closeReportPip() {
    const modal = document.getElementById('reportPipModal');
    const frame = document.getElementById('reportPipFrame');
    if (!modal || !frame) return;
    modal.classList.remove('active');
    frame.src = '';
}

/** 绑定周期卡片：删除、检测记录、检测、数据分析报告 */
function wireCycleCard(card, projectId, cycleId) {
    const delBtn = card.querySelector('.cycle-delete-btn');
    if (delBtn) {
        delBtn.addEventListener('click', async (e) => {
            e.stopPropagation();
            if (!(await showConfirm('确定删除该巡检周期？<br>相关检测数据也将一并删除。', { confirmText: '删除', cancelText: '取消' }))) return;
            try {
                const r = await fetch(API_BASE + '/cycles/' + cycleId, { method: 'DELETE' });
                if (!r.ok) throw new Error('删除失败');
                showToast('已删除', { type: 'success' });
                selectProject(projectId);
            } catch (err) {
                showToast(err?.message || '删除失败', { type: 'error' });
            }
        });
    }
    const historyBtn = card.querySelector('.btn-history');
    const detectBtn = card.querySelector('.btn-detect');
    const reportBtn = card.querySelector('.btn-report');
    if (historyBtn) {
        historyBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            window.location.href = '../static/detect_history.html?project_id=' + projectId + '&cycle_id=' + cycleId;
        });
    }
    if (detectBtn) {
        detectBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            window.location.href = '../static/detect.html?project_id=' + projectId + '&cycle_id=' + cycleId;
        });
    }
    if (reportBtn) {
        reportBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            openReportPip(projectId, cycleId);
        });
    }
}

async function loadProjects() {
    try {
        const r = await fetch(API_BASE + '/projects');
        const projects = await r.json();
        const list = document.getElementById('projectList');
        const hint = document.getElementById('projectEmptyHint');
        list.querySelectorAll('.folder-item').forEach(el => el.remove());
        if (projects.length === 0) {
            hint.style.display = 'block';
        } else {
            hint.style.display = 'none';
            projects.forEach(p => {
                const el = document.createElement('div');
                el.className = 'folder-item' + (currentProjectId === p.id ? ' active' : '');
                el.dataset.id = String(p.id);
                el.innerHTML = `
                    <div class="folder-icon">📁</div>
                    <div class="folder-name">${p.name}</div>
                    <button type="button" class="folder-delete-btn" title="删除桥梁档案" style="background:none;border:none;color:rgba(255,255,255,0.4);cursor:pointer;font-size:1rem;padding:0 4px;">×</button>
                `;
                list.appendChild(el);
            });
        }
    } catch (e) {
        console.error(e);
        showToast('无法连接后端，请确保已启动：cd backend && python -m uvicorn main:app --reload --port 8080', { type: 'error', persistent: true });
    }
}

async function selectProject(id) {
    id = Number(id);
    currentProjectId = id;
    document.querySelectorAll('.folder-item').forEach(el => {
        el.classList.toggle('active', Number(el.dataset.id) === id);
    });
    document.getElementById('bridgeInfoCard').style.display = 'block';
    document.getElementById('noProjectHint').style.display = 'none';
    document.getElementById('cyclesSection').style.display = 'block';

    try {
        const [projRes, cyclesRes] = await Promise.all([
            fetch(API_BASE + '/projects/' + id),
            fetch(API_BASE + '/cycles?project_id=' + id)
        ]);
        if (!projRes.ok) throw new Error('加载项目失败');
        if (!cyclesRes.ok) throw new Error('加载周期失败');
        const project = await projRes.json();
        const cycles = await cyclesRes.json();

        document.getElementById('displayBridgeName').textContent = project.name;
        document.getElementById('displayAddr').textContent = project.address || '-';
        document.getElementById('displayUnit').textContent = project.unit || '-';
        document.getElementById('displayRemark').textContent = project.remark || '-';
        const bridgeTagsEl = document.getElementById('bridgeTags');
        if (bridgeTagsEl) {
            const tags = computeBridgeTags(project);
            bridgeTagsEl.innerHTML = tags.map(t => `<span class="tag">${t}</span>`).join('');
        }

        document.getElementById('cycleBridgeName').value = project.name;
        document.getElementById('cycleProjectId').value = id;

        const grid = document.getElementById('cyclesGrid');
        grid.innerHTML = cycles.length === 0 ? '<div style="color:rgba(255,255,255,0.4);">暂无周期，点击上方「发起新一轮巡检」</div>' : '';
        cycles.forEach(c => {
            const card = document.createElement('div');
            card.className = 'cycle-card';
            card.dataset.cycleId = c.id;
            const cycleLabel = (c.start_date && c.end_date)
                ? (c.start_date === c.end_date ? c.start_date : `${c.start_date} ~ ${c.end_date}`)
                : '-';
            const count = c.result_count != null ? c.result_count : 0;
            const statusText = count > 0 ? `已处理 ${count} 张` : '';
            const hasResult = count > 0;
            const statusClass = hasResult ? 'cycle-status status-done' : 'cycle-status';
            card.innerHTML = `
                <button type="button" class="cycle-delete-btn" title="删除周期">×</button>
                <div class="cycle-icon">📄</div>
                <div class="cycle-date">${cycleLabel}</div>
                ${statusText ? `<div class="${statusClass}">${statusText}</div>` : ''}
                <div class="cycle-actions">
                    <button type="button" class="btn-cycle btn-cycle-report btn-report">数据分析</button>
                    <button type="button" class="btn-cycle btn-cycle-ghost btn-history">查看检测记录</button>
                    <button type="button" class="btn-cycle btn-cycle-primary btn-detect">发起/继续检测</button>
                </div>
            `;
            wireCycleCard(card, id, c.id);
            grid.appendChild(card);
        });
    } catch (e) {
        console.error('selectProject error:', e);
        showToast(e.message || '加载失败', { type: 'error' });
    }
}

async function submitProject() {
    const name = document.getElementById('p_name').value.trim();
    if (!name) { showToast('请输入桥梁名称！', { type: 'warning' }); return; }
    try {
        const tagsInput = document.getElementById('p_tags');
        let tags = [];
        if (tagsInput && tagsInput.value.trim() !== '') {
            tags = tagsInput.value.split(/[,，]/).map(s => s.trim()).filter(Boolean);
        }
        const payload = {
            name,
            address: document.getElementById('p_addr').value.trim(),
            unit: document.getElementById('p_unit').value.trim(),
            remark: document.getElementById('p_remark').value.trim()
        };
        if (tags.length > 0) {
            payload.tags = tags;
        }
        const r = await fetch(API_BASE + '/projects', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const data = await r.json();
        if (!r.ok) throw new Error(Array.isArray(data.detail) ? (data.detail[0]?.msg || '创建失败') : (data.detail || '创建失败'));
        closeModal('projectModal');
        document.getElementById('p_name').value = '';
        document.getElementById('p_addr').value = '';
        document.getElementById('p_unit').value = '天巡桥梁养护中心';
        document.getElementById('p_remark').value = '';
        if (tagsInput) tagsInput.value = '';
        await loadProjects();
        selectProject(data.id);
        showToast('桥梁档案创建成功', { type: 'success' });
    } catch (e) {
        showToast(e.message || '创建失败', { type: 'error' });
    }
}

let startPicker = null, endPicker = null;

document.getElementById('btnAddCycle').addEventListener('click', () => {
    if (!currentProjectId) { showToast('请先选择桥梁项目', { type: 'warning' }); return; }
    const ownerInput = document.getElementById('cycleOwner');
    if (ownerInput) ownerInput.value = '';
    const startWrap = document.getElementById('cycleStartWrap');
    const endWrap = document.getElementById('cycleEndWrap');
    startWrap.innerHTML = '';
    endWrap.innerHTML = '';
    startPicker = createDateDropdown(startWrap, {
        placeholder: '点击选择开始日期',
        onChange: (v) => { if (endPicker) endPicker.setValue(''); }
    });
    endPicker = createDateDropdown(endWrap, { placeholder: '点击选择结束日期' });
    openModal('cycleModal');
});

const btnSubmit = document.getElementById('btnSubmitCycle');
if (btnSubmit) {
    btnSubmit.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        submitCycle();
    });
}

async function submitCycle() {
    if (!startPicker || !endPicker) {
        showToast('请先点击「添加巡检周期」打开弹窗并选择日期', { type: 'warning' });
        return;
    }
    const startStr = startPicker.getValue();
    const endStr = endPicker.getValue();
    if (!startStr) {
        showToast('请选择开始日期（点击输入框弹出日历）', { type: 'warning' });
        return;
    }
    const projectId = parseInt(document.getElementById('cycleProjectId').value, 10);
    if (!projectId || isNaN(projectId)) {
        showToast('未选择项目，请先在左侧点击一个桥梁', { type: 'warning' });
        return;
    }
    const finalEnd = endStr || startStr;
    const ownerInput = document.getElementById('cycleOwner');
    const owner = ownerInput ? ownerInput.value.trim() : '';
    const payload = {
        project_id: Number(projectId),
        start_date: String(startStr).trim(),
        end_date: String(finalEnd || startStr).trim(),
        owner
    };
    try {
        const r = await fetch(API_BASE + '/cycles', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const data = await r.json();
        if (!r.ok) throw new Error(Array.isArray(data.detail) ? (data.detail[0]?.msg || '创建失败') : (data.detail || '创建失败'));

        closeModal('cycleModal');
        const grid = document.getElementById('cyclesGrid');
        if (grid) {
            const cyclesContainer = document.getElementById('cyclesSection');
            const prevScrollTop = cyclesContainer ? cyclesContainer.scrollTop : 0;

            if (grid.innerHTML.includes('暂无周期')) {
                grid.innerHTML = '';
            }
            const card = document.createElement('div');
            card.className = 'cycle-card';
            card.dataset.cycleId = data.id;
            const cycleLabel = (data.start_date && data.end_date)
                ? (data.start_date === data.end_date ? data.start_date : `${data.start_date} ~ ${data.end_date}`)
                : '-';
            card.innerHTML = `
                <button type="button" class="cycle-delete-btn" title="删除周期">×</button>
                <div class="cycle-icon">📄</div>
                <div class="cycle-date">${cycleLabel}</div>
                <div class="cycle-actions">
                    <button type="button" class="btn-cycle btn-cycle-report btn-report">数据分析</button>
                    <button type="button" class="btn-cycle btn-cycle-ghost btn-history">查看检测记录</button>
                    <button type="button" class="btn-cycle btn-cycle-primary btn-detect">发起/继续检测</button>
                </div>
            `;
            wireCycleCard(card, projectId, data.id);
            grid.appendChild(card);

            if (cyclesContainer) {
                cyclesContainer.scrollTop = prevScrollTop;
            }
        }

        function restoreSelection() {
            currentProjectId = projectId;
            document.querySelectorAll('.folder-item').forEach(el => {
                el.classList.toggle('active', Number(el.dataset.id) === projectId);
            });
        }
        restoreSelection();
        requestAnimationFrame(restoreSelection);
        setTimeout(restoreSelection, 0);
        setTimeout(restoreSelection, 80);
        showToast('巡检周期添加成功', { type: 'success' });
    } catch (e) {
        showToast(e.message || '创建失败', { type: 'error' });
    }
}

document.getElementById('projectList').addEventListener('click', async (e) => {
    const deleteBtn = e.target.closest('.folder-delete-btn');
    const item = e.target.closest('.folder-item');
    if (deleteBtn && item) {
        e.preventDefault();
        e.stopPropagation();
        const id = Number(item.dataset.id);
        if (!(await showConfirm('确定删除该桥梁档案？<br>其下所有巡检周期与检测数据也将一并删除。', { confirmText: '删除', cancelText: '取消' }))) {
            return;
        }
        try {
            const r = await fetch(API_BASE + '/projects/' + id, { method: 'DELETE' });
            const data = await r.json().catch(() => ({}));
            if (!r.ok) throw new Error(Array.isArray(data.detail) ? (data.detail[0]?.msg || '删除失败') : (data.detail || '删除失败'));
            if (currentProjectId === id) {
                currentProjectId = null;
                document.getElementById('bridgeInfoCard').style.display = 'none';
                document.getElementById('cyclesSection').style.display = 'none';
                document.getElementById('noProjectHint').style.display = 'block';
            }
            await loadProjects();
            showToast('桥梁档案已删除', { type: 'success' });
        } catch (err) {
            showToast(err?.message || '删除失败', { type: 'error' });
        }
        return;
    }
    if (item) {
        e.preventDefault();
        selectProject(item.dataset.id);
    }
});

const reportPipModal = document.getElementById('reportPipModal');
const reportPipClose = document.getElementById('reportPipClose');
if (reportPipClose) {
    reportPipClose.addEventListener('click', closeReportPip);
}
if (reportPipModal) {
    reportPipModal.addEventListener('click', (e) => {
        if (e.target === reportPipModal) closeReportPip();
    });
}
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeReportPip();
});

loadProjects();
