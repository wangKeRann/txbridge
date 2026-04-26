/* 桥梁病害像素分割页 - 任务中心模式 */
const API_BASE = window.API_BASE;

let projectsData = [];
let allResultRows = [];      // 所有的重点病害记录
let rawImageRows = [];       // 图片级记录：用于“待分割任务队列”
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
const modeSwitchNav = document.querySelector('.page-switch');
const modeLinkFast = modeSwitchNav ? modeSwitchNav.querySelector('a[href*="detect.html"]') : null;
const modeLinkPrecise = modeSwitchNav ? modeSwitchNav.querySelector('a[href*="detect_mask.html"]') : null;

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

function updateModeSwitchLinks() {
    if (!modeLinkFast && !modeLinkPrecise) return;
    const pid = String(projectSelect?.value || '').trim();
    const cid = String(cycleSelect?.value || '').trim();
    const qs = (pid && cid) ? `?project_id=${encodeURIComponent(pid)}&cycle_id=${encodeURIComponent(cid)}` : '';
    if (modeLinkFast) modeLinkFast.href = `./detect.html${qs}`;
    if (modeLinkPrecise) modeLinkPrecise.href = `./detect_mask.html${qs}`;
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

function parseDetectionItems(raw) {
    if (!raw) return [];
    if (Array.isArray(raw)) return raw;
    if (typeof raw === 'string') {
        const s = raw.trim();
        if (!s) return [];
        try {
            const parsed = JSON.parse(s);
            return Array.isArray(parsed) ? parsed : [];
        } catch (_) {
            try {
                const parsed = JSON.parse(s.replace(/'/g, '"'));
                return Array.isArray(parsed) ? parsed : [];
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
    const fastHigh = Number(r.fast_has_high_conf ?? r.has_high_conf);
    if (fastHigh !== 1) return false;
    if (r.op === 1 || r.op === '1') return false;
    return Number(r.is_secondary_processed) !== 1;
}

function getFinalResultPath(record) {
    // 病害级（展开后）：每条记录可直接带 segment_path（单病害图）
    if (record && record.segment_path) return record.segment_path;

    if (Number(record.is_secondary_processed) === 1 && record.segment_paths) {
        const segPaths = parseSegmentPaths(record.segment_paths);
        if (segPaths.length > 0) return segPaths[0];
    }
    if (record.op === 1 || record.op === '1') return record.result_path;
    return null;
}

function toDefectRows(sourceRows) {
    const out = [];
    (sourceRows || []).forEach((item) => {
        // 仅展示二次分割完成的病害明细（精准定位语义）
        const isSecondary = Number(item?.is_secondary_processed) === 1 || Number(item?.op) === 1;
        if (!isSecondary) return;

        const dets = parseDetectionItems(item?.detection_items);
        if (!dets.length) return;

        const fallbackSeg = parseSegmentPaths(item?.segment_paths)?.[0] || '';
        dets.forEach((det, detIdx) => {
            const seg = det?.single_image_path || fallbackSeg || '';
            out.push({
                ...item,
                __rowMode: 'defect',
                __sourceId: item?.id,
                __detIdx: detIdx,
                // 兼容你 8002 的字段命名
                disease_type: det?.disease_type || item?.defect_type || item?.disease_type || '未知',
                disease_name: det?.disease_name || det?.disease_type || item?.defect_type || item?.disease_type || '未知',
                risk_level: det?.risk_level || det?.severity || item?.severity || '',
                confidence: det?.confidence ?? item?.confidence ?? item?.max_confidence,
                geometry_text: det?.geometry_text || '',
                geometry_params: det?.geometry_params || det?.geometry || null,
                needs_review: det?.needs_review ?? item?.needs_review ?? 0,
                needs_review_reasons: det?.needs_review_reasons ?? item?.needs_review_reasons ?? [],
                review_threshold_hit: det?.review_threshold_hit ?? null,
                defect_high_risk: det?.defect_high_risk ?? (String(det?.risk_level || '').trim() === '高危' ? 1 : 0),
                segment_path: seg
            });
        });
    });
    return out;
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
    
    function buildRiskBadge(raw) {
        const text = String(raw || '').trim();
        if (!text || text === '-') return '-';
        let cls = '';
        if (text.includes('高')) cls = 'risk-badge risk-high';
        else if (text.includes('中')) cls = 'risk-badge risk-med';
        else if (text.includes('轻') || text.includes('低')) cls = 'risk-badge risk-low';
        else cls = 'risk-badge';
        return `<span class="${cls}"><span class="dot" aria-hidden="true"></span>${escapeHtml(text)}</span>`;
    }

    function buildReviewCell(r) {
        const needs = Number(r?.needs_review) === 1;
        const rs = r?.review_status;
        const isReviewed = (rs === 1 || rs === '1' || rs === 2 || rs === '2');
        const isPending = (rs === 0 || rs === '0' || rs == null || rs === '');

        let text = '无需复检';
        if (isReviewed) text = '已复检';
        else if (needs && isPending) text = '待复检';

        let reasons = r?.needs_review_reasons;
        if (typeof reasons === 'string') {
            try { reasons = JSON.parse(reasons); } catch (_) { reasons = []; }
        }
        const title = Array.isArray(reasons) && reasons.length ? reasons.join(', ') : '';
        return `<span title="${escapeHtml(title)}">${escapeHtml(text)}</span>`;
    }

    resultTableBody.innerHTML = rows.map((r, i) => {
        const diseaseName = String(r.disease_name || r.disease_type || '未知');
        const confNum = Number(r.confidence ?? r.max_confidence);
        const diseaseText = Number.isFinite(confNum) && confNum > 0
            ? `${diseaseName}（${confNum.toFixed(2)}）`
            : diseaseName;
        const geometryText = formatGeometryText(r);

        // 【核心修正】op=1 才是直接生成的分割图
        const isDone = Number(r.is_secondary_processed) === 1 || Number(r.op) === 1;

        // 已分割的才显示后端给的风险等级；未分割用 "-" 占位，避免默认看起来都是“高危”
        const riskLevel = isDone
            ? String(r.risk_level || r.severity || '未知')
            : '-';
        const reviewCell = buildReviewCell(r);

        return `
            <tr data-idx="${i}" class="result-row">
                <td class="col-pick"><span class="row-pick" aria-hidden="true"></span>${String(i + 1).padStart(2, '0')}</td>
                <td>${escapeHtml(r.filename || '-')}</td>
                <td style="color:#f38ba8;">${escapeHtml(diseaseText)}</td>
                <td>${escapeHtml(geometryText)}</td>
                <td>${buildRiskBadge(riskLevel)}</td>
                <td>${reviewCell}</td>
            </tr>
        `;
    }).join('');
}

// 核心逻辑：加载并分析当前周期的数据
async function loadCycleResults(cycleId) {
    try {
        const r = await fetch(`${API_BASE}/detection-results?cycle_id=${cycleId}`);
        const rows = await r.json();

        const rawList = (Array.isArray(rows) ? rows : []).filter(row =>
            Number(row.has_high_conf) === 1 || Number(row.is_secondary_processed) === 1 || Number(row.op) === 1
        );
        rawImageRows = rawList;

        // 待处理任务仍然按“图片张数”统计（不受病害展开影响）
        const awaiting = rawList.filter(isAwaitingSegmentation);
        const nameSet = new Set();
        awaiting.forEach(row => {
            const name = row?.filename || '';
            if (name) {
                nameSet.add(name);
            } else {
                // 没有文件名时，用 id 兜底，避免被完全忽略
                if (row?.id != null) {
                    nameSet.add(`__id_${row.id}`);
                }
            }
        });
        pendingTaskCount = nameSet.size;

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
        }

        // 表格按“病害一行”展示：仅展示已二次分割完成的明细
        allResultRows = toDefectRows(rawList);
        renderResultTable(allResultRows);

    } catch (e) { 
        console.error('加载列表失败', e); 
    }
}

// 触发前端任务队列：依次进行深度分割
startBtn.addEventListener('click', async () => {
    // 重新获取一遍待处理列表
    const awaiting = rawImageRows.filter(isAwaitingSegmentation);
    if (awaiting.length === 0) return;
    
    try {
        startBtn.disabled = true;
        isProcessing = true;
        lastAutoPreviewRowIdx = -1;
        startBtn.innerText = '队列处理中...';
        
        batchProgressWrap.style.display = 'block';

        // 核心逻辑：前端串行遍历，逐个调用深度分割接口
        for (let i = 0; i < awaiting.length; i++) {
            const record = awaiting[i];
            
            // 1. 更新正在处理的 UI 状态
            if (batchProgressText) {
                batchProgressText.textContent = `处理中 · 剩余 ${awaiting.length - i} 张`;
            }
            if (batchProgressName) batchProgressName.textContent = record.filename || '未知文件';
            
            // 2. 自动滚动并预览当前正在处理的图片
            showRecordPreview(record, -1, 'always');

            try {
                // 3. 发起明确的单条分割请求
                const res = await fetch(`${API_BASE}/deep-segment`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ record_id: record.id })
                });
                
                if (!res.ok) throw new Error(`HTTP Error ${res.status}`);
                const data = await res.json();
                
                // 4. 请求成功，直接在前端内存中更新该条记录的数据
                record.segment_paths = JSON.stringify(data.segment_paths || []);
                record.detection_items = data.detections || [];
                record.is_secondary_processed = 1;
                
                // 5. 局部刷新表格和视图
                await loadCycleResults(cycleSelect.value);
                showRecordPreview(record, -1, 'always'); // 更新为显示分割后的图（优先单图/全景）

            } catch (err) {
                console.error(`记录 ID ${record.id} 分割失败:`, err);
                showToast(`图片 ${record.filename} 分割失败，已跳过`, { type: 'error' });
                // 发生错误时继续处理队列中的下一张
            }
        }
        
        // 队列全部执行完毕
        showToast('所有高危病害均已精细分割完成！', { type: 'success' });
        
    } catch (err) {
        showToast(err.message, { type: 'error' });
    } finally {
        // 收尾清理状态
        isProcessing = false;
        batchProgressWrap.style.display = 'none';
        startBtn.disabled = false;
        startBtn.innerText = '一键批量分割';
        
        // 重新从服务器拉取一次最新数据，确保状态完全同步
        if (cycleSelect.value) {
            await loadCycleResults(cycleSelect.value);
        }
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
    updateModeSwitchLinks();
});

cycleSelect.addEventListener('change', () => {
    lastAutoPreviewRowIdx = -1;
    updateModeSwitchLinks();
    if (cycleSelect.value) loadCycleResults(cycleSelect.value);
});

init();