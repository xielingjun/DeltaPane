# DeltaPane 第三方许可清单 · Third-party notices

DeltaPane 自有代码使用 [MIT](LICENSE)。第三方组件保留各自的许可和版权。每个包的编号对应 [原始声明汇编](licenses/NOTICES.txt) 内的同名段落。点击版本号可下载该版本的上游源码包。

This inventory covers both lockfiles, including build tools and other operating systems. Search [NOTICES.txt](licenses/NOTICES.txt) for a notice ID. Source archive links are pinned to the resolved versions.

## 核对结果

| 来源 | 直接 | 传递 | 合计 |
| --- | ---: | ---: | ---: |
| Cargo | 18 | 382 | 400 |
| npm 运行 | 21 | 18 | 39 |
| npm 开发及构建 | 10 | 124 | 134 |

共 573 条外部依赖记录，0 条缺少许可声明。为 439 条 Cargo 和 npm 运行依赖收录了 238 段去重后的许可、署名和附加声明。npm 开发工具及其可选平台包仅列声明，未收录全文。

## 分发前复核

- `cssparser@0.38.0`、`cssparser-macros@0.7.1`、`dtoa-short@0.3.5`、`option-ext@0.2.0`、`selectors@0.41.0` 声明 MPL-2.0。如发布包含相应代码的可执行文件，应提供受该许可约束的源码及获取方式，保留声明。下表附锁定版本的源码包。参见 [Mozilla MPL 2.0 第 3 节](https://www.mozilla.org/en-US/MPL/2.0/)。
- `brotli@9.1.6`、`dpi@0.1.2`、`encoding_rs@0.8.44`、`unicode-ident@1.0.27` 使用 AND 组合。应逐项核对，特别是编码表、Unicode 数据和附带代码的附加条款。标为 OR 的选项保持原样。两个 r-efi 版本均提供 MIT 选项。caniuse-lite 的 CC-BY-4.0 数据属于开发依赖。
- lucide-react 声明 ISC，其 LICENSE 另列 Feather 部分的 MIT 许可和署名，二者均已收录。objc2 系列的上游说明提到 Apple SDK 派生绑定，发布前需复核适用的 Apple 条款。参见 [上游说明](licenses/upstream/objc2-LICENSE.md.txt)。
- libdbus-sys 的解析特性为 `default, pkg-config`。其源码包附带的 D-Bus 代码和部分独立工具另有 AFL 或 GPL 条款，许可正文已收录。Linux 系统库、WebView 运行环境、Windows 安装器附带组件及平台 SDK 应按实际分发物另行核对。
- 这份清单覆盖锁文件中的包，包含条件依赖及构建工具。它未对最终二进制逐符号分析，也未审查每个源文件的许可头。公开分发前请按目标平台核实实际随包文件、许可选项与源码可获取性。

## 需要复核的声明与源码 · Source archives

- [`cssparser@0.38.0`](https://crates.io/api/v1/crates/cssparser/0.38.0/download) · 传递 · `MPL-2.0`
- [`cssparser-macros@0.7.1`](https://crates.io/api/v1/crates/cssparser-macros/0.7.1/download) · 传递 · `MPL-2.0`
- [`dtoa-short@0.3.5`](https://crates.io/api/v1/crates/dtoa-short/0.3.5/download) · 传递 · `MPL-2.0`
- [`option-ext@0.2.0`](https://crates.io/api/v1/crates/option-ext/0.2.0/download) · 传递 · `MPL-2.0`
- [`r-efi@5.3.0`](https://crates.io/api/v1/crates/r-efi/5.3.0/download) · 传递 · `MIT OR Apache-2.0 OR LGPL-2.1-or-later`
- [`r-efi@7.2.0`](https://crates.io/api/v1/crates/r-efi/7.2.0/download) · 传递 · `MIT OR Apache-2.0 OR LGPL-2.1-or-later`
- [`selectors@0.41.0`](https://crates.io/api/v1/crates/selectors/0.41.0/download) · 传递 · `MPL-2.0`
- [`axe-core@4.14.1`](https://registry.npmjs.org/axe-core/-/axe-core-4.14.1.tgz) · 直接开发 · `MPL-2.0`
- [`caniuse-lite@1.0.30001835`](https://registry.npmjs.org/caniuse-lite/-/caniuse-lite-1.0.30001835.tgz) · 传递开发 · `CC-BY-4.0`

## 复现方法

安装依赖时运行 `cargo fetch --locked` 和 `npm ci`。随后 `npm run licenses` 使用本地缓存重新生成清单，`npm run licenses -- --check` 离线校验已生成的文件。脚本不会上传文件。

Rust 的版本、依赖边及许可取自 `cargo metadata --locked --offline`，核对 Cargo.lock 条数并排除工作区成员。npm 按 package-lock.json 的安装路径逐项计数，并核对运行包清单。文本来自安装包及 [按提交固定的上游许可文件](licenses/upstream/sources.json)。重复文本统一换行后合并。selectors 和 winapi 的附加条款来自同一许可的本地副本，一并保留了原文件头。

## 完整清单 · All locked dependencies

### 直接依赖

| 组件与源码 | 类别 | 声明 | 文本编号 |
| --- | --- | --- | --- |
| [`base64@0.23.1`](https://crates.io/api/v1/crates/base64/0.23.1/download) | Cargo 直接 | `MIT OR Apache-2.0` | N011, N018 |
| [`blake3@1.8.9`](https://crates.io/api/v1/crates/blake3/1.8.9/download) | Cargo 直接 | `CC0-1.0 OR Apache-2.0 OR Apache-2.0 WITH LLVM-exception` | N022, N023, N024 |
| [`cc@1.16.0`](https://crates.io/api/v1/crates/cc/1.16.0/download) | Cargo 直接构建 | `MIT OR Apache-2.0` | N011, N034 |
| [`crc32fast@1.5.6`](https://crates.io/api/v1/crates/crc32fast/1.5.6/download) | Cargo 直接 | `MIT OR Apache-2.0` | N004, N046 |
| [`encoding_rs@0.8.44`](https://crates.io/api/v1/crates/encoding_rs/0.8.44/download) | Cargo 直接 | `(Apache-2.0 OR MIT) AND BSD-3-Clause` | N069, N067, N070, N071 |
| [`flate2@1.2.0`](https://crates.io/api/v1/crates/flate2/1.2.0/download) | Cargo 直接 | `MIT OR Apache-2.0` | N011, N078 |
| [`globset@0.4.22`](https://crates.io/api/v1/crates/globset/0.4.22/download) | Cargo 直接 | `Unlicense OR MIT` | N006, N007, N008 |
| [`libc@0.2.192`](https://crates.io/api/v1/crates/libc/0.2.192/download) | Cargo 直接 | `MIT OR Apache-2.0` | N010, N116 |
| [`regex@1.13.2`](https://crates.io/api/v1/crates/regex/1.13.2/download) | Cargo 直接 | `MIT OR Apache-2.0` | N011, N021 |
| [`serde@1.0.230`](https://crates.io/api/v1/crates/serde/1.0.230/download) | Cargo 直接 | `MIT OR Apache-2.0` | N010, N003 |
| [`serde_json@1.0.157`](https://crates.io/api/v1/crates/serde_json/1.0.157/download) | Cargo 直接 | `MIT OR Apache-2.0` | N010, N003 |
| [`similar@2.7.0`](https://crates.io/api/v1/crates/similar/2.7.0/download) | Cargo 直接 | `Apache-2.0` | N011 |
| [`tauri@2.13.1`](https://crates.io/api/v1/crates/tauri/2.13.1/download) | Cargo 直接 | `Apache-2.0 OR MIT` | N074, N187 |
| [`tauri-build@2.8.1`](https://crates.io/api/v1/crates/tauri-build/2.8.1/download) | Cargo 直接构建 | `Apache-2.0 OR MIT` | N074, N187 |
| [`tauri-plugin-dialog@2.9.0`](https://crates.io/api/v1/crates/tauri-plugin-dialog/2.9.0/download) | Cargo 直接 | `Apache-2.0 OR MIT` | N188, N074, N187 |
| [`tempfile@3.27.0`](https://crates.io/api/v1/crates/tempfile/3.27.0/download) | Cargo 直接 | `MIT OR Apache-2.0` | N011, N190 |
| [`unicode-segmentation@1.14.0`](https://crates.io/api/v1/crates/unicode-segmentation/1.14.0/download) | Cargo 直接 | `MIT OR Apache-2.0` | N204, N011, N089 |
| [`walkdir@2.5.1`](https://crates.io/api/v1/crates/walkdir/2.5.1/download) | Cargo 直接 | `Unlicense/MIT` | N006, N007, N008 |
| [`@codemirror/commands@6.11.2`](https://registry.npmjs.org/@codemirror/commands/-/commands-6.11.2.tgz) | npm 直接运行 | `MIT` | N229 |
| [`@codemirror/lang-java@6.0.3`](https://registry.npmjs.org/@codemirror/lang-java/-/lang-java-6.0.3.tgz) | npm 直接运行 | `MIT` | N229 |
| [`@codemirror/lang-javascript@6.2.5`](https://registry.npmjs.org/@codemirror/lang-javascript/-/lang-javascript-6.2.5.tgz) | npm 直接运行 | `MIT` | N229 |
| [`@codemirror/lang-json@6.0.2`](https://registry.npmjs.org/@codemirror/lang-json/-/lang-json-6.0.2.tgz) | npm 直接运行 | `MIT` | N229 |
| [`@codemirror/lang-python@6.2.1`](https://registry.npmjs.org/@codemirror/lang-python/-/lang-python-6.2.1.tgz) | npm 直接运行 | `MIT` | N229 |
| [`@codemirror/lang-rust@6.0.2`](https://registry.npmjs.org/@codemirror/lang-rust/-/lang-rust-6.0.2.tgz) | npm 直接运行 | `MIT` | N229 |
| [`@codemirror/lang-sql@6.10.0`](https://registry.npmjs.org/@codemirror/lang-sql/-/lang-sql-6.10.0.tgz) | npm 直接运行 | `MIT` | N229 |
| [`@codemirror/lang-vue@0.1.3`](https://registry.npmjs.org/@codemirror/lang-vue/-/lang-vue-0.1.3.tgz) | npm 直接运行 | `MIT` | N229 |
| [`@codemirror/lang-xml@6.1.0`](https://registry.npmjs.org/@codemirror/lang-xml/-/lang-xml-6.1.0.tgz) | npm 直接运行 | `MIT` | N229 |
| [`@codemirror/language@6.13.1`](https://registry.npmjs.org/@codemirror/language/-/language-6.13.1.tgz) | npm 直接运行 | `MIT` | N229 |
| [`@codemirror/legacy-modes@6.5.5`](https://registry.npmjs.org/@codemirror/legacy-modes/-/legacy-modes-6.5.5.tgz) | npm 直接运行 | `MIT` | N229 |
| [`@codemirror/state@6.7.6`](https://registry.npmjs.org/@codemirror/state/-/state-6.7.6.tgz) | npm 直接运行 | `MIT` | N229 |
| [`@codemirror/view@6.44.5`](https://registry.npmjs.org/@codemirror/view/-/view-6.44.5.tgz) | npm 直接运行 | `MIT` | N229 |
| [`@lezer/highlight@1.2.5`](https://registry.npmjs.org/@lezer/highlight/-/highlight-1.2.5.tgz) | npm 直接运行 | `MIT` | N230 |
| [`@lezer/javascript@1.5.8`](https://registry.npmjs.org/@lezer/javascript/-/javascript-1.5.8.tgz) | npm 直接运行 | `MIT` | N230 |
| [`@lezer/json@1.0.3`](https://registry.npmjs.org/@lezer/json/-/json-1.0.3.tgz) | npm 直接运行 | `MIT` | N232 |
| [`@tauri-apps/api@2.13.0`](https://registry.npmjs.org/@tauri-apps/api/-/api-2.13.0.tgz) | npm 直接运行 | `Apache-2.0 OR MIT` | N074, N187 |
| [`@tauri-apps/cli@2.13.1`](https://registry.npmjs.org/@tauri-apps/cli/-/cli-2.13.1.tgz) | npm 直接开发 | `Apache-2.0 OR MIT` | 仅声明 |
| [`@tauri-apps/plugin-dialog@2.9.0`](https://registry.npmjs.org/@tauri-apps/plugin-dialog/-/plugin-dialog-2.9.0.tgz) | npm 直接运行 | `MIT OR Apache-2.0` | N188, N187 |
| [`@types/node@24.19.5`](https://registry.npmjs.org/@types/node/-/node-24.19.5.tgz) | npm 直接开发 | `MIT` | 仅声明 |
| [`@types/react@19.3.4`](https://registry.npmjs.org/@types/react/-/react-19.3.4.tgz) | npm 直接开发 | `MIT` | 仅声明 |
| [`@types/react-dom@19.3.0`](https://registry.npmjs.org/@types/react-dom/-/react-dom-19.3.0.tgz) | npm 直接开发 | `MIT` | 仅声明 |
| [`@vitejs/plugin-react@5.2.0`](https://registry.npmjs.org/@vitejs/plugin-react/-/plugin-react-5.2.0.tgz) | npm 直接开发 | `MIT` | 仅声明 |
| [`axe-core@4.14.1`](https://registry.npmjs.org/axe-core/-/axe-core-4.14.1.tgz) | npm 直接开发 | `MPL-2.0` | 仅声明 |
| [`lucide-react@0.544.0`](https://registry.npmjs.org/lucide-react/-/lucide-react-0.544.0.tgz) | npm 直接运行 | `ISC` | N235 |
| [`playwright@1.66.1`](https://registry.npmjs.org/playwright/-/playwright-1.66.1.tgz) | npm 直接开发 | `Apache-2.0` | 仅声明 |
| [`prettier@3.10.3`](https://registry.npmjs.org/prettier/-/prettier-3.10.3.tgz) | npm 直接开发 | `MIT` | 仅声明 |
| [`react@19.3.1`](https://registry.npmjs.org/react/-/react-19.3.1.tgz) | npm 直接运行 | `MIT` | N236 |
| [`react-dom@19.3.1`](https://registry.npmjs.org/react-dom/-/react-dom-19.3.1.tgz) | npm 直接运行 | `MIT` | N236 |
| [`typescript@5.9.3`](https://registry.npmjs.org/typescript/-/typescript-5.9.3.tgz) | npm 直接开发 | `Apache-2.0` | 仅声明 |
| [`vite@7.3.8`](https://registry.npmjs.org/vite/-/vite-7.3.8.tgz) | npm 直接开发 | `MIT` | 仅声明 |

### Cargo 传递依赖

| 组件与源码 | 类别 | 声明 | 文本编号 |
| --- | --- | --- | --- |
| [`adler2@2.0.1`](https://crates.io/api/v1/crates/adler2/2.0.1/download) | Cargo 传递 | `0BSD OR MIT OR Apache-2.0` | N001, N002, N003 |
| [`adler32furious@0.1.2`](https://crates.io/api/v1/crates/adler32furious/0.1.2/download) | Cargo 传递 | `MIT OR Apache-2.0` | N004, N005 |
| [`aho-corasick@1.1.5`](https://crates.io/api/v1/crates/aho-corasick/1.1.5/download) | Cargo 传递 | `Unlicense OR MIT` | N006, N007, N008 |
| [`alloc-no-stdlib@3.0.0`](https://crates.io/api/v1/crates/alloc-no-stdlib/3.0.0/download) | Cargo 传递 | `BSD-3-Clause` | N009 |
| [`alloc-stdlib@0.3.0`](https://crates.io/api/v1/crates/alloc-stdlib/0.3.0/download) | Cargo 传递 | `BSD-3-Clause` | N009 |
| [`anyhow@1.0.105`](https://crates.io/api/v1/crates/anyhow/1.0.105/download) | Cargo 传递 | `MIT OR Apache-2.0` | N010, N003 |
| [`arrayvec@0.7.9`](https://crates.io/api/v1/crates/arrayvec/0.7.9/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N012 |
| [`async-channel@2.5.0`](https://crates.io/api/v1/crates/async-channel/2.5.0/download) | Cargo 传递 | `Apache-2.0 OR MIT` | N011, N003 |
| [`atk@0.19.0`](https://crates.io/api/v1/crates/atk/0.19.0/download) | Cargo 传递 | `MIT` | N013, N014 |
| [`atk-sys@0.19.0`](https://crates.io/api/v1/crates/atk-sys/0.19.0/download) | Cargo 传递 | `MIT` | N014 |
| [`atomic-waker@1.1.2`](https://crates.io/api/v1/crates/atomic-waker/1.1.2/download) | Cargo 传递 | `Apache-2.0 OR MIT` | N011, N003, N015 |
| [`autocfg@1.5.2`](https://crates.io/api/v1/crates/autocfg/1.5.2/download) | Cargo 传递 | `Apache-2.0 OR MIT` | N011, N016 |
| [`base64@0.21.7`](https://crates.io/api/v1/crates/base64/0.21.7/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N017 |
| [`bit-set@0.11.1`](https://crates.io/api/v1/crates/bit-set/0.11.1/download) | Cargo 传递 | `Apache-2.0 OR MIT` | N019, N020 |
| [`bit-vec@0.10.2`](https://crates.io/api/v1/crates/bit-vec/0.10.2/download) | Cargo 传递 | `Apache-2.0 OR MIT` | N019, N020 |
| [`bitflags@2.13.3`](https://crates.io/api/v1/crates/bitflags/2.13.3/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N021 |
| [`block-buffer@0.12.3`](https://crates.io/api/v1/crates/block-buffer/0.12.3/download) | Cargo 传递 | `MIT OR Apache-2.0` | N025, N026 |
| [`block2@0.6.2`](https://crates.io/api/v1/crates/block2/0.6.2/download) | Cargo 传递 | `MIT` | N027, N014 |
| [`brotli@9.1.6`](https://crates.io/api/v1/crates/brotli/9.1.6/download) | Cargo 传递 | `BSD-3-Clause AND MIT` | N009, N028 |
| [`brotli-decompressor@6.4.2`](https://crates.io/api/v1/crates/brotli-decompressor/6.4.2/download) | Cargo 传递 | `BSD-3-Clause/MIT` | N009 |
| [`bstr@1.14.0`](https://crates.io/api/v1/crates/bstr/1.14.0/download) | Cargo 传递 | `MIT OR Apache-2.0` | N029, N011, N030 |
| [`bumpalo@3.20.4`](https://crates.io/api/v1/crates/bumpalo/3.20.4/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N031 |
| [`byteorder@1.5.1`](https://crates.io/api/v1/crates/byteorder/1.5.1/download) | Cargo 传递 | `Unlicense OR MIT` | N006, N007, N008 |
| [`bytes@1.12.2`](https://crates.io/api/v1/crates/bytes/1.12.2/download) | Cargo 传递 | `MIT` | N032 |
| [`cairo-rs@0.22.11`](https://crates.io/api/v1/crates/cairo-rs/0.22.11/download) | Cargo 传递 | `MIT` | N013, N014 |
| [`cairo-sys-rs@0.22.9`](https://crates.io/api/v1/crates/cairo-sys-rs/0.22.9/download) | Cargo 传递 | `MIT` | N014 |
| [`camino@1.2.6`](https://crates.io/api/v1/crates/camino/1.2.6/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N003 |
| [`cargo-platform@0.3.5`](https://crates.io/api/v1/crates/cargo-platform/0.3.5/download) | Cargo 传递 | `MIT OR Apache-2.0` | N002, N003 |
| [`cargo_metadata@0.23.1`](https://crates.io/api/v1/crates/cargo_metadata/0.23.1/download) | Cargo 传递 | `MIT` | N003 |
| [`cargo_toml@1.0.1`](https://crates.io/api/v1/crates/cargo_toml/1.0.1/download) | Cargo 传递 | `Apache-2.0 OR MIT` | N033 |
| [`cesu8@1.1.0`](https://crates.io/api/v1/crates/cesu8/1.1.0/download) | Cargo 传递 | `Apache-2.0/MIT` | N035 |
| [`cfb@0.14.0`](https://crates.io/api/v1/crates/cfb/0.14.0/download) | Cargo 传递 | `MIT` | N036 |
| [`cfg-expr@0.20.11`](https://crates.io/api/v1/crates/cfg-expr/0.20.11/download) | Cargo 传递 | `MIT OR Apache-2.0` | N019, N037 |
| [`cfg-if@1.0.5`](https://crates.io/api/v1/crates/cfg-if/1.0.5/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N034 |
| [`combine@4.6.10`](https://crates.io/api/v1/crates/combine/4.6.10/download) | Cargo 传递 | `MIT` | N038 |
| [`concurrent-queue@2.5.0`](https://crates.io/api/v1/crates/concurrent-queue/2.5.0/download) | Cargo 传递 | `Apache-2.0 OR MIT` | N011, N003 |
| [`const-oid@0.10.3`](https://crates.io/api/v1/crates/const-oid/0.10.3/download) | Cargo 传递 | `Apache-2.0 OR MIT` | N025, N039 |
| [`constant_time_eq@0.6.2`](https://crates.io/api/v1/crates/constant_time_eq/0.6.2/download) | Cargo 传递 | `CC0-1.0 OR MIT-0 OR Apache-2.0` | N010, N024, N040 |
| [`cookie@0.18.4`](https://crates.io/api/v1/crates/cookie/0.18.4/download) | Cargo 传递 | `MIT OR Apache-2.0` | N041, N042 |
| [`core-foundation@0.10.1`](https://crates.io/api/v1/crates/core-foundation/0.10.1/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N043 |
| [`core-foundation-sys@0.8.7`](https://crates.io/api/v1/crates/core-foundation-sys/0.8.7/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N043 |
| [`core-graphics@0.25.0`](https://crates.io/api/v1/crates/core-graphics/0.25.0/download) | Cargo 传递 | `MIT OR Apache-2.0` | N044, N011, N043 |
| [`core-graphics-types@0.2.0`](https://crates.io/api/v1/crates/core-graphics-types/0.2.0/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N043 |
| [`core_detect@1.0.0`](https://crates.io/api/v1/crates/core_detect/1.0.0/download) | Cargo 传递 | `MIT/Apache-2.0` | N011, N045 |
| [`cpufeatures@0.3.2`](https://crates.io/api/v1/crates/cpufeatures/0.3.2/download) | Cargo 传递 | `MIT OR Apache-2.0` | N025, N039 |
| [`crossbeam-channel@0.5.17`](https://crates.io/api/v1/crates/crossbeam-channel/0.5.17/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N047, N048 |
| [`crossbeam-utils@0.8.23`](https://crates.io/api/v1/crates/crossbeam-utils/0.8.23/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N047 |
| [`crypto-common@0.2.2`](https://crates.io/api/v1/crates/crypto-common/0.2.2/download) | Cargo 传递 | `MIT OR Apache-2.0` | N025, N049 |
| [`cssparser@0.38.0`](https://crates.io/api/v1/crates/cssparser/0.38.0/download) | Cargo 传递 | `MPL-2.0` | N050 |
| [`cssparser-macros@0.7.1`](https://crates.io/api/v1/crates/cssparser-macros/0.7.1/download) | Cargo 传递 | `MPL-2.0` | N050 |
| [`ctor@1.0.15`](https://crates.io/api/v1/crates/ctor/1.0.15/download) | Cargo 传递 | `Apache-2.0 OR MIT` | N051, N052 |
| [`darling@0.24.1`](https://crates.io/api/v1/crates/darling/0.24.1/download) | Cargo 传递 | `MIT` | N053 |
| [`darling_core@0.24.1`](https://crates.io/api/v1/crates/darling_core/0.24.1/download) | Cargo 传递 | `MIT` | N053 |
| [`darling_macro@0.24.1`](https://crates.io/api/v1/crates/darling_macro/0.24.1/download) | Cargo 传递 | `MIT` | N053 |
| [`dbus@0.9.12`](https://crates.io/api/v1/crates/dbus/0.9.12/download) | Cargo 传递 | `Apache-2.0/MIT` | N054, N055 |
| [`deranged@0.5.9`](https://crates.io/api/v1/crates/deranged/0.5.9/download) | Cargo 传递 | `MIT OR Apache-2.0` | N056, N057 |
| [`derive_more@2.1.1`](https://crates.io/api/v1/crates/derive_more/2.1.1/download) | Cargo 传递 | `MIT` | N058 |
| [`derive_more-impl@2.1.1`](https://crates.io/api/v1/crates/derive_more-impl/2.1.1/download) | Cargo 传递 | `MIT` | N058 |
| [`digest@0.11.3`](https://crates.io/api/v1/crates/digest/0.11.3/download) | Cargo 传递 | `MIT OR Apache-2.0` | N025, N059 |
| [`dirs@7.0.0`](https://crates.io/api/v1/crates/dirs/7.0.0/download) | Cargo 传递 | `MIT OR Apache-2.0` | N060, N061 |
| [`dirs-sys@0.5.0`](https://crates.io/api/v1/crates/dirs-sys/0.5.0/download) | Cargo 传递 | `MIT OR Apache-2.0` | N060, N061 |
| [`dispatch2@0.3.1`](https://crates.io/api/v1/crates/dispatch2/0.3.1/download) | Cargo 传递 | `Zlib OR Apache-2.0 OR MIT` | N027, N014 |
| [`displaydoc@0.2.7`](https://crates.io/api/v1/crates/displaydoc/0.2.7/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N003 |
| [`dlopen2@0.8.2`](https://crates.io/api/v1/crates/dlopen2/0.8.2/download) | Cargo 传递 | `MIT` | N062 |
| [`dlopen2_derive@0.4.3`](https://crates.io/api/v1/crates/dlopen2_derive/0.4.3/download) | Cargo 传递 | `MIT` | N062 |
| [`dom_query@0.30.1`](https://crates.io/api/v1/crates/dom_query/0.30.1/download) | Cargo 传递 | `MIT` | N063 |
| [`dpi@0.1.2`](https://crates.io/api/v1/crates/dpi/0.1.2/download) | Cargo 传递 | `Apache-2.0 AND MIT` | N051, N064 |
| [`dtoa@1.0.11`](https://crates.io/api/v1/crates/dtoa/1.0.11/download) | Cargo 传递 | `MIT OR Apache-2.0` | N010, N003 |
| [`dtoa-short@0.3.5`](https://crates.io/api/v1/crates/dtoa-short/0.3.5/download) | Cargo 传递 | `MPL-2.0` | N065 |
| [`dunce@1.0.5`](https://crates.io/api/v1/crates/dunce/1.0.5/download) | Cargo 传递 | `CC0-1.0 OR MIT-0 OR Apache-2.0` | N024 |
| [`dyn-clone@1.0.20`](https://crates.io/api/v1/crates/dyn-clone/1.0.20/download) | Cargo 传递 | `MIT OR Apache-2.0` | N010, N003 |
| [`embed-resource@3.0.12`](https://crates.io/api/v1/crates/embed-resource/3.0.12/download) | Cargo 传递 | `MIT` | N066 |
| [`embed_plist@1.2.2`](https://crates.io/api/v1/crates/embed_plist/1.2.2/download) | Cargo 传递 | `MIT OR Apache-2.0` | N067, N068 |
| [`equivalent@1.0.3`](https://crates.io/api/v1/crates/equivalent/1.0.3/download) | Cargo 传递 | `Apache-2.0 OR MIT` | N011, N072 |
| [`erased-serde@0.4.12`](https://crates.io/api/v1/crates/erased-serde/0.4.12/download) | Cargo 传递 | `MIT OR Apache-2.0` | N010, N003 |
| [`errno@0.3.15`](https://crates.io/api/v1/crates/errno/0.3.15/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N073 |
| [`event-listener@5.4.2`](https://crates.io/api/v1/crates/event-listener/5.4.2/download) | Cargo 传递 | `Apache-2.0 OR MIT` | N011, N003 |
| [`event-listener-strategy@0.5.4`](https://crates.io/api/v1/crates/event-listener-strategy/0.5.4/download) | Cargo 传递 | `Apache-2.0 OR MIT` | N011, N003 |
| [`fastrand@2.5.0`](https://crates.io/api/v1/crates/fastrand/2.5.0/download) | Cargo 传递 | `Apache-2.0 OR MIT` | N011, N003 |
| [`fdeflate@0.3.7`](https://crates.io/api/v1/crates/fdeflate/0.3.7/download) | Cargo 传递 | `MIT OR Apache-2.0` | N074, N075 |
| [`field-offset@0.3.8`](https://crates.io/api/v1/crates/field-offset/0.3.8/download) | Cargo 传递 | `MIT OR Apache-2.0` | N076, N077 |
| [`find-msvc-tools@0.1.18`](https://crates.io/api/v1/crates/find-msvc-tools/0.1.18/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N034 |
| [`fnv@1.0.7`](https://crates.io/api/v1/crates/fnv/1.0.7/download) | Cargo 传递 | `Apache-2.0 / MIT` | N011, N079 |
| [`foldhash@0.2.0`](https://crates.io/api/v1/crates/foldhash/0.2.0/download) | Cargo 传递 | `Zlib` | N080 |
| [`foreign-types@0.5.0`](https://crates.io/api/v1/crates/foreign-types/0.5.0/download) | Cargo 传递 | `MIT/Apache-2.0` | N004, N081 |
| [`foreign-types-macros@0.2.4`](https://crates.io/api/v1/crates/foreign-types-macros/0.2.4/download) | Cargo 传递 | `MIT/Apache-2.0` | N004, N081 |
| [`foreign-types-shared@0.3.1`](https://crates.io/api/v1/crates/foreign-types-shared/0.3.1/download) | Cargo 传递 | `MIT/Apache-2.0` | N004, N081 |
| [`form_urlencoded@1.2.3`](https://crates.io/api/v1/crates/form_urlencoded/1.2.3/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N082 |
| [`futures-channel@0.3.34`](https://crates.io/api/v1/crates/futures-channel/0.3.34/download) | Cargo 传递 | `MIT OR Apache-2.0` | N083, N084 |
| [`futures-core@0.3.34`](https://crates.io/api/v1/crates/futures-core/0.3.34/download) | Cargo 传递 | `MIT OR Apache-2.0` | N083, N084 |
| [`futures-executor@0.3.34`](https://crates.io/api/v1/crates/futures-executor/0.3.34/download) | Cargo 传递 | `MIT OR Apache-2.0` | N083, N084 |
| [`futures-io@0.3.34`](https://crates.io/api/v1/crates/futures-io/0.3.34/download) | Cargo 传递 | `MIT OR Apache-2.0` | N083, N084 |
| [`futures-macro@0.3.34`](https://crates.io/api/v1/crates/futures-macro/0.3.34/download) | Cargo 传递 | `MIT OR Apache-2.0` | N083, N084 |
| [`futures-sink@0.3.34`](https://crates.io/api/v1/crates/futures-sink/0.3.34/download) | Cargo 传递 | `MIT OR Apache-2.0` | N083, N084 |
| [`futures-task@0.3.34`](https://crates.io/api/v1/crates/futures-task/0.3.34/download) | Cargo 传递 | `MIT OR Apache-2.0` | N083, N084 |
| [`futures-util@0.3.34`](https://crates.io/api/v1/crates/futures-util/0.3.34/download) | Cargo 传递 | `MIT OR Apache-2.0` | N083, N084 |
| [`gdk@0.19.0`](https://crates.io/api/v1/crates/gdk/0.19.0/download) | Cargo 传递 | `MIT` | N013, N014 |
| [`gdk-pixbuf@0.22.11`](https://crates.io/api/v1/crates/gdk-pixbuf/0.22.11/download) | Cargo 传递 | `MIT` | N013, N014 |
| [`gdk-pixbuf-sys@0.22.9`](https://crates.io/api/v1/crates/gdk-pixbuf-sys/0.22.9/download) | Cargo 传递 | `MIT` | N014 |
| [`gdk-sys@0.19.0`](https://crates.io/api/v1/crates/gdk-sys/0.19.0/download) | Cargo 传递 | `MIT` | N014 |
| [`gdkwayland-sys@0.19.0`](https://crates.io/api/v1/crates/gdkwayland-sys/0.19.0/download) | Cargo 传递 | `MIT` | N014 |
| [`gdkx11@0.19.0`](https://crates.io/api/v1/crates/gdkx11/0.19.0/download) | Cargo 传递 | `MIT` | N013, N014 |
| [`gdkx11-sys@0.19.0`](https://crates.io/api/v1/crates/gdkx11-sys/0.19.0/download) | Cargo 传递 | `MIT` | N014 |
| [`getrandom@0.3.4`](https://crates.io/api/v1/crates/getrandom/0.3.4/download) | Cargo 传递 | `MIT OR Apache-2.0` | N085, N086 |
| [`getrandom@0.4.4`](https://crates.io/api/v1/crates/getrandom/0.4.4/download) | Cargo 传递 | `MIT OR Apache-2.0` | N085, N087 |
| [`gio@0.22.11`](https://crates.io/api/v1/crates/gio/0.22.11/download) | Cargo 传递 | `MIT` | N013, N014 |
| [`gio-sys@0.22.11`](https://crates.io/api/v1/crates/gio-sys/0.22.11/download) | Cargo 传递 | `MIT` | N014 |
| [`glib@0.22.11`](https://crates.io/api/v1/crates/glib/0.22.11/download) | Cargo 传递 | `MIT` | N013, N014 |
| [`glib-macros@0.22.11`](https://crates.io/api/v1/crates/glib-macros/0.22.11/download) | Cargo 传递 | `MIT` | N013, N014 |
| [`glib-sys@0.22.11`](https://crates.io/api/v1/crates/glib-sys/0.22.11/download) | Cargo 传递 | `MIT` | N014 |
| [`glob@0.3.4`](https://crates.io/api/v1/crates/glob/0.3.4/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N021 |
| [`gobject-sys@0.22.9`](https://crates.io/api/v1/crates/gobject-sys/0.22.9/download) | Cargo 传递 | `MIT` | N014 |
| [`gtk@0.19.0`](https://crates.io/api/v1/crates/gtk/0.19.0/download) | Cargo 传递 | `MIT` | N013, N014 |
| [`gtk-sys@0.19.0`](https://crates.io/api/v1/crates/gtk-sys/0.19.0/download) | Cargo 传递 | `MIT` | N014 |
| [`gtk3-macros@0.19.0`](https://crates.io/api/v1/crates/gtk3-macros/0.19.0/download) | Cargo 传递 | `MIT` | N013, N014 |
| [`hashbrown@0.12.3`](https://crates.io/api/v1/crates/hashbrown/0.12.3/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N088 |
| [`hashbrown@0.17.2`](https://crates.io/api/v1/crates/hashbrown/0.17.2/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N088 |
| [`heck@0.5.0`](https://crates.io/api/v1/crates/heck/0.5.0/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N089 |
| [`html5ever@0.40.1`](https://crates.io/api/v1/crates/html5ever/0.40.1/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N090 |
| [`http@1.6.0`](https://crates.io/api/v1/crates/http/1.6.0/download) | Cargo 传递 | `MIT OR Apache-2.0` | N091, N092 |
| [`http-body@1.1.0`](https://crates.io/api/v1/crates/http-body/1.1.0/download) | Cargo 传递 | `MIT` | N093 |
| [`http-body-util@0.1.5`](https://crates.io/api/v1/crates/http-body-util/0.1.5/download) | Cargo 传递 | `MIT` | N093 |
| [`httparse@1.10.1`](https://crates.io/api/v1/crates/httparse/1.10.1/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N094 |
| [`hybrid-array@0.4.16`](https://crates.io/api/v1/crates/hybrid-array/0.4.16/download) | Cargo 传递 | `MIT OR Apache-2.0` | N025, N095 |
| [`hyper@1.13.1`](https://crates.io/api/v1/crates/hyper/1.13.1/download) | Cargo 传递 | `MIT` | N096 |
| [`hyper-util@0.1.22`](https://crates.io/api/v1/crates/hyper-util/0.1.22/download) | Cargo 传递 | `MIT` | N097 |
| [`ico@0.6.0`](https://crates.io/api/v1/crates/ico/0.6.0/download) | Cargo 传递 | `MIT` | N098 |
| [`icu_collections@2.4.0`](https://crates.io/api/v1/crates/icu_collections/2.4.0/download) | Cargo 传递 | `Unicode-3.0` | N099 |
| [`icu_locale_core@2.4.0`](https://crates.io/api/v1/crates/icu_locale_core/2.4.0/download) | Cargo 传递 | `Unicode-3.0` | N099 |
| [`icu_normalizer@2.4.0`](https://crates.io/api/v1/crates/icu_normalizer/2.4.0/download) | Cargo 传递 | `Unicode-3.0` | N099 |
| [`icu_normalizer_data@2.4.0`](https://crates.io/api/v1/crates/icu_normalizer_data/2.4.0/download) | Cargo 传递 | `Unicode-3.0` | N099 |
| [`icu_properties@2.4.0`](https://crates.io/api/v1/crates/icu_properties/2.4.0/download) | Cargo 传递 | `Unicode-3.0` | N099 |
| [`icu_properties_data@2.4.0`](https://crates.io/api/v1/crates/icu_properties_data/2.4.0/download) | Cargo 传递 | `Unicode-3.0` | N099 |
| [`icu_provider@2.4.0`](https://crates.io/api/v1/crates/icu_provider/2.4.0/download) | Cargo 传递 | `Unicode-3.0` | N099 |
| [`ident_case@1.0.1`](https://crates.io/api/v1/crates/ident_case/1.0.1/download) | Cargo 传递 | `MIT/Apache-2.0` | N100 |
| [`idna@1.1.0`](https://crates.io/api/v1/crates/idna/1.1.0/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N101 |
| [`idna_adapter@1.2.2`](https://crates.io/api/v1/crates/idna_adapter/1.2.2/download) | Cargo 传递 | `Apache-2.0 OR MIT` | N011, N102 |
| [`indexmap@1.9.3`](https://crates.io/api/v1/crates/indexmap/1.9.3/download) | Cargo 传递 | `Apache-2.0 OR MIT` | N011, N103 |
| [`indexmap@2.15.0`](https://crates.io/api/v1/crates/indexmap/2.15.0/download) | Cargo 传递 | `Apache-2.0 OR MIT` | N011, N103 |
| [`infer@0.22.0`](https://crates.io/api/v1/crates/infer/0.22.0/download) | Cargo 传递 | `MIT` | N104 |
| [`ipnet@2.12.3`](https://crates.io/api/v1/crates/ipnet/2.12.3/download) | Cargo 传递 | `MIT OR Apache-2.0` | N105, N106 |
| [`itoa@1.0.19`](https://crates.io/api/v1/crates/itoa/1.0.19/download) | Cargo 传递 | `MIT OR Apache-2.0` | N010, N003 |
| [`javascriptcore-rs@2.1.0`](https://crates.io/api/v1/crates/javascriptcore-rs/2.1.0/download) | Cargo 传递 | `MIT` | N107 |
| [`javascriptcore-rs-sys@2.1.0`](https://crates.io/api/v1/crates/javascriptcore-rs-sys/2.1.0/download) | Cargo 传递 | `MIT` | N108 |
| [`jni@0.21.1`](https://crates.io/api/v1/crates/jni/0.21.1/download) | Cargo 传递 | `MIT/Apache-2.0` | N011, N109 |
| [`jni-sys@0.3.1`](https://crates.io/api/v1/crates/jni-sys/0.3.1/download) | Cargo 传递 | `MIT OR Apache-2.0` | N004, N110 |
| [`jni-sys@0.4.1`](https://crates.io/api/v1/crates/jni-sys/0.4.1/download) | Cargo 传递 | `MIT OR Apache-2.0` | N004, N110 |
| [`jni-sys-macros@0.4.1`](https://crates.io/api/v1/crates/jni-sys-macros/0.4.1/download) | Cargo 传递 | `MIT OR Apache-2.0` | N110 |
| [`js-sys@0.3.108`](https://crates.io/api/v1/crates/js-sys/0.3.108/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N034 |
| [`json-patch@5.0.0`](https://crates.io/api/v1/crates/json-patch/5.0.0/download) | Cargo 传递 | `MIT/Apache-2.0` | N004, N111 |
| [`jsonptr@0.8.2`](https://crates.io/api/v1/crates/jsonptr/0.8.2/download) | Cargo 传递 | `MIT OR Apache-2.0` | N112, N113 |
| [`keyboard-types@0.8.3`](https://crates.io/api/v1/crates/keyboard-types/0.8.3/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N114 |
| [`libappindicator@0.10.0`](https://crates.io/api/v1/crates/libappindicator/0.10.0/download) | Cargo 传递 | `Apache-2.0 OR MIT` | N011, N115 |
| [`libappindicator-sys@0.10.0`](https://crates.io/api/v1/crates/libappindicator-sys/0.10.0/download) | Cargo 传递 | `Apache-2.0 OR MIT` | N115 |
| [`libdbus-sys@0.2.7`](https://crates.io/api/v1/crates/libdbus-sys/0.2.7/download) | Cargo 传递 | `Apache-2.0/MIT` | N054, N055, N117, N118, N119 |
| [`libloading@0.9.1`](https://crates.io/api/v1/crates/libloading/0.9.1/download) | Cargo 传递 | `ISC` | N120 |
| [`libredox@0.1.25`](https://crates.io/api/v1/crates/libredox/0.1.25/download) | Cargo 传递 | `MIT` | N121 |
| [`link-section@0.19.5`](https://crates.io/api/v1/crates/link-section/0.19.5/download) | Cargo 传递 | `Apache-2.0 OR MIT` | N051, N052 |
| [`linux-raw-sys@0.12.1`](https://crates.io/api/v1/crates/linux-raw-sys/0.12.1/download) | Cargo 传递 | `Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT` | N122, N011, N123, N003 |
| [`litemap@0.8.3`](https://crates.io/api/v1/crates/litemap/0.8.3/download) | Cargo 传递 | `Unicode-3.0` | N099 |
| [`lock_api@0.4.14`](https://crates.io/api/v1/crates/lock_api/0.4.14/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N124 |
| [`log@0.4.35`](https://crates.io/api/v1/crates/log/0.4.35/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N021 |
| [`markup5ever@0.40.0`](https://crates.io/api/v1/crates/markup5ever/0.40.0/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N090 |
| [`memchr@2.8.4`](https://crates.io/api/v1/crates/memchr/2.8.4/download) | Cargo 传递 | `Unlicense OR MIT` | N006, N007, N008 |
| [`memoffset@0.9.1`](https://crates.io/api/v1/crates/memoffset/0.9.1/download) | Cargo 传递 | `MIT` | N125 |
| [`mime@0.3.18`](https://crates.io/api/v1/crates/mime/0.3.18/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N126 |
| [`miniz_oxide@0.8.9`](https://crates.io/api/v1/crates/miniz_oxide/0.8.9/download) | Cargo 传递 | `MIT OR Zlib OR Apache-2.0` | N127, N074, N128, N129 |
| [`miniz_oxide@0.9.1`](https://crates.io/api/v1/crates/miniz_oxide/0.9.1/download) | Cargo 传递 | `MIT OR Zlib OR Apache-2.0` | N127, N074, N128, N129 |
| [`mio@1.2.6`](https://crates.io/api/v1/crates/mio/1.2.6/download) | Cargo 传递 | `MIT` | N130 |
| [`muda@0.22.3`](https://crates.io/api/v1/crates/muda/0.22.3/download) | Cargo 传递 | `Apache-2.0 OR MIT` | N011, N131, N132 |
| [`multiversion_no_op@1.0.0`](https://crates.io/api/v1/crates/multiversion_no_op/1.0.0/download) | Cargo 传递 | `Apache-2.0 OR MIT` | N133, N067, N070 |
| [`ndk@0.9.0`](https://crates.io/api/v1/crates/ndk/0.9.0/download) | Cargo 传递 | `MIT OR Apache-2.0` | N100 |
| [`ndk-context@0.1.1`](https://crates.io/api/v1/crates/ndk-context/0.1.1/download) | Cargo 传递 | `MIT OR Apache-2.0` | N100 |
| [`ndk-sys@0.6.0+11769913`](https://crates.io/api/v1/crates/ndk-sys/0.6.0+11769913/download) | Cargo 传递 | `MIT OR Apache-2.0` | N100 |
| [`new_debug_unreachable@1.0.6`](https://crates.io/api/v1/crates/new_debug_unreachable/1.0.6/download) | Cargo 传递 | `MIT` | N134 |
| [`num-conv@0.2.2`](https://crates.io/api/v1/crates/num-conv/0.2.2/download) | Cargo 传递 | `MIT OR Apache-2.0` | N074, N135 |
| [`num_enum@0.7.7`](https://crates.io/api/v1/crates/num_enum/0.7.7/download) | Cargo 传递 | `BSD-3-Clause OR MIT OR Apache-2.0` | N010, N136, N003 |
| [`num_enum_derive@0.7.7`](https://crates.io/api/v1/crates/num_enum_derive/0.7.7/download) | Cargo 传递 | `BSD-3-Clause OR MIT OR Apache-2.0` | N010, N136, N003 |
| [`objc2@0.6.5`](https://crates.io/api/v1/crates/objc2/0.6.5/download) | Cargo 传递 | `MIT` | N027, N014 |
| [`objc2-app-kit@0.3.2`](https://crates.io/api/v1/crates/objc2-app-kit/0.3.2/download) | Cargo 传递 | `Zlib OR Apache-2.0 OR MIT` | N027, N014 |
| [`objc2-cloud-kit@0.3.2`](https://crates.io/api/v1/crates/objc2-cloud-kit/0.3.2/download) | Cargo 传递 | `Zlib OR Apache-2.0 OR MIT` | N027, N014 |
| [`objc2-core-data@0.3.2`](https://crates.io/api/v1/crates/objc2-core-data/0.3.2/download) | Cargo 传递 | `Zlib OR Apache-2.0 OR MIT` | N027, N014 |
| [`objc2-core-foundation@0.3.2`](https://crates.io/api/v1/crates/objc2-core-foundation/0.3.2/download) | Cargo 传递 | `Zlib OR Apache-2.0 OR MIT` | N027, N014 |
| [`objc2-core-graphics@0.3.2`](https://crates.io/api/v1/crates/objc2-core-graphics/0.3.2/download) | Cargo 传递 | `Zlib OR Apache-2.0 OR MIT` | N027, N014 |
| [`objc2-core-image@0.3.2`](https://crates.io/api/v1/crates/objc2-core-image/0.3.2/download) | Cargo 传递 | `Zlib OR Apache-2.0 OR MIT` | N027, N014 |
| [`objc2-core-location@0.3.2`](https://crates.io/api/v1/crates/objc2-core-location/0.3.2/download) | Cargo 传递 | `Zlib OR Apache-2.0 OR MIT` | N027, N014 |
| [`objc2-core-text@0.3.2`](https://crates.io/api/v1/crates/objc2-core-text/0.3.2/download) | Cargo 传递 | `Zlib OR Apache-2.0 OR MIT` | N027, N014 |
| [`objc2-encode@4.1.0`](https://crates.io/api/v1/crates/objc2-encode/4.1.0/download) | Cargo 传递 | `MIT` | N027, N014 |
| [`objc2-exception-helper@0.1.1`](https://crates.io/api/v1/crates/objc2-exception-helper/0.1.1/download) | Cargo 传递 | `Zlib OR Apache-2.0 OR MIT` | N027, N014 |
| [`objc2-foundation@0.3.2`](https://crates.io/api/v1/crates/objc2-foundation/0.3.2/download) | Cargo 传递 | `MIT` | N027, N014 |
| [`objc2-io-surface@0.3.2`](https://crates.io/api/v1/crates/objc2-io-surface/0.3.2/download) | Cargo 传递 | `Zlib OR Apache-2.0 OR MIT` | N027, N014 |
| [`objc2-quartz-core@0.3.2`](https://crates.io/api/v1/crates/objc2-quartz-core/0.3.2/download) | Cargo 传递 | `Zlib OR Apache-2.0 OR MIT` | N027, N014 |
| [`objc2-ui-kit@0.3.2`](https://crates.io/api/v1/crates/objc2-ui-kit/0.3.2/download) | Cargo 传递 | `Zlib OR Apache-2.0 OR MIT` | N027, N014 |
| [`objc2-uniform-type-identifiers@0.3.2`](https://crates.io/api/v1/crates/objc2-uniform-type-identifiers/0.3.2/download) | Cargo 传递 | `Zlib OR Apache-2.0 OR MIT` | N027, N014 |
| [`objc2-user-notifications@0.3.2`](https://crates.io/api/v1/crates/objc2-user-notifications/0.3.2/download) | Cargo 传递 | `Zlib OR Apache-2.0 OR MIT` | N027, N014 |
| [`objc2-web-kit@0.3.2`](https://crates.io/api/v1/crates/objc2-web-kit/0.3.2/download) | Cargo 传递 | `Zlib OR Apache-2.0 OR MIT` | N027, N014 |
| [`once_cell@1.21.4`](https://crates.io/api/v1/crates/once_cell/1.21.4/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N003 |
| [`option-ext@0.2.0`](https://crates.io/api/v1/crates/option-ext/0.2.0/download) | Cargo 传递 | `MPL-2.0` | N137 |
| [`pango@0.22.9`](https://crates.io/api/v1/crates/pango/0.22.9/download) | Cargo 传递 | `MIT` | N013, N014 |
| [`pango-sys@0.22.11`](https://crates.io/api/v1/crates/pango-sys/0.22.11/download) | Cargo 传递 | `MIT` | N014 |
| [`parking@2.2.1`](https://crates.io/api/v1/crates/parking/2.2.1/download) | Cargo 传递 | `Apache-2.0 OR MIT` | N011, N003, N138 |
| [`parking_lot@0.12.5`](https://crates.io/api/v1/crates/parking_lot/0.12.5/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N124 |
| [`parking_lot_core@0.9.12`](https://crates.io/api/v1/crates/parking_lot_core/0.9.12/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N124 |
| [`percent-encoding@2.3.2`](https://crates.io/api/v1/crates/percent-encoding/2.3.2/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N101 |
| [`phf@0.14.0`](https://crates.io/api/v1/crates/phf/0.14.0/download) | Cargo 传递 | `MIT` | N139 |
| [`phf_codegen@0.14.0`](https://crates.io/api/v1/crates/phf_codegen/0.14.0/download) | Cargo 传递 | `MIT` | N139 |
| [`phf_generator@0.14.0`](https://crates.io/api/v1/crates/phf_generator/0.14.0/download) | Cargo 传递 | `MIT` | N139 |
| [`phf_macros@0.14.0`](https://crates.io/api/v1/crates/phf_macros/0.14.0/download) | Cargo 传递 | `MIT` | N139 |
| [`phf_shared@0.14.0`](https://crates.io/api/v1/crates/phf_shared/0.14.0/download) | Cargo 传递 | `MIT` | N139 |
| [`pin-project-lite@0.2.19`](https://crates.io/api/v1/crates/pin-project-lite/0.2.19/download) | Cargo 传递 | `Apache-2.0 OR MIT` | N074, N003 |
| [`pkg-config@0.3.34`](https://crates.io/api/v1/crates/pkg-config/0.3.34/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N034 |
| [`plist@1.11.0`](https://crates.io/api/v1/crates/plist/1.11.0/download) | Cargo 传递 | `MIT` | N140 |
| [`png@0.18.1`](https://crates.io/api/v1/crates/png/0.18.1/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N141 |
| [`potential_utf@0.1.6`](https://crates.io/api/v1/crates/potential_utf/0.1.6/download) | Cargo 传递 | `Unicode-3.0` | N099 |
| [`powerfmt@0.2.1`](https://crates.io/api/v1/crates/powerfmt/0.2.1/download) | Cargo 传递 | `MIT OR Apache-2.0` | N142, N143 |
| [`precomputed-hash@0.1.1`](https://crates.io/api/v1/crates/precomputed-hash/0.1.1/download) | Cargo 传递 | `MIT` | N144 |
| [`proc-macro-crate@3.5.0`](https://crates.io/api/v1/crates/proc-macro-crate/3.5.0/download) | Cargo 传递 | `MIT OR Apache-2.0` | N002, N003 |
| [`proc-macro2@1.0.113`](https://crates.io/api/v1/crates/proc-macro2/1.0.113/download) | Cargo 传递 | `MIT OR Apache-2.0` | N010, N003 |
| [`quick-xml@0.42.0`](https://crates.io/api/v1/crates/quick-xml/0.42.0/download) | Cargo 传递 | `MIT` | N145 |
| [`quote@1.0.47`](https://crates.io/api/v1/crates/quote/1.0.47/download) | Cargo 传递 | `MIT OR Apache-2.0` | N010, N003 |
| [`r-efi@5.3.0`](https://crates.io/api/v1/crates/r-efi/5.3.0/download) | Cargo 传递 | `MIT OR Apache-2.0 OR LGPL-2.1-or-later` | N146 |
| [`r-efi@7.2.0`](https://crates.io/api/v1/crates/r-efi/7.2.0/download) | Cargo 传递 | `MIT OR Apache-2.0 OR LGPL-2.1-or-later` | N147 |
| [`raw-window-handle@0.6.2`](https://crates.io/api/v1/crates/raw-window-handle/0.6.2/download) | Cargo 传递 | `MIT OR Apache-2.0 OR Zlib` | N074, N148, N149 |
| [`redox_syscall@0.5.18`](https://crates.io/api/v1/crates/redox_syscall/0.5.18/download) | Cargo 传递 | `MIT` | N150 |
| [`redox_users@0.5.3`](https://crates.io/api/v1/crates/redox_users/0.5.3/download) | Cargo 传递 | `MIT` | N151 |
| [`regex-automata@0.4.19`](https://crates.io/api/v1/crates/regex-automata/0.4.19/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N021 |
| [`regex-syntax@0.8.12`](https://crates.io/api/v1/crates/regex-syntax/0.8.12/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N021, N152 |
| [`reqwest@0.13.5`](https://crates.io/api/v1/crates/reqwest/0.13.5/download) | Cargo 传递 | `MIT OR Apache-2.0` | N153, N154 |
| [`rfd@0.18.0`](https://crates.io/api/v1/crates/rfd/0.18.0/download) | Cargo 传递 | `MIT` | N155, N156 |
| [`rustc-hash@2.1.5`](https://crates.io/api/v1/crates/rustc-hash/2.1.5/download) | Cargo 传递 | `Apache-2.0 OR MIT` | N010, N003 |
| [`rustc_version@0.4.1`](https://crates.io/api/v1/crates/rustc_version/0.4.1/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N124 |
| [`rustix@1.1.7`](https://crates.io/api/v1/crates/rustix/1.1.7/download) | Cargo 传递 | `Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT` | N157, N011, N123, N003 |
| [`rustversion@1.0.23`](https://crates.io/api/v1/crates/rustversion/1.0.23/download) | Cargo 传递 | `MIT OR Apache-2.0` | N010, N003 |
| [`same-file@1.0.6`](https://crates.io/api/v1/crates/same-file/1.0.6/download) | Cargo 传递 | `Unlicense/MIT` | N006, N158, N008 |
| [`schemars@0.8.22`](https://crates.io/api/v1/crates/schemars/0.8.22/download) | Cargo 传递 | `MIT` | N159 |
| [`schemars_derive@0.8.22`](https://crates.io/api/v1/crates/schemars_derive/0.8.22/download) | Cargo 传递 | `MIT` | N159 |
| [`scopeguard@1.2.0`](https://crates.io/api/v1/crates/scopeguard/1.2.0/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N160 |
| [`selectors@0.41.0`](https://crates.io/api/v1/crates/selectors/0.41.0/download) | Cargo 传递 | `MPL-2.0` | N161, N050 |
| [`semver@1.0.28`](https://crates.io/api/v1/crates/semver/1.0.28/download) | Cargo 传递 | `MIT OR Apache-2.0` | N010, N003 |
| [`serde-untagged@0.1.9`](https://crates.io/api/v1/crates/serde-untagged/0.1.9/download) | Cargo 传递 | `MIT OR Apache-2.0` | N010, N003 |
| [`serde_core@1.0.230`](https://crates.io/api/v1/crates/serde_core/1.0.230/download) | Cargo 传递 | `MIT OR Apache-2.0` | N010, N003 |
| [`serde_derive@1.0.230`](https://crates.io/api/v1/crates/serde_derive/1.0.230/download) | Cargo 传递 | `MIT OR Apache-2.0` | N010, N003 |
| [`serde_derive_internals@0.29.1`](https://crates.io/api/v1/crates/serde_derive_internals/0.29.1/download) | Cargo 传递 | `MIT OR Apache-2.0` | N010, N003 |
| [`serde_repr@0.1.21`](https://crates.io/api/v1/crates/serde_repr/0.1.21/download) | Cargo 传递 | `MIT OR Apache-2.0` | N010, N003 |
| [`serde_spanned@1.1.3`](https://crates.io/api/v1/crates/serde_spanned/1.1.3/download) | Cargo 传递 | `MIT OR Apache-2.0` | N162, N163 |
| [`serde_with@3.25.0`](https://crates.io/api/v1/crates/serde_with/3.25.0/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N164 |
| [`serde_with_macros@3.25.0`](https://crates.io/api/v1/crates/serde_with_macros/3.25.0/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N164 |
| [`serialize-to-javascript@0.1.2`](https://crates.io/api/v1/crates/serialize-to-javascript/0.1.2/download) | Cargo 传递 | `MIT OR Apache-2.0` | N165, N166 |
| [`serialize-to-javascript-impl@0.1.2`](https://crates.io/api/v1/crates/serialize-to-javascript-impl/0.1.2/download) | Cargo 传递 | `MIT OR Apache-2.0` | N165, N166 |
| [`servo_arc@0.5.0`](https://crates.io/api/v1/crates/servo_arc/0.5.0/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N003 |
| [`sha2@0.11.3`](https://crates.io/api/v1/crates/sha2/0.11.3/download) | Cargo 传递 | `MIT OR Apache-2.0` | N025, N167 |
| [`shlex@2.0.1`](https://crates.io/api/v1/crates/shlex/2.0.1/download) | Cargo 传递 | `MIT OR Apache-2.0` | N168, N169 |
| [`simd-adler32@0.3.10`](https://crates.io/api/v1/crates/simd-adler32/0.3.10/download) | Cargo 传递 | `MIT` | N170 |
| [`simdutf8@0.1.5`](https://crates.io/api/v1/crates/simdutf8/0.1.5/download) | Cargo 传递 | `MIT OR Apache-2.0` | N074, N100 |
| [`siphasher@1.0.6`](https://crates.io/api/v1/crates/siphasher/1.0.6/download) | Cargo 传递 | `MIT OR Apache-2.0` | N171, N067, N014 |
| [`sirocco@0.4.3`](https://crates.io/api/v1/crates/sirocco/0.4.3/download) | Cargo 传递 | `MIT OR Apache-2.0` | N004, N172 |
| [`slab@0.4.12`](https://crates.io/api/v1/crates/slab/0.4.12/download) | Cargo 传递 | `MIT` | N173 |
| [`smallvec@1.16.7`](https://crates.io/api/v1/crates/smallvec/1.16.7/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N174 |
| [`socket2@0.6.7`](https://crates.io/api/v1/crates/socket2/0.6.7/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N034 |
| [`soup3@0.9.0`](https://crates.io/api/v1/crates/soup3/0.9.0/download) | Cargo 传递 | `MIT` | N108 |
| [`soup3-sys@0.9.0`](https://crates.io/api/v1/crates/soup3-sys/0.9.0/download) | Cargo 传递 | `MIT` | N108 |
| [`stable_deref_trait@1.2.1`](https://crates.io/api/v1/crates/stable_deref_trait/1.2.1/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N175 |
| [`static_vcruntime@3.0.0`](https://crates.io/api/v1/crates/static_vcruntime/3.0.0/download) | Cargo 传递 | `MIT OR Apache-2.0 OR Zlib` | N176, N177, N178, N179 |
| [`string_cache@0.11.0`](https://crates.io/api/v1/crates/string_cache/0.11.0/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N043 |
| [`string_cache_codegen@0.11.2`](https://crates.io/api/v1/crates/string_cache_codegen/0.11.2/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N043 |
| [`strsim@0.11.1`](https://crates.io/api/v1/crates/strsim/0.11.1/download) | Cargo 传递 | `MIT` | N180 |
| [`swift-rs@1.0.9`](https://crates.io/api/v1/crates/swift-rs/1.0.9/download) | Cargo 传递 | `MIT OR Apache-2.0` | N181, N182 |
| [`syn@2.0.119`](https://crates.io/api/v1/crates/syn/2.0.119/download) | Cargo 传递 | `MIT OR Apache-2.0` | N010, N003 |
| [`syn@3.0.12`](https://crates.io/api/v1/crates/syn/3.0.12/download) | Cargo 传递 | `MIT OR Apache-2.0` | N010, N003 |
| [`sync_wrapper@1.0.3`](https://crates.io/api/v1/crates/sync_wrapper/1.0.3/download) | Cargo 传递 | `Apache-2.0` | N074 |
| [`synstructure@0.14.0`](https://crates.io/api/v1/crates/synstructure/0.14.0/download) | Cargo 传递 | `MIT` | N183 |
| [`system-deps@7.0.8`](https://crates.io/api/v1/crates/system-deps/7.0.8/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N003 |
| [`system-deps@9.0.1`](https://crates.io/api/v1/crates/system-deps/9.0.1/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N003 |
| [`tao@0.38.0`](https://crates.io/api/v1/crates/tao/0.38.0/download) | Cargo 传递 | `Apache-2.0` | N051, N184 |
| [`tao-macros@0.1.4`](https://crates.io/api/v1/crates/tao-macros/0.1.4/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N185, N186 |
| [`target-lexicon@0.13.5`](https://crates.io/api/v1/crates/target-lexicon/0.13.5/download) | Cargo 传递 | `Apache-2.0 WITH LLVM-exception` | N123 |
| [`tauri-codegen@2.8.1`](https://crates.io/api/v1/crates/tauri-codegen/2.8.1/download) | Cargo 传递 | `Apache-2.0 OR MIT` | N074, N187 |
| [`tauri-macros@2.8.1`](https://crates.io/api/v1/crates/tauri-macros/2.8.1/download) | Cargo 传递 | `Apache-2.0 OR MIT` | N074, N187 |
| [`tauri-plugin@2.8.1`](https://crates.io/api/v1/crates/tauri-plugin/2.8.1/download) | Cargo 传递 | `Apache-2.0 OR MIT` | N187 |
| [`tauri-plugin-fs@2.8.0`](https://crates.io/api/v1/crates/tauri-plugin-fs/2.8.0/download) | Cargo 传递 | `Apache-2.0 OR MIT` | N188, N074, N187 |
| [`tauri-runtime@2.13.1`](https://crates.io/api/v1/crates/tauri-runtime/2.13.1/download) | Cargo 传递 | `Apache-2.0 OR MIT` | N074, N187 |
| [`tauri-runtime-wry@2.14.0`](https://crates.io/api/v1/crates/tauri-runtime-wry/2.14.0/download) | Cargo 传递 | `Apache-2.0 OR MIT` | N074, N187 |
| [`tauri-utils@2.11.1`](https://crates.io/api/v1/crates/tauri-utils/2.11.1/download) | Cargo 传递 | `Apache-2.0 OR MIT` | N074, N187 |
| [`tauri-winres@0.3.7`](https://crates.io/api/v1/crates/tauri-winres/0.3.7/download) | Cargo 传递 | `MIT` | N189 |
| [`tendril@0.5.1`](https://crates.io/api/v1/crates/tendril/0.5.1/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N191 |
| [`thiserror@1.0.69`](https://crates.io/api/v1/crates/thiserror/1.0.69/download) | Cargo 传递 | `MIT OR Apache-2.0` | N010, N003 |
| [`thiserror@2.0.27`](https://crates.io/api/v1/crates/thiserror/2.0.27/download) | Cargo 传递 | `MIT OR Apache-2.0` | N010, N003 |
| [`thiserror-impl@1.0.69`](https://crates.io/api/v1/crates/thiserror-impl/1.0.69/download) | Cargo 传递 | `MIT OR Apache-2.0` | N010, N003 |
| [`thiserror-impl@2.0.27`](https://crates.io/api/v1/crates/thiserror-impl/2.0.27/download) | Cargo 传递 | `MIT OR Apache-2.0` | N010, N003 |
| [`time@0.3.55`](https://crates.io/api/v1/crates/time/0.3.55/download) | Cargo 传递 | `MIT OR Apache-2.0` | N074, N192 |
| [`time-core@0.1.9`](https://crates.io/api/v1/crates/time-core/0.1.9/download) | Cargo 传递 | `MIT OR Apache-2.0` | N074, N192 |
| [`time-macros@0.2.32`](https://crates.io/api/v1/crates/time-macros/0.2.32/download) | Cargo 传递 | `MIT OR Apache-2.0` | N074, N192 |
| [`tinystr@0.8.5`](https://crates.io/api/v1/crates/tinystr/0.8.5/download) | Cargo 传递 | `Unicode-3.0` | N099 |
| [`tokio@1.55.1`](https://crates.io/api/v1/crates/tokio/1.55.1/download) | Cargo 传递 | `MIT` | N193 |
| [`tokio-util@0.7.20`](https://crates.io/api/v1/crates/tokio-util/0.7.20/download) | Cargo 传递 | `MIT` | N193 |
| [`toml@1.2.3+spec-1.1.0`](https://crates.io/api/v1/crates/toml/1.2.3+spec-1.1.0/download) | Cargo 传递 | `MIT OR Apache-2.0` | N162, N163 |
| [`toml_datetime@1.1.3+spec-1.1.0`](https://crates.io/api/v1/crates/toml_datetime/1.1.3+spec-1.1.0/download) | Cargo 传递 | `MIT OR Apache-2.0` | N162, N163 |
| [`toml_edit@0.25.22+spec-1.1.0`](https://crates.io/api/v1/crates/toml_edit/0.25.22+spec-1.1.0/download) | Cargo 传递 | `MIT OR Apache-2.0` | N162, N163 |
| [`toml_parser@1.1.7+spec-1.1.0`](https://crates.io/api/v1/crates/toml_parser/1.1.7+spec-1.1.0/download) | Cargo 传递 | `MIT OR Apache-2.0` | N162, N163 |
| [`toml_writer@1.2.0+spec-1.1.0`](https://crates.io/api/v1/crates/toml_writer/1.2.0+spec-1.1.0/download) | Cargo 传递 | `MIT OR Apache-2.0` | N162, N163 |
| [`tower@0.5.3`](https://crates.io/api/v1/crates/tower/0.5.3/download) | Cargo 传递 | `MIT` | N194 |
| [`tower-http@0.6.11`](https://crates.io/api/v1/crates/tower-http/0.6.11/download) | Cargo 传递 | `MIT` | N195 |
| [`tower-layer@0.3.3`](https://crates.io/api/v1/crates/tower-layer/0.3.3/download) | Cargo 传递 | `MIT` | N194 |
| [`tower-service@0.3.3`](https://crates.io/api/v1/crates/tower-service/0.3.3/download) | Cargo 传递 | `MIT` | N194 |
| [`tracing@0.1.45`](https://crates.io/api/v1/crates/tracing/0.1.45/download) | Cargo 传递 | `MIT` | N196 |
| [`tracing-core@0.1.37`](https://crates.io/api/v1/crates/tracing-core/0.1.37/download) | Cargo 传递 | `MIT` | N196, N197 |
| [`tray-icon@0.27.0`](https://crates.io/api/v1/crates/tray-icon/0.27.0/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N131, N198 |
| [`try-lock@0.2.5`](https://crates.io/api/v1/crates/try-lock/0.2.5/download) | Cargo 传递 | `MIT` | N199 |
| [`typeid@1.0.3`](https://crates.io/api/v1/crates/typeid/1.0.3/download) | Cargo 传递 | `MIT OR Apache-2.0` | N010, N003 |
| [`typenum@1.20.1`](https://crates.io/api/v1/crates/typenum/1.20.1/download) | Cargo 传递 | `MIT OR Apache-2.0` | N200, N201, N202 |
| [`unicode-ident@1.0.27`](https://crates.io/api/v1/crates/unicode-ident/1.0.27/download) | Cargo 传递 | `(MIT OR Apache-2.0) AND Unicode-3.0` | N010, N003, N203 |
| [`url@2.5.9`](https://crates.io/api/v1/crates/url/2.5.9/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N101 |
| [`urlpattern@0.6.0`](https://crates.io/api/v1/crates/urlpattern/0.6.0/download) | Cargo 传递 | `MIT` | N205 |
| [`utf8_iter@1.1.0`](https://crates.io/api/v1/crates/utf8_iter/1.1.0/download) | Cargo 传递 | `Apache-2.0 OR MIT` | N206, N067, N070 |
| [`utf_types@1.0.0`](https://crates.io/api/v1/crates/utf_types/1.0.0/download) | Cargo 传递 | `Apache-2.0 OR MIT` | N207, N067, N070 |
| [`uuid@1.30.0`](https://crates.io/api/v1/crates/uuid/1.30.0/download) | Cargo 传递 | `Apache-2.0 OR MIT` | N011, N208 |
| [`version-compare@0.2.2`](https://crates.io/api/v1/crates/version-compare/0.2.2/download) | Cargo 传递 | `MIT` | N209 |
| [`version_check@0.9.5`](https://crates.io/api/v1/crates/version_check/0.9.5/download) | Cargo 传递 | `MIT/Apache-2.0` | N011, N210 |
| [`vswhom@0.1.0`](https://crates.io/api/v1/crates/vswhom/0.1.0/download) | Cargo 传递 | `MIT` | N211 |
| [`vswhom-sys@0.1.3`](https://crates.io/api/v1/crates/vswhom-sys/0.1.3/download) | Cargo 传递 | `MIT` | N211 |
| [`want@0.3.2`](https://crates.io/api/v1/crates/want/0.3.2/download) | Cargo 传递 | `MIT` | N212 |
| [`wasi@0.11.1+wasi-snapshot-preview1`](https://crates.io/api/v1/crates/wasi/0.11.1+wasi-snapshot-preview1/download) | Cargo 传递 | `Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT` | N011, N123, N003 |
| [`wasip2@1.0.4+wasi-0.2.12`](https://crates.io/api/v1/crates/wasip2/1.0.4+wasi-0.2.12/download) | Cargo 传递 | `Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT` | N011, N123, N003 |
| [`wasm-bindgen@0.2.131`](https://crates.io/api/v1/crates/wasm-bindgen/0.2.131/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N034 |
| [`wasm-bindgen-futures@0.4.81`](https://crates.io/api/v1/crates/wasm-bindgen-futures/0.4.81/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N034 |
| [`wasm-bindgen-macro@0.2.131`](https://crates.io/api/v1/crates/wasm-bindgen-macro/0.2.131/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N034 |
| [`wasm-bindgen-macro-support@0.2.131`](https://crates.io/api/v1/crates/wasm-bindgen-macro-support/0.2.131/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N034 |
| [`wasm-bindgen-shared@0.2.131`](https://crates.io/api/v1/crates/wasm-bindgen-shared/0.2.131/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N034 |
| [`wasm-streams@0.5.0`](https://crates.io/api/v1/crates/wasm-streams/0.5.0/download) | Cargo 传递 | `MIT OR Apache-2.0` | N010, N003 |
| [`web-sys@0.3.108`](https://crates.io/api/v1/crates/web-sys/0.3.108/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N034 |
| [`web-time@1.1.0`](https://crates.io/api/v1/crates/web-time/1.1.0/download) | Cargo 传递 | `MIT OR Apache-2.0` | N213, N214 |
| [`web_atoms@0.3.0`](https://crates.io/api/v1/crates/web_atoms/0.3.0/download) | Cargo 传递 | `MIT OR Apache-2.0` | N011, N090 |
| [`webkit2gtk@3.1.0`](https://crates.io/api/v1/crates/webkit2gtk/3.1.0/download) | Cargo 传递 | `MIT` | N215 |
| [`webkit2gtk-sys@3.1.0`](https://crates.io/api/v1/crates/webkit2gtk-sys/3.1.0/download) | Cargo 传递 | `MIT` | N216 |
| [`webview2-com@0.39.1`](https://crates.io/api/v1/crates/webview2-com/0.39.1/download) | Cargo 传递 | `MIT` | N217 |
| [`webview2-com-macros@0.8.1`](https://crates.io/api/v1/crates/webview2-com-macros/0.8.1/download) | Cargo 传递 | `MIT` | N217 |
| [`webview2-com-sys@0.39.1`](https://crates.io/api/v1/crates/webview2-com-sys/0.39.1/download) | Cargo 传递 | `MIT` | N217 |
| [`winapi@0.3.9`](https://crates.io/api/v1/crates/winapi/0.3.9/download) | Cargo 传递 | `MIT/Apache-2.0` | N004, N218 |
| [`winapi-i686-pc-windows-gnu@0.4.0`](https://crates.io/api/v1/crates/winapi-i686-pc-windows-gnu/0.4.0/download) | Cargo 传递 | `MIT/Apache-2.0` | N219, N218 |
| [`winapi-util@0.1.11`](https://crates.io/api/v1/crates/winapi-util/0.1.11/download) | Cargo 传递 | `Unlicense OR MIT` | N006, N158, N008 |
| [`winapi-x86_64-pc-windows-gnu@0.4.0`](https://crates.io/api/v1/crates/winapi-x86_64-pc-windows-gnu/0.4.0/download) | Cargo 传递 | `MIT/Apache-2.0` | N219, N218 |
| [`window-vibrancy@0.8.1`](https://crates.io/api/v1/crates/window-vibrancy/0.8.1/download) | Cargo 传递 | `Apache-2.0 OR MIT` | N011, N220, N221 |
| [`windows@0.62.2`](https://crates.io/api/v1/crates/windows/0.62.2/download) | Cargo 传递 | `MIT OR Apache-2.0` | N222, N223 |
| [`windows-collections@0.3.2`](https://crates.io/api/v1/crates/windows-collections/0.3.2/download) | Cargo 传递 | `MIT OR Apache-2.0` | N222, N223 |
| [`windows-core@0.62.2`](https://crates.io/api/v1/crates/windows-core/0.62.2/download) | Cargo 传递 | `MIT OR Apache-2.0` | N222, N223 |
| [`windows-future@0.3.2`](https://crates.io/api/v1/crates/windows-future/0.3.2/download) | Cargo 传递 | `MIT OR Apache-2.0` | N222, N223 |
| [`windows-implement@0.60.2`](https://crates.io/api/v1/crates/windows-implement/0.60.2/download) | Cargo 传递 | `MIT OR Apache-2.0` | N222, N223 |
| [`windows-interface@0.59.3`](https://crates.io/api/v1/crates/windows-interface/0.59.3/download) | Cargo 传递 | `MIT OR Apache-2.0` | N222, N223 |
| [`windows-link@0.101.0`](https://crates.io/api/v1/crates/windows-link/0.101.0/download) | Cargo 传递 | `MIT OR Apache-2.0` | N222, N223 |
| [`windows-link@0.2.1`](https://crates.io/api/v1/crates/windows-link/0.2.1/download) | Cargo 传递 | `MIT OR Apache-2.0` | N222, N223 |
| [`windows-numerics@0.3.1`](https://crates.io/api/v1/crates/windows-numerics/0.3.1/download) | Cargo 传递 | `MIT OR Apache-2.0` | N222, N223 |
| [`windows-result@0.4.1`](https://crates.io/api/v1/crates/windows-result/0.4.1/download) | Cargo 传递 | `MIT OR Apache-2.0` | N222, N223 |
| [`windows-strings@0.5.1`](https://crates.io/api/v1/crates/windows-strings/0.5.1/download) | Cargo 传递 | `MIT OR Apache-2.0` | N222, N223 |
| [`windows-sys@0.101.0`](https://crates.io/api/v1/crates/windows-sys/0.101.0/download) | Cargo 传递 | `MIT OR Apache-2.0` | N222, N223 |
| [`windows-sys@0.45.0`](https://crates.io/api/v1/crates/windows-sys/0.45.0/download) | Cargo 传递 | `MIT OR Apache-2.0` | N222, N223 |
| [`windows-sys@0.61.2`](https://crates.io/api/v1/crates/windows-sys/0.61.2/download) | Cargo 传递 | `MIT OR Apache-2.0` | N222, N223 |
| [`windows-targets@0.42.2`](https://crates.io/api/v1/crates/windows-targets/0.42.2/download) | Cargo 传递 | `MIT OR Apache-2.0` | N222, N223 |
| [`windows-threading@0.2.1`](https://crates.io/api/v1/crates/windows-threading/0.2.1/download) | Cargo 传递 | `MIT OR Apache-2.0` | N222, N223 |
| [`windows-version@0.1.7`](https://crates.io/api/v1/crates/windows-version/0.1.7/download) | Cargo 传递 | `MIT OR Apache-2.0` | N222, N223 |
| [`windows_aarch64_gnullvm@0.42.2`](https://crates.io/api/v1/crates/windows_aarch64_gnullvm/0.42.2/download) | Cargo 传递 | `MIT OR Apache-2.0` | N222, N223 |
| [`windows_aarch64_msvc@0.42.2`](https://crates.io/api/v1/crates/windows_aarch64_msvc/0.42.2/download) | Cargo 传递 | `MIT OR Apache-2.0` | N222, N223 |
| [`windows_i686_gnu@0.42.2`](https://crates.io/api/v1/crates/windows_i686_gnu/0.42.2/download) | Cargo 传递 | `MIT OR Apache-2.0` | N222, N223 |
| [`windows_i686_msvc@0.42.2`](https://crates.io/api/v1/crates/windows_i686_msvc/0.42.2/download) | Cargo 传递 | `MIT OR Apache-2.0` | N222, N223 |
| [`windows_x86_64_gnu@0.42.2`](https://crates.io/api/v1/crates/windows_x86_64_gnu/0.42.2/download) | Cargo 传递 | `MIT OR Apache-2.0` | N222, N223 |
| [`windows_x86_64_gnullvm@0.42.2`](https://crates.io/api/v1/crates/windows_x86_64_gnullvm/0.42.2/download) | Cargo 传递 | `MIT OR Apache-2.0` | N222, N223 |
| [`windows_x86_64_msvc@0.42.2`](https://crates.io/api/v1/crates/windows_x86_64_msvc/0.42.2/download) | Cargo 传递 | `MIT OR Apache-2.0` | N222, N223 |
| [`winnow@1.0.5`](https://crates.io/api/v1/crates/winnow/1.0.5/download) | Cargo 传递 | `MIT` | N224 |
| [`winreg@0.56.0`](https://crates.io/api/v1/crates/winreg/0.56.0/download) | Cargo 传递 | `MIT` | N225 |
| [`wit-bindgen@0.57.1`](https://crates.io/api/v1/crates/wit-bindgen/0.57.1/download) | Cargo 传递 | `Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT` | N011, N123, N003 |
| [`writeable@0.6.4`](https://crates.io/api/v1/crates/writeable/0.6.4/download) | Cargo 传递 | `Unicode-3.0` | N099 |
| [`wry@0.58.2`](https://crates.io/api/v1/crates/wry/0.58.2/download) | Cargo 传递 | `Apache-2.0 OR MIT` | N011, N226, N227 |
| [`x11@2.21.0`](https://crates.io/api/v1/crates/x11/2.21.0/download) | Cargo 传递 | `MIT` | N003 |
| [`x11-dl@2.21.0`](https://crates.io/api/v1/crates/x11-dl/2.21.0/download) | Cargo 传递 | `MIT` | N003 |
| [`yoke@0.8.4`](https://crates.io/api/v1/crates/yoke/0.8.4/download) | Cargo 传递 | `Unicode-3.0` | N099 |
| [`yoke-derive@0.8.4`](https://crates.io/api/v1/crates/yoke-derive/0.8.4/download) | Cargo 传递 | `Unicode-3.0` | N099 |
| [`zerofrom@0.1.8`](https://crates.io/api/v1/crates/zerofrom/0.1.8/download) | Cargo 传递 | `Unicode-3.0` | N099 |
| [`zerofrom-derive@0.1.8`](https://crates.io/api/v1/crates/zerofrom-derive/0.1.8/download) | Cargo 传递 | `Unicode-3.0` | N099 |
| [`zerotrie@0.2.5`](https://crates.io/api/v1/crates/zerotrie/0.2.5/download) | Cargo 传递 | `Unicode-3.0` | N099 |
| [`zerovec@0.11.9`](https://crates.io/api/v1/crates/zerovec/0.11.9/download) | Cargo 传递 | `Unicode-3.0` | N099 |
| [`zerovec-derive@0.11.7`](https://crates.io/api/v1/crates/zerovec-derive/0.11.7/download) | Cargo 传递 | `Unicode-3.0` | N099 |
| [`zlib-rs@0.6.10`](https://crates.io/api/v1/crates/zlib-rs/0.6.10/download) | Cargo 传递 | `Zlib` | N228 |
| [`zmij@1.0.23`](https://crates.io/api/v1/crates/zmij/1.0.23/download) | Cargo 传递 | `MIT` | N003 |

### npm 传递依赖

| 组件与源码 | 类别 | 声明 | 文本编号 |
| --- | --- | --- | --- |
| [`@babel/code-frame@7.29.20`](https://registry.npmjs.org/@babel/code-frame/-/code-frame-7.29.20.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@babel/compat-data@7.29.17`](https://registry.npmjs.org/@babel/compat-data/-/compat-data-7.29.17.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@babel/core@7.29.21`](https://registry.npmjs.org/@babel/core/-/core-7.29.21.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@babel/generator@7.29.21`](https://registry.npmjs.org/@babel/generator/-/generator-7.29.21.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@babel/helper-compilation-targets@7.29.17`](https://registry.npmjs.org/@babel/helper-compilation-targets/-/helper-compilation-targets-7.29.17.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@babel/helper-globals@7.29.17`](https://registry.npmjs.org/@babel/helper-globals/-/helper-globals-7.29.17.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@babel/helper-module-imports@7.29.17`](https://registry.npmjs.org/@babel/helper-module-imports/-/helper-module-imports-7.29.17.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@babel/helper-module-transforms@7.29.20`](https://registry.npmjs.org/@babel/helper-module-transforms/-/helper-module-transforms-7.29.20.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@babel/helper-plugin-utils@7.29.17`](https://registry.npmjs.org/@babel/helper-plugin-utils/-/helper-plugin-utils-7.29.17.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@babel/helper-string-parser@7.29.20`](https://registry.npmjs.org/@babel/helper-string-parser/-/helper-string-parser-7.29.20.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@babel/helper-validator-identifier@7.29.20`](https://registry.npmjs.org/@babel/helper-validator-identifier/-/helper-validator-identifier-7.29.20.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@babel/helper-validator-option@7.29.17`](https://registry.npmjs.org/@babel/helper-validator-option/-/helper-validator-option-7.29.17.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@babel/helpers@7.29.20`](https://registry.npmjs.org/@babel/helpers/-/helpers-7.29.20.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@babel/parser@7.29.21`](https://registry.npmjs.org/@babel/parser/-/parser-7.29.21.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@babel/plugin-transform-react-jsx-self@7.29.7`](https://registry.npmjs.org/@babel/plugin-transform-react-jsx-self/-/plugin-transform-react-jsx-self-7.29.7.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@babel/plugin-transform-react-jsx-source@7.29.7`](https://registry.npmjs.org/@babel/plugin-transform-react-jsx-source/-/plugin-transform-react-jsx-source-7.29.7.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@babel/template@7.29.17`](https://registry.npmjs.org/@babel/template/-/template-7.29.17.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@babel/traverse@7.29.20`](https://registry.npmjs.org/@babel/traverse/-/traverse-7.29.20.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@babel/types@7.29.20`](https://registry.npmjs.org/@babel/types/-/types-7.29.20.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@codemirror/autocomplete@6.20.4`](https://registry.npmjs.org/@codemirror/autocomplete/-/autocomplete-6.20.4.tgz) | npm 传递运行 | `MIT` | N229 |
| [`@codemirror/lang-css@6.3.1`](https://registry.npmjs.org/@codemirror/lang-css/-/lang-css-6.3.1.tgz) | npm 传递运行 | `MIT` | N229 |
| [`@codemirror/lang-html@6.4.12`](https://registry.npmjs.org/@codemirror/lang-html/-/lang-html-6.4.12.tgz) | npm 传递运行 | `MIT` | N229 |
| [`@codemirror/lint@6.9.8`](https://registry.npmjs.org/@codemirror/lint/-/lint-6.9.8.tgz) | npm 传递运行 | `MIT` | N229 |
| [`@codemirror/streamparser@6.0.0`](https://registry.npmjs.org/@codemirror/streamparser/-/streamparser-6.0.0.tgz) | npm 传递运行 | `MIT` | N229 |
| [`@esbuild/aix-ppc64@0.28.2`](https://registry.npmjs.org/@esbuild/aix-ppc64/-/aix-ppc64-0.28.2.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@esbuild/android-arm@0.28.2`](https://registry.npmjs.org/@esbuild/android-arm/-/android-arm-0.28.2.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@esbuild/android-arm64@0.28.2`](https://registry.npmjs.org/@esbuild/android-arm64/-/android-arm64-0.28.2.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@esbuild/android-x64@0.28.2`](https://registry.npmjs.org/@esbuild/android-x64/-/android-x64-0.28.2.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@esbuild/darwin-arm64@0.28.2`](https://registry.npmjs.org/@esbuild/darwin-arm64/-/darwin-arm64-0.28.2.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@esbuild/darwin-x64@0.28.2`](https://registry.npmjs.org/@esbuild/darwin-x64/-/darwin-x64-0.28.2.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@esbuild/freebsd-arm64@0.28.2`](https://registry.npmjs.org/@esbuild/freebsd-arm64/-/freebsd-arm64-0.28.2.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@esbuild/freebsd-x64@0.28.2`](https://registry.npmjs.org/@esbuild/freebsd-x64/-/freebsd-x64-0.28.2.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@esbuild/linux-arm@0.28.2`](https://registry.npmjs.org/@esbuild/linux-arm/-/linux-arm-0.28.2.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@esbuild/linux-arm64@0.28.2`](https://registry.npmjs.org/@esbuild/linux-arm64/-/linux-arm64-0.28.2.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@esbuild/linux-ia32@0.28.2`](https://registry.npmjs.org/@esbuild/linux-ia32/-/linux-ia32-0.28.2.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@esbuild/linux-loong64@0.28.2`](https://registry.npmjs.org/@esbuild/linux-loong64/-/linux-loong64-0.28.2.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@esbuild/linux-mips64el@0.28.2`](https://registry.npmjs.org/@esbuild/linux-mips64el/-/linux-mips64el-0.28.2.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@esbuild/linux-ppc64@0.28.2`](https://registry.npmjs.org/@esbuild/linux-ppc64/-/linux-ppc64-0.28.2.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@esbuild/linux-riscv64@0.28.2`](https://registry.npmjs.org/@esbuild/linux-riscv64/-/linux-riscv64-0.28.2.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@esbuild/linux-s390x@0.28.2`](https://registry.npmjs.org/@esbuild/linux-s390x/-/linux-s390x-0.28.2.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@esbuild/linux-x64@0.28.2`](https://registry.npmjs.org/@esbuild/linux-x64/-/linux-x64-0.28.2.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@esbuild/netbsd-arm64@0.28.2`](https://registry.npmjs.org/@esbuild/netbsd-arm64/-/netbsd-arm64-0.28.2.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@esbuild/netbsd-x64@0.28.2`](https://registry.npmjs.org/@esbuild/netbsd-x64/-/netbsd-x64-0.28.2.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@esbuild/openbsd-arm64@0.28.2`](https://registry.npmjs.org/@esbuild/openbsd-arm64/-/openbsd-arm64-0.28.2.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@esbuild/openbsd-x64@0.28.2`](https://registry.npmjs.org/@esbuild/openbsd-x64/-/openbsd-x64-0.28.2.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@esbuild/openharmony-arm64@0.28.2`](https://registry.npmjs.org/@esbuild/openharmony-arm64/-/openharmony-arm64-0.28.2.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@esbuild/sunos-x64@0.28.2`](https://registry.npmjs.org/@esbuild/sunos-x64/-/sunos-x64-0.28.2.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@esbuild/win32-arm64@0.28.2`](https://registry.npmjs.org/@esbuild/win32-arm64/-/win32-arm64-0.28.2.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@esbuild/win32-ia32@0.28.2`](https://registry.npmjs.org/@esbuild/win32-ia32/-/win32-ia32-0.28.2.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@esbuild/win32-x64@0.28.2`](https://registry.npmjs.org/@esbuild/win32-x64/-/win32-x64-0.28.2.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@jridgewell/gen-mapping@0.3.13`](https://registry.npmjs.org/@jridgewell/gen-mapping/-/gen-mapping-0.3.13.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@jridgewell/remapping@2.3.5`](https://registry.npmjs.org/@jridgewell/remapping/-/remapping-2.3.5.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@jridgewell/resolve-uri@3.1.3`](https://registry.npmjs.org/@jridgewell/resolve-uri/-/resolve-uri-3.1.3.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@jridgewell/sourcemap-codec@1.6.0`](https://registry.npmjs.org/@jridgewell/sourcemap-codec/-/sourcemap-codec-1.6.0.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@jridgewell/trace-mapping@0.3.31`](https://registry.npmjs.org/@jridgewell/trace-mapping/-/trace-mapping-0.3.31.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@lezer/common@1.5.7`](https://registry.npmjs.org/@lezer/common/-/common-1.5.7.tgz) | npm 传递运行 | `MIT` | N230 |
| [`@lezer/css@1.3.9`](https://registry.npmjs.org/@lezer/css/-/css-1.3.9.tgz) | npm 传递运行 | `MIT` | N230 |
| [`@lezer/html@1.3.14`](https://registry.npmjs.org/@lezer/html/-/html-1.3.14.tgz) | npm 传递运行 | `MIT` | N230 |
| [`@lezer/java@1.2.4`](https://registry.npmjs.org/@lezer/java/-/java-1.2.4.tgz) | npm 传递运行 | `MIT` | N231 |
| [`@lezer/lr@1.4.14`](https://registry.npmjs.org/@lezer/lr/-/lr-1.4.14.tgz) | npm 传递运行 | `MIT` | N230 |
| [`@lezer/python@1.1.22`](https://registry.npmjs.org/@lezer/python/-/python-1.1.22.tgz) | npm 传递运行 | `MIT` | N231 |
| [`@lezer/rust@1.0.3`](https://registry.npmjs.org/@lezer/rust/-/rust-1.0.3.tgz) | npm 传递运行 | `MIT` | N230 |
| [`@lezer/xml@1.0.7`](https://registry.npmjs.org/@lezer/xml/-/xml-1.0.7.tgz) | npm 传递运行 | `MIT` | N230 |
| [`@marijn/find-cluster-break@1.0.4`](https://registry.npmjs.org/@marijn/find-cluster-break/-/find-cluster-break-1.0.4.tgz) | npm 传递运行 | `MIT` | N233 |
| [`@rolldown/pluginutils@1.0.0-rc.3`](https://registry.npmjs.org/@rolldown/pluginutils/-/pluginutils-1.0.0-rc.3.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@rollup/rollup-android-arm-eabi@4.71.1`](https://registry.npmjs.org/@rollup/rollup-android-arm-eabi/-/rollup-android-arm-eabi-4.71.1.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@rollup/rollup-android-arm64@4.71.1`](https://registry.npmjs.org/@rollup/rollup-android-arm64/-/rollup-android-arm64-4.71.1.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@rollup/rollup-android-x64@4.71.1`](https://registry.npmjs.org/@rollup/rollup-android-x64/-/rollup-android-x64-4.71.1.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@rollup/rollup-darwin-arm64@4.71.1`](https://registry.npmjs.org/@rollup/rollup-darwin-arm64/-/rollup-darwin-arm64-4.71.1.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@rollup/rollup-darwin-x64@4.71.1`](https://registry.npmjs.org/@rollup/rollup-darwin-x64/-/rollup-darwin-x64-4.71.1.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@rollup/rollup-freebsd-arm64@4.71.1`](https://registry.npmjs.org/@rollup/rollup-freebsd-arm64/-/rollup-freebsd-arm64-4.71.1.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@rollup/rollup-freebsd-x64@4.71.1`](https://registry.npmjs.org/@rollup/rollup-freebsd-x64/-/rollup-freebsd-x64-4.71.1.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@rollup/rollup-linux-arm-gnueabihf@4.71.1`](https://registry.npmjs.org/@rollup/rollup-linux-arm-gnueabihf/-/rollup-linux-arm-gnueabihf-4.71.1.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@rollup/rollup-linux-arm-musleabihf@4.71.1`](https://registry.npmjs.org/@rollup/rollup-linux-arm-musleabihf/-/rollup-linux-arm-musleabihf-4.71.1.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@rollup/rollup-linux-arm64-gnu@4.71.1`](https://registry.npmjs.org/@rollup/rollup-linux-arm64-gnu/-/rollup-linux-arm64-gnu-4.71.1.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@rollup/rollup-linux-arm64-musl@4.71.1`](https://registry.npmjs.org/@rollup/rollup-linux-arm64-musl/-/rollup-linux-arm64-musl-4.71.1.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@rollup/rollup-linux-loong64-gnu@4.71.1`](https://registry.npmjs.org/@rollup/rollup-linux-loong64-gnu/-/rollup-linux-loong64-gnu-4.71.1.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@rollup/rollup-linux-loong64-musl@4.71.1`](https://registry.npmjs.org/@rollup/rollup-linux-loong64-musl/-/rollup-linux-loong64-musl-4.71.1.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@rollup/rollup-linux-ppc64-gnu@4.71.1`](https://registry.npmjs.org/@rollup/rollup-linux-ppc64-gnu/-/rollup-linux-ppc64-gnu-4.71.1.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@rollup/rollup-linux-ppc64-musl@4.71.1`](https://registry.npmjs.org/@rollup/rollup-linux-ppc64-musl/-/rollup-linux-ppc64-musl-4.71.1.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@rollup/rollup-linux-riscv64-gnu@4.71.1`](https://registry.npmjs.org/@rollup/rollup-linux-riscv64-gnu/-/rollup-linux-riscv64-gnu-4.71.1.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@rollup/rollup-linux-riscv64-musl@4.71.1`](https://registry.npmjs.org/@rollup/rollup-linux-riscv64-musl/-/rollup-linux-riscv64-musl-4.71.1.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@rollup/rollup-linux-s390x-gnu@4.71.1`](https://registry.npmjs.org/@rollup/rollup-linux-s390x-gnu/-/rollup-linux-s390x-gnu-4.71.1.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@rollup/rollup-linux-x64-gnu@4.71.1`](https://registry.npmjs.org/@rollup/rollup-linux-x64-gnu/-/rollup-linux-x64-gnu-4.71.1.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@rollup/rollup-linux-x64-musl@4.71.1`](https://registry.npmjs.org/@rollup/rollup-linux-x64-musl/-/rollup-linux-x64-musl-4.71.1.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@rollup/rollup-openbsd-x64@4.71.1`](https://registry.npmjs.org/@rollup/rollup-openbsd-x64/-/rollup-openbsd-x64-4.71.1.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@rollup/rollup-openharmony-arm64@4.71.1`](https://registry.npmjs.org/@rollup/rollup-openharmony-arm64/-/rollup-openharmony-arm64-4.71.1.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@rollup/rollup-win32-arm64-msvc@4.71.1`](https://registry.npmjs.org/@rollup/rollup-win32-arm64-msvc/-/rollup-win32-arm64-msvc-4.71.1.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@rollup/rollup-win32-ia32-msvc@4.71.1`](https://registry.npmjs.org/@rollup/rollup-win32-ia32-msvc/-/rollup-win32-ia32-msvc-4.71.1.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@rollup/rollup-win32-x64-gnu@4.71.1`](https://registry.npmjs.org/@rollup/rollup-win32-x64-gnu/-/rollup-win32-x64-gnu-4.71.1.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@rollup/rollup-win32-x64-msvc@4.71.1`](https://registry.npmjs.org/@rollup/rollup-win32-x64-msvc/-/rollup-win32-x64-msvc-4.71.1.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@tauri-apps/cli-darwin-arm64@2.13.1`](https://registry.npmjs.org/@tauri-apps/cli-darwin-arm64/-/cli-darwin-arm64-2.13.1.tgz) | npm 传递开发 | `Apache-2.0 OR MIT` | 仅声明 |
| [`@tauri-apps/cli-darwin-x64@2.13.1`](https://registry.npmjs.org/@tauri-apps/cli-darwin-x64/-/cli-darwin-x64-2.13.1.tgz) | npm 传递开发 | `Apache-2.0 OR MIT` | 仅声明 |
| [`@tauri-apps/cli-linux-arm-gnueabihf@2.13.1`](https://registry.npmjs.org/@tauri-apps/cli-linux-arm-gnueabihf/-/cli-linux-arm-gnueabihf-2.13.1.tgz) | npm 传递开发 | `Apache-2.0 OR MIT` | 仅声明 |
| [`@tauri-apps/cli-linux-arm64-gnu@2.13.1`](https://registry.npmjs.org/@tauri-apps/cli-linux-arm64-gnu/-/cli-linux-arm64-gnu-2.13.1.tgz) | npm 传递开发 | `Apache-2.0 OR MIT` | 仅声明 |
| [`@tauri-apps/cli-linux-arm64-musl@2.13.1`](https://registry.npmjs.org/@tauri-apps/cli-linux-arm64-musl/-/cli-linux-arm64-musl-2.13.1.tgz) | npm 传递开发 | `Apache-2.0 OR MIT` | 仅声明 |
| [`@tauri-apps/cli-linux-riscv64-gnu@2.13.1`](https://registry.npmjs.org/@tauri-apps/cli-linux-riscv64-gnu/-/cli-linux-riscv64-gnu-2.13.1.tgz) | npm 传递开发 | `Apache-2.0 OR MIT` | 仅声明 |
| [`@tauri-apps/cli-linux-x64-gnu@2.13.1`](https://registry.npmjs.org/@tauri-apps/cli-linux-x64-gnu/-/cli-linux-x64-gnu-2.13.1.tgz) | npm 传递开发 | `Apache-2.0 OR MIT` | 仅声明 |
| [`@tauri-apps/cli-linux-x64-musl@2.13.1`](https://registry.npmjs.org/@tauri-apps/cli-linux-x64-musl/-/cli-linux-x64-musl-2.13.1.tgz) | npm 传递开发 | `Apache-2.0 OR MIT` | 仅声明 |
| [`@tauri-apps/cli-win32-arm64-msvc@2.13.1`](https://registry.npmjs.org/@tauri-apps/cli-win32-arm64-msvc/-/cli-win32-arm64-msvc-2.13.1.tgz) | npm 传递开发 | `Apache-2.0 OR MIT` | 仅声明 |
| [`@tauri-apps/cli-win32-ia32-msvc@2.13.1`](https://registry.npmjs.org/@tauri-apps/cli-win32-ia32-msvc/-/cli-win32-ia32-msvc-2.13.1.tgz) | npm 传递开发 | `Apache-2.0 OR MIT` | 仅声明 |
| [`@tauri-apps/cli-win32-x64-msvc@2.13.1`](https://registry.npmjs.org/@tauri-apps/cli-win32-x64-msvc/-/cli-win32-x64-msvc-2.13.1.tgz) | npm 传递开发 | `Apache-2.0 OR MIT` | 仅声明 |
| [`@types/babel__core@7.20.5`](https://registry.npmjs.org/@types/babel__core/-/babel__core-7.20.5.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@types/babel__generator@7.27.1`](https://registry.npmjs.org/@types/babel__generator/-/babel__generator-7.27.1.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@types/babel__template@7.4.4`](https://registry.npmjs.org/@types/babel__template/-/babel__template-7.4.4.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@types/babel__traverse@7.28.0`](https://registry.npmjs.org/@types/babel__traverse/-/babel__traverse-7.28.0.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`@types/estree@1.0.11`](https://registry.npmjs.org/@types/estree/-/estree-1.0.11.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`baseline-browser-mapping@2.11.46`](https://registry.npmjs.org/baseline-browser-mapping/-/baseline-browser-mapping-2.11.46.tgz) | npm 传递开发 | `Apache-2.0` | 仅声明 |
| [`browserslist@4.30.0`](https://registry.npmjs.org/browserslist/-/browserslist-4.30.0.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`caniuse-lite@1.0.30001835`](https://registry.npmjs.org/caniuse-lite/-/caniuse-lite-1.0.30001835.tgz) | npm 传递开发 | `CC-BY-4.0` | 仅声明 |
| [`convert-source-map@2.0.0`](https://registry.npmjs.org/convert-source-map/-/convert-source-map-2.0.0.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`crelt@1.0.7`](https://registry.npmjs.org/crelt/-/crelt-1.0.7.tgz) | npm 传递运行 | `MIT` | N234 |
| [`csstype@3.2.4`](https://registry.npmjs.org/csstype/-/csstype-3.2.4.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`debug@4.4.3`](https://registry.npmjs.org/debug/-/debug-4.4.3.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`electron-to-chromium@1.5.515`](https://registry.npmjs.org/electron-to-chromium/-/electron-to-chromium-1.5.515.tgz) | npm 传递开发 | `ISC` | 仅声明 |
| [`esbuild@0.28.2`](https://registry.npmjs.org/esbuild/-/esbuild-0.28.2.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`escalade@3.2.0`](https://registry.npmjs.org/escalade/-/escalade-3.2.0.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`fdir@6.5.0`](https://registry.npmjs.org/fdir/-/fdir-6.5.0.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`fsevents@2.3.3`](https://registry.npmjs.org/fsevents/-/fsevents-2.3.3.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`gensync@1.0.0-beta.2`](https://registry.npmjs.org/gensync/-/gensync-1.0.0-beta.2.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`js-tokens@4.0.0`](https://registry.npmjs.org/js-tokens/-/js-tokens-4.0.0.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`jsesc@3.1.0`](https://registry.npmjs.org/jsesc/-/jsesc-3.1.0.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`json5@2.2.3`](https://registry.npmjs.org/json5/-/json5-2.2.3.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`lru-cache@5.1.1`](https://registry.npmjs.org/lru-cache/-/lru-cache-5.1.1.tgz) | npm 传递开发 | `ISC` | 仅声明 |
| [`ms@2.1.3`](https://registry.npmjs.org/ms/-/ms-2.1.3.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`nanoid@3.3.20`](https://registry.npmjs.org/nanoid/-/nanoid-3.3.20.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`node-releases@2.0.71`](https://registry.npmjs.org/node-releases/-/node-releases-2.0.71.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`picocolors@1.1.1`](https://registry.npmjs.org/picocolors/-/picocolors-1.1.1.tgz) | npm 传递开发 | `ISC` | 仅声明 |
| [`picomatch@4.0.7`](https://registry.npmjs.org/picomatch/-/picomatch-4.0.7.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`playwright-core@1.66.1`](https://registry.npmjs.org/playwright-core/-/playwright-core-1.66.1.tgz) | npm 传递开发 | `Apache-2.0` | 仅声明 |
| [`postcss@8.5.35`](https://registry.npmjs.org/postcss/-/postcss-8.5.35.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`react-refresh@0.18.0`](https://registry.npmjs.org/react-refresh/-/react-refresh-0.18.0.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`rollup@4.71.1`](https://registry.npmjs.org/rollup/-/rollup-4.71.1.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`scheduler@0.28.0`](https://registry.npmjs.org/scheduler/-/scheduler-0.28.0.tgz) | npm 传递运行 | `MIT` | N236 |
| [`semver@6.3.2`](https://registry.npmjs.org/semver/-/semver-6.3.2.tgz) | npm 传递开发 | `ISC` | 仅声明 |
| [`source-map-js@1.3.0`](https://registry.npmjs.org/source-map-js/-/source-map-js-1.3.0.tgz) | npm 传递开发 | `BSD-3-Clause` | 仅声明 |
| [`style-mod@4.1.5`](https://registry.npmjs.org/style-mod/-/style-mod-4.1.5.tgz) | npm 传递运行 | `MIT` | N237 |
| [`tinyglobby@0.2.17`](https://registry.npmjs.org/tinyglobby/-/tinyglobby-0.2.17.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`undici-types@7.24.6`](https://registry.npmjs.org/undici-types/-/undici-types-7.24.6.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`update-browserslist-db@1.4.1`](https://registry.npmjs.org/update-browserslist-db/-/update-browserslist-db-1.4.1.tgz) | npm 传递开发 | `MIT` | 仅声明 |
| [`w3c-keyname@2.2.8`](https://registry.npmjs.org/w3c-keyname/-/w3c-keyname-2.2.8.tgz) | npm 传递运行 | `MIT` | N238 |
| [`yallist@3.1.1`](https://registry.npmjs.org/yallist/-/yallist-3.1.1.tgz) | npm 传递开发 | `ISC` | 仅声明 |
