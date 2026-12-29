import { join } from "node:path";
import { writeFileSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";
export async function workspaceChecks({
  root,
  load,
  current,
  capture,
  pickers,
  narrow,
  wide,
  until,
  dirty,
}) {
  const left = join(root, "本地-应用.ts"),
    right = join(root, "待合并-应用.ts");
  writeFileSync(left, "const timeout = 3;\n");
  writeFileSync(right, "const timeout = 4;\n");
  await load([]);
  const page = current();
  const ui = (id) => page.getByTestId(id),
    view = () => page.locator(".tab-page:not([hidden])"),
    act = (id) => view().getByTestId(id).click();
  const tabs = () => page.getByRole("tab");
  const editor = () => view().locator(".cm-content").first();
  pickers.push({ path: [left, right] });
  await act("open");
  await editor().filter({ hasText: "timeout" }).waitFor();
  await editor().click();
  await page.keyboard.press("End");
  await page.keyboard.insertText(" // 未保存的草稿");
  await until(dirty, "dirty after manual edit");
  await ui("tab-new").click();
  await until(async () => (await tabs().count()) === 2, "two tabs");
  await act("mode-three");
  await act("three-example");
  await view().getByTestId("three-count").waitFor();
  await ui("tab-new").click();
  pickers.push({ path: [right, left] });
  await act("open");
  await editor().filter({ hasText: "timeout = 4" }).waitFor();
  assert.equal(await tabs().count(), 3);
  await until(
    async () =>
      /1\s*\/\s*1/.test(await view().getByTestId("count").innerText()),
    "tab comparison ready",
  );
  await capture("tabs");
  await ui("tab-1").click();
  assert.ok((await editor().innerText()).includes("未保存的草稿"));
  await page.keyboard.press("F7");
  await act("undo");
  await until(() => !dirty(), "independent undo");
  await act("redo");
  await until(dirty, "independent redo");
  await ui("close-tab-1").click();
  await ui("keep-tab").click();
  assert.equal(await tabs().count(), 3);
  await ui("recent").click();
  await ui("workspace-save").click();
  await ui("workspace-restore").filter({ hasText: "2" }).waitFor();
  await capture("recent");
  await ui("auto-restore").uncheck();
  const persisted = await page.evaluate(() => JSON.stringify(localStorage));
  assert.ok(
    !persisted.includes("未保存的草稿") && !persisted.includes("const timeout"),
  );
  await page.keyboard.press("Escape");
  await ui("close-tab-1").click();
  await ui("discard-tab").click();
  await until(() => !dirty(), "discard only the selected buffer");
  assert.equal(readFileSync(left, "utf8"), "const timeout = 3;\n");
  writeFileSync(left, "const timeout = 12345;\n");
  await page.reload();
  await ui("recent").click();
  await ui("workspace-restore").click();
  await until(async () => (await tabs().count()) === 2, "two restored tabs");
  await editor().filter({ hasText: "12345" }).waitFor();
  await page.setViewportSize(narrow);
  await capture("workspace-narrow");
  await ui("tab-3").click();
  await editor().filter({ hasText: "timeout = 4" }).waitFor();
  await ui("recent").click();
  await ui("recent-clear").click();
  await ui("workspace-forget").click();
  await page.keyboard.press("Escape");
  assert.equal(
    await page.evaluate(() => localStorage.getItem("deltapane.workspace.1")),
    null,
  );
  assert.equal(
    await page.evaluate(() => localStorage.getItem("deltapane.recent.1")),
    null,
  );
  await page.setViewportSize(wide);
  await ui("tab-more").click();
  await ui("tab-zip").click();
  await view().getByTestId("format-open").waitFor();
  await ui("tab-2").click();
  await editor().focus();
  // Drive Chromium's actual editing implementation via the IME protocol.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.imeSetComposition", {
    text: "zhong",
    selectionStart: 5,
    selectionEnd: 5,
  });
  await cdp.send("Input.imeSetComposition", {
    text: "中文输入",
    selectionStart: 4,
    selectionEnd: 4,
  });
  await cdp.send("Input.insertText", { text: "中文输入" });
  await cdp.detach();
  await editor().filter({ hasText: "中文输入" }).waitFor();
  assert.equal((await editor().innerText()).includes("zhong"), false);
  assert.equal(readFileSync(left, "utf8"), "const timeout = 12345;\n");
  await ui("tab-new").click();
  const drop = async (paths, side) =>
    page.evaluate(
      ([paths, side]) =>
        window.__dropFixture(
          paths,
          innerWidth * devicePixelRatio * (side ? 0.8 : 0.2),
        ),
      [paths, side],
    );
  await drop([left], 0);
  await editor().filter({ hasText: "12345" }).waitFor();
  await drop([right], 1);
  await view()
    .locator(".cm-content")
    .last()
    .filter({ hasText: "timeout = 4" })
    .waitFor();
  const dirs = ["baseline", "release"].map((v) => join(root, v));
  await drop([dirs[1]], 1);
  const inputs = () => view().locator(".df-paths input");
  await until(
    async () => (await inputs().last().inputValue()) === dirs[1],
    "drop right folder",
  );
  await view().getByRole("button", { name: "选择左侧目录" }).waitFor();
  assert.ok(await view().locator(".df-rules button.primary").isDisabled());
  await drop([dirs[0]], 0);
  await until(
    async () => (await inputs().first().inputValue()) === dirs[0],
    "drop left folder",
  );
  await view().locator(".df-rules button.primary").click();
  await view()
    .locator(".df-dir-row")
    .filter({ hasText: "service.json" })
    .waitFor();
  await drop(dirs, 0);
  await until(
    async () => (await tabs().count()) === 6,
    "two folders open as a new tab",
  );
  await view()
    .locator(".df-dir-row")
    .filter({ hasText: "service.json" })
    .waitFor();
  assert.equal(
    await page.evaluate(() => {
      const ids = [...document.querySelectorAll("[id]")].map((e) => e.id);
      return ids.length - new Set(ids).size;
    }),
    0,
  );
  console.log(
    "PASS Tauri drop adapter, real files on left and right, paired and individual folder drops, unique IDs",
  );
  console.log(
    "PASS 3 tabs, dirty guards, independent undo, restart, fresh disk files, path-only storage, clear history, Chromium IME composition",
  );
  const activeTab = () => page.locator('[role="tab"][aria-selected="true"]');
  await activeTab().press("Delete");
  await until(async () => (await tabs().count()) === 5, "keyboard tab close");
  for (const [key, index] of [
    ["Home", 0],
    ["ArrowRight", 1],
    ["End", 4],
  ]) {
    assert.ok(
      await activeTab().evaluate((el) => el === document.activeElement),
    );
    await page.keyboard.press(key);
    await until(
      async () =>
        (await tabs().nth(index).getAttribute("aria-selected")) === "true",
      key + " tab focus",
    );
  }
  console.log("PASS keyboard focus after Delete, Home, ArrowRight and End");
}
