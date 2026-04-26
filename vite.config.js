import { defineConfig } from "vite";
import { resolve } from "node:path";

export default defineConfig(({ mode }) => {
  const isDesktop = mode === "desktop";

  return {
    // Electron 的 file:// 打开需要相对路径；部署到 Web 站点通常用绝对路径更稳。
    base: isDesktop ? "./" : "/",
    build: {
      outDir: isDesktop ? "dist-desktop" : "dist",
      rollupOptions: {
        input: {
          main: resolve(__dirname, "index.html"),
          pointcloud: resolve(__dirname, "static/pointcloud.html"),
          project: resolve(__dirname, "static/project.html"),
          detect: resolve(__dirname, "static/detect.html"),
          recheck: resolve(__dirname, "static/recheck.html"),
          work_orders: resolve(__dirname, "static/work_orders.html"),
          detect_mask: resolve(__dirname, "static/detect_mask.html"),
          detect_history: resolve(__dirname, "static/detect_history.html"),
          cycle_report: resolve(__dirname, "static/cycle_report.html"),
        },
      },
    },
  };
});
