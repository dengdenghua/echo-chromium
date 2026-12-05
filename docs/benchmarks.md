# Verified Build Benchmarks (Chromium 159.0.8154.13, Windows x64)

All measurements below were captured from clean, completed Release x64 builds on Windows 11 (VS 2026 `18.12.1` / MSVC `14.52`, Windows 11 SDK `10.0.28000.0`).

## 1. Progressive Pruning of Full Browser (`mini_installer.exe`)

| Stage | `mini_installer.exe` | `chrome.dll` | `resources.pak` | Notes |
| --- | ---: | ---: | ---: | --- |
| Baseline (Release x64, non-official) | 212.50 MB | 453.18 MB | 26.40 MB | Unpruned reference (`config/args.baseline.gn`) |
| Batch 1 GN pruning | 209.97 MB | 447.00 MB | 24.47 MB | Print Preview, PDF Ink2/XFA/Drive, VR/OpenXR, WebNN TFLite/LiteRT off |
| Official + ThinLTO + Batch 2 | 128.92 MB | 331.42 MB | 24.01 MB | `is_official_build=true`, Compose/OnDeviceModel/TranslateGenders off |
| + `zh-CN`/`en-US` locales & DXC off | 116.63 MB | 331.42 MB | 24.01 MB | `dawn_use_built_dxc=false`, pruned 50+ unused locales in `chrome.release` |
| + Win `/O1 /clang:-Oz` & Rust `-Copt-level=z` | **92.79 MB** | **230.91 MB** | **24.01 MB** | Patched `build/config/compiler/BUILD.gn` to honor `optimize_for_size` on Windows |
| **+ Native `//chrome/browser/ego` Host** | **92.86 MB** | **230.95 MB** | **24.01 MB** | **+0.07 MB overhead** for 2,764 lines of native C++ AI host + Views overlay |

## 2. Echo Shell Pure Desktop Runtime (`echo_shell.exe`, Zero `//chrome`)

| Artifact | Size |
| --- | ---: |
| `echo_shell.exe` | 163.68 MB |
| `echo_shell.pak` | 0.30 MB |
| `icudtl.dat` | 10.19 MB |
| `v8_context_snapshot.bin` | 0.68 MB |
| `d3dcompiler_47.dll` | 4.53 MB |
| `vk_swiftshader.dll` | 3.79 MB |
| `vulkan-1.dll` | 0.79 MB |
| `libEGL.dll` + `libGLESv2.dll` | 0.76 MB |
| **Total Uncompressed Runtime** | **184.72 MB** |
| **Standard ZIP (`echo-runtime-win-x64.zip`)** | **77.73 MB** |
| **LZMA 7z (`echo-runtime-win-x64.7z`, `-mx=9`)** | **47.39 MB** |
