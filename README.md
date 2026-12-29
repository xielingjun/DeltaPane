<h1 align="center"><img src="src/mark.svg" width="30" alt=""> DeltaPane</h1>

<p align="center">
  <strong>在本机比较代码、文件夹和 Git 分支。</strong> 离线可用，无需登录或上传文件。
</p>

<p align="center">
  <a href="https://github.com/xielingjun/DeltaPane/releases/download/v0.5.0-beta.1/DeltaPane-v0.5.0-beta.1-macos-arm64.zip"><img src="docs/images/download-macos.svg" alt="下载 DeltaPane for macOS · Apple Silicon (arm64 ZIP)"></a>
</p>

<p align="center">
  <a href="https://github.com/xielingjun/DeltaPane/releases/tag/v0.5.0-beta.1">v0.5.0-beta.1</a> · <a href="docs/README.md#下载与安装">校验与安装</a> · <a href="docs/PLATFORMS.md">平台支持</a> · <a href="#english">English</a><br>
  <strong>macOS 12+ · Apple Silicon</strong> · 临时签名，未经公证<br>
  Intel Mac、Windows 和 Linux 暂无安装包
</p>

- **追踪移动的代码块**　紫色箭头连接函数的新旧位置，点击行号即可跳转。
- **按选区合并**　预览后只改 `delayMs`，保留同一差异块里的 `attempts`。
- **按字段比较 JSON**　用 `id` 匹配数组记录，分开查看顺序变化和字段修改。

![20 秒演示：追踪 retryable 的移动，预览并确认选区合并，再按 id 比较 JSON 中的端口变化](docs/images/demo.gif)

[20 秒演示步骤](docs/README.md#跟着演示试一遍) · [使用指南](docs/README.md) · [快捷键](docs/README.md#默认快捷操作) · [源码构建](docs/README.md#从源代码运行)

## 双栏工作区

在 **文本** 中点 **打开示例**，按 `F7` 跳到下一处差异。合并可以撤销，保存时才写入文件。

![DeltaPane 双栏代码比较工作区 · Side-by-side code review in DeltaPane](docs/images/workspace.png)

还可以[比较本地 Git 分支](docs/HISTORY.md)、[解决三方冲突](docs/THREE_WAY.md)、[同步文件夹](docs/FOLDERS.md)，或检查[表格、图片和 ZIP](docs/FORMATS.md) 以及[大文件与 Hex](docs/LARGE.md)。

## English

DeltaPane compares code, folders and Git branches offline. Trace a moved function, merge just the selected characters, or match JSON records by key to see which values changed.

[Download for Apple Silicon Macs][mac-zip] · [Verify and install](docs/README.en.md#download-and-install) · [Follow the demo](docs/README.en.md#follow-the-demo) · [User guide](docs/README.en.md)

This prerelease is signed ad hoc and has no Apple notarization. macOS may block the first launch. There are no packages for Intel Macs, Windows or Linux. [Build from source](docs/README.en.md#build-and-verify)

---

[更新日志](CHANGELOG.md) · [路线图](ROADMAP.md) · [测试报告](TEST_REPORT.md) · [贡献指南](CONTRIBUTING.md) · [安全反馈](SECURITY.md) · [MIT](LICENSE) · [第三方声明](THIRD_PARTY_NOTICES.md)

[mac-zip]: https://github.com/xielingjun/DeltaPane/releases/download/v0.5.0-beta.1/DeltaPane-v0.5.0-beta.1-macos-arm64.zip
