# Echo-Chromium

[English](README.md) | [简体中文](README.zh-CN.md)

**一套裁剪版 Chromium 159 内核，原生双形态输出：**

1. **精简 AI 浏览器（`92.86 MB` Windows x64 `mini_installer.exe`）** — 保留完整 Chrome 能力（Manifest V3 扩展、多 Profile、PDF、WebGL/ANGLE/SwiftShader、站点隔离），并在 `//chrome/browser/ego` 原生内建进程内特权 CDP（无需 `--remote-debugging-port`）、独立 TaskSpace 窗口隔离、原生无焦点 AX 快照、Chromium Views 任务状态悬浮条与鼠标高亮动效、权限弹窗自动移交与 Windows Named Pipe IPC。
2. **Echo Shell 纯内核桌面运行时（`47.39 MB` LZMA `.7z` / `77.73 MB` `.zip`）** — 参照 Electron 架构直接基于 Chromium 159 `//content` + `//ui/views/controls/webview` + `//gin` + `//mojo` 包装出的独立可执行文件 **`echo_shell.exe`**（零 `//chrome` 浏览器 UI 负担），内置 `app://` / `echo://` 本地协议、原生 Win32 托盘与文件/消息对话框、Mojo+Gin 渲染进程安全桥，配套类 Electron Node.js SDK（`app`、`BrowserWindow`、`ipcMain`、`ipcRenderer`、`Tray`、`dialog`、`protocol`）。

---

## Windows x64 实测体积对比（Chromium `159.0.8154.13`）

| 形态 | 核心二进制 | 资源包 | 最终分发压缩包 | 较基线缩减 |
| --- | ---: | ---: | ---: | ---: |
| Chromium 159 基线 (`out/Baseline`) | `chrome.dll` 453.18 MB | `resources.pak` 26.40 MB | `mini_installer.exe` **212.50 MB** | — |
| **精简 AI 浏览器 (`out/Lean`)** | `chrome.dll` **230.95 MB** | `resources.pak` **24.01 MB** | `mini_installer.exe` **92.86 MB** | **-56.30%** |
| **Echo Shell 桌面运行时 (`echo_shell`)** | `echo_shell.exe` **163.68 MB** | `echo_shell.pak` **0.30 MB** | `echo-runtime-win-x64.7z` **47.39 MB** | **-77.70%** |

详细逐文件对比与裁剪清单见 [docs/benchmarks.md](docs/benchmarks.md) 和 [docs/pruning-checklist.md](docs/pruning-checklist.md)。

---

## 三层补丁架构

- `patches/01-chromium159-lean.patch`：通用瘦身层（Official + ThinLTO + Windows `/O1 /clang:-Oz` + Rust `-Copt-level=z` + 仅保留 `zh-CN`/`en-US` 语言包 + 裁剪 VR/OpenXR/WebNN TFLite/Compose/OnDeviceModel/PrintPreview/PDF Ink2/DXC）。
- `patches/02-chromium159-ego-native.patch`：AI 浏览器原生宿主层（`//chrome/browser/ego`，对原仓库仅 2 处 4 行挂载，完整实现 16 个 `globalThis.ego` 契约原语）。
- `patches/03-chromium159-echo-shell.patch`：Echo 桌面运行时层（`//echo_shell`，对原仓库仅 `//BUILD.gn` 1 行挂载，脱离 `//chrome` 直接包装 `//content`）。

---

## 快速构建与运行（Windows x64）

### 环境要求
- Visual Studio 2026（`18.x`）Build Tools（含 **C++ 生成工具 + ATL/MFC**）
- Windows 11 SDK **`10.0.28000.0`** 及以上 + Debugging Tools for Windows
- `depot_tools` 与 Node.js 20+

### 1. 拉取 Chromium 159 并打入三层补丁

```powershell
# 将 Chromium 159.0.8154.13 拉取到 ./src
gclient sync --no-history --revision src@4d790f9eb4c8abe65b8aaa3feba664e7c734ba56

# 一键校验并打入 3 个分层补丁
.\scripts\apply-patches.cmd
```

### 2. 编译与打包

```powershell
# 同时编译精简 AI 浏览器（chrome + mini_installer）与 Echo Shell（echo_shell.exe）
.\scripts\build.cmd lean --target all --jobs 12

# 或只编译 Echo Shell（类 Electron 运行时）
.\scripts\build.cmd lean --target echo --jobs 12

# 打包 Echo 独立运行时（生成 ~47 MB .7z）
powershell -ExecutionPolicy Bypass -File .\scripts\package-echo-runtime.ps1
```

### 3. 运行 Echo 桌面示例 App

```powershell
node .\packages\echo-demo\main.mjs
```

### 4. 运行原生 AI 浏览器 CLI

将 MIT 协议的 `citrolabs/ego-lite` 克隆并构建到 `vendor/ego-lite`（或设置环境变量 `EGO_SDK_DIR`），即可运行：

```powershell
node .\packages\ego-cli\ego-browser.mjs status --launch
node .\packages\ego-cli\ego-browser.mjs skill
node .\packages\ego-cli\ego-browser.mjs nodejs -e "const t = await taskSpace('demo'); const p = t.page('p1'); await p.goto('https://example.com'); console.log(await p.snapshot());"
```

---

## 开源协议

- 仓库自研代码（`packages/`、`scripts/`、`config/`、`docs/`）：**MIT License**
- Chromium 源码补丁（`patches/`）：遵循 Chromium **BSD-3-Clause** 协议
