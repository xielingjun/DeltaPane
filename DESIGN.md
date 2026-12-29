---
name: "DeltaPane"
description: "A tabbed desktop workspace for comparing source code, folders, structured data, images and archives."
colors:
  backdrop: "rgb(12 24 44 / 35%)"
  blue: "#205bbd"
  blue-dark: "#8abaff"
  solid: "#2863cd"
  solid-dark: "#2f66c4"
  ink: "#335885"
  ink-dark: "#a9cbff"
  hover: "#e1eaf8"
  hover-dark: "#304363"
  subtle: "#eef3fb"
  subtle-dark: "#202e43"
  old: "#ffe9e9"
  old-dark: "#422b36"
  old-token: "#ffb8bd"
  old-token-dark: "#853b4b"
  new: "#def6e8"
  new-dark: "#193e36"
  new-token: "#8dddb3"
  new-token-dark: "#14644b"
  danger: "#9f2635"
  danger-dark: "#ffabb4"
  dir-negative: "#a73444"
  dir-negative-dark: "#ff9aa9"
  dir-positive: "#107348"
  dir-positive-dark: "#7dd9ae"
  bg: "#fff"
  bg-dark: "#171d27"
  text: "#243143"
  text-dark: "#e2e9f3"
  muted: "#536379"
  muted-dark: "#adbbcd"
  bar: "#f1f3f6"
  bar-dark: "#242e3c"
  panel: "#f8f9fb"
  panel-dark: "#1d2633"
  line: "#cdd4df"
  line-dark: "#39485d"
  on-solid: "#ffffff"
  primary-hover: "#194fae"
  warn: "#b12d39"
  warn-hover: "#902534"
  rail-ink-dark: "#102038"
  df-move: "#764399"
  df-move-dark: "#dbb4ff"
  syntax-purple: "#8d3b86"
  syntax-green: "#206a52"
  syntax-blue: "#1155a0"
  syntax-purple-dark: "#e6acf2"
  syntax-green-dark: "#89ddba"
  syntax-blue-dark: "#c4dfff"
typography:
  wordmark:
    fontFamily: "-apple-system, BlinkMacSystemFont, \"Segoe UI\", \"PingFang SC\", \"Microsoft Yahei\", sans-serif"
    fontSize: "19px"
    fontWeight: 680
    lineHeight: 1.45
    letterSpacing: "-0.03em"
  title:
    fontFamily: "-apple-system, BlinkMacSystemFont, \"Segoe UI\", \"PingFang SC\", \"Microsoft Yahei\", sans-serif"
    fontSize: "17px"
    fontWeight: 700
    lineHeight: 1.35
    letterSpacing: "-0.01em"
  body:
    fontFamily: "-apple-system, BlinkMacSystemFont, \"Segoe UI\", \"PingFang SC\", \"Microsoft Yahei\", sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.45
  mode:
    fontFamily: "-apple-system, BlinkMacSystemFont, \"Segoe UI\", \"PingFang SC\", \"Microsoft Yahei\", sans-serif"
    fontSize: "14px"
    fontWeight: 550
    lineHeight: 1.45
  label:
    fontFamily: "-apple-system, BlinkMacSystemFont, \"Segoe UI\", \"PingFang SC\", \"Microsoft Yahei\", sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.45
  status:
    fontFamily: "-apple-system, BlinkMacSystemFont, \"Segoe UI\", \"PingFang SC\", \"Microsoft Yahei\", sans-serif"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.45
  source:
    fontFamily: "Menlo, Consolas, \"Liberation Mono\", monospace"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: "26px"
  gutter:
    fontFamily: "Menlo, Consolas, \"Liberation Mono\", monospace"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: "26px"
  json-cell:
    fontFamily: "Menlo, Consolas, \"Liberation Mono\", monospace"
    fontSize: "13px"
    fontWeight: 500
    lineHeight: "38px"
  preview:
    fontFamily: "Menlo, Consolas, \"Liberation Mono\", monospace"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.75
rounded:
  control: "5px"
  opener: "8px"
  preferences: "9px"
  dialog: "12px"
spacing:
  icon-gap: "6px"
  field-gap: "8px"
  control-inset: "10px"
  preview-gap: "12px"
  line-inset: "16px"
  dialog-inset: "24px"
components:
  button-tool:
    textColor: "{colors.text}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    height: "32px"
    padding: "0 10px"
  button-tool-hover:
    backgroundColor: "{colors.hover}"
  button-primary:
    textColor: "{colors.on-solid}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    height: "32px"
    padding: "0 10px"
    backgroundColor: "{colors.solid}"
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
  button-outline:
    textColor: "{colors.text}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    height: "32px"
    padding: "0 15px"
  button-warn:
    textColor: "{colors.on-solid}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    height: "32px"
    padding: "0 15px"
    backgroundColor: "{colors.warn}"
  button-warn-hover:
    backgroundColor: "{colors.warn-hover}"
  button-icon:
    textColor: "{colors.text}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    height: "32px"
    padding: "0"
    width: "32px"
  mode-active:
    textColor: "{colors.on-solid}"
    typography: "{typography.mode}"
    rounded: "{rounded.control}"
    height: "32px"
    padding: "0 17px"
    backgroundColor: "{colors.solid}"
  path-input:
    textColor: "{colors.text}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    height: "32px"
    padding: "0 10px"
    backgroundColor: "{colors.bg}"
  open-pane:
    textColor: "{colors.muted}"
    rounded: "{rounded.opener}"
    padding: "20px 34px"
  change-left:
    backgroundColor: "{colors.old}"
    textColor: "{colors.text}"
    typography: "{typography.source}"
    padding: "0 16px"
  change-right:
    backgroundColor: "{colors.new}"
    textColor: "{colors.text}"
    typography: "{typography.source}"
    padding: "0 16px"
  merge-rail:
    backgroundColor: "{colors.panel}"
    width: "48px"
  merge-pin-active:
    backgroundColor: "{colors.blue}"
    textColor: "{colors.on-solid}"
    height: "26px"
  json-row:
    textColor: "{colors.text}"
    typography: "{typography.json-cell}"
    height: "38px"
  folder-row:
    textColor: "{colors.text}"
    typography: "{typography.body}"
    height: "36px"
  preview-before:
    backgroundColor: "{colors.old}"
    typography: "{typography.preview}"
    rounded: "{rounded.control}"
    padding: "12px"
  preview-after:
    backgroundColor: "{colors.new}"
    typography: "{typography.preview}"
    rounded: "{rounded.control}"
    padding: "12px"
  dialog:
    backgroundColor: "{colors.bg}"
    textColor: "{colors.text}"
    rounded: "{rounded.dialog}"
---

# DeltaPane design guide

## Overview

The two panes give each change a stable position. A reader can follow a line across the window, see the characters that differ and reach the corresponding merge arrows without looking away from that line.

Cool gray strips group commands above the files. Blue connects the active file, the selected change and the available actions. The comparison keeps its geometry when the user changes the theme or switches between Simplified Chinese and English.

- Equal editing widths around a narrow merge rail.
- Separate highlights for changed lines and changed characters.
- Flat toolbars, compact system labels and monospaced source.
- A before-and-after preview that identifies the destination.

## Colors

The default palette places coral and mint changes on white paper. Dark mode carries the same roles onto a slate background. Each matching `-dark` token supplies the override for its light counterpart in `src/base.css`, `src/editors.css`, `src/codeTools.css` or `src/directory.css`.

### Focus and actions

- **Focus blue** (`blue`) marks the caret, outlines, change count and current arrow pair. The selected arrows use `on-solid` in light mode and `rail-ink-dark` in dark mode.
- **Action blue** (`solid`) fills the selected mode and primary action. Use `ink` for toolbar icons, `hover` behind hovered controls and `subtle` for the status strip and pressed toolbar toggles.

### Changes and warnings

- **Coral** (`old`, `old-token`) marks the left side and the target's previous content in a preview. Folder rows use `dir-negative` with a status icon and label for left-only entries and errors.
- **Warning red** (`warn`) distinguishes destructive confirmations. Alert text uses `danger` over `old`.
- **Mint** (`new`, `new-token`) marks the right side and the proposed result. Folder rows use `dir-positive` with the right-only label.
- **Purple** (`df-move`) pairs a moved block with its destination. A vertical marker, connecting arrow and line numbers help locate the other end.

### Neutral

- **Paper and ink** (`bg`, `text`) carry the source. Line numbers and secondary paths use `muted`. The header and count strip use `bar`, the command strip and empty alignment rows use `panel`, and `line` separates adjacent surfaces.

### Selection

Tint the whole changed line lightly, give the precise edit a stronger fill and keep the selected block's blue outline visible across both panes.

## Typography

Use the system UI stack for Simplified Chinese and English. PingFang SC and Microsoft Yahei cover Chinese labels. The source stack starts with Menlo, then Consolas and Liberation Mono. Disable ligatures and kerning in editable source so individual characters remain distinct.

### Hierarchy

- **Wordmark and title.** The compact wordmark sits beside a 28px mark. The two folded pages carry a white minus and plus for removed and added content. The launcher uses a silver tile and soft contact shadows. The toolbar and favicon use simplified folds on a transparent background to keep both symbols legible at small sizes. Dialog titles name the action, including the merge direction when appropriate.
- **Interface.** Modes have slightly more weight than tools. Bold filenames take precedence over muted paths. Use tabular numerals for counts, sizes and line numbers.
- **Source and gutter.** The smaller line numbers share the code baseline. Preview text wraps and can scroll within the dialog. JSON rows truncate long values and show full values in the detail area.

The default editor uses 15px text on a 26px line, with four columns per tab. Font family, size and tab width are configurable. `lineHeight` in [codeReview.ts](src/codeReview.ts) sets the shared row height for the text, gutters, folds, alignment gaps and merge controls. Connector positions follow the measured CodeMirror blocks.

## Layout

The desktop window opens at 1260 × 800 with an 840 × 540 minimum. Stack a 51px header, a 36px tab strip, a toolbar at least 55px high, a 46px file path row and a 37px summary above the text comparison. The editor fills the remaining height above a 30px status strip. Scroll inside the panes and lists.

Give both editors an equal share of the space around the central rail. Reserve at least 54px for each line-number gutter. Use 16px horizontal insets for source lines, 6px gaps between icons and labels, and 12px between preview columns.

| Window constraint | Adjustment |
| --- | --- |
| Width up to 1190px | Tighten toolbar spacing and hide Save, Save As and Sync scroll labels. |
| Width up to 1170px | Keep the code review tools visible as icons in the summary bar. |
| Width up to 1030px | Hide Previous and Next labels and reduce header and summary gaps. |
| Width up to 1000px | Narrow folder status, size and action columns. |
| Width up to 920px | Keep the Open files label, compact the other tools, mode buttons and path text. |
| Height up to 620px | Reduce header, toolbar minimum, path and summary heights to 45, 44, 40 and 33px respectively. |

## Borders and shadows

Use flat, edge-to-edge strips with 1px dividers. A 2px inset underline identifies the active file. Inset selection outlines leave all row dimensions unchanged.

Only the preferences popover and dialogs use the surface shadow. Light mode uses `0 12px 44px rgb(23 37 61 / 20%)` and dark mode uses `0 15px 50px rgb(0 0 0 / 45%)`. Modal dialogs also dim the workspace with `rgb(12 24 44 / 35%)`.

## Shapes

Keep editor panes, result rows and rail buttons square so neighboring changes meet cleanly. Use the small control radius for buttons, inputs and preview text. Larger corners distinguish the empty-pane opener, preferences and dialogs. Line icons in the main toolbar use an 18px box with a 1.8 stroke. The toolbar uses Lucide icons from `lucide-react` (ISC), including portions derived from Feather (MIT). See the [copyright and license notices](licenses/NOTICES.txt).

## Components

- **Modes and tools.** Keep the primary comparison modes together. The selected mode uses a solid fill. Tools rest on a transparent background and show a pale fill on hover. A press mixes 21% focus blue into the paper color. Primary and warning buttons have their own hover fills. Disabled buttons retain their position at 46% opacity. Keyboard focus uses a 2px outline with a 1px offset.
- **File paths and empty panes.** Pair a bold filename with a truncated path and expose the full path on hover. An empty comparison offers a folder icon and a localized open and drop prompt on each side. Editing hides those prompts.
- **Text comparison.** The paired outlines identify one change. Keep the two direction buttons on its rail pin, with an inset focus ring. Use a neutral gap for a missing counterpart. A line-ending difference can carry a compact monospaced label. A tapered connector marks an insertion or deletion. Expanding a fold reveals the same region in both panes. A manual alignment pair stays visible when unchanged lines collapse.
- **Folder comparison.** The path and exclusion fields use a 1px border and a blue focus outline. Disabled fields retain 70% opacity. A scan replaces Compare folders with Cancel scan. Place the path first, pair each status with its icon, and right-align both sizes. A selected row uses an 11% blue wash with an inset outline when the list has focus.
- **JSON comparison.** Give the pointer column 1.2 shares of width and each value one share. A missing value gets a muted text label. Selecting a row outlines all three cells and reveals the paired values below.
- **Merge and write dialogs.** Name the source and destination in reading order. Preview the target before and after in equal columns with 12px insets. Put outlined Cancel beside the confirmation. An overwrite confirmation shows the target path and encoding and uses the warning fill.
- **Feedback.** Keep error text selectable, allow long paths to wrap and provide a dismiss action. Limit transitions to button colors. Respect reduced motion for transitions and the scan indicator.

## Review and navigation

Keep the 48px merge rail centered between equal panes. Use two 24px click targets per row. Keep the 2px selection outline inside the affected block and retain localized accessible names and tooltips when toolbar labels collapse. Preview columns always show the destination before and after the proposed edit. Confirming a text merge updates the editable buffer. Saving is a separate operation.

## Workspace

Keep the selected comparison visible in a horizontally scrollable tab strip. The active tab has a solid top rule, file names and a mode icon. Mark unsaved changes with a dot and an accessible name. A vertical insertion marker shows where a dragged tab will land. The right-hand difference map tracks the selected change and supports keyboard navigation. Tables, image overlays and archive previews are read-only. Preserve physical left and right positions in both interface languages.
