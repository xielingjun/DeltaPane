# DeltaPane 0.3.0 第三阶段验收记录

2026-12-29 · Apple M4 · 16 GiB · macOS 27.2.1 arm64 · Rust 1.101.0 · Node 24.12.0

## 验收结论

Apple Silicon Mac 本机程序已构建并启动，窗口载入三份独立 TypeScript 测试文件，显示两处冲突和两处单侧变更。Ubuntu 24.04 ARM64 在隔离容器内完成编译、原生 WebView 渲染、deb 安装与启动。Windows 11 暂未实机验收。未上传构件或发布 GitHub。

| 检查 | 实际结果 |
| --- | --- |
| Mac Rust 工作区 | 85 项通过，0 失败，0 忽略。格式检查、Clippy 全目标拒绝警告模式通过 |
| TypeScript 与生产前端 | 18 项 Node 单元测试通过。TypeScript 检查与 Vite 构建通过 |
| 浏览器与 Rust 集成 | Chromium 159.0.8154.113，21 条 PASS 记录，含界面审计及性能用例。未发现浏览器错误或外部 HTTP 请求 |
| 可访问性 | 六种界面 × 两种语言 × 深浅主题 × 两种窗口，共 48 组，axe 所选规则报告 0 违规、0 待核查。复测原生键盘和 VoiceOver，试验后已关闭 |
| Ubuntu 24.04 ARM64 | GNU 工具链工作区 85 项通过，另用 musl 工具链通过 81 项核心测试。两套用例重叠，不合计 |
| 依赖与界面 | 核对 400 个 Cargo 和 158 个 npm 锁定条目，生成 237 个声明段，0 个未解决条目。Impeccable 对本轮检查的十个界面文件未报问题 |

## 验证方法与关键行为

- **Mac** 使用 Tauri Release 二进制，确认 arm64、版本 0.3.0、应用及 ZIP 解包后的 `codesign --verify --deep --strict` 均通过。采用本机临时签名，未使用 Apple Developer ID 签名或公证。在系统设置中临时开启旁白，验证 F6 焦点、F7 和 Shift+F7 冲突导航及逐行选择对话框。已复核旁白关闭、三个输入的 SHA-256 均未改变。语法检查对当前候选结果给出“未发现语法问题”。没有逐句核听全部语音。
- **三方恢复** 在临时目录写入一份已确认决定和一份手改草稿，取消新建时无文件。确认生成 .dpane 后改动一份原文，重建前端页面并打开会话。恢复先显示预览，两个决定都需重新确认。合并结果另存到新路径，外部修改、其他原件与会话均未被覆盖。空文本也能正确恢复。另测超限、损坏、符号链接及同名目标拒绝。
- **逐行和诊断** 覆盖混合选择、删除、手工输入、定位语法问题、返回修改、警告后继续预览及取消。Lezer 仅检查 JS、TS、JSX、TSX 和 JSON 语法，可能漏报或误报，不执行代码或类型检查。检查上限为 1,048,576 个 UTF-16 码元，最多 25 条诊断。会话包含三份明文，JSON 载荷上限 32 MiB。
- **大文件** 覆盖插入后跨页对齐、跨读块检索、反向搜索、24 MiB 数据上中止 Hex 检索、范围与整文件导出、取消和同名保护。导出仅新建，复制时再次核验摘要。行锚点窗口有限，超长连续插入和重复行可能使差异扩大。
- **目录** 覆盖缺回执、回执与内容不符、选择性恢复、Unix 权限变化和回退、保护与解除、可逆归档、拒绝覆盖。归档不释放空间，逐文件写入不能保证整批原子性。普通模式位之外的 ACL、所有者及扩展属性未完整迁移。
- **回归** 包含中文与 GB18030、UTF-16、CRLF、空文件、二进制、符号链接、嵌套目录、排除和取消、8,000 条 JSON 主键记录、字段移动、写前外部变动、撤销重做与补丁验证。集成套件调用真实 Rust 核心、访问真实临时文件，以测试适配器提供 IPC 和文件选择结果。浏览器回归没有替代原生系统交互检查。
- **Ubuntu** 在 Apple Silicon 的 Ubuntu 24.04 ARM64 容器中，断开测试容器网络后以普通用户启动 WebKitGTK 4.1 和 Xvfb。使用 dpkg-deb 构建本地测试包，安装后执行 dpkg --verify，无缺失。安装版成功打开父目录长度 452 UTF-8 字节的三份中文文件，显示三栏和两处冲突。虚拟显示使用软件渲染，未覆盖完整 GNOME、Wayland、硬件加速、原生拖放、输入法或 Orca。Windows 11、连接点和 NVDA 仍待验证。

## 性能实测

数据写入临时文件，时间不含文件生成。单机样本受文件缓存和系统负载影响。Rust 基准与前端交互分别计时。

| 场景 | 实测 |
| --- | --- |
| 跨页插入与删除 | 左 160,000,025 B，右 160,009,945 B。右侧插入 500 行并在中部删除 1 行。Rust Release 首批 96 条 0.639 ms，完成索引对齐 180.862 ms，共 2,000,501 个对齐行 |
| 显示与内存 | 51 次随机定位并读页中位 0.190 ms，P95 0.210 ms。独立基准进程峰值 RSS 10,600,448 B，未计 WebView |
| 末尾查找和导出 | 文本 287.881 ms，Hex 98.449 ms。64 MiB 范围预览 34.361 ms，实际写入和校验 51.279 ms。另行读回摘要一致 |
| 分段界面 | 每侧约 158 MB。最终回归打开到首批 DOM 200 ms，F7 到末尾变更 1,284 ms，跳转到第 276,383 行 29 ms，双栏 192 个分段行元素 |
| 常规编辑器 | 每侧 50 万行，3,701 ms，包括新建浏览器页面、资源加载和 Debug 适配器。双栏共渲染 72 个行元素 |
| 目录增量复测 | 每侧 1,000 个中文文件及 64 MiB 二进制文件。三次全扫 99.66 / 93.37 / 92.30 ms，增量 7.11 / 7.36 / 6.62 ms，各复用 2,001 个哈希 |

## 复现

在项目根目录准备锁定依赖、Chrome 或 Playwright Chromium 和 Git。下面的命令适用于 macOS。另见源码中的 docs/LARGE.md、docs/THREE_WAY.md、docs/FOLDERS.md、docs/ACCESSIBILITY.md 与 docs/PLATFORMS.md。

```sh
DELTAPANE_BENCH_PAGED=1 DELTAPANE_BENCH_LINES=500000 npm run verify:native -- --bundle
cargo build --locked --release -p deltapane-core --example session_stream_bench
/usr/bin/time -l target/release/examples/session_stream_bench 2000000
DELTAPANE_BENCH_FOLDERS=1 cargo test --release --locked -p deltapane-core --test folder_performance -- --nocapture
```

下一阶段优先补齐系统拖放、中文输入法及读屏复核，扩展复杂重排与重复日志的基准，并支持在恢复会话时对照磁盘新版本。完整安排见源码中的 ROADMAP.md。
