# DeltaPane 使用指南

[项目首页](../README.md) · [English](README.en.md) · [安装](#下载与安装) · [演示步骤](#跟着演示试一遍) · [比较方式](#各种比较方式) · [快捷键](#默认快捷操作) · [源码构建](#从源代码运行) · [数据与限制](#数据与限制)

## 下载与安装

[v0.5.0-beta.1 预发布][beta]仅提供 **Apple Silicon Mac（arm64）** 安装包，要求 macOS 12.0 或更高版本。应用使用本机临时签名（ad hoc），未经 Apple Developer ID 签名或公证。macOS 可能阻止首次启动。如需自行构建，见[从源代码运行](#从源代码运行)。

1. 下载 [DeltaPane-v0.5.0-beta.1-macos-arm64.zip][mac-zip] 和 [SHA256SUMS.txt][checksums]，放在同一目录。
2. 在该目录打开终端，运行 `shasum -a 256 -c SHA256SUMS.txt`。确认 ZIP 文件名后显示 `OK` 再安装。
3. 解压 ZIP，将 `DeltaPane.app` 拖入“应用程序”，打开后点“文本 → 打开示例”。

比较、合并和导出都在本机完成。应用无需账号，没有遥测、自动上传或远程更新。最近比较和工作区可能保留本机路径，详见[数据与限制](#数据与限制)。

## 先试一次逐块合并

1. 用内置示例开始，或在左右两栏粘贴文本。源码仓库附有[基线配置](../examples/baseline/service.json)和[修改版配置](../examples/release/service.json)。
2. 用右侧差异地图定位一处改动，按 F7 继续。忽略空白和换行符只改变比较规则，合并仍复制源块原文。切换到“JSON”可按字段检查同一对输入。
3. 选择合并到左侧或右侧，核对预览后确认。目标编辑区会更新，此时可以撤销。**保存需要单独确认目标路径。** 原文件的磁盘指纹发生变化时，应用拒绝覆盖。请另存或重新读取。
4. 若要核对开发分支，点“Git 历史 → 分支比较”，选择本地仓库和两个分支。筛选项目中的变更文件，双击某一行进入双栏，或选定共同基准后打开三方合并。结果使用独立副本，原工作树保持不变。

## 跟着演示试一遍

在“文本”模式下，左侧打开[基线 RetryPolicy.ts](../examples/code/baseline/RetryPolicy.ts)，右侧打开[修改版 RetryPolicy.ts](../examples/code/release/RetryPolicy.ts)。点“折叠相同行”即可看到[首页截图](images/workspace.png)中的紫色箭头。

1. **追踪移动的代码块。** 点“移动 1 块”，选择“右 19–20”。紫色箭头从左侧第 13 行指向右侧第 19 行，两处都是 `retryable` 函数。
2. **只合并重试间隔。** 在两边第 9 行分别选中 `250` 和 `400`，点“比较选区 → 预览合并到右侧 → 确认合并”。若第 9 行已折叠，点省略条展开。右侧 `delayMs` 变成 `250`，上方的 `attempts` 仍为 `5`。按 ⌘Z 可恢复。
3. **按主键比较 JSON。** 新建标签，把[两组服务器记录](JSON.md#按主键匹配数组)分别粘贴到左右两栏。切换到“JSON”，在“数组主键”中输入 `id` 并点“应用”。原先按下标比较的 6 处差异变成 1 项移动和 1 处字段修改。点 `/0/port`，可看到上海记录移到第三项，端口从 `8080` 改为 `8443`。

点“行对齐”可手动指定对应行。摘要栏的 **T** 图标可以调整字体、字号、Tab 宽度、上下文和连接线。[20 秒演示](images/demo.gif)使用深色主题、18 px 字号和 0 行上下文。详见[编辑器使用说明](EDITOR.md)。

## 工作区与原生菜单

- **调整标签顺序**　左右拖动标签，看蓝色插入线决定落点。也可使用 macOS 的“窗口”菜单。点标签栏的回转箭头或按 ⇧⌘T，按原位置重新打开上次关闭的标签。
- **选择恢复范围**　按 ⇧⌘O 打开“最近与工作区”。“最近关闭”列出本窗口最近关闭的 16 个标签。关闭“启动时恢复上次工作区”会清除自动记录，手动保存的工作区仍然保留。未保存修改需要单独保存。
- **自定义快捷键**　点右上角键盘图标或按 ⌘,。可按命令或按键查找，点键位录制新组合。保存后，应用各窗口的快捷键和原生菜单提示同步更新。
- **从访达跨目录比较**　右键选择“服务 → DeltaPane：设为左侧”，再对另一个文件或目录选择“DeltaPane：与左侧比较”。也可在应用内点“选择右侧…”。详见 [Finder 服务说明](FINDER.md)。

## 各种比较方式

| 任务 | 操作与边界 |
| --- | --- |
| [多窗口和标签](WORKSPACE.md) | 每个原生窗口最多 8 个标签。将标签向上或向下拖离标签栏，可在新窗口从磁盘重开。仅适用于有可恢复路径、没有未保存编辑和撤销或重做记录的标签。超过加载数量或文本量软预算时，符合条件的后台文本或分页标签可休眠。 |
| [源码比较与查找替换](EDITOR.md) | 支持 C#、Vue、Python、Java、Rust、SQL 和 XML 等语法高亮。可忽略大小写、空行、所选语法的注释或命中正则的整行。当前侧支持普通文本与正则查找。替换一处或全部都先预览，确认后可一次撤销。 |
| [Git 文件历史与分支比较](HISTORY.md) | 单文件最多列出 200 条记录，尝试跨重命名追溯。分支比较按整个项目列出改动，可从最多 100 个共同祖先中选择三方基准。需要本机 Git，不拉取远程对象，不切换分支。 |
| [按主键比较表格](FORMATS.md) | CSV、TSV 和 XLSX 默认按坐标比较，也可用首行表头配对列，用唯一且非空的主键值配对行。分别显示行列增删、移动和对应单元格的修改。公式只读，不执行宏或重算。 |
| [双栏目录树](FOLDERS.md) | 展开两侧目录，逐个文件指定同步方向，每个方向单独预览和确认。折叠或筛选后仍可能有已选的隐藏项。可在本机收藏目录对和排除规则。同步先备份再写入，备份支持核对回执、选择性恢复和归档。 |
| [图片与 ZIP](FORMATS.md) | 从“更多比较”打开只读视图。PNG、JPEG、WebP、BMP 支持并排、叠加和像素容差。ZIP 按成员路径和解压后字节摘要比较，可预览小型文本成员，不落盘解压。 |
| [三方会话与磁盘对照](THREE_WAY.md) | 在“三方合并”载入示例，逐行选取、手改并检查 JS、TS、JSX、TSX 或 JSON 语法。整份结果需预览确认。新建的 `.dpane` 明文文件含三份输入和决定，也可读取旧版 `.dforge`。恢复到无路径副本后重新确认决定，可指定当前磁盘文件只读对照，草稿保持原样。 |
| [大文件与 Hex](LARGE.md) | 分段对齐针对重复日志、长插入和乱序区间改进。支持跨页双向查找、按行号或字节跳转，以及确认后向新文件流式导出原始字节。乱序内容可能显示为删除和新增。 |
| [JSON 字段](JSON.md) | 忽略对象键顺序，区分缺失和 `null`。数组默认按下标配对，也可配置 `id` 等主键，分别审阅记录移动和字段修改。重复键和超过 128 层的嵌套会被拒绝。 |

**文本与 JSON 的磁盘提醒。** 活动标签分别检查左右文件。若磁盘内容改变或文件无法访问，可选择“重新加载”或“忽略本次”。提醒不会自动替换编辑区内容，忽略提醒也不会跳过保存时的指纹检查。

**离线 HTML 报告。** 文本、目录、图片、表格和 ZIP 视图都可点“报告”。先预览，再选择尚不存在的 `.html` 或 `.htm` 路径，最后点“确认新建”。默认隐藏文件路径，正文、表格内容、图片或摘要仍可能包含敏感信息，分享前请逐项检查。目录备份的 JSON 审阅报告另含完整路径和回执。

### 用示例试验比较规则

- 在文本比较选项中勾选“忽略注释”，再选注释类型。C 系风格使用 `//` 和 `/* */`，Python 风格使用 `#`，SQL 使用 `--` 和 `/* */`，XML 使用 `<!-- -->`。输入 `^DEBUG ` 可忽略以该前缀开头的日志行。注释识别是词法近似，逐块合并会复制所选原文中的行内注释。
- 打开 `examples/table/基线参数.csv` 和 `examples/table/发布参数.csv`。切换为“按主键”，选择“参数”列。“模块”列存在重复值，不适合用作唯一标识。

在 macOS 可将文件拖到窗口。安装应用包后，若 Finder 已注册服务，也可在“服务”中选“使用 DeltaPane 比较”。可选一至三个文件或一至两个目录。传入三份文件时依次为共同基准、左侧、右侧，请核对顺序。

目录练习可选择 `examples/baseline` 与 `examples/release`。扫描按大小及 BLAKE3 比较普通文件，只读取符号链接的目标路径，不沿链接递归。排除项用分号分隔，`*.log` 匹配任意层级，`node_modules/` 仅匹配目录，`/build/` 限定根目录，`src/**/*.tmp` 按相对路径匹配。同步保留目标独有文件，备份归档不释放空间。

## 默认快捷操作

| 操作 | macOS | Windows / Linux 键位 |
| --- | --- | --- |
| 新建窗口、将当前标签移至新窗口 | ⌘⇧N、⌘⇧M | Ctrl+Shift+N、Ctrl+Shift+M |
| 新建、关闭标签 | ⌘T、⌘W | Ctrl+T、Ctrl+W |
| 下一个、上一个标签 | Ctrl+Tab、Ctrl+Shift+Tab | Ctrl+Tab、Ctrl+Shift+Tab |
| 恢复关闭的标签 | ⇧⌘T | Ctrl+Shift+T |
| 键盘快捷键设置 | ⌘, | Ctrl+, |
| 最近与工作区 | ⌘⇧O | Ctrl+Shift+O |
| 打开、保存所选侧、另存为 | ⌘O、⌘S、⌘⇧S | Ctrl+O、Ctrl+S、Ctrl+Shift+S |
| 查找、文本替换 | ⌘F、⌘⌥F | Ctrl+F、Ctrl+H |
| 下一匹配、上一匹配、停止 | Enter、Shift+Enter、Esc | Enter、Shift+Enter、Esc |
| 下一处、上一处差异 | F7、Shift+F7 | F7、Shift+F7 |
| 预览合并到左侧、右侧 | Option+←、Option+→ | Alt+←、Alt+→ |
| 撤销、重做 | ⌘Z、⌘⇧Z | Ctrl+Z、Ctrl+Shift+Z |
| 文本、目录、JSON | ⌘1、⌘2、⌘3 | Ctrl+1、Ctrl+2、Ctrl+3 |
| 三方合并、大文件与 Hex | ⌘4、⌘5 | Ctrl+4、Ctrl+5 |
| 三方模式下恢复、保存会话 | ⌘O、⌘S | Ctrl+O、Ctrl+S |
| 确认当前冲突预览 | ⌘Enter | Ctrl+Enter |
| 循环切换工作区域 | F6、Shift+F6 | F6、Shift+F6 |

## 从源代码运行

DeltaPane 使用 Rust、Tauri 2、React、TypeScript 和 CodeMirror 构建。开发环境需要 Rust、Node.js、npm 和 Git。锁定依赖要求 Rust 1.97 或更高版本，实测使用 Rust 1.101.0 和 Node.js 24.12.0。macOS 安装 Xcode Command Line Tools。Windows 需 MSVC、Windows SDK 和 WebView2，Linux 需 WebKitGTK 4.1、GTK 和编译工具。详见 [Tauri 桌面环境](https://v2.tauri.app/start/prerequisites/)。首次安装工具及获取依赖通常需要网络。

```sh
npm ci
npm run tauri dev
```

请从 Tauri 入口运行，单独启动 Vite 无法调用 Rust 文件系统命令。在 Apple Silicon Mac 上运行 `npm run package:macos` 可生成临时签名的应用、ZIP 压缩包和校验清单，输出在 `target/release/bundle/macos/`。详见[各平台构建说明](PLATFORMS.md)。

构建 Mac 应用包后，可用[命令行启动脚本](CLI.md)直接打开输入。每次调用会请求 macOS 启动独立应用实例。若电脑上装有多个版本，可用 `DELTAPANE_APP` 指明应用包。

```sh
scripts/deltapane examples/baseline examples/release
scripts/deltapane "examples/table/基线参数.csv" "examples/table/发布参数.csv"
```

DeltaPane 自有代码采用 [MIT 许可](../LICENSE)。界面使用 Lucide 图标（ISC），其中源自 Feather 的部分保留 MIT 许可。详见[第三方声明](../THIRD_PARTY_NOTICES.md)。

## 验证与维护

[项目概览](../PRODUCT.md) · [架构](../ARCHITECTURE.md) · [设计指南](../DESIGN.md) · [贡献说明](../CONTRIBUTING.md) · [安全问题反馈](../SECURITY.md)

原生桌面测试覆盖 Apple Silicon Mac。早期 Ubuntu ARM64 核心测试及旧版安装测试见[平台记录](PLATFORMS.md)。当前预发布没有 Windows 或 Linux 桌面验证结果。

```sh
cargo fetch --locked
npm run verify:native
node scripts/translations.mjs --check
cargo run --release --locked -p deltapane-core --example session_reorder_bench
cargo run --release --locked -p deltapane-core --example session_stream_bench -- 2000000
cargo run --release --locked -p deltapane-core --example bench -- 500000
cargo run --release --locked -p deltapane-core --example directory_bench
```

- [完整回归测试](PLATFORMS.md)需要本地 Chrome 或 Playwright Chromium。`npm run test:desktop` 在真实临时文件上运行生产前端与 Rust 测试适配器，用本地消息代替 Tauri IPC 和原生选择器。原生窗口、输入法和读屏结果单独记录在 [测试报告](../TEST_REPORT.md) 与 [可访问性说明](ACCESSIBILITY.md)。
- 设置 `DELTAPANE_BENCH_PAGED=1` 可扩大分段交互测试，`DELTAPANE_BENCH_LINES=500000` 可将常规编辑器测试扩大至每侧 50 万行。Rust 基准自行生成并核验临时文件，编译、文件缓存及系统负载会影响测量。
- 修改界面文案后运行 `node scripts/translations.mjs` 更新 [翻译目录](TRANSLATIONS.md)。德语和阿拉伯语仅用于布局压力测试。依赖变更后用 `npm run licenses` 重建清单，审阅 [第三方声明](../THIRD_PARTY_NOTICES.md)，再运行 `npm run licenses -- --check`。

## 数据与限制

- 新建三方会话使用 `.dpane`，仍可打开旧版 `.dforge`，已有目录备份也可继续核对和恢复。
- 最近比较默认开启，最多 16 条。最近记录、主窗口自动恢复、手动保存的工作区和目录收藏分别保存在本机。记录可包括完整路径、排除规则与用于忽略整行的表达式。恢复时重新读盘，不会恢复未保存文本、Git 副本或冲突决定。共用电脑上可分别关闭最近记录和自动恢复，单独清除手动工作区和目录收藏。请妥善保管三方会话、备份及报告。
- 自动识别 UTF-8、带 BOM 的 UTF-8 和 UTF-16，以及可无损往返的 GB18030（含常用 GBK）。无标记旧编码可能有歧义，可从底栏指定编码重读。原路径保存保留原编码，另存到新路径默认 UTF-8。
- 常规文本打开遇到超过 32 MiB、单行超过 256 KiB 或超过 200 万行的输入会转入只读分段查看。普通编辑器硬限制为每侧 128 MiB、200 万物理行，完整内容和撤销记录占用内存。极长行或高密度变化可能缩减行内高亮。二进制支持只读指纹与 Hex。
- 同目录临时文件、指纹校验和建议锁降低覆盖风险。无法保证保留所有扩展属性、ACL 或硬链接关系，也无法完全阻止外部进程并发修改。重要数据请保留独立备份。

[beta]: https://github.com/xielingjun/DeltaPane/releases/tag/v0.5.0-beta.1
[mac-zip]: https://github.com/xielingjun/DeltaPane/releases/download/v0.5.0-beta.1/DeltaPane-v0.5.0-beta.1-macos-arm64.zip
[checksums]: https://github.com/xielingjun/DeltaPane/releases/download/v0.5.0-beta.1/SHA256SUMS.txt
