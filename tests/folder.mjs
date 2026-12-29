import assert from "node:assert/strict";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

// Called after advancedFolders, with its original recovery record still on disk.
export async function folderChecks({
  page,
  folders,
  capture,
  click,
  modal,
  root,
  pickers,
}) {
  const confirm = async () => {
    await click("folder-confirm");
    await page.locator("dialog .warn").waitFor();
    await click("folder-confirm");
  };
  const close = async () => {
    await page.keyboard.press("Escape");
    await modal().waitFor({ state: "hidden" });
  };
  const search = page.locator(".df-filters input[type=search]");
  if (process.platform === "win32")
    return treeChecks({
      page,
      folders,
      root,
      pickers,
      capture,
      click,
      close,
      confirm,
      search,
    });
  const paths = folders.map((dir) => join(dir, "permissions.sh"));
  for (const [i, file] of paths.entries()) {
    writeFileSync(file, "echo ok\n");
    chmodSync(file, i ? 0o640 : 0o750);
  }
  const destMode = () => statSync(paths[1]).mode & 0o777;
  const backups = () =>
    readdirSync(folders[1]).filter((p) => p.startsWith(".deltapane-backup-"));
  const first = backups();
  assert.equal(first.length, 1);
  await search.fill("permissions");
  await click("folder-full");
  await page.locator(".df-permissions").waitFor();
  assert.equal(await page.getByTestId("folder-to-right").isDisabled(), true);
  await click("language");
  await click("theme");
  await page.locator('html[data-theme="dark"][lang="en"]').waitFor();
  await click("folder-sync-modes");
  await capture("folder-modes");
  await click("folder-to-right");
  await page
    .locator(".df-changes")
    .filter({ hasText: "0640 → 0750" })
    .waitFor();
  await click("folder-confirm");
  await page.locator("dialog .warn").waitFor();
  assert.equal(destMode(), 0o640);
  await click("folder-confirm");
  await modal().waitFor({ state: "hidden" });
  assert.equal(destMode(), 0o750);
  const current = backups().find((p) => !first.includes(p));
  assert.ok(current);
  const archive = current.replace(
    ".deltapane-backup-",
    ".deltapane-backup-archive-",
  );
  const active = () =>
    page.locator(".df-backup-list > div").filter({ hasText: current });
  await click("folder-restore");
  await active().getByTestId("folder-protect").click();
  await confirm();
  await active().getByTestId("folder-unprotect").waitFor();
  assert.equal(await active().getByTestId("folder-archive").isDisabled(), true);
  await capture("folder-protected");
  await active().getByTestId("folder-unprotect").click();
  await confirm();
  await active().getByTestId("folder-archive").click();
  await click("folder-confirm");
  await page.locator("dialog .warn").waitFor();
  assert.equal(existsSync(join(folders[1], current)), true);
  await capture("folder-archive");
  await click("folder-confirm");
  await page.getByTestId("folder-unarchive").waitFor();
  assert.equal(existsSync(join(folders[1], archive)), true);
  assert.equal(existsSync(join(folders[1], current)), false);
  await click("folder-unarchive");
  await confirm();
  await active().getByTestId("folder-pick-backup").click();
  await page.locator(".df-audit summary").click();
  const selected = page.locator(".df-audit input");
  await selected.uncheck();
  assert.equal(await page.getByTestId("folder-confirm").isDisabled(), true);
  await selected.check();
  await capture("folder-review-en");
  const reportFile = join(root, "权限审阅.json");
  const buildReport = async () => {
    pickers.push({ path: reportFile });
    await click("folder-report");
    await page.getByTestId("folder-report-preview").waitFor();
    assert.ok(!existsSync(reportFile));
  };
  await buildReport();
  await capture("folder-audit-report");
  await page.keyboard.press("Escape");
  await page.getByTestId("folder-report").waitFor();
  assert.ok(!existsSync(reportFile));
  await buildReport();
  chmodSync(paths[1], 0o700);
  await click("folder-report-confirm");
  await page
    .locator(".df-review [role=alert]")
    .filter({ hasText: "Disk state changed" })
    .waitFor();
  assert.ok(!existsSync(reportFile));
  chmodSync(paths[1], 0o750);
  await page.getByRole("button", { name: "Recheck", exact: true }).click();
  await page.locator('.df-audit [data-state="ready"]').waitFor();
  await buildReport();
  await click("folder-report-confirm");
  await page.getByTestId("folder-report-saved").waitFor();
  const reportBytes = readFileSync(reportFile, "utf8");
  const report = JSON.parse(reportBytes);
  assert.equal(report.format, "DeltaPane/folder-audit/1");
  assert.equal(report.count, 1);
  assert.equal(report.states.ready, 1);
  assert.equal(report.entries[0].currentMode, "0750");
  assert.equal(report.entries[0].beforeMode, "0640");
  assert.equal(report.entries[0].path, "permissions.sh");
  assert.equal(report.entries[0].receipt, "applied");
  assert.equal(report.entries[0].selectedForReview, true);
  assert.ok(!reportBytes.includes("echo ok"));
  assert.equal(destMode(), 0o750);
  pickers.push({ path: reportFile });
  await click("folder-report");
  await page
    .locator(".df-review [role=alert]")
    .filter({ hasText: "already exists" })
    .waitFor();
  assert.equal(readFileSync(reportFile, "utf8"), reportBytes);
  console.log(
    "PASS folder audit JSON preview, cancellation, stale recheck, receipt and mode metadata, no overwrite",
  );
  await confirm();
  await modal().waitFor({ state: "hidden" });
  assert.equal(destMode(), 0o640);
  await click("theme");
  await click("language");
  await click("folder-restore");
  await active().getByTestId("folder-pick-backup").click();
  await page.locator('.df-audit [data-state="restored"]').waitFor();
  await capture("folder-recovered");
  await close();
  console.log(
    "PASS Unix mode review, protection, reversible archive, selective recovery and receipt status at 840 px",
  );
  await treeChecks({
    page,
    folders,
    root,
    pickers,
    capture,
    click,
    close,
    confirm,
    search,
  });
}

async function treeChecks({
  page,
  folders,
  root,
  pickers,
  capture,
  click,
  close,
  confirm,
  search,
}) {
  const checkLayout = async () => {
    const clipped = await page
      .locator(
        ".df-rules,.df-filters,.df-tree-tools,.df-twin-grid,.df-dir-footer",
      )
      .evaluateAll((elements) =>
        elements
          .filter((e) => e.scrollWidth > e.clientWidth + 1)
          .map((e) => [e.className, e.scrollWidth, e.clientWidth]),
      );
    assert.deepEqual(clipped, []);
  };
  const [left, right] = folders;
  for (const [index, dir] of folders.entries()) {
    mkdirSync(join(dir, "nested", "配置"), { recursive: true });
    writeFileSync(
      join(dir, "nested", "配置", "build.conf"),
      index ? "right\n" : "left\n",
    );
    writeFileSync(
      join(dir, "nested", "配置", "test.conf"),
      index ? "测试\n" : "开发\n",
    );
  }
  const row = (path) => page.locator('[role="row"][data-path="' + path + '"]');
  const inRow = (path, id) => row(path).getByTestId("folder-" + id);
  const lpath = "nested/配置/build.conf",
    rpath = "nested/配置/test.conf";
  const body = (dir, path) => readFileSync(join(dir, path), "utf8");
  const rules = page.getByTestId("df-exclude");
  const first = page.locator(".df-paths input").first();
  await click("folder-favorites");
  await click("folder-favorite-add");
  await page.getByTestId("folder-favorite-load").waitFor();
  assert.equal(
    await page.getByTestId("folder-favorite-add").isDisabled(),
    true,
  );
  await capture("folder-favorites");
  // Open a second local instance on the same origin without native file access.
  const popup = page.waitForEvent("popup");
  await page.evaluate(() => {
    window.open(location.href, "_blank");
  });
  const other = await popup;
  try {
    await other.getByTestId("mode-directory").click();
    await other.getByTestId("folder-favorites").click();
    await other.getByTestId("folder-favorite-load").click();
    await other.getByTestId("df-exclude").fill("*.obj");
    await other.getByTestId("folder-favorites").click();
    await other.getByTestId("folder-favorite-add").click();
    const extra = page
      .getByTestId("folder-favorite-load")
      .filter({ hasText: "*.obj" });
    await extra.waitFor();
    await extra.locator("..").getByTestId("folder-favorite-remove").click();
    await other
      .getByTestId("folder-favorite-load")
      .filter({ hasText: "*.obj" })
      .waitFor({ state: "hidden" });
  } finally {
    await other.close();
  }
  await close();
  await first.fill(right);
  await rules.fill("*.conf");
  await click("folder-favorites");
  await click("folder-favorite-load");
  assert.equal(await first.inputValue(), left);
  assert.equal(await rules.inputValue(), "*.tmp; cache/");
  await click("folder-favorites");
  await click("folder-favorite-remove");
  await page.getByTestId("folder-favorite-load").waitFor({ state: "hidden" });
  assert.equal(await page.getByTestId("folder-favorite-load").count(), 0);
  await close();
  await page.locator(".df-rules button.primary").click();
  await page.locator(".df-dir-row").first().waitFor();
  await click("folder-tree");
  await row(lpath).waitFor();
  assert.equal(await row(lpath).getAttribute("aria-level"), "3");
  assert.equal(await row("README.txt").getByTestId("folder-check").count(), 0);
  assert.equal(await inRow("changes.txt", "plan-right").isDisabled(), true);
  assert.equal(await inRow("legacy.txt", "plan-left").isDisabled(), true);
  assert.equal(await page.getByTestId("folder-to-left").isDisabled(), true);
  assert.equal(await page.getByTestId("folder-patch").isEnabled(), true);
  await click("folder-collapse");
  assert.equal(await row(lpath).count(), 0);
  await inRow("nested", "toggle").last().click();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowRight");
  await row(lpath).waitFor();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Space");
  assert.equal(await inRow(lpath, "check").isChecked(), true);
  await page.keyboard.press("Alt+ArrowLeft");
  assert.equal(
    await inRow(lpath, "plan-left").getAttribute("aria-pressed"),
    "true",
  );
  await inRow(lpath, "plan-right").click();
  await inRow(rpath, "plan-left").click();
  assert.equal(await inRow(rpath, "check").isChecked(), true);
  await page.setViewportSize({ width: 1260, height: 800 });
  await checkLayout();
  await capture("folder-tree");
  await click("folder-flat");
  assert.equal(
    await page.locator(".df-tree-tools [role=status]").isVisible(),
    true,
  );
  await click("folder-tree");
  assert.equal(await inRow(rpath, "check").isChecked(), true);
  await click("theme");
  await click("language");
  await page.setViewportSize({ width: 840, height: 540 });
  await checkLayout();
  await capture("folder-tree-narrow");
  await click("folder-collapse");
  await page
    .locator(".df-tree-tools [role=status]")
    .filter({ hasText: "Hidden: 2" })
    .waitFor();
  await click("folder-expand");
  await search.fill("build.conf");
  await row("nested/配置").waitFor();
  await page
    .locator(".df-tree-tools [role=status]")
    .filter({ hasText: "Hidden: 1" })
    .waitFor();
  await search.fill("");
  await click("report-open");
  const report = page.locator(".report-modal");
  await report.locator("tbody").waitFor();
  const redacted = await report.innerText();
  for (const secret of [left, right, lpath, rpath, "old.txt", "new.txt"])
    assert.ok(!redacted.includes(secret));
  await click("report-redact");
  const clear = await report.innerText();
  for (const value of [left, right, lpath, rpath, "old.txt", "new.txt"])
    assert.ok(clear.includes(value));
  await click("report-redact");
  const out = join(root, "folders-redacted.html");
  pickers.push({ path: out });
  await click("report-path");
  await page.getByTestId("report-target").waitFor();
  assert.equal(existsSync(out), false);
  await capture("folder-tree-report");
  await click("report-confirm");
  await page.getByTestId("report-done").waitFor();
  const html = readFileSync(out, "utf8");
  for (const secret of [
    left,
    right,
    lpath,
    rpath,
    "old.txt",
    "new.txt",
    "配置",
    "permissions.sh",
    "echo ok",
  ])
    assert.ok(!html.includes(secret));
  assert.ok(html.includes("Renamed") && html.includes("#1"));
  await click("report-cancel");
  await click("folder-to-right");
  await page.locator(".df-changes").waitFor();
  assert.deepEqual(
    await page
      .locator(".df-changes > div code:first-of-type")
      .allTextContents(),
    [lpath],
  );
  await click("folder-confirm");
  await page.locator("dialog .warn").waitFor();
  await close();
  assert.equal(body(right, lpath), "right\n");
  await click("folder-to-right");
  await confirm();
  await page.locator(".df-review").waitFor({ state: "hidden" });
  await row(lpath).waitFor();
  assert.equal(body(right, lpath), "left\n");
  assert.equal(body(left, rpath), "开发\n");
  assert.equal(await inRow(rpath, "check").isChecked(), true);
  assert.equal(await page.getByTestId("folder-to-right").isDisabled(), true);
  await click("folder-to-left");
  await page.locator(".df-changes").waitFor();
  assert.deepEqual(
    await page
      .locator(".df-changes > div code:first-of-type")
      .allTextContents(),
    [rpath],
  );
  await confirm();
  await page.locator(".df-review").waitFor({ state: "hidden" });
  await row(rpath).waitFor();
  assert.equal(body(left, rpath), "测试\n");
  assert.equal(body(right, "nested/配置.txt"), "乙");
  assert.equal(body(left, "nested/配置.txt"), "甲");
  for (const dir of folders)
    assert.ok(
      readdirSync(dir).some((name) => name.startsWith(".deltapane-backup-")),
    );
  await click("folder-flat");
  await click("theme");
  await click("language");
  console.log(
    "PASS folder favorites and exclusions, real nested tree, keyboard, anonymized HTML, separate reviewed left/right writes, backups and untouched unselected files",
  );
}
