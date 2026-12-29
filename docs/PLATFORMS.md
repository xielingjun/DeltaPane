# 构建、打包与平台验证

[v0.5.0-beta.1](https://github.com/xielingjun/DeltaPane/releases/tag/v0.5.0-beta.1) 仅提供 Apple Silicon Mac 的 ZIP 包。Windows、Linux 的步骤供本地构建和复验使用。首次获取依赖、打包工具或运行时可能联网，应用默认离线运行。

| 平台 | 现有验证记录 |
| --- | --- |
| macOS arm64 | [Mac 原生操作和测试记录](../TEST_REPORT.md)覆盖双栏代码比较、标签恢复、菜单与访达服务等。本次预发布采用临时签名，未经 Apple 公证。 |
| Ubuntu 24.04 arm64 | [0.3.0](TEST_0.3.0.md) 曾在隔离容器中通过 deb 安装和 Xvfb 下的 WebKitGTK 启动测试。[0.4.0](TEST_0.4.0.md) 和 [0.5.0 开发阶段](../TEST_REPORT.md) 的 Ubuntu 记录仅覆盖 Rust 核心。此预发布没有经过验证的 Linux 桌面包。 |
| Windows 11 | 此预发布尚未在 Windows 上验证安装器或原生桌面交互。 |

## 共用检查

准备 Git、Node.js 24、npm、Rust stable、rustfmt 和 Clippy。锁定的 `cargo-platform 0.3.5` 要求 Rust 1.97 或更高版本。实测使用 Rust 1.101.0 和 Node.js 24.12.0。浏览器检查需要本机 Chrome 或匹配版本的 Playwright Chromium。Linux 环境无可用 Chrome 时可先执行 `npx playwright install chromium`。

在项目根目录运行以下命令。依赖许可检查需要其他目标平台的依赖元数据，因此保留不带目标筛选的 `cargo fetch --locked`。

```sh
npm ci
cargo fetch --locked
npm run verify:native
```

`verify:native` 依次检查格式、Rust 工作区全部目标、Clippy、Node 测试、生产前端、Chromium 与 Rust 联合回归、依赖许可与翻译目录。浏览器回归使用本地测试桥，原生窗口、系统输入和读屏仍需单独检查。

要在全部检查通过后构建本机测试包，可将最后一条换成 `npm run verify:native -- --bundle`。该选项在 macOS 上为应用临时签名，不生成预发布 ZIP。以下命令均在对应目标系统上执行。

[Desktop CI](../.github/workflows/ci.yml) 在推送到 `main` 或发起拉取请求时检查 macOS、Windows 和 Ubuntu。手动运行时可选择生成保留 7 天的测试包。测试包不会自动发布到 Releases，原生桌面交互的验证范围见上表。

## Apple Silicon macOS

安装 Xcode Command Line Tools 和 arm64 Rust 工具链。预发布打包脚本会检查 `APPLE_*` 环境变量，发现已设置的非空值时会停止，以免带入正式签名或公证凭据。运行以下命令生成与本仓库版本对应的分发文件。

```sh
npm run package:macos
bundle=target/release/bundle/macos
app="$bundle/DeltaPane.app"
codesign --verify --deep --strict --verbose=2 "$app"
file "$app/Contents/MacOS/deltapane"
(cd "$bundle" && shasum -a 256 -c SHA256SUMS.txt)
```

`package:macos` 在 Rust 构建时重映射本机路径，核对架构和许可文件，临时签名后复验解压副本并比对可执行文件。默认在 `target/release/bundle/macos/` 生成 `DeltaPane.app`、`DeltaPane-v0.5.0-beta.1-macos-arm64.zip` 和 `SHA256SUMS.txt`。如设置了 `CARGO_TARGET_DIR`，请将上述命令中的 `target` 替换为对应目录。校验清单可用于核对压缩包字节。临时签名不包含 Apple Developer ID 身份，macOS 可能阻止首次启动。

在同一终端中，可用以下命令按共同基准、左侧、右侧的顺序打开三份示例。要在内存里练习，请在应用内选择“三方合并 → 载入示例”。

```sh
open -n "$app" --args "$PWD/examples/three/base/service.ts" "$PWD/examples/three/local/service.ts" "$PWD/examples/three/incoming/service.ts"
```

需要 Developer ID 签名的发行者应使用独立流程。可用 `APPLE_SIGNING_IDENTITY` 指定钥匙串中的 Developer ID Application 身份，按 [Tauri macOS 签名指南](https://v2.tauri.app/distribute/sign/macos/) 配置公证凭据后运行 `npm run tauri build -- --bundles app,dmg`。公证会将构件发送给 Apple。用 `codesign --verify --deep --strict` 与 `xcrun stapler validate` 分别复核签名及公证票据。避免对正式签名的产物再次执行临时签名。

## Windows 11

安装 MSVC C++ Build Tools、Windows SDK、WebView2、Git for Windows 和 MSVC Rust 工具链。按 [Tauri 环境说明](https://v2.tauri.app/start/prerequisites/) 准备依赖，在 PowerShell 运行上方共用检查。单独打包可运行 `npm run tauri build -- --bundles nsis`。安装器在 `target/release/bundle/nsis`。项目使用 WebView2 离线安装方式，首次构建可能下载对应架构的运行时。请预留空间并在断网测试机检查安装过程。

正式构建可在单独受控的本地 Tauri 配置中设置 `bundle.windows.certificateThumbprint`、`digestAlgorithm` 和由证书服务商提供的 `timestampUrl`。通过 `npm run tauri build -- --bundles nsis --config C:\build\windows-signing.json` 应用，按 [Tauri Windows 签名指南](https://v2.tauri.app/distribute/sign/windows/) 选择合适的签名提供方。用 `Get-AuthenticodeSignature -FilePath <安装包实际路径>` 复核证书。时间戳请求可能联网，证书及口令不能加入源码包。

## Ubuntu 24.04

在具有桌面会话的机器上安装编译工具、WebKitGTK 4.1 等 [Linux 构建依赖](https://v2.tauri.app/start/prerequisites/)，再运行共用检查。Tauri 的常规构建命令为 `npm run tauri build -- --bundles deb`。在 `target/release/bundle/deb` 中用 `dpkg-deb --info` 检查实际包名、架构和依赖，参见 [Tauri Debian 打包说明](https://v2.tauri.app/distribute/debian/)。

仓库还提供一个仅适用于 Ubuntu 24.04 arm64 的本地打包脚本。以下为复验步骤。脚本把版本中的预发布分隔符 `-` 改为 Debian 的 `~`，输出包只用于本地测试，不执行安装或上传。

```sh
npm run build
cargo build --locked --release --features custom-protocol -p deltapane
sh scripts/ubuntu-deb.sh
dpkg-deb --info target/release/bundle/deb/deltapane_0.5.0~beta.1_arm64.deb
```

此脚本打包原生程序、桌面入口、图标和许可声明。自有许可放在 `/usr/share/doc/deltapane/copyright`，第三方许可放在 `/usr/share/deltapane`，以兼容会过滤文档的最小化环境。请在独立测试环境中检查安装和卸载。

如需独立签名，可在受控密钥环境运行 `gpg --armor --detach-sign <包文件>`，随后运行 `gpg --verify <签名文件> <包文件>`。APT 仓库元数据签名需独立处理。

## 原生补验清单

- 用临时副本检查中文路径、超过 300 字符的路径、大小写差异、只读文件、外部占用及写入冲突。Rust 的 `platform`、`files_roundtrip`、`folder_ops` 提供相关测试用例。Windows 专属目录连接点用例使用 `mklink /J`，需在 Windows 上另行运行。
- 原生文件选择器、中文输入法、拖放、快捷键、关闭未保存窗口、确认对话框焦点和屏幕阅读器需要在各系统检查。按 [可访问性报告](ACCESSIBILITY.md) 的步骤复核。
- 在安装包内验证三方合并后右侧出现未保存星号。取消覆盖时核对磁盘字节，确认覆盖后核对另两份文件未改变。用测试副本比较多层目录，复核批量清单、取消、确认与恢复。
- 记录系统版本、CPU、工具链、WebView 版本、失败项目和是否有有效签名。实际执行范围见 [测试报告](../TEST_REPORT.md)。
