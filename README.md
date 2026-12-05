# Echo-Chromium

[English](README.md) | [简体中文](README.zh-CN.md)

**One pruned Chromium 159 kernel, two native desktop targets:**

1. **Lean AI Agent Browser (`92.86 MB` Windows x64 `mini_installer.exe`)** — Full Chromium 159 browser (Manifest V3 extensions, Profiles, PDF, WebGL/ANGLE/SwiftShader, Site Isolation) with an in-process native C++ AI host (`//chrome/browser/ego`) featuring privileged CDP (no `--remote-debugging-port`), isolated TaskSpaces, native AX snapshots, Views status pill & mouse highlight overlay, and automatic permission-prompt handoff.
2. **Echo Shell Desktop Runtime (`47.39 MB` LZMA `.7z` / `77.73 MB` `.zip`)** — An Electron-style desktop app runtime (`echo_shell.exe`) built directly on Chromium 159 `//content` + `//ui/views/controls/webview` + `//gin` + `//mojo` with **zero `//chrome` UI bloat**, custom `app://` / `echo://` local protocol, native Win32 Tray & File Dialogs, and an Electron-compatible Node.js SDK (`app`, `BrowserWindow`, `ipcMain`, `ipcRenderer`, `Tray`, `dialog`, `protocol`).

---

## Verified Windows x64 Benchmarks (Chromium `159.0.8154.13`)

| Build Target | Core Binary | Resource Pak | Redistributable Archive | vs Baseline |
| --- | ---: | ---: | ---: | ---: |
| Chromium 159 Baseline (`out/Baseline`) | `chrome.dll` 453.18 MB | `resources.pak` 26.40 MB | `mini_installer.exe` **212.50 MB** | — |
| **Lean AI Browser (`out/Lean`)** | `chrome.dll` **230.95 MB** | `resources.pak` **24.01 MB** | `mini_installer.exe` **92.86 MB** | **-56.30%** |
| **Echo Shell Runtime (`echo_shell`)** | `echo_shell.exe` **163.68 MB** | `echo_shell.pak` **0.30 MB** | `echo-runtime-win-x64.7z` **47.39 MB** | **-77.70%** |

See [docs/benchmarks.md](docs/benchmarks.md) and [docs/pruning-checklist.md](docs/pruning-checklist.md) for the full artifact breakdown and GN flags.

---

## Architecture

```text
Chromium 159.0.8154.13 (Pinned Commit 4d790f9eb4c8abe65b8aaa3feba664e7c734ba56)
  │
  ├── patches/01-chromium159-lean.patch        (Official ThinLTO, Win /O1 /clang:-Oz,
  │                                             Rust -Copt-level=z, zh-CN/en-US locales,
  │                                             VR/WebNN/TFLite/Compose/PrintPreview/DXC pruned)
  │
  ├── patches/02-chromium159-ego-native.patch  (//chrome/browser/ego — 16 globalThis.ego
  │     └── packages/ego-cli/                   primitives, in-process DevToolsAgentHost,
  │                                             Views overlay, Named Pipe IPC)
  │
  └── patches/03-chromium159-echo-shell.patch  (//echo_shell — zero //chrome dependency,
        ├── packages/echo-sdk/                  views::WebView BrowserWindow, app:// protocol,
        └── packages/echo-demo/                 Mojo + Gin frozen window.ipcRenderer, Win32 Tray/Dialog)
```

---

## Repository Layout

- `config/` — `args.lean.gn` (pruned Official x64) and `args.baseline.gn` (unpruned Release x64).
- `patches/` — Three clean, composable `git apply` patches (each verified with `git apply --check --reverse`).
- `packages/echo-sdk/` — Electron-compatible Node.js SDK driving `echo_shell.exe`.
- `packages/echo-demo/` — Desktop demo app using `app://app/index.html`, frameless controls, Mojo IPC, native file dialog, and system tray.
- `packages/ego-cli/` — Windows Named Pipe bridge to MIT `citrolabs/ego-lite` (`ego-browser`) SDK + Chrome profile importer.
- `scripts/` — Relative-path patch, build, benchmark, and packaging scripts.

---

## Quick Start (Windows x64)

### Prerequisites
- Visual Studio 2026 (`18.x`) Build Tools with **C++ Build Tools + ATL/MFC**
- Windows 11 SDK **`10.0.28000.0`** (or newer) + Debugging Tools for Windows
- `depot_tools` and Node.js 20+

### 1. Fetch Chromium 159 & Apply Layered Patches

```powershell
# Clone Chromium 159.0.8154.13 into ./src (pinned revision)
gclient sync --no-history --revision src@4d790f9eb4c8abe65b8aaa3feba664e7c734ba56

# Apply all 3 layered patches cleanly
.\scripts\apply-patches.cmd
```

### 2. Build Both Targets (or Either One)

```powershell
# Build Lean AI Browser (chrome + mini_installer) AND Echo Shell (echo_shell.exe)
.\scripts\build.cmd lean --target all --jobs 12

# Or build only Echo Shell (~47 MB runtime)
.\scripts\build.cmd lean --target echo --jobs 12

# Package standalone Echo Shell runtime (.7z / .zip)
powershell -ExecutionPolicy Bypass -File .\scripts\package-echo-runtime.ps1
```

### 3. Run the Electron-Style Echo Demo App

```powershell
node .\packages\echo-demo\main.mjs
```

### 4. Use the Native AI Browser CLI

Clone and build the MIT `citrolabs/ego-lite` SDK into `vendor/ego-lite` (or set `EGO_SDK_DIR`), then:

```powershell
node .\packages\ego-cli\ego-browser.mjs status --launch
node .\packages\ego-cli\ego-browser.mjs skill
node .\packages\ego-cli\ego-browser.mjs nodejs -e "const t = await taskSpace('demo'); const p = t.page('p1'); await p.goto('https://example.com'); console.log(await p.snapshot());"
```

---

## License

- First-party code (`packages/`, `scripts/`, `docs/`, `config/`): **MIT License**.
- Chromium source patches (`patches/`): **BSD-3-Clause** (Chromium License).
