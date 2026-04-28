# txbridge

桥梁巡检相关的前端项目，基于 Vite，支持 Web 构建与 Electron 桌面打包。

## 技术栈

- Vite
- Three.js
- OpenLayers
- Electron（桌面端）

## 目录说明

- `js/`：页面业务脚本
- `static/`：多页面 HTML 入口
- `desktop/`：Electron 桌面壳与打包配置

## 环境要求

- Node.js 18+
- npm 9+

## 快速开始

安装依赖：

```bash
npm install
```

启动开发环境：

```bash
npm run dev
```

## 构建

Web 构建：

```bash
npm run build
```

桌面构建（用于 Electron）：

```bash
npm run build:desktop
```

## 桌面端打包（Windows）

先在项目根目录执行桌面构建：

```bash
npm run build:desktop
```

再进入 `desktop/` 目录执行：

```bash
npm install
npm run dist:exe
```

安装包输出目录：`desktop/release/`

## 仓库地址

[https://github.com/wangKeRann/txbridge](https://github.com/wangKeRann/txbridge)
