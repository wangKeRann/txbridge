/**
 * API 配置
 * - 与页面同域部署时：自动使用 location.origin + '/api'（避免写死域名、减少跨域）
 * - 默认：使用 https://txbridge.cn/api
 * - 本地开发如需走本地后端：设置 window.__USE_LOCAL_API__ = true，则使用 http://127.0.0.1:8080/api
 * - 也可在任意页面先于本脚本设置 window.__API_BASE__ 覆盖
 */
export function resolveApiBase() {
    if (typeof window.__API_BASE__ === "string" && window.__API_BASE__.trim() !== "") {
        return window.__API_BASE__.replace(/\/$/, "");
    }

    if (window.__USE_LOCAL_API__ === true) {
        return "http://127.0.0.1:8080/api";
    }

    const protocol = window.location.protocol;
    if (protocol === "file:") {
        return "https://txbridge.cn/api";
    }

    const o = window.location.origin;
    if (!o || o === "null") return "https://txbridge.cn/api";

    return `${o}/api`;
}

export const API_BASE = resolveApiBase();

// 兼容旧代码：仍可通过 window.API_BASE 访问。
window.API_BASE = API_BASE;
