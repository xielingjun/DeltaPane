# DeltaPane

DeltaPane is a desktop app for reviewing local changes and deciding which edits to keep. Developers can compare working files, inspect Git revisions and resolve conflicts without leaving the comparison window.

## Reviewing a change

- **Find the change.** Open two paths, paste text or choose local Git revisions. Use the difference map and keyboard navigation to move between changes. Fold unchanged code, follow a moved block or pair specific lines when automatic alignment needs help.
- **Choose what to keep.** Preview a whole block or just the selected characters in either direction. Confirm the edit, check the destination and undo the change if needed. Saving to disk requires a separate confirmation.
- **Review more than code.** Inspect JSON by field, tables by key, images by pixel and ZIP members by path. Review large files in a paged text or hex view. For a folder synchronization, choose the direction for each file and confirm each batch after reviewing the plan.

## Local data

Files are processed on the device. Git comparisons use the local repository. The app has no account, telemetry, automatic uploads or remote updates.

Recent items, saved workspaces and folder favorites can contain absolute paths and comparison rules. Reopening a workspace reads current files from disk. Unsaved text requires a separate save. Exported reports, three-way sessions and backups can contain file contents or paths. See [workspace controls](docs/WORKSPACE.md) and [three-way sessions](docs/THREE_WAY.md).

## Desktop experience

The interface supports Simplified Chinese and English, light and dark themes, keyboard navigation and customizable shortcuts. Left and right stay in the same physical positions across languages. The [design guide](DESIGN.md) describes the colors, alignment and controls.

The app uses Rust, Tauri 2, React, TypeScript and CodeMirror. The current prerelease targets Apple Silicon macOS. See [platform checks](docs/PLATFORMS.md) for build instructions and [test results](TEST_REPORT.md) for measured coverage and limitations.

## Attribution

DeltaPane's own code uses the [MIT License](LICENSE). Interface icons are provided by Lucide under ISC, with Feather-derived portions under MIT. The [dependency inventory](THIRD_PARTY_NOTICES.md) links to the [license texts and attribution](licenses/NOTICES.txt).
