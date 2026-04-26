const { app, BrowserWindow } = require("electron");
const path = require("node:path");

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    show: true,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
    },
  });

  win.setMenuBarVisibility(false);

  const indexPath = path.join(__dirname, "dist", "index.html");
  win.loadFile(indexPath);

  // 统一在 Electron 内新开窗口（包括 http/https 与 file://）。
  win.webContents.setWindowOpenHandler(({ url }) => {
    // 仅拦截潜在危险协议，其他链接都允许在应用内打开新窗口。
    if (/^(javascript|data):/i.test(url)) {
      return { action: "deny" };
    }
    return {
      action: "allow",
      overrideBrowserWindowOptions: {
        width: 1280,
        height: 800,
        autoHideMenuBar: true,
        webPreferences: {
          contextIsolation: true,
          sandbox: true,
        },
      },
    };
  });
}

app.whenReady().then(() => {
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

