# AI 浏览器 · Chromium 裁剪模块清单

适用 Windows x64，Chromium 159.0.8154.13，提交 `4d790f9eb4c8abe65b8aaa3feba664e7c734ba56`。范围是有可见窗口、支持网页自动化，且**后续计划复用 `ego (lite)` 架构能力（Spaces 人机隔离工作区、Chrome Profile/扩展/登录态导入、CDP + JS 脚本驱动）**的浏览器。以下候选开关均已在该版本源码中核对在 Windows x64 开源构建下默认启用，实际可构建性、功能兼容性和性能收益仍待逐批编译验证。

## 编译时裁剪（分批试验路线）

下表中的开关值均表示关闭该功能。原则是**优先只通过 GN 开关裁剪，不先物理删 C++ 源码目录**，以便后续移植补丁或同步上游。建议先用 [args.baseline.gn](./args.baseline.gn) 跑通 `out/Baseline` 对照组，再按批次往 [args.gn](./args.gn) 合入开关并逐项定位回归。

| 批次 / 优先级 | 模块 | GN 配置 | 源码依据 | 用户影响与验收 |
|---|---|---|---|---|
| **Batch 1 · 已配置** | 打印预览界面 | `enable_print_preview = false` | [printing/buildflags/buildflags.gni](./src/printing/buildflags/buildflags.gni) | 保留打印后端。用同一页面分别测试 Ctrl+P 系统打印和 CDP 的 `Page.printToPDF`，检查 PDF 页数和中文内容。 |
| **Batch 1 · 首批** | PDF 保存至 Google Drive | `enable_pdf_save_to_drive = false` | [pdf/features.gni](./src/pdf/features.gni) | 用本地保存替代查看器内的 Drive 入口。验证在线 PDF 能打开、搜索、下载到本地。 |
| **Batch 1 · 首批** | PDF 手写批注 | `enable_pdf_ink2 = false` | [pdf/features.gni](./src/pdf/features.gni) | 适合只读文档版本。验证已有批注的文档仍可阅读、缩放、选字和搜索；需要手写签批时保留。 |
| **Batch 1 · 首批** | PDF 冷门动态表单（XFA） | `pdf_enable_xfa = false`（可选 `pdf_enable_v8 = false`） | [third_party/pdfium/pdfium.gni](./src/third_party/pdfium/pdfium.gni) | 去除冷门且历史漏洞较多的 XFA 动态表单（及 PDF 内嵌 JS）；常规报表与电子发票 PDF 不受影响。 |
| **Batch 1 · 首批** | 桌面 OpenXR / VR | `enable_openxr = false`<br>`enable_vr = false` | [device/vr/buildflags/buildflags.gni](./src/device/vr/buildflags/buildflags.gni) | 普通网页自动化与办公可裁，保留 Canvas、WebGL 和截图。用 3D 网页验证 GPU 渲染。 |
| **Batch 1 · 首批** | WebNN 本地 ML 后端 | `webnn_use_tflite = false`<br>`webnn_use_litert = false`<br>`webnn_install_runtime_in_chrome_installer = false` | [services/webnn/features.gni](./src/services/webnn/features.gni) | 去掉默认编入的 TFLite / LiteRT 推理后端与安装器运行时，体积收益高。若不需要网页内 WebNN 本地推理即可裁。 |
| **Batch 2 · 上游 AI 套件** | 内置写作辅助 Compose | `enable_compose = false` | [components/compose/features.gni](./src/components/compose/features.gni) | 与自有 AI / `ego (lite)` 外部 Agent 重叠。验证网页文本框、富文本编辑器及自动填表。 |
| **Batch 2 · 上游 AI 套件** | 设备端翻译 | `enable_on_device_translation = false` | [on_device_translation/buildflags/features.gni](./src/components/on_device_translation/buildflags/features.gni) | 放弃离线翻译与网页端本地翻译 API，由自有 AI 替代。验证离线提示和回退。 |
| **Batch 2 · 上游 AI 套件** | Google Lens 桌面层 | `enable_lens_desktop = false` | [components/lens/features.gni](./src/components/lens/features.gni) | 连带关闭 `enable_lens_overlay_backend`。需单步试编，确认 `//chrome` 下无缺失 `#if` 守卫。 |
| **Batch 2 · 上游 AI 套件** | Screen AI 端侧 OCR 服务 | `enable_screen_ai_service = false` | [services/screen_ai/buildflags/features.gni](./src/services/screen_ai/buildflags/features.gni) | 去掉内置 PDF OCR / 主内容提取的 Screen AI 服务（改由 Agent 读取 DOM/无障碍树或视觉模型处理）。 |
| **Batch 2 · 上游 AI 套件** | 上游端侧模型服务 | `use_on_device_model_service = false`<br>`build_with_model_execution = false` | [services/on_device_model/on_device_model.gni](./src/services/on_device_model/on_device_model.gni)<br>[components/optimization_guide/features.gni](./src/components/optimization_guide/features.gni) | 去掉 Chrome 内置端侧大模型执行栈（连带关闭 `enable_constraints`）。`build_with_model_execution` 建议单独试编验证。 |
| **Batch 3 · 进阶清理** | 旧版 Chrome Apps | `enable_platform_apps = false`<br>`enable_hosted_apps = false` | [extensions/buildflags/buildflags.gni](./src/extensions/buildflags/buildflags.gni) | 仅移除已废弃的传统 Chrome Apps，**完整保留现代扩展系统 (`enable_extensions = true`)**，兼容导入 Chrome 扩展。 |
| **Batch 3 · 进阶清理** | 托管语音识别 / 实时字幕 | `enable_speech_service = false` | [chrome/services/speech/buildflags/buildflags.gni](./src/chrome/services/speech/buildflags/buildflags.gni) | 连带关闭 `enable_browser_speech_service`（Live Caption / SODA）。不影响网页麦克风采集与会议。 |
| **Batch 3 · 进阶清理** | 家长控制（Family Link） | `enable_supervised_users = false` | [components/supervised_user/buildflags.gni](./src/components/supervised_user/buildflags.gni) | Google 家庭监护体系，AI 浏览器无用。需单步试编确认无遗漏守卫。 |
| **Batch 3 · 进阶清理** | 企业 DLP / 水印 / 防截屏 | `enterprise_cloud_content_analysis = false`<br>`enterprise_local_content_analysis = false`<br>`enterprise_data_controls = false`<br>`enterprise_watermark = false`<br>`enterprise_screenshot_protection = false` | [components/enterprise/buildflags/buildflags.gni](./src/components/enterprise/buildflags/buildflags.gni) | 非政企防泄密版可裁（防截屏本身与自动化截图目标冲突）。需逐项试编验证。 |
| **Batch 3 · 进阶清理** | 局域网 mDNS / 设备发现 | `enable_mdns = false` | [net/features.gni](./src/net/features.gni) | 连带关闭 `enable_service_discovery`，去掉局域网设备与投屏发现。 |
| **Batch 3 · 进阶清理** | 安全浏览 RAR 解压 | `safe_browsing_use_unrar = false` | [components/safe_browsing/buildflags.gni](./src/components/safe_browsing/buildflags.gni) | 去掉 `//third_party/unrar`，保留常规 URL 与下载安全检查。 |
| **按场景二选一** | 后台应用模式 | `enable_background_mode = false` | [chrome/common/features.gni](./src/chrome/common/features.gni) | 关掉所有窗口即彻底退出释放内存时关闭它；若希望像 `ego (lite)` 那样关闭可见窗口后 Agent 仍在托盘后台执行，则**保留为 `true`**。 |

> **开源非品牌构建默认已关闭（无需重复配置）**：在 `is_chrome_branded = false` 时，`enable_updater`、`enable_platform_experience`、`enable_update_notifications`、`enable_widevine`、`bundle_widevine_cdm`、`build_with_internal_optimization_guide`、`enable_ml_internal`、`enable_hangout_services_extension`、`enable_lens_desktop_google_branded_features` 默认均为 `false`；`enable_remoting` 不进入 `chrome` / `mini_installer` 产物。
>
> **日常主力浏览器反向提醒**：开源 Chromium 默认 `proprietary_codecs = false`（[build/config/features.gni](./src/build/config/features.gni)）。若需像 `ego (lite)` 一样作为日常主力浏览器播放 H.264 / AAC / MP4 网页视频，后续需按合规要求评估是否开启，而非裁剪。

## 建议保留的模块（复用 `ego (lite)` 红线清单）

| 模块 | 保留原因 | 验收动作 |
|---|---|---|
| Blink、V8、网络服务、Cookie、站点存储 | 动态网页、跨域框架、登录态及 Chrome 数据迁移需要这些能力 | 登录测试站点，在跨域 iframe 里填表，刷新后检查状态 |
| CDP 后端、DOM、无障碍树、输入、截图、Views 窗口框架 | AI 定位控件、JS 脚本执行、Spaces 工作区与后台操作均依赖这些接口 | 用 Playwright / CDP 连接，按角色定位按钮，输入中文、点击、截图 |
| **完整扩展系统（`enable_extensions` / `enable_extensions_core` / `enable_guest_view`）** | 兼容一键导入本机 Chrome 扩展，且内置 PDF 查看器依赖扩展/GuestView 底座 | 导入常用 MV3 扩展并验证弹窗、内容脚本与内置 PDF 查看器正常 |
| **Profile 与会话管理（`enable_session_service`）** | 复用真实 Chrome 登录态、书签、Cookie 与多标签恢复的必需底座 | 验证文件上传、下载、多标签接管、会话恢复与 Profile 数据读取 |
| PDF 查看器（`enable_pdf`）、打印后端（`enable_printing`） | 浏览在线文档与生成网页报告是两个独立能力 | 打开现有 PDF，再从 HTML 通过 CDP 导出一份 PDF |
| GPU 合成、ANGLE、Canvas、WebGL、媒体/WebRTC、WebAuthn | 图表、会议、复杂后台页及反风控浏览器指纹依赖完整渲染与认证链路 | 测图表截图、视频、会议测试页与 Passkey/FIDO2 登录 |
| 沙箱、站点隔离、证书验证、下载保护（`safe_browsing_mode = 1`） | AI 会自动打开并处理外部网页，站点间仍需隔离与基础防护 | 检查沙箱状态、跨站框架隔离和证书错误页 |

## Windows 硬件与外设

下列为候选方案。编译开关可能减少分发文件，需以实际安装包验证。站点策略限制网页访问设备，单独启用策略时不计入包体积节省。驱动、Windows Hello 和系统蓝牙属于操作系统能力。

| 硬件或通道 | 首版建议及实现 | 会影响什么；如何验收 |
|---|---|---|
| XR 头显 | 无沉浸式应用需求时，优先试裁上一表的 OpenXR/VR | 核对基线已启用，裁后用普通 WebGL 网页验证渲染和截图。 |
| USB、HID、串口、低功耗蓝牙 | 办公版可分别限制 WebUSB、WebHID、Web Serial、Web Bluetooth。对应策略为 `DefaultWebUsbGuardSetting`、`DefaultWebHidGuardSetting`、`DefaultSerialGuardSetting`、`DefaultWebBluetoothGuardSetting`，值 2 表示默认阻止。硬件调试版保留所需设备通道 | 影响网页直连仪器、条码设备的专用接口、开发板和 BLE 配网。分别测网页请求设备、普通键鼠输入，以及扫码枪键盘模式。 |
| 摄像头、麦克风、屏幕共享 | 交互版保留用户授权。无人值守配置按需要单独限制 `VideoCaptureAllowed`、`AudioCaptureAllowed`、`ScreenCaptureAllowed` | 影响视频会议、语音输入和桌面共享。禁用网页共享后单独验证 CDP 页面截图；音频播放也单独测试。 |
| 运动、光照等传感器 | 固定桌面办公环境可用 `DefaultSensorsSetting = 2` 拒绝站点访问 | 影响依赖传感器的网站。二合一设备用旋转和触摸场景复测，触摸输入单独保留。 |
| GPU 合成、ANGLE、WebGL、视频硬解 | 保留硬件加速。SwiftShader 软件渲染单列，只有在目标设备固定并完成回退测试后再考虑裁剪 | 在本机、远程桌面和无可用硬件加速的环境中，验证动态图表、视频、中文字体及截图；记录 CPU、GPU 和内存变化。 |
| WebGPU、WebNN、本地 AI 加速 | 与普通 GPU 合成分开评估。云端模型专用版可另做 `use_dawn = false` 实验构建；网页或侧栏需要 WebGPU 推理时保留。WebNN 的 TFLite、LiteRT 后端另审 | 验证第三方网页推理、侧栏推理与回退。WebGPU 和 WebNN 是不同接口，单个后端开关无法代表所有 GPU/NPU 能力。 |
| 指纹、人脸、Windows Hello、FIDO2 安全密钥 | 保留 WebAuthn 登录和系统认证链路；独立配置网页直连 USB/HID 权限 | 分别用平台通行密钥和外接安全密钥登录。网站身份验证、摄像头采集权限是不同流程。 |
| 实体打印机 | 保留基本打印与 PDF 导出，沿用仅关闭打印预览的首版方案 | 普通窗口调用 Windows 打印对话框，另测无界面的 CDP 导出 PDF。 |

硬件实现依据：[图形后端](./src/ui/gl/features.gni)、[WebNN 后端](./src/services/webnn/features.gni)、[外设与传感器策略](./src/components/policy/resources/templates/policy_definitions/ContentSettings)、[音视频采集策略](./src/components/policy/resources/templates/policy_definitions/Miscellaneous)、[屏幕共享策略](./src/components/policy/resources/templates/policy_definitions/ScreenCapture)。本版 Blink Web Smart Card API 的构建条件仅面向 ChromeOS，因此不计入 Windows 裁剪收益；使用智能卡证书的企业登录仍需独立验收。[平台条件](./src/third_party/blink/public/public_features.gni)

## 安装包、内存与启动分别怎么验收

- **安装包**：保留同一提交、相同 Release 参数的对照组。比较 mini_installer.exe 的字节数、安装目录大小。要验证打印预览这第一项，需在对照组恢复默认打印预览。当前 `symbol_level = 0` 主要减少开发调试产物，单独记录构建目录占用。
- **内存**：固定用户配置、页面及等待时间，记录单标签、五标签和关闭最后一个窗口后三种状态的整棵浏览器进程树私有工作集。AI 侧栏与模型在首次使用时再加载，分别测打开侧栏前后差值。
- **启动**：用相同的本地测试页和预置用户配置，记录从启动进程到首个可交互元素出现的时间。冷启动与热启动分开，分别多次测量并报告中位数。先验证按需初始化 AI、后台服务和标签恢复，再判断是否值得删代码。
- **合入条件**：GN 生成和编译成功，目标能力按预期移除，登录、填表、截图、下载和 PDF 回归通过。记录每个候选的实测差值与用户可见影响，再决定是否合入。已默认关闭或未链接进发布包的代码不重复计入节省量。
