# 参与贡献 · Contributing

[English](#english) · [安全报告 · Security reports](SECURITY.md)

## 报告问题

在 [Issues](https://github.com/xielingjun/DeltaPane/issues) 中说明 DeltaPane 版本、操作系统和处理器架构，附上最短复现步骤、预期结果和实际结果。比较或合并出错时，请注明左右顺序、编码、换行符、比较选项和合并方向。用两份可公开的小样本代替真实项目文件。安全漏洞请走[私密报告渠道](SECURITY.md)。

## 本地开发

准备 Git、Node.js 24、npm、Rust stable、rustfmt、Clippy 和[对应系统的桌面依赖](docs/PLATFORMS.md)。macOS 需要 Xcode Command Line Tools。在仓库根目录运行以下命令。

```sh
npm ci
cargo fetch --locked
npm run tauri dev
```

`src/` 是 React 界面，`crates/core/` 包含比较和文件操作逻辑，`src-tauri/` 负责桌面命令与系统集成。单独运行 Vite 无法测试原生文件操作。参见[架构说明](ARCHITECTURE.md)。

## 持续集成

[Desktop CI](.github/workflows/ci.yml) 在推送到 `main` 或发起拉取请求时检查 macOS、Ubuntu 和 Windows。要生成三个平台的测试包，请打开 [Actions](https://github.com/xielingjun/DeltaPane/actions/workflows/ci.yml)，选择 **Run workflow** 并勾选打包选项。测试包保留 7 天，不会自动发布到 Releases。

## 提交前检查

按改动范围选择[下方命令](#checks)。涉及合并、替换、保存或同步时，请用临时副本验证确认、取消和目标文件已变化的情况。界面改动请检查简体中文、英文、深浅色、键盘操作和最小窗口尺寸 840 × 540。

请将一次拉取请求集中在一个问题上，说明用户能观察到的变化、已执行的测试和未覆盖的平台。修复缺陷时尽量附上回归测试。删除截图和日志中的私有路径、凭据与业务数据。

## English

For a bug report, include the DeltaPane version, OS, CPU architecture, minimal steps, expected result and actual result in [Issues](https://github.com/xielingjun/DeltaPane/issues). For comparison bugs, include small synthetic inputs, left/right order, encoding, line endings, comparison options and merge direction. Report security issues [privately](SECURITY.md).

Install Git, Node.js 24, npm, stable Rust with rustfmt and Clippy, and the [desktop prerequisites](docs/PLATFORMS.md). macOS requires Xcode Command Line Tools. Run the three setup commands above from the repository root. Tauri starts the UI and the native file commands together.

The React UI lives in `src/`, the comparison and file logic in `crates/core/`, and desktop integration in `src-tauri/`. See [Architecture](ARCHITECTURE.md).

Keep pull requests focused. Describe the user-visible change, tests run and any platforms left untested. Add a regression test when practical. Use temporary copies for file operations and check confirmation, cancellation and external file changes. For UI work, try both languages, both themes, keyboard navigation and an 840 × 540 window. Remove private paths, credentials and business data from screenshots and logs.

## Checks

| 范围 · Scope | 命令 · Command |
| --- | --- |
| Rust 核心 · Rust core | `cargo test --locked -p deltapane-core` |
| 前端单测与构建 · Frontend tests and build | `npm test` and `npm run build` |
| 界面集成 · Browser integration | `npm run test:desktop` |
| 综合检查 · Full local checks | `npm run verify:native` |
| Apple Silicon 本地打包 · Package locally on Apple Silicon | `npm run package:macos` |
| 更新并检查翻译 · Refresh and check translations | `npm run translations` and `npm run translations -- --check` |
| 依赖变更后更新许可 · Refresh notices after dependency changes | `npm run licenses` and `npm run licenses -- --check` |

浏览器集成和综合检查需要 Chrome 或 Playwright Chromium。集成测试用本地 Rust 适配器处理临时文件。原生菜单、访达服务和系统对话框仍需在目标系统验证。文案请修改 [TypeScript 源文件](docs/TRANSLATIONS.md)，重新生成目录后一起提交。

Browser and full checks require Chrome or Playwright Chromium. The browser suite uses a local Rust bridge and temporary files. Check native menus, Finder Services and OS dialogs on the target platform. Edit [translation sources](docs/TRANSLATIONS.md) in TypeScript and include the regenerated catalogs in your change.


## Continuous integration

[Desktop CI](.github/workflows/ci.yml) checks macOS, Ubuntu and Windows on pushes to `main` and on pull requests. To build test packages for all three platforms, select **Run workflow** in [Actions](https://github.com/xielingjun/DeltaPane/actions/workflows/ci.yml) and enable the packaging option. Artifacts are retained for seven days. This workflow does not publish releases.
