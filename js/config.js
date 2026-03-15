/**
 * API 配置 - 与 Nginx location /api/ { proxy_pass http://127.0.0.1:8080/; } 对应
 * 前端请求 baseURL 为 https://txbridge.cn/api，业务代码路径不再带 /api 前缀
 */
(function () {
    window.API_BASE = 'https://txbridge.cn/api';
})();