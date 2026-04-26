// 点云页面逻辑（COPC + Giro3D）
// 使用 esm.sh 解决 Giro3D 在浏览器直连 CDN 的模块解析问题。

import * as THREE from "https://esm.sh/three@0.170.0";
import { OrbitControls } from "https://esm.sh/three@0.170.0/examples/jsm/controls/OrbitControls.js";
import Instance from "https://esm.sh/@giro3d/giro3d@1.0.0/core/Instance.js";
import PointCloud from "https://esm.sh/@giro3d/giro3d@1.0.0/entities/PointCloud.js";
import COPCSource from "https://esm.sh/@giro3d/giro3d@1.0.0/sources/COPCSource.js";
import { setLazPerfPath } from "https://esm.sh/@giro3d/giro3d@1.0.0/sources/las/config.js";

const LOCAL_DEBUG = true;
const LOCAL_API_BASE = "http://127.0.0.1:8080/api";
const API_BASE = LOCAL_DEBUG ? LOCAL_API_BASE : (window.API_BASE || "https://txbridge.cn/api");

const CACHE_KEY = "txbridge_copc_signed_url_cache_v1";
const CACHE_SAFE_WINDOW_MS = 5 * 60 * 1000;

const statusText = document.getElementById("statusText");
const statusDot = document.getElementById("statusDot");
const crsText = document.getElementById("crsText");
const pointsText = document.getElementById("pointsText");
const decimateText = document.getElementById("decimateText");
const loadBtn = document.getElementById("loadBtn");
const btnResetView = document.getElementById("btnResetView");
const btnTopView = document.getElementById("btnTopView");
const btnSideView = document.getElementById("btnSideView");
const btnFrontView = document.getElementById("btnFrontView");
const btnIsoView = document.getElementById("btnIsoView");
const decimateSelect = document.getElementById("decimateSelect");
const loadingMask = document.getElementById("loadingMask");
const loadingText = document.getElementById("loadingText");
const viewEl = document.getElementById("view");
const currentViewText = document.getElementById("currentViewText");
const renderModeText = document.getElementById("renderModeText");
const modelStatusText = document.getElementById("modelStatusText");

let instance = null;
let entity = null;
let controls = null;
let lastCameraFit = null;
let edlEnabled = false;
let currentViewMode = "等轴测";

function toast(msg) {
  if (typeof window.showToast === "function") {
    window.showToast(msg);
  }
}

function setStatus(text, type = "loading") {
  if (statusText) statusText.textContent = text;
  if (loadingText) loadingText.textContent = text;
  if (statusDot) {
    statusDot.classList.remove("ok", "fail");
    if (type === "ok") statusDot.classList.add("ok");
    if (type === "fail") statusDot.classList.add("fail");
  }
  if (modelStatusText) {
    modelStatusText.classList.remove("status-ok", "status-warn", "status-bad");
    if (type === "ok") {
      modelStatusText.textContent = "正常";
      modelStatusText.classList.add("status-ok");
    } else if (type === "fail") {
      modelStatusText.textContent = "异常";
      modelStatusText.classList.add("status-bad");
    } else {
      modelStatusText.textContent = "加载中";
      modelStatusText.classList.add("status-warn");
    }
  }
}

function showLoading(show) {
  if (loadingMask) loadingMask.style.display = show ? "flex" : "none";
  if (loadBtn) loadBtn.disabled = show;
  if (btnResetView) btnResetView.disabled = show;
  if (btnTopView) btnTopView.disabled = show;
  if (btnSideView) btnSideView.disabled = show;
  if (btnFrontView) btnFrontView.disabled = show;
  if (btnIsoView) btnIsoView.disabled = show;
  if (decimateSelect) decimateSelect.disabled = show;
  if (viewEl) viewEl.style.cursor = show ? "wait" : "grab";
}

function formatCrs(crs) {
  if (!crs) return "-";
  if (typeof crs === "string") return crs;
  return crs.name || crs.code || crs.type || "已读取";
}

function readCachedSignedUrl() {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data?.url || !data?.expiresAt) return null;
    if (Date.now() + CACHE_SAFE_WINDOW_MS >= Number(data.expiresAt)) return null;
    return data;
  } catch {
    return null;
  }
}

function writeCachedSignedUrl(data) {
  try {
    const expiresIn = Number(data?.expires_in_seconds || 3600);
    const payload = {
      url: data.url,
      key: data.key,
      expiresAt: Date.now() + expiresIn * 1000,
    };
    sessionStorage.setItem(CACHE_KEY, JSON.stringify(payload));
  } catch {}
}

async function getCopcUrl({ forceRefresh = false } = {}) {
  if (!forceRefresh) {
    const cached = readCachedSignedUrl();
    if (cached) return cached;
  }

  const requestUrl = `${API_BASE}/pointcloud/copc-url`;
  const resp = await fetch(requestUrl, { method: "GET" });
  const data = await resp.json().catch(() => ({}));

  if (!resp.ok || data.status !== "success" || !data.url) {
    const msg = data?.msg || data?.detail || `后端返回异常，HTTP ${resp.status}`;
    throw new Error(msg);
  }

  writeCachedSignedUrl(data);
  return data;
}

function initOrbitControls() {
  const camera = instance?.view?.camera;
  const canvas = viewEl?.querySelector("canvas") || viewEl;
  if (!camera || !canvas) return;

  if (controls) {
    controls.dispose();
    controls = null;
  }

  controls = new OrbitControls(camera, canvas);
  controls.mouseButtons = {
    LEFT: THREE.MOUSE.ROTATE,
    MIDDLE: THREE.MOUSE.DOLLY,
    RIGHT: THREE.MOUSE.PAN,
  };
  controls.touches = {
    ONE: THREE.TOUCH.ROTATE,
    TWO: THREE.TOUCH.DOLLY_PAN,
  };
  controls.enableDamping = false;
  controls.rotateSpeed = 0.72;
  controls.zoomSpeed = 1.0;
  controls.panSpeed = 0.9;
  controls.addEventListener("change", () => instance?.notifyChange?.());
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
}

function chooseAttribute(metadata, pointCloudEntity) {
  try {
    const attrs = Array.isArray(metadata?.attributes) ? metadata.attributes : [];
    const names = attrs.map((a) => a?.name).filter(Boolean);
    const preferred = ["Color", "RGB", "Intensity", "Classification"];
    const picked = preferred.find((p) => names.some((n) => String(n).toLowerCase().includes(p.toLowerCase())));
    if (picked && typeof pointCloudEntity.setActiveAttribute === "function") {
      const realName = names.find((n) => String(n).toLowerCase().includes(picked.toLowerCase()));
      pointCloudEntity.setActiveAttribute(realName);
    }
  } catch {}
}

function fitCamera(pointCloudEntity) {
  try {
    const box = pointCloudEntity?.getBoundingBox?.();
    if (!box) return;

    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const maxSize = Math.max(size.x, size.y, size.z) || 1000;

    const camera = instance?.view?.camera;
    if (!camera) return;

    const position = new THREE.Vector3(center.x, center.y - maxSize * 1.35, center.z + maxSize * 0.75);
    camera.position.copy(position);
    camera.near = Math.max(maxSize / 10000, 0.1);
    camera.far = maxSize * 20;
    camera.updateProjectionMatrix?.();
    camera.lookAt(center);

    if (controls) {
      controls.target.copy(center);
      controls.update();
    }

    lastCameraFit = {
      center: center.clone(),
      position: position.clone(),
      near: camera.near,
      far: camera.far,
    };

    instance?.notifyChange?.();
  } catch {}
}

function resetView() {
  const camera = instance?.view?.camera;
  if (!camera || !lastCameraFit) {
    toast("请先加载点云");
    return;
  }

  camera.position.copy(lastCameraFit.position);
  camera.near = lastCameraFit.near;
  camera.far = lastCameraFit.far;
  camera.updateProjectionMatrix?.();
  camera.lookAt(lastCameraFit.center);

  if (controls) {
    controls.target.copy(lastCameraFit.center);
    controls.update();
  }

  instance?.notifyChange?.();
}

function toggleEDL() {
  if (!instance) {
    toast("请先加载点云");
    return;
  }

  edlEnabled = !edlEnabled;
  instance.renderingOptions.enableEDL = edlEnabled;
  instance.renderingOptions.EDLRadius = 0.6;
  instance.renderingOptions.EDLStrength = 5;
  const legacyEdlBtn = document.getElementById("edlBtn");
  if (legacyEdlBtn) legacyEdlBtn.textContent = edlEnabled ? "关闭立体增强" : "开启立体增强";
  instance.notifyChange?.();
}

function setPresetView(mode) {
  const camera = instance?.view?.camera;
  if (!camera || !lastCameraFit) {
    toast("请先加载点云");
    return;
  }

  const center = lastCameraFit.center.clone();
  const basePos = lastCameraFit.position.clone();
  const dist = basePos.distanceTo(center) || 1000;

  let dir = new THREE.Vector3(0, -1, 0);
  if (mode === "top") dir = new THREE.Vector3(0, 0, 1);
  if (mode === "side") dir = new THREE.Vector3(1, 0, 0);
  if (mode === "front") dir = new THREE.Vector3(0, -1, 0);
  if (mode === "iso") dir = new THREE.Vector3(1, -1, 1).normalize();
  if (mode === "top") currentViewMode = "俯视";
  if (mode === "side") currentViewMode = "侧视";
  if (mode === "front") currentViewMode = "正视";
  if (mode === "iso") currentViewMode = "等轴测";
  if (currentViewText) currentViewText.textContent = currentViewMode;

  const pos = center.clone().add(dir.multiplyScalar(dist));
  camera.position.copy(pos);
  camera.near = lastCameraFit.near;
  camera.far = lastCameraFit.far;
  camera.updateProjectionMatrix?.();
  camera.lookAt(center);

  if (controls) {
    controls.target.copy(center);
    controls.update();
  }
  instance?.notifyChange?.();
}

async function loadPointCloud({ forceUrlRefresh = false } = {}) {
  showLoading(true);
  try {
    const decimate = Number(decimateSelect?.value || 64);
    if (decimateText) decimateText.textContent = String(decimate);

    setStatus("请求 OSS 签名 URL...");
    const { url } = await getCopcUrl({ forceRefresh: forceUrlRefresh });

    // LAZ/COPC 解压 wasm 路径
    setLazPerfPath("https://cdn.jsdelivr.net/npm/laz-perf@0.0.7/lib");

    setStatus("初始化 COPC 点云源...");
    const source = new COPCSource({ url, decimate });
    await source.initialize();

    const metadata = await source.getMetadata();
    if (crsText) {
      crsText.textContent = formatCrs(metadata?.crs);
    }
    if (pointsText) {
      pointsText.textContent = typeof metadata?.pointCount === "number" ? metadata.pointCount.toLocaleString() : "-";
    }

    setStatus("创建三维渲染场景...");
    if (!instance) {
      instance = new Instance({
        target: "view",
        crs: metadata.crs,
        backgroundColor: new THREE.Color(0x07111f),
      });
      edlEnabled = false;
      instance.renderingOptions.enableEDL = false;
      initOrbitControls();
    }

    if (entity) {
      try { instance.remove(entity); } catch {}
      try { entity.dispose?.(); } catch {}
      entity = null;
    }

    setStatus("加载点云实体...");
    entity = new PointCloud({ source });
    await instance.add(entity);

    chooseAttribute(metadata, entity);
    fitCamera(entity);
    currentViewMode = "等轴测";
    if (currentViewText) currentViewText.textContent = currentViewMode;
    if (renderModeText) renderModeText.textContent = "RGB点云";

    setStatus("点云加载完成", "ok");
    toast("点云加载完成：左键旋转，滚轮缩放，右键平移");
  } catch (e) {
    console.error("[PointCloud] 加载失败：", e);
    setStatus("点云加载失败", "fail");
    toast(`点云加载失败：${e?.message || String(e)}`);
  } finally {
    showLoading(false);
  }
}

loadBtn?.addEventListener("click", () => loadPointCloud({ forceUrlRefresh: false }));

btnResetView?.addEventListener("click", resetView);
btnTopView?.addEventListener("click", () => setPresetView("top"));
btnSideView?.addEventListener("click", () => setPresetView("side"));
btnFrontView?.addEventListener("click", () => setPresetView("front"));
btnIsoView?.addEventListener("click", () => setPresetView("iso"));
decimateSelect?.addEventListener("change", () => {
  if (decimateText) decimateText.textContent = String(decimateSelect.value);
});

setStatus("等待加载");
if (currentViewText) currentViewText.textContent = currentViewMode;
if (renderModeText) renderModeText.textContent = "RGB点云";

