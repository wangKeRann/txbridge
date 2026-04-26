const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");

// Electron 使用 file:// 加载时需要相对路径资源，因此使用 `vite build --mode desktop` 的产物。
const src = path.resolve(__dirname, "..", "..", "dist-desktop");
const dest = path.resolve(__dirname, "..", "dist");

async function existsDir(p) {
  try {
    const st = await fsp.stat(p);
    return st.isDirectory();
  } catch {
    return false;
  }
}

async function rmDir(p) {
  await fsp.rm(p, { recursive: true, force: true });
}

async function copyDir(from, to) {
  await fsp.mkdir(to, { recursive: true });
  const entries = await fsp.readdir(from, { withFileTypes: true });
  for (const e of entries) {
    const fromPath = path.join(from, e.name);
    const toPath = path.join(to, e.name);
    if (e.isDirectory()) {
      await copyDir(fromPath, toPath);
    } else if (e.isFile()) {
      await fsp.copyFile(fromPath, toPath);
    } else if (e.isSymbolicLink()) {
      const link = await fsp.readlink(fromPath);
      await fsp.symlink(link, toPath);
    }
  }
}

async function main() {
  if (!(await existsDir(src))) {
    console.error(`[sync-dist] 找不到前端构建产物目录: ${src}`);
    console.error("[sync-dist] 请先在项目根目录执行: npm run build:desktop");
    process.exit(1);
  }

  if (await existsDir(dest)) {
    await rmDir(dest);
  }

  await copyDir(src, dest);
  console.log(`[sync-dist] 已同步 dist -> desktop/dist (${src} -> ${dest})`);
}

main().catch((err) => {
  console.error("[sync-dist] 同步失败:", err);
  process.exit(1);
});

