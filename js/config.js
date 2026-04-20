/**
 * API 配置
 * - 与页面同域部署时：自动使用 location.origin + '/api'（避免写死域名、减少跨域）
 * - 本地开发（localhost / 127.0.0.1）：默认 http://127.0.0.1:8080/api（与 uvicorn 常见端口一致）
 * - 也可在任意页面先于本脚本设置 window.__API_BASE__ 覆盖
 */
(function () {
    window.API_BASE = 'https://txbridge.cn/api';
    return;
    // if (typeof window.__API_BASE__ === 'string' && window.__API_BASE__.trim() !== '') {
    //     window.API_BASE = window.__API_BASE__.replace(/\/$/, '');
    //     return;
    // }
    // var o = window.location.origin;
    // if (!o || o === 'null') {
    //     window.API_BASE = 'https://txbridge.cn/api';
    //     return;
    // }
    // if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(o)) {
    //     window.API_BASE = 'http://127.0.0.1:8080/api';
    //     return;
    // }
    // window.API_BASE = o + '/api';
})();
