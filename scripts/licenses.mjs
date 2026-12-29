// Offline inventory for DeltaPane. No dependency code is executed during collection.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("../", import.meta.url)));
const read = (path) => readFileSync(path, "utf8").replaceAll("\r\n", "\n");
const json = (path) => JSON.parse(read(path));
const sha = (text) => createHash("sha256").update(text).digest("hex");
const compare = (a, b) => (a === b ? 0 : a < b ? -1 : 1);
const code = (x) => "`" + x + "`";
const npm = json("package-lock.json").packages;
const cargo = JSON.parse(
  execFileSync(
    "cargo",
    ["metadata", "--offline", "--locked", "--format-version=1"],
    { maxBuffer: 32 * 1024 * 1024 },
  ),
);
const direct = new Map();
const nodes = new Map(cargo.resolve.nodes.map((n) => [n.id, n]));
for (const parent of cargo.workspace_members) {
  for (const dep of nodes.get(parent).deps) {
    direct.set(
      dep.pkg,
      dep.dep_kinds.every((k) => k.kind === "build") ? "直接构建" : "直接",
    );
  }
}
const crates = cargo.packages.filter(
  (p) => !cargo.workspace_members.includes(p.id),
);
if (
  crates.length + cargo.workspace_members.length !==
  read("Cargo.lock").match(/^\[\[package\]\]/gm).length
) {
  throw new Error(
    "Cargo.lock contains unresolved packages. Review the workspace and feature graph.",
  );
}
const rust = crates.map((p) => ({
  name: p.name,
  version: p.version,
  license: p.license,
  scope: direct.get(p.id) ?? "传递",
  dir: dirname(p.manifest_path),
  source:
    "https://crates.io/api/v1/crates/" + p.name + "/" + p.version + "/download",
  group: "Cargo",
  features: nodes.get(p.id).features,
}));
const js = Object.entries(npm)
  .filter(([key]) => key)
  .map(([dir, p]) => {
    const name = p.name ?? dir.split("node_modules/").pop();
    const parent = npm[""];
    const isDirect =
      dir === "node_modules/" + name &&
      [parent.dependencies, parent.devDependencies].some((d) =>
        Object.hasOwn(d ?? {}, name),
      );
    const scope = (isDirect ? "直接" : "传递") + (p.dev ? "开发" : "运行");
    if (!p.dev) {
      const installed = json(join(dir, "package.json"));
      if (
        installed.version !== p.version ||
        installed.name !== name ||
        (installed.license && p.license && installed.license !== p.license)
      ) {
        throw new Error(
          "Run npm ci to restore " + dir + " from package-lock.json",
        );
      }
    }
    return {
      name,
      dir,
      license: p.license,
      version: p.version,
      scope,
      dev: p.dev,
      group: "npm",
      source: p.resolved,
    };
  });
const packages = [...rust, ...js].sort(
  (a, b) =>
    compare(a.group, b.group) ||
    compare(a.name, b.name) ||
    compare(a.version, b.version),
);
const notices = new Map();
const extras = json("licenses/upstream/sources.json");
const issues = [];
const rootFile =
  /^(licen[sc]e|unlicense|copyright|notice|copying|authors|patents)([-_.]|$)/i;
const checkLicense =
  /\b(?:AGPL|GPL|LGPL|MPL|EPL|CDDL|CC-BY|BUSL|SSPL|UNLICENSED|LicenseRef)[\d.-]*/i;

function attach(p, source, text) {
  if (!text.trim() || text.includes("\uFFFD") || text.includes("\0"))
    throw new Error("Invalid notice " + source);
  const body = text.trimEnd() + "\n";
  if (!notices.has(body))
    notices.set(body, {
      id: "N" + String(notices.size + 1).padStart(3, "0"),
      list: [],
    });
  const item = notices.get(body);
  item.list.push(p.group + " " + p.name + " " + p.version + " | " + source);
  p.ids.add(item.id);
}
function local(p, path, owner = p) {
  attach(
    p,
    (p === owner ? "" : owner.name + " " + owner.version + " / ") + path,
    read(join(owner.dir, path)),
  );
}
for (const p of packages) {
  p.ids = new Set();
  if (!p.license) issues.push(p.name + " " + p.version + " 缺少声明");
  if (p.dev) continue;
  const files = readdirSync(p.dir, {
    recursive: p.group === "Cargo",
    withFileTypes: true,
  })
    .filter(
      (d) => d.isFile() && rootFile.test(d.name) && !/\.rs$/i.test(d.name),
    )
    .map((d) =>
      relative(p.dir, join(d.parentPath, d.name)).replaceAll("\\", "/"),
    )
    .sort();
  for (const file of files) local(p, file);
  const vcs = join(p.dir, ".cargo_vcs_info.json");
  const upstream =
    p.group === "Cargo" && existsSync(vcs) && extras[json(vcs).git?.sha1];
  if (upstream && !p.ids.size) {
    const body = read(join("licenses/upstream", upstream.file));
    if (sha(body) !== upstream.sha256)
      throw new Error("Invalid upstream license " + upstream.file);
    attach(p, upstream.url, body);
    // The objc2 upstream document links to the MIT terms without including them.
    if (upstream.url.includes("/madsmtm/objc2/")) {
      const terms = read("LICENSE").split("Permission is hereby granted,")[1];
      if (!terms) throw new Error("MIT terms missing");
      attach(
        p,
        "MIT terms referenced by upstream (no additional attribution inferred)",
        "Permission is hereby granted," + terms,
      );
    }
  }
  if (p.name === "selectors" && p.license === "MPL-2.0") {
    attach(p, "lib.rs header", read(join(p.dir, "lib.rs")).split("\n\n")[0]);
    local(
      p,
      "LICENSE",
      rust.find((q) => q.name === "cssparser" && q.license === p.license),
    );
  }
  if (/^winapi-(i686|x86_64)-pc-windows-gnu$/.test(p.name)) {
    attach(
      p,
      "src/lib.rs header",
      read(join(p.dir, "src/lib.rs")).split("#!")[0],
    );
    local(
      p,
      "LICENSE-MIT",
      rust.find((q) => q.name === "winapi"),
    );
  }
  if (p.name === "@tauri-apps/plugin-dialog") {
    const plugin = rust.find(
      (q) => q.name === "tauri-plugin-dialog" && q.version === p.version,
    );
    if (plugin) local(p, "LICENSE_MIT", plugin);
  }
  if (!p.ids.size) issues.push(p.name + " " + p.version + " 未找到许可文本");
}
const joined = (rows) =>
  rows.map((p) => code(p.name + "@" + p.version)).join("、");
const mpl = rust.filter((p) => p.license === "MPL-2.0");
const mixed = packages.filter((p) => p.license?.includes(" AND "));
const review = packages.filter((p) => checkLicense.test(p.license));
const runtime = js.filter((p) => !p.dev);
const textCount = packages.filter((p) => p.ids.size).length;
const directCount = (arr) =>
  arr.filter((p) => p.scope.startsWith("直接")).length;
const missing = packages.filter((p) => !p.license);
const pkgLink = (p) =>
  "[" + code(p.name + "@" + p.version) + "](" + p.source + ")";
const dbus = rust.find((p) => p.name === "libdbus-sys");
const report = [
  "# DeltaPane 第三方许可清单 · Third-party notices",
  "",
  "DeltaPane 自有代码使用 [MIT](LICENSE)。第三方组件保留各自的许可和版权。每个包的编号对应 [原始声明汇编](licenses/NOTICES.txt) 内的同名段落。点击版本号可下载该版本的上游源码包。",
  "",
  "This inventory covers both lockfiles, including build tools and other operating systems. Search [NOTICES.txt](licenses/NOTICES.txt) for a notice ID. Source archive links are pinned to the resolved versions.",
  "",
  "## 核对结果",
  "",
  "| 来源 | 直接 | 传递 | 合计 |",
  "| --- | ---: | ---: | ---: |",
  ...[
    ["Cargo", rust],
    ["npm 运行", runtime],
    ["npm 开发及构建", js.filter((p) => p.dev)],
  ].map(
    ([group, rows]) =>
      "| " +
      group +
      " | " +
      directCount(rows) +
      " | " +
      (rows.length - directCount(rows)) +
      " | " +
      rows.length +
      " |",
  ),
  "",
  "共 " +
    packages.length +
    " 条外部依赖记录，" +
    missing.length +
    " 条缺少许可声明。为 " +
    textCount +
    " 条 Cargo 和 npm 运行依赖收录了 " +
    notices.size +
    " 段去重后的许可、署名和附加声明。npm 开发工具及其可选平台包仅列声明，未收录全文。",
  "",
  ...(issues.length ? ["**待解决**", ...issues.map((x) => "- " + x), ""] : []),
  "## 分发前复核",
  "",
  "- " +
    joined(mpl) +
    " 声明 MPL-2.0。如发布包含相应代码的可执行文件，应提供受该许可约束的源码及获取方式，保留声明。下表附锁定版本的源码包。参见 [Mozilla MPL 2.0 第 3 节](https://www.mozilla.org/en-US/MPL/2.0/)。",
  "- " +
    joined(mixed) +
    " 使用 AND 组合。应逐项核对，特别是编码表、Unicode 数据和附带代码的附加条款。标为 OR 的选项保持原样。两个 r-efi 版本均提供 MIT 选项。caniuse-lite 的 CC-BY-4.0 数据属于开发依赖。",
  "- lucide-react 声明 ISC，其 LICENSE 另列 Feather 部分的 MIT 许可和署名，二者均已收录。objc2 系列的上游说明提到 Apple SDK 派生绑定，发布前需复核适用的 Apple 条款。参见 [上游说明](licenses/upstream/objc2-LICENSE.md.txt)。",
  "- libdbus-sys 的解析特性为 " +
    code(dbus?.features.join(", ") ?? "未引入") +
    "。其源码包附带的 D-Bus 代码和部分独立工具另有 AFL 或 GPL 条款，许可正文已收录。Linux 系统库、WebView 运行环境、Windows 安装器附带组件及平台 SDK 应按实际分发物另行核对。",
  "- 这份清单覆盖锁文件中的包，包含条件依赖及构建工具。它未对最终二进制逐符号分析，也未审查每个源文件的许可头。公开分发前请按目标平台核实实际随包文件、许可选项与源码可获取性。",
  "",
  "## 需要复核的声明与源码 · Source archives",
  "",
  ...review.map(
    (p) => "- " + pkgLink(p) + " · " + p.scope + " · " + code(p.license),
  ),
  "",
  "## 复现方法",
  "",
  "安装依赖时运行 " +
    code("cargo fetch --locked") +
    " 和 " +
    code("npm ci") +
    "。随后 " +
    code("npm run licenses") +
    " 使用本地缓存重新生成清单，" +
    code("npm run licenses -- --check") +
    " 离线校验已生成的文件。脚本不会上传文件。",
  "",
  "Rust 的版本、依赖边及许可取自 " +
    code("cargo metadata --locked --offline") +
    "，核对 Cargo.lock 条数并排除工作区成员。npm 按 package-lock.json 的安装路径逐项计数，并核对运行包清单。文本来自安装包及 [按提交固定的上游许可文件](licenses/upstream/sources.json)。重复文本统一换行后合并。selectors 和 winapi 的附加条款来自同一许可的本地副本，一并保留了原文件头。",
  "",
  "## 完整清单 · All locked dependencies",
  "",
];
for (const [section, rows] of [
  ["直接依赖", packages.filter((p) => p.scope.startsWith("直接"))],
  [
    "Cargo 传递依赖",
    packages.filter((p) => p.group === "Cargo" && !p.scope.startsWith("直接")),
  ],
  [
    "npm 传递依赖",
    packages.filter((p) => p.group === "npm" && !p.scope.startsWith("直接")),
  ],
]) {
  report.push(
    "### " + section,
    "",
    "| 组件与源码 | 类别 | 声明 | 文本编号 |",
    "| --- | --- | --- | --- |",
  );
  for (const p of rows)
    report.push(
      "| " +
        pkgLink(p) +
        " | " +
        p.group +
        " " +
        p.scope +
        " | " +
        code(p.license ?? "UNKNOWN") +
        " | " +
        ([...p.ids].join(", ") || (p.dev ? "仅声明" : "缺失")) +
        " |",
    );
  report.push("");
}
const texts = [
  "DeltaPane | Third-party copyright and license notices",
  "See THIRD_PARTY_NOTICES.md for the complete inventory, scope and source archive links.",
  "",
];
for (const [body, item] of notices)
  texts.push("===== " + item.id + " =====", ...item.list, "", body);
function emit(path, lines) {
  const value = lines.join("\n");
  if (process.argv.includes("--check")) {
    if (!existsSync(path) || read(path) !== value)
      throw new Error("Stale license inventory: " + path);
  } else writeFileSync(path, value);
}
emit("THIRD_PARTY_NOTICES.md", report);
emit("licenses/NOTICES.txt", texts);
console.log(
  rust.length +
    " Cargo, " +
    js.length +
    " npm, " +
    notices.size +
    " notice sections, " +
    issues.length +
    " unresolved.",
);
if (issues.length) {
  console.error(issues.join("\n"));
  process.exitCode = 1;
}
