/**
 * API 配置
 * - 与页面同域部署时：自动使用 location.origin + '/api'（避免写死域名、减少跨域）
 * - 本地开发（localhost / 127.0.0.1）：默认 http://127.0.0.1:8080/api（与 uvicorn 常见端口一致）
 * - 也可在任意页面先于本脚本设置 window.__API_BASE__ 覆盖
 */
export const API_BASE = "https://txbridge.cn/api";

// 兼容旧代码：仍可通过 window.API_BASE 访问。
window.API_BASE = API_BASE;
