// Calls the same Rust backend and modal components used by the desktop bundle.
// The repository and all disk snapshots live inside the private fixture root.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

export async function historyChecks({
  root,
  read,
  load,
  pageRef,
  click,
  pickers,
  modal,
  capture,
}) {
  const repo = join(root, "git 本地测试");
  mkdirSync(repo);
  const file = join(repo, "配置.ts");
  const git = (...args) =>
    execFileSync(
      "git",
      [
        "-c",
        "user.name=本地开发者",
        "-c",
        "user.email=test@example.invalid",
        "-c",
        "commit.gpgSign=false",
        ...args,
      ],
      {
        cwd: repo,
        encoding: "utf8",
        env: {
          ...process.env,
          GIT_CONFIG_NOSYSTEM: "1",
          GIT_CONFIG_GLOBAL: process.platform === "win32" ? "NUL" : "/dev/null",
        },
      },
    ).trim();
  git("init", "-q");
  const save = (port) =>
    writeFileSync(file, "export const port = " + port + ";\n");
  const commit = (port, message) => {
    save(port);
    git("add", "--", "配置.ts");
    git("commit", "-q", "-m", message);
    return git("rev-parse", "HEAD");
  };
  writeFileSync(join(repo, "原始名称.md"), "这是一次重命名。\n");
  git("add", "-A");
  git("commit", "-q", "-m", "初始文档");
  const oldest = git("rev-parse", "HEAD");
  const early = commit(9400, "加入本地服务配置"),
    late = commit(9500, "调整测试端口");
  const main = git("branch", "--show-current");
  git("checkout", "-qb", "release/北京", early);
  git("mv", "原始名称.md", "使用说明.md");
  for (let i = 0; i < 52; i++)
    writeFileSync(join(repo, "服务" + i + ".txt"), "added " + i);
  git("add", "-A");
  const incoming = commit(9700, "发布版本");
  git("checkout", "-q", main);
  save(9600);
  const before = read(file);
  await load([]);
  let page = pageRef();
  const get = (id) => page.getByTestId(id);
  const openHistory = async () => {
    await get("git-history").click();
    await modal().waitFor();
    pickers.push({ path: file });
    await get("history-choose").click();
    await get("history-left-2").waitFor();
    assert.ok(await get("history-left-1").isChecked());
    assert.ok(await get("history-right-0").isChecked());
    assert.ok((await modal().innerText()).includes(early.slice(0, 8)));
    assert.ok((await modal().innerText()).includes(late.slice(0, 8)));
  };
  const checkContents = async (leftPort, rightPort) => {
    await get("history-compare").click();
    await modal().waitFor({ state: "hidden" });
    const pair = page.locator(".tab-page:not([hidden]) .cm-content");
    await pair
      .nth(0)
      .filter({ hasText: String(leftPort) })
      .waitFor();
    await pair
      .nth(1)
      .filter({ hasText: String(rightPort) })
      .waitFor();
    assert.equal(read(file), before);
    assert.equal(git("rev-parse", "HEAD"), late);
  };
  await openHistory();
  await capture("git-history");
  await checkContents(9500, 9600);
  await get("close-tab-2").click();
  await get("reopen-tab").click();
  const restored = page.locator(".tab-page:not([hidden]) .cm-content");
  await restored.nth(0).filter({ hasText: "9500" }).waitFor();
  await restored.nth(1).filter({ hasText: "9600" }).waitFor();
  assert.ok(
    !(await page.evaluate(() => JSON.stringify(localStorage))).includes("9600"),
  );
  await page.setViewportSize({ width: 840, height: 540 });
  await page.locator(".tab-page:not([hidden])").getByTestId("theme").click();
  await page.locator(".tab-page:not([hidden])").getByTestId("language").click();
  await openHistory();
  await get("history-left-2").check();
  await get("history-right-2").check();
  assert.ok(await get("history-compare").isDisabled());
  await get("history-right-1").check();
  await get("history-swap").click();
  assert.ok(await get("history-left-1").isChecked());
  await capture("git-history-narrow");
  await checkContents(9500, 9400);
  assert.equal(await page.locator(".tab-page").count(), 3);
  console.log(
    "PASS local Git revisions, non-ASCII paths, detached comparisons, untouched HEAD and disk",
  );

  const branches = async () => {
    await get("git-history").click();
    await get("history-branches").click();
    pickers.push({ path: repo, directory: true });
    await get("git-repo").click();
    await get("git-total").filter({ hasText: "54 / 54" }).waitFor();
    assert.equal(await get("git-branch-0").inputValue(), main);
    assert.equal(await get("git-branch-1").inputValue(), "release/北京");
    assert.equal(await get("git-base").inputValue(), early);
    assert.ok((await page.locator(".git-row").count()) <= 20);
    assert.ok(await modal().evaluate((el) => el.scrollWidth <= el.clientWidth));
  };
  await branches();
  await capture("git-branches-narrow");
  await get("git-status").selectOption("R");
  await get("git-file-0").filter({ hasText: "原始名称.md" }).waitFor();
  assert.match(await get("git-file-0").innerText(), /使用说明/);
  await get("git-status").selectOption("");
  await get("git-branches-swap").click();
  await get("git-total").waitFor();
  assert.equal(await get("git-branch-0").inputValue(), "release/北京");
  await get("git-filter").fill("配置");
  await get("git-total").filter({ hasText: "1 / 54" }).waitFor();
  await get("git-compare").click();
  await modal().waitFor({ state: "hidden" });
  const compared = page.locator(".tab-page:not([hidden]) .cm-content");
  await compared.first().filter({ hasText: "9700" }).waitFor();
  await compared.nth(1).filter({ hasText: "9500" }).waitFor();
  await load([]);
  page = pageRef();
  await branches();
  await capture("git-branches");
  const tree = page.locator(".git-tree");
  await tree.focus();
  await page.keyboard.press("End");
  await get("git-file-53").waitFor();
  await page.keyboard.press("Home");
  await get("git-file-0").waitFor();
  await get("git-base").selectOption(oldest);
  assert.equal(await get("git-base").inputValue(), oldest);
  await get("git-base").selectOption(early);
  await get("git-filter").fill("配置.ts");
  await get("git-file-0").filter({ hasText: "配置.ts" }).waitFor();
  await get("git-three").click();
  await modal().waitFor({ state: "hidden" });
  await get("three-count").waitFor();
  const tri = page.locator(".tab-page:not([hidden])");
  for (const port of ["9400", "9500", "9700"])
    await tri.getByText(new RegExp(port)).first().waitFor();
  await capture("git-branches-merge");
  assert.equal(read(file), before);
  assert.equal(git("rev-parse", "HEAD"), late);
  assert.equal(git("rev-parse", "release/北京"), incoming);
  console.log(
    "PASS 54 committed Git changes, virtual list, rename, filtering, swap, detached two-way and common-base three-way with untouched worktree",
  );
  const paths = ["base", "local", "incoming"].map((name) => {
    const path = join(root, "audit-" + name + ".ts");
    writeFileSync(path, read("examples/three/" + name + "/service.ts"));
    return path;
  });
  const session = join(root, "审阅副本.dpane");
  await load(paths);
  page = pageRef();
  await get("three-count").waitFor();
  await click("three-use-left");
  await click("three-accept");
  pickers.push({ path: session });
  await click("three-save-session");
  await modal().waitFor();
  await click("confirm");
  await page.getByRole("status").filter({ hasText: "已保存会话" }).waitFor();
  assert.ok(existsSync(session));
  const bytes = read(session);
  const original = read(paths[2]);
  writeFileSync(
    paths[2],
    original.replace("8443", "9443").replace('"info"', '"warn"'),
  );
  await load([session]);
  page = pageRef();
  await modal().waitFor();
  await click("confirm");
  await get("three-disk").click();
  await get("three-disk-right").click();
  pickers.push({ path: paths[2] });
  await get("three-disk-pick").click();
  await get("three-disk-count").filter({ hasText: "1 / 2" }).waitFor();
  assert.ok(
    (await page.locator(".tri-disk-grid").innerText()).includes("9443"),
  );
  await capture("three-disk");
  await page.keyboard.press("F7");
  await get("three-disk-count").filter({ hasText: "2 / 2" }).waitFor();
  await page.setViewportSize({ width: 840, height: 540 });
  await capture("three-disk-narrow");
  await page.keyboard.press("Shift+F7");
  await get("three-disk-count").filter({ hasText: "1 / 2" }).waitFor();
  writeFileSync(paths[2], original);
  await get("three-disk-refresh").click();
  await get("three-disk-count").filter({ hasText: "一致" }).waitFor();
  await get("three-disk-close").click();
  await get("three-row-0").click();
  assert.equal(
    await get("three-use-left").getAttribute("aria-pressed"),
    "true",
  );
  assert.ok(await get("three-preview").isDisabled());
  assert.equal(read(session), bytes);
  assert.equal(read(paths[2]), original);
  console.log(
    "PASS detached three-way disk check, F7 navigation, recheck, no draft or input changes",
  );
}
