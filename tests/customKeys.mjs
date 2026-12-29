import assert from "node:assert/strict";

export async function customKeys({
  load,
  current,
  capture,
  until,
  narrow,
  wide,
}) {
  await load([], wide, true);
  const page = current();
  const view = page.locator(".tab-page:not([hidden])");
  const act = (id) => view.getByTestId(id).click();
  const dialog = page.getByTestId("shortcuts-dialog");
  const key = (name) => dialog.getByTestId("shortcut-" + name);
  const tabs = () => page.getByRole("tab").count();
  const open = async () => {
    await act("keys");
    await dialog.waitFor();
  };
  const save = async () => {
    await key("save").click();
    await dialog.waitFor({ state: "hidden" });
  };
  const hint = () =>
    page.evaluate(() => window.__menuConfig?.shortcuts?.newTab);
  const waitHint = (label) =>
    until(
      async () => (await hint()) === label,
      "new tab menu shortcut " + label,
    );
  const checkLayout = async (name) => {
    const overflow = await dialog.evaluate((el) =>
      [
        el,
        ...el.querySelectorAll(
          ".shortcut-row, .shortcut-filter, .dialog-buttons",
        ),
      ]
        .filter((item) => item.scrollWidth > item.clientWidth + 1)
        .map((item) => item.className),
    );
    assert.deepEqual(overflow, [], name + " has enough room for every key");
    await capture(name);
  };
  // A real unhandled Ctrl/Command+T would belong to the host browser. Dispatch
  // just the retired shortcut in-page and check that it is left unconsumed.
  const defaultKey = (modifier) =>
    page.evaluate((modifier) => {
      const event = new KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        key: "t",
        code: "KeyT",
        [modifier]: true,
      });
      document.body.dispatchEvent(event);
      return event.defaultPrevented;
    }, modifier);
  const settle = () =>
    page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    );

  await until(
    async () => (await tabs()) === 1 && !!(await hint()),
    "initial tab and menu shortcuts",
  );
  const original = await hint();
  await open();
  await key("search").fill("新建标签");
  assert.equal(await dialog.locator(".shortcut-row").count(), 1);
  await key("record-newTab").click();
  await page.keyboard.press("F7");
  await key("error").filter({ hasText: "下一处差异" }).waitFor();
  assert.ok(await key("save").isDisabled());
  await page.keyboard.press("k");
  await key("error").filter({ hasText: "修饰键" }).waitFor();
  await page.keyboard.press("Escape");
  assert.ok(await dialog.isVisible());
  assert.equal(
    await key("record-newTab").getAttribute("aria-pressed"),
    "false",
  );
  assert.ok(await key("save").isDisabled());
  await key("search").fill("");
  await key("record-newTab").click();
  await page.keyboard.press("F9");
  await key("record-newTab").filter({ hasText: "F9" }).waitFor();
  assert.equal(await hint(), original, "draft keys must not change the menu");
  await page.setViewportSize(narrow);
  await checkLayout("shortcuts-narrow");
  await save();
  await waitHint("F9");
  assert.equal(await defaultKey("metaKey"), false);
  assert.equal(await defaultKey("ctrlKey"), false);
  await settle();
  assert.equal(await tabs(), 1, "the old shortcut and its alias are released");
  await page.keyboard.press("F9");
  await until(async () => (await tabs()) === 2, "new shortcut creates a tab");
  await page.evaluate(() => window.__menuFixture("newTab"));
  await until(async () => (await tabs()) === 3, "menu action creates a tab");
  await page.setViewportSize(wide);
  await page.reload();
  await waitHint("F9");
  await view.getByTestId("keys").waitFor();
  const restored = await tabs();
  await page.keyboard.press("F9");
  await until(
    async () => (await tabs()) === restored + 1,
    "reloaded custom shortcut",
  );
  await act("theme");
  await act("language");
  await open();
  await dialog.getByRole("heading", { name: "Keyboard shortcuts" }).waitFor();
  await key("record-newTab").filter({ hasText: "F9" }).waitFor();
  await checkLayout("shortcuts");

  await key("clear-newTab").click();
  await key("record-newTab").filter({ hasText: "Unassigned" }).waitFor();
  await save();
  await until(
    async () => !(await hint()),
    "menu no longer advertises a disabled binding",
  );
  const before = await tabs();
  await page.keyboard.press("F9");
  await settle();
  assert.equal(await tabs(), before);
  await open();
  await key("reset-newTab").click();
  await key("record-newTab").click();
  await page.keyboard.press("F8");
  await key("cancel").click();
  await dialog.waitFor({ state: "hidden" });
  await open();
  await key("modified").click();
  assert.equal(await dialog.locator(".shortcut-row").count(), 1);
  await key("record-newTab").filter({ hasText: "Unassigned" }).waitFor();
  await key("reset-all").click();
  await save();
  await waitHint(original);
  assert.equal(await defaultKey("ctrlKey"), true);
  await until(
    async () => (await tabs()) === before + 1,
    "restored default shortcut",
  );
  console.log(
    "PASS shortcut capture, conflicts, disabled bindings, reset, cancel, menu dispatch, restart and bilingual layouts",
  );
}
