// Local verification only. No publisher, remote runner or upload step.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { readFileSync, rmSync } from "node:fs";
import process from "node:process";

process.chdir(fileURLToPath(new URL("../", import.meta.url)));
const npm = process.env.npm_execpath;
if (!npm) throw new Error("Use npm run verify:native");
const run = (exe, ...args) => execFileSync(exe, args, { stdio: "inherit" });
const npmRun = (...args) => run(process.execPath, npm, ...args);
const platform = process.platform;
const bundle = { darwin: "app", win32: "nsis", linux: "deb" }[platform];
if (!bundle) throw new Error("Unsupported desktop platform");
const args = process.argv.slice(2);
if (args.some((arg) => arg !== "--bundle"))
  throw new Error("Usage: npm run verify:native [-- --bundle]");
const project = JSON.parse(readFileSync("package.json", "utf8"));
console.log(
  "DeltaPane",
  project.version,
  platform,
  process.arch,
  process.version,
);
run("rustc", "-Vv");
run("cargo", "fmt", "--all", "--", "--check");
run("cargo", "test", "--locked", "--workspace", "--all-targets");
run(
  "cargo",
  "clippy",
  "--locked",
  "--workspace",
  "--all-targets",
  "--",
  "-D",
  "warnings",
);
npmRun("test");
npmRun("run", "build");
npmRun("run", "test:desktop");
npmRun("run", "licenses", "--", "--check");
npmRun("run", "translations", "--", "--check");
if (args.includes("--bundle")) {
  npmRun("run", "tauri", "build", "--", "--bundles", bundle);
  if (platform === "darwin") {
    const app = "target/release/bundle/macos/DeltaPane.app";
    // Finder metadata can be copied along with the license directory.
    rmSync(app + "/Contents/Resources/licenses/.DS_Store", { force: true });
    run("codesign", "--force", "--sign", "-", app);
    run("codesign", "--verify", "--strict", "--deep", app);
  }
}
