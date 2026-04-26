import { API_BASE } from "./config.js";
import { showToast } from "./toast.js";
import "./main.js";

function resolveAiRedirectUrl(rawUrl) {
    const text = String(rawUrl || "").trim();
    if (!text) return "";
    if (/^https?:\/\//i.test(text)) return text;
    if (text.startsWith("//")) return `https:${text}`;

    let origin = "https://txbridge.cn";
    try {
        origin = new URL(API_BASE).origin || origin;
    } catch {}
    return new URL(text, `${origin}/`).toString();
}

document.getElementById("aiChatButton").addEventListener("click", async () => {
    if (sessionStorage.getItem("bridge_platform_logged_in") !== "true") {
        showToast("请先登录后再使用 AI 助手");
        document.getElementById("loginOverlay").classList.remove("hidden");
        return;
    }

    const targetUrl = `${API_BASE}/forward_to_ai`;

    console.log("🚀 [前端发车] 准备请求后端授权接口...");
    console.log("🔗 [请求地址]:", targetUrl);

    try {
        const response = await fetch(targetUrl, {
            method: "GET",
            headers: { "Content-Type": "application/json" }
        });

        const res = await response.json();
        console.log("📥 [后端返回结果]:", res);

        if (res.status === "success" && res.redirect_url) {
            const finalUrl = resolveAiRedirectUrl(res.redirect_url);
            console.log("✅ 授权成功！准备新窗口打开:", finalUrl);
            window.open(finalUrl, "_blank");
        } else {
            console.error("❌ 后端拒绝或返回格式不对:", res);
            showToast(res.msg || "无法访问 AI 助手");
        }
    } catch (error) {
        console.error("💥 请求 AI 接口彻底失败:", error);
        showToast("网络异常，请稍后再试");
    }
});

document.getElementById("pointCloudButton").addEventListener("click", () => {
    if (sessionStorage.getItem("bridge_platform_logged_in") !== "true") {
        showToast("请先登录后再查看点云数据");
        document.getElementById("loginOverlay").classList.remove("hidden");
        return;
    }
    window.open("./static/pointcloud.html", "_blank");
});
