# DeltaPane user guide

[Home](../README.md) · [简体中文](README.md) · [Installation](#download-and-install) · [Demo walkthrough](#follow-the-demo) · [Review tools](#review-tools) · [Build and verify](#build-and-verify)

DeltaPane is a desktop app for comparing and merging local files. Review code side by side, compare directories or Git revisions, and resolve three-way conflicts. It runs offline with no account, telemetry, automatic uploads or remote updates. The interface is available in English and Simplified Chinese with light and dark themes.

## Download and install

The [v0.5.0-beta.1 prerelease][beta] requires **an Apple Silicon Mac (arm64) running macOS 12.0 or later**. The app is signed ad hoc. It has no Apple Developer ID signature or notarization, so macOS may block the first launch. You can also [build from source](#build-and-verify).

1. Download the [macOS ZIP][mac-zip] and [SHA256SUMS.txt][checksums] to the same folder.
2. Run `shasum -a 256 -c SHA256SUMS.txt` in that folder. Proceed only if the ZIP is listed as `OK`.
3. Unzip the archive, move `DeltaPane.app` to Applications and launch it. In **Text**, click **Open examples**.

Native desktop testing covers Apple Silicon macOS. Earlier Ubuntu ARM64 core tests and the 0.3.0 Linux package are documented in [platform checks](PLATFORMS.md). This prerelease has no Windows or Linux desktop validation. See the [test report](../TEST_REPORT.md) for scope and remaining accessibility checks.

## Try a comparison

1. Start with the built-in example or paste text into both editors. Jump with the change map or F7. Switch to JSON to inspect individual fields. The source tree includes a [baseline](../examples/baseline/service.json) and [revised configuration](../examples/release/service.json).
2. Use Option+← or Option+→ to preview a merge into the chosen side. Confirm to update the buffer. Undo is available. **Saving requires a separate destination confirmation.** A changed on-disk fingerprint blocks overwriting the original.
3. Drag tabs horizontally to reorder them. Press ⇧⌘T to reopen a closed tab and ⌘, to customize shortcuts. Manage automatic main-window restore in **Recent & workspace**. In Finder Services, select **DeltaPane: Set as Left**, then **DeltaPane: Compare with Left** on another item.
4. Press ⌘T to start another comparison. Use Ctrl+Tab to switch tabs and ⌘⇧O for recent items and workspace settings. On Windows and Linux, use Ctrl in place of ⌘ and Alt in place of Option. Text replacement uses ⌘⌥F on Mac or Ctrl+H on Windows and Linux.

## Follow the demo

In **Text**, open the [baseline](../examples/code/baseline/RetryPolicy.ts) on the left and the [revised](../examples/code/release/RetryPolicy.ts) version of `RetryPolicy.ts` on the right. Choose **Fold unchanged** to see the purple connector shown in the [screenshot](images/workspace.png).

1. **Trace a moved block.** Click **1 moved**, then **R 19–20**. The purple arrow links the original `retryable` function on line 13 to its new location on line 19.
2. **Merge just the delay.** Select `250` and `400` on line 9 in the two panes. Choose **Compare selections → Preview merge right → Apply merge**. Expand the folded lines if needed. On the right, `delayMs` changes to `250` and `attempts` stays at `5`. Press ⌘Z to undo.
3. **Match JSON by key.** Open a new tab and paste the [two server arrays](JSON.md#按主键匹配数组) into the editors. Switch to **JSON**, enter `id` in **Array key** and click **Apply**. The six differences by index resolve to one move and one edit. Select `/0/port` to see that the Shanghai record moved from first to third and its port changed from `8080` to `8443`.

With just one selection, you can insert it at the other cursor. Choose **Align lines** to pair specific rows. The **T** button sets the local font, size, tab width, context and connectors. The [20-second demo](images/demo.gif) uses the dark theme, 18 px text and zero lines of context.

## Review tools

- [Workspace](WORKSPACE.md) supports multiple native windows and up to eight tabs per window. Press ⌘⇧N for a new window. Drag a path-backed tab away from the tab bar or press ⌘⇧M to reopen it in a new window. The tab must have no pending edits or undo/redo history. Eligible inactive text and paged tabs may be suspended to stay within a soft memory budget. Reopening reads the files from disk. Recent comparisons are enabled by default, with up to 16 entries. Recent history, saved workspaces and folder favorites retain paths and selected rules on this device. Save your edits separately.
- [Text comparison](EDITOR.md) adds highlighting for C#, Vue, Python, Java, Rust, SQL and XML. Ignore case, blank lines, comments in a selected syntax or whole lines matching a regular expression. Inline comments remain part of a copied line. Preview one or all replacements on the selected side and undo them as a single edit. Active text and JSON comparisons warn about external changes on either side. Dismissing a warning leaves the buffer and save checks intact.
- [Git history](HISTORY.md) follows detected renames and compares local revisions with each other or the on-disk working file. Choose **Branches** to inspect all project changes between two local branches. Filter by path or status, select a changed file and choose a shared ancestor for three-way review. Each comparison opens detached copies. DeltaPane uses local Git without fetching remote objects.
- [More comparisons](FORMATS.md) opens read-only image overlays and pixel differences, CSV/TSV/XLSX tables, or ZIP member hashes with text preview. Match rows by a unique key and columns by header to separate structural changes from cell edits. Formulas are not recalculated. Archive members stay in memory.
- **Offline HTML reports** are available for text, folders, images, tables and ZIP files. Preview the contents, choose a new destination and confirm creation. Paths are hidden by default. Text, cell values, image content and hashes can still reveal private data.
- [Three-way review](THREE_WAY.md) accepts base, left and right paths in that order. Resolve individual lines, check syntax and approve the full preview. A new `.dpane` session contains plaintext sources and decisions. Existing `.dforge` sessions are supported. Restore into detached copies, compare a snapshot with a separately chosen disk file and confirm decisions again.
- [JSON](JSON.md) supports field-level merges, ignores object key order and can match array records by key.
- [Folder review](FOLDERS.md) supports a paired tree, saved folder pairs and exclusions. Pick a direction for each file, then preview and confirm each direction separately. Collapsed or filtered rows can still be selected. Inspect existing backup receipts, restore selected entries or export a separate JSON audit report with full paths and hashes.
- [Large files and Hex](LARGE.md) support paged alignment, cross-page search and confirmed byte-range export to a new file. Regular text opening switches to read-only paging above 32 MiB, a 256 KiB line or two million lines. Full-buffer editing is capped at 128 MiB and two million lines per side. Keep separate backups of important data.

## Build and verify

Install the [desktop prerequisites](https://v2.tauri.app/start/prerequisites/), Rust, Node.js, npm and Git. The locked dependencies require Rust 1.97 or later. The tested toolchain uses Rust 1.101.0 and Node.js 24.12.0.

```sh
npm ci
npm run tauri dev
```

On Apple Silicon macOS, run `npm run package:macos` to create the ad hoc signed app, ZIP archive and checksum file under `target/release/bundle/macos/`. Use the [terminal launcher](CLI.md) to open a pair in a new instance, for example `scripts/deltapane examples/baseline examples/release`.

With Chrome or Playwright Chromium installed, run `cargo fetch --locked` and `npm run verify:native`. Browser integration uses a local Rust test bridge. Refer to [architecture](../ARCHITECTURE.md), [platform checks](PLATFORMS.md), [translation maintenance](TRANSLATIONS.md) and [third-party notices](../THIRD_PARTY_NOTICES.md).

[Changelog](../CHANGELOG.md) · [Contributing](../CONTRIBUTING.md) · [Reporting security issues](../SECURITY.md) · [Roadmap](../ROADMAP.md)

## License

DeltaPane's own code is available under the [MIT License](../LICENSE). Interface icons come from Lucide (ISC), including portions derived from Feather (MIT). See [third-party notices](../THIRD_PARTY_NOTICES.md) and the [license texts](../licenses/NOTICES.txt).

[beta]: https://github.com/xielingjun/DeltaPane/releases/tag/v0.5.0-beta.1
[mac-zip]: https://github.com/xielingjun/DeltaPane/releases/download/v0.5.0-beta.1/DeltaPane-v0.5.0-beta.1-macos-arm64.zip
[checksums]: https://github.com/xielingjun/DeltaPane/releases/download/v0.5.0-beta.1/SHA256SUMS.txt
