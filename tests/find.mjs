import { join } from "node:path";
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";

export async function testFind({
  root,
  load,
  current,
  control,
  click,
  capture,
  narrow,
  wide,
}) {
  const paths = ["查找-left.ts", "查找-right.ts"].map((name) =>
    join(root, name),
  );
  const docs = paths.map((path, s) => {
    const data = Array.from({ length: 1500 }, (_, i) =>
      [4, 711, 1488].includes(i)
        ? "const 测试 = " + (i + s) + ";"
        : "// station " + i,
    ).join("\r\n");
    writeFileSync(path, data);
    return data;
  });
  await load(paths);
  const page = current();
  const map = control("diff-map");
  await map.waitFor();
  assert.equal(await map.getAttribute("aria-valuemax"), "3");
  const rect = await map.boundingBox();
  const marker = page.locator(".df-map-selected");
  const firstY = (await marker.boundingBox()).y;
  await map.evaluate(async (el) => {
    await new Promise(requestAnimationFrame);
    const ctx = el.getContext("2d");
    const fill = ctx.fillRect;
    el.dataset.draws = "0";
    ctx.fillRect = function (...args) {
      el.dataset.draws = String(Number(el.dataset.draws) + 1);
      return fill.apply(this, args);
    };
  });
  await map.click({ position: { x: 8, y: rect.height - 3 } });
  await control("count").filter({ hasText: "3 / 3" }).waitFor();
  await page
    .locator(".df-right .df-chosen")
    .filter({ hasText: "1489" })
    .waitFor();
  assert.ok((await marker.boundingBox()).y > firstY + rect.height * 0.9);
  await map.press("Home");
  await control("count").filter({ hasText: "1 / 3" }).waitFor();
  assert.equal((await marker.boundingBox()).y, firstY);
  assert.equal(await map.getAttribute("data-draws"), "0");
  await map.evaluate((el) => {
    delete el.getContext("2d").fillRect;
    delete el.dataset.draws;
  });
  await page.keyboard.press("ControlOrMeta+f");
  const query = control("find-query");
  await query.waitFor();
  await click("find-regex");
  await query.fill("测试 = (\\d+)");
  const count = async (label) =>
    control("find-count").filter({ hasText: label }).waitFor({ timeout: 5500 });
  await count("1 / 3");
  await query.press("Enter");
  await count("2 / 3");
  await page.locator(".df-left .df-found.current").first().waitFor();
  await click("find-expand");
  await control("find-value").fill("上线 = $1");
  await capture("find-text-map");
  await click("find-all");
  const dialog = control("find-preview");
  await dialog.waitFor();
  assert.match(await dialog.innerText(), /上线 = 711/);
  await capture("find-review");
  await click("find-cancel");
  await dialog.waitFor({ state: "hidden" });
  assert.ok(await control("undo").isDisabled());
  await click("find-all");
  await click("find-confirm");
  await count("无匹配");
  await click("undo");
  await count("1 / 3");
  await control("find-side").selectOption("1");
  await count("1 / 3");
  await query.fill("[");
  await control("find-error").filter({ hasText: "正则表达式无效" }).waitFor();
  await query.fill("(?=测试)");
  await count("1 / 3");
  await page
    .locator(".df-right .df-insert-point.current")
    .first()
    .waitFor({ state: "attached" });
  await page.setViewportSize(narrow);
  await click("theme");
  await click("language");
  await control("find-value").fill("NEW_");
  await capture("find-narrow");
  assert.ok(
    await page
      .locator(".find-panel")
      .evaluate((x) => x.scrollWidth <= x.clientWidth + 1),
  );
  await click("find-one");
  await dialog.waitFor();
  assert.match(await dialog.innerText(), /Insertion point/);
  await click("find-confirm");
  await page
    .locator(".df-right .cm-content")
    .filter({ hasText: "NEW_测试" })
    .waitFor();
  await click("undo");
  await click("find-close");
  await page.setViewportSize(wide);
  assert.deepEqual(
    paths.map((p) => readFileSync(p, "utf8")),
    docs,
  );
  writeFileSync(paths[0], "a".repeat(50000) + "!");
  await load([paths[0]]);
  await click("find");
  await click("find-regex");
  await control("find-query").fill("(a+)+$");
  await control("find-stop").waitFor();
  await current().waitForTimeout(250);
  await click("find-stop");
  await control("find-error").filter({ hasText: "已停止" }).waitFor();
  await control("find-query").fill("!$");
  await count("1 / 1");
  await click("find-close");
  console.log(
    "PASS difference map, regex preview and cancellation, Unicode zero-width edits, undo, worker stop and restart, unchanged disk files",
  );
}
