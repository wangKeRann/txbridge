# 桌面安装包（Windows .exe）

本目录是 Electron 桌面壳工程，用于把前端构建产物 `../dist/` 打包成 Windows 安装包（NSIS `.exe`）。

## 生成安装包

1. 在项目根目录先构建前端：

```bash
npm run build
```

2. 进入本目录安装依赖并打包：

```bash
cd desktop
npm i
npm run dist:exe
```

产物在 `desktop/release/`。

## 本地运行（调试）

```bash
cd desktop
npm i
npm start
```

