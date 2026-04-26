/**
 * 供 static/*.html 旧页面使用的兼容版 config.js（非模块）。
 * 优先读取 window.__API_BASE__，否则默认走 https://txbridge.cn/api。
 */
(function () {
  if (typeof window.__API_BASE__ === "string" && window.__API_BASE__.trim() !== "") {
    window.API_BASE = window.__API_BASE__.replace(/\/$/, "");
    return;
  }
  window.API_BASE = "https://txbridge.cn/api";
})();

