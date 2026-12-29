# 更新记录 · Changelog

## [v0.5.0-beta.1](https://github.com/xielingjun/DeltaPane/releases/tag/v0.5.0-beta.1)

[下载与校验 · Download and verification](docs/releases/v0.5.0-beta.1.md)

### 简体中文

- **代码比较**　折叠相同行，默认在差异前后各留 3 行。连接线展示两侧改动范围，紫色箭头指向移动的代码块。可以手动配对行号，按字符比较和合并选区，并调整字体、字号、Tab 宽度、上下文行数及连接线。[编辑器说明](docs/EDITOR.md)
- **合并与替换**　按块或选区双向合并，预览正则替换结果，确认后可一步撤销。三方合并支持逐行处理冲突、检查语法和保存 `.dpane` 会话。仍可打开旧版 `.dforge` 文件。[三方合并](docs/THREE_WAY.md)
- **工作区**　可拖动标签排序，用 `⇧⌘T` 重新打开关闭的标签，选择是否在启动时恢复主窗口。按 `⌘,` 可为 39 个命令配置快捷键。macOS 原生菜单跟随当前窗口，访达服务可分两次选择不同目录下的比较对象。[工作区](docs/WORKSPACE.md) · [访达服务](docs/FINDER.md)
- **项目与目录**　可查看本地 Git 文件历史、比较分支，选择共同祖先进行三方审阅。在双栏目录树中逐个文件指定同步方向，每个方向单独预览和确认，写入前会备份。[Git 历史](docs/HISTORY.md) · [目录同步](docs/FOLDERS.md)
- **更多格式**　按字段比较 JSON，按主键配对表格行，核对图片像素或 ZIP 成员。大文件和 Hex 视图支持跨页查找。可为文本、目录、图片、表格及 ZIP 导出离线 HTML 报告。[格式说明](docs/FORMATS.md) · [大文件](docs/LARGE.md)

### English

- **Code review** folds unchanged lines with three lines of context on either side by default. Connectors show the extent of each change. Purple arrows link moved blocks. Pair lines manually, compare and merge character ranges, and adjust font, size, tab width, context and connectors. [Editor guide](docs/EDITOR.md)
- **Merging and replacement** support bidirectional block and selection merges, previewed regex replacements and single-step undo. Resolve three-way conflicts line by line, check syntax and save a `.dpane` session. Existing `.dforge` sessions still open. [Three-way review](docs/THREE_WAY.md)
- **Workspace** supports drag-to-reorder tabs, reopening closed tabs with `⇧⌘T` and optional main-window restore. Press `⌘,` to customize 39 commands. Native macOS menus follow the active window. Finder Services can pair items across folders. [Workspace](docs/WORKSPACE.md) · [Finder](docs/FINDER.md)
- **Project and folder review** covers local Git history, branch comparisons and three-way review from a shared ancestor. Choose a sync direction per file in the paired folder tree. Each direction has its own preview, confirmation and backup. [Git history](docs/HISTORY.md) · [Folder sync](docs/FOLDERS.md)
- **Other formats** include JSON fields, keyed table rows, image pixels and ZIP members. Search across pages in large files or Hex mode. Export offline HTML reports for text, folders, images, tables and ZIP archives. [Formats](docs/FORMATS.md) · [Large files](docs/LARGE.md)
