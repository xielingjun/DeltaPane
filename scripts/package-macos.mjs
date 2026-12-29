// Build a local Apple Silicon preview. No credential use or network publishing.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import process from "node:process";

if (process.platform !== "darwin" || process.arch !== "arm64")
  throw new Error("This package targets Apple Silicon macOS.");
if (!process.env.npm_execpath) throw new Error("Use npm run package:macos");
if (
  Object.keys(process.env).some((k) => k.startsWith("APPLE_") && process.env[k])
)
  throw new Error(
    "Unset Apple signing and notarization variables before creating an ad hoc build.",
  );
process.chdir(fileURLToPath(new URL("../", import.meta.url)));
const { version } = JSON.parse(readFileSync("package.json", "utf8"));
if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version))
  throw new Error("Invalid version");
const home = realpathSync(homedir());
const root = process.cwd();
const source = resolve(process.env.CARGO_HOME || join(home, ".cargo"));
const mappings = [
  [home, "/build/home"],
  [source, "/build/cargo"],
  [root, "/build/DeltaPane"],
];
const env = { ...process.env, COPYFILE_DISABLE: "1" };
// Encoded flags preserve spaces in source paths. The last matching prefix wins.
const current =
  env.CARGO_ENCODED_RUSTFLAGS?.split("\x1f") ??
  env.RUSTFLAGS?.split(/\s+/).filter(Boolean) ??
  [];
env.CARGO_ENCODED_RUSTFLAGS = [
  ...current,
  ...mappings.map(
    ([prefix, target]) => "--remap-path-prefix=" + prefix + "=" + target,
  ),
].join("\x1f");
const run = (bin, ...args) =>
  execFileSync(bin, args, { stdio: "inherit", env });
run(
  process.execPath,
  process.env.npm_execpath,
  "run",
  "tauri",
  "build",
  "--",
  "--bundles",
  "app",
  "--ci",
  "--",
  "--locked",
);
const out = resolve(env.CARGO_TARGET_DIR || "target", "release/bundle/macos");
const app = join(out, "DeltaPane.app");
const archive = "DeltaPane-v" + version + "-macos-arm64.zip";
const binary = "Contents/MacOS/deltapane";
const check = (dir) => {
  for (const name of readdirSync(dir)) {
    const entry = join(dir, name);
    const stat = lstatSync(entry);
    if (stat.isSymbolicLink())
      throw new Error("Unexpected bundle symlink: " + name);
    if (stat.isDirectory()) check(entry);
    else {
      const data = readFileSync(entry);
      if (
        name === ".DS_Store" ||
        ["/Users/", home, root, source].some((prefix) => data.includes(prefix))
      )
        throw new Error("Private build metadata in " + basename(entry));
    }
  }
};
// Xcode 16 consumes all arguments after -verify_arch as architecture names.
run("lipo", join(app, binary), "-verify_arch", "arm64");
for (const name of [
  "LICENSE",
  "THIRD_PARTY_NOTICES.md",
  "licenses/NOTICES.txt",
]) {
  const installed = join(app, "Contents/Resources", name);
  if (
    !existsSync(installed) ||
    !readFileSync(installed).equals(readFileSync(name))
  )
    throw new Error("Missing or stale " + name);
}
rmSync(join(app, "Contents/Resources/licenses/.DS_Store"), { force: true });
run("codesign", "--force", "--sign", "-", app);
run("codesign", "--verify", "--deep", "--strict", app);
check(app);
const temp = mkdtempSync(join(out, ".package-"));
try {
  const zip = join(temp, archive);
  run("ditto", "-c", "-k", "--norsrc", "--keepParent", app, zip);
  const extracted = join(temp, "check");
  run("ditto", "-x", "-k", zip, extracted);
  const restored = join(extracted, basename(app));
  run("codesign", "--verify", "--strict", "--deep", restored);
  run("cmp", join(app, binary), join(restored, binary));
  const hash = createHash("sha256").update(readFileSync(zip)).digest("hex");
  const checksum = "SHA256SUMS.txt";
  writeFileSync(join(temp, checksum), hash + "  " + archive + "\n");
  renameSync(zip, join(out, archive));
  renameSync(join(temp, checksum), join(out, checksum));
  console.log("Verified ad hoc build:", join(out, archive), hash);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
