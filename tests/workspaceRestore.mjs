import assert from "node:assert/strict";
import { join } from "node:path";
import { writeFileSync, unlinkSync, mkdirSync, readFileSync } from "node:fs";

export async function workspaceRestore({
  root,
  load,
  current,
  capture,
  until,
  pickers,
  narrow,
  wide,
}) {
  const folder = join(root, "Workspace");
  mkdirSync(folder);
  const pairs = ["parser.ts", "store.ts", "format.ts"].map((name, i) => {
    return ["v1", "v2"].map((v, n) => {
      const dir = join(folder, v);
      mkdirSync(dir, { recursive: true });
      const path = join(dir, name);
      writeFileSync(path, "export const value = " + (10 * i + n) + ";\n");
      return path;
    });
  });
  await load([], wide, true);
  const page = current(),
    ui = (id) => page.getByTestId(id),
    view = page.locator(".tab-page:not([hidden])");
  const click = (id) => ui(id).click(),
    tabOrder = () =>
      page
        .getByRole("tab")
        .evaluateAll((elements) =>
          elements.map((el) => Number(el.dataset.testid.slice(4))),
        );
  const editor = view.locator(".cm-content").first();
  const menu = (id) => page.evaluate((id) => window.__menuFixture(id), id);
  const saved = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem("deltapane.resume.1")));
  const waitText = async (text) => editor.filter({ hasText: text }).waitFor();
  for (const [i, pair] of pairs.entries()) {
    if (i) await click("tab-new");
    pickers.push({ path: pair });
    await view.getByTestId("open").click();
    await waitText("= " + i * 10 + ";");
  }
  await editor.click();
  await page.keyboard.press("End");
  await page.keyboard.insertText(" // TEMP DRAFT");
  await waitText("TEMP DRAFT");
  const first = await ui("tab-1").boundingBox(),
    third = await ui("tab-3").boundingBox();
  await page.mouse.move(first.x + first.width / 2, first.y + 15);
  await page.mouse.down();
  await page.mouse.move(third.x + third.width - 20, third.y + 15, { steps: 8 });
  await page.locator(".drop-after").waitFor();
  await capture("workspace-drag");
  await page.mouse.up();
  assert.deepEqual(await tabOrder(), [2, 3, 1]);
  await waitText("TEMP DRAFT");
  await menu("moveTabLeft");
  await until(async () => (await tabOrder())[0] === 3, "menu moves active tab");
  await waitText("TEMP DRAFT");
  await view.getByTestId("undo").click();
  await until(
    async () => !(await editor.innerText()).includes("TEMP DRAFT"),
    "undo retained after reordering",
  );
  await click("close-tab-2");
  await click("close-tab-1");
  await click("recent");
  await click("show-closed");
  await ui("closed-1").waitFor();
  await capture("workspace-closed");
  await click("closed-1");
  await waitText("= 10;");
  assert.deepEqual(await tabOrder(), [3, 4]);
  await page.keyboard.press("Control+Shift+t");
  await waitText("= 0;");
  assert.deepEqual(await tabOrder(), [3, 5, 4]);
  await click("tab-4");
  await waitText("= 10;");
  await until(
    async () =>
      (await saved())?.selected === 2 && (await saved())?.tabs.length === 3,
    "rolling snapshot",
  );
  const resume = await saved();
  assert.deepEqual(
    resume.tabs.map((t) => t.paths),
    [pairs[2], pairs[0], pairs[1]],
  );
  assert.ok(
    !(await page.evaluate(() => JSON.stringify(localStorage))).includes(
      "TEMP DRAFT",
    ),
  );
  writeFileSync(pairs[1][0], "export const value = 999;\n");
  await page.reload();
  await waitText("= 999;");
  assert.deepEqual(await tabOrder(), [1, 2, 3]);
  assert.equal(await ui("tab-3").getAttribute("aria-selected"), "true");
  await click("recent");
  await click("workspace-save");
  await page.keyboard.press("Escape");
  unlinkSync(pairs[0][1]);
  await page.reload();
  await waitText("= 999;");
  assert.deepEqual(await tabOrder(), [1, 2]);
  await page.locator(".shell-notice").filter({ hasText: "已跳过 1" }).waitFor();
  await click("recent");
  await ui("auto-restore").uncheck();
  assert.equal(await saved(), null);
  await page.reload();
  await ui("tab-1").waitFor();
  assert.deepEqual(await tabOrder(), [1]);
  await click("recent");
  assert.ok(!(await ui("auto-restore").isChecked()));
  assert.match(await ui("workspace-restore").innerText(), /3/);
  await page.keyboard.press("Escape");
  await page.evaluate((path) => window.__leftFixture(path), pairs[2][0]);
  await ui("finder-pending").waitFor();
  await page.setViewportSize(narrow);
  await capture("finder-pending");
  await click("finder-clear");
  await ui("finder-pending").waitFor({ state: "hidden" });
  await page.evaluate((path) => window.__leftFixture(path), pairs[2][0]);
  pickers.push({ path: pairs[2][1] });
  await click("finder-right");
  await waitText("= 20;");
  await ui("finder-pending").waitFor({ state: "hidden" });
  assert.equal((await tabOrder()).length, 1);
  await page.setViewportSize(wide);
  await page.evaluate(
    (groups) => window.__finderFixture(groups),
    [[folder, pairs[1][0]], pairs[1]],
  );
  await waitText("= 999;");
  assert.equal((await tabOrder()).length, 2);
  await editor.click();
  await page.keyboard.press("End");
  await page.keyboard.insertText(" // DISCARDED");
  await waitText("DISCARDED");
  await click("close-tab-3");
  await click("discard-tab");
  await click("reopen-tab");
  await waitText("= 999;");
  assert.ok(!(await editor.innerText()).includes("DISCARDED"));
  assert.ok(!readFileSync(pairs[1][0], "utf8").includes("DISCARDED"));
  await click("close-tab-4");
  await click("close-tab-2");
  await click("reopen-tab");
  await waitText("= 20;");
  assert.equal((await tabOrder()).length, 1);
  await page.setViewportSize(narrow);
  for (let i = 0; i < 7; i++) await click("tab-new");
  await ui("tabs-forward").waitFor();
  await click("tabs-forward");
  await waitText("= 20;");
  assert.equal((await tabOrder()).length, 8);
  assert.ok(await ui("reopen-tab").isDisabled());
  await click("tabs-back");
  await until(
    async () => !(await editor.innerText()).includes("= 20;"),
    "overflow navigation",
  );
  await click("recent");
  await ui("auto-restore").check();
  await page.keyboard.press("Escape");
  await view.getByTestId("mode-three").click();
  await view.getByTestId("three-example").click();
  await view.getByTestId("three-count").waitFor();
  await until(
    async () => (await saved())?.tabs[7]?.sample === "three",
    "store built-in sample identifier",
  );
  await page.reload();
  await view.getByTestId("three-count").waitFor();
  assert.equal((await tabOrder()).length, 8);
  assert.equal(await ui("tab-8").getAttribute("aria-selected"), "true");
  await menu("prevTab");
  await until(
    async () => (await ui("tab-7").getAttribute("aria-selected")) === "true",
    "menu targets active window after reload",
  );
  await page.setViewportSize(wide);
  console.log(
    "PASS pointer reordering, retained edits, menu moves, position-aware reopen, restore, missing paths, opt-out, Finder requests and discard",
  );
}
