# 安全报告 · Security policy

## 私密报告漏洞

请使用 [GitHub 私密漏洞报告](https://github.com/xielingjun/DeltaPane/security/advisories/new) 联系维护者。如果表单不可用，请在 [Issues](https://github.com/xielingjun/DeltaPane/issues/new) 中仅请求私密联系方式。请勿在公开 Issue、拉取请求或评论中披露漏洞细节。[GitHub 私密报告说明](https://docs.github.com/zh/code-security/how-tos/report-and-fix-vulnerabilities/report-privately)

请注明受影响的版本或提交、操作系统、处理器架构、复现条件和潜在影响。例如，哪一步会意外读取或覆盖文件，用户此前确认过哪些操作。尽量使用临时目录和合成数据。请移除密钥、真实文件内容、用户名和私有路径。

## 本地数据与安装包

- 三方会话 `.dpane` 包含明文输入与合并决定。目录同步备份可能包含被覆盖的文件原文。即使隐藏路径，HTML 报告仍可能包含正文、表格或图片。分享前请检查内容。
- 最近比较、工作区和目录收藏可以在本机保留完整路径与规则。共用账户时可在[工作区设置](docs/WORKSPACE.md)中分别管理最近记录和启动恢复，并单独清除手动工作区与目录收藏。
- [v0.5.0-beta.1](docs/releases/v0.5.0-beta.1.md) 的 macOS 包使用临时签名，未经 Apple Developer ID 正式签名或公证。SHA-256 校验只能确认文件与所用清单匹配。校验失败时请停止安装。

## Report a vulnerability privately

Use [GitHub’s private reporting form](https://github.com/xielingjun/DeltaPane/security/advisories/new). If the form is unavailable, [ask for a private contact](https://github.com/xielingjun/DeltaPane/issues/new) without disclosing any vulnerability details. Keep those details out of public issues, pull requests and comments. [GitHub reporting guide](https://docs.github.com/en/code-security/how-tos/report-and-fix-vulnerabilities/report-privately)

Include the affected version or commit, OS, CPU architecture, reproduction conditions and potential impact. For unintended file access or overwrites, describe the operation and what the user had already confirmed. Use temporary directories and synthetic inputs where possible. Remove secrets, real file contents, usernames and private paths.

## Local data and downloads

- A `.dpane` session stores plaintext inputs and merge decisions. Folder sync backups may contain original file contents. HTML reports can expose text, tables or images even when paths are hidden. Review each file before sharing it.
- Recent comparisons, workspaces and folder favorites may store full paths and rules locally. On shared accounts, manage recent history and startup restore independently in [workspace settings](docs/WORKSPACE.md). Clear saved workspaces and folder favorites separately.
- The [v0.5.0-beta.1](docs/releases/v0.5.0-beta.1.md) macOS app has an ad hoc signature. It lacks Apple Developer ID signing and notarization. SHA-256 only checks the download against the supplied manifest. Stop installation if verification fails.
