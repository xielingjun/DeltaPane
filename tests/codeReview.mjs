import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";

export async function codeReview({
  root,
  load,
  current,
  click,
  control,
  capture,
  last,
  until,
  narrow,
  wide,
}) {
  const paths = ["pricing-v1.ts", "pricing-v2.ts"].map((name) =>
    join(root, name),
  );
  const docs = paths.map((path, side) => {
    const stable = Array.from(
      { length: 140 },
      (_, i) => "const tier" + (i + 1) + " = " + (i + 1) + ";",
    );
    const fn = ["function net(total: number) {", "\treturn total * 0.9;", "}"];
    const lines = [
      ...stable.slice(0, 20),
      "const rate = " + (side ? "1.25" : "1.15") + ";",
      ...stable.slice(20, 24),
      ...(!side ? fn : []),
      ...stable.slice(24, 94),
      ...(side ? fn : []),
      ...stable.slice(94, 98),
      "const limit = " + (side ? 24 : 12) + ";",
      ...stable.slice(98),
    ];
    const text = lines.join("\r\n");
    writeFileSync(path, text);
    return text;
  });
  await load(paths);
  let page = current();
  page.setDefaultTimeout(7000);
  const stable = () =>
    page.evaluate(async () => {
      for (let i = 0; i < 5; i++) await new Promise(requestAnimationFrame);
    });
  const aligned = async (selector) => {
    // CodeMirror measures the two virtual viewports independently. A mounted
    // widget may have no layout box yet, especially after folding 50k lines.
    // Require five consecutive stable frames with both sides laid out.
    const { boxes, frames } = await page.evaluate(async (selector) => {
      const deadline = performance.now() + 4000;
      let boxes = [];
      let frames = 0;
      do {
        await new Promise(requestAnimationFrame);
        const previous = boxes;
        boxes = Array.from(document.querySelectorAll(selector), (el) => {
          const { top, width, height } = el.getBoundingClientRect();
          return { top, width, height };
        });
        if (
          boxes.length !== 2 ||
          boxes.some(({ width, height }) => width === 0 || height === 0) ||
          Math.abs(boxes[0].top - boxes[1].top) >= 1
        ) {
          frames = 0;
        } else if (boxes.every((b, i) => previous[i]?.top === b.top)) {
          frames++;
        } else {
          frames = 1;
        }
      } while (frames < 5 && performance.now() < deadline);
      return { boxes, frames };
    }, selector);
    assert.equal(frames, 5, selector + " " + JSON.stringify(boxes));
  };
  const fits = async () =>
    assert.ok(
      await page
        .locator(".text-summary")
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    );
  await control("code-moves").waitFor();
  assert.equal(last("compare_text").reply.value.moves.length, 1);
  await click("code-fold");
  await page.locator(".df-left .df-fold").first().waitFor();
  await stable();
  await capture("code-fold");
  await fits();
  await aligned('.df-line[data-hunk="0"]');
  assert.equal(await page.locator(".df-fold").count(), 6);
  assert.equal(await page.locator(".df-moved").count(), 6);
  assert.equal(await page.locator(".df-link-move").count(), 1);
  await click("code-moves");
  await page.locator(".code-moves button").last().click();
  await page.locator(".df-right .df-moved.df-chosen").first().waitFor();
  await page.locator(".df-left .df-fold").nth(1).click();
  await until(
    async () => (await page.locator(".df-fold").count()) === 4,
    "paired unfold",
    4000,
  );
  await click("code-refold");
  await page.locator(".df-right .df-fold").nth(2).waitFor();
  await click("find");
  await control("find-query").fill("tier73 =");
  await page.locator(".df-left .df-found.current").waitFor();
  await stable();
  assert.ok(
    await page.locator(".df-left .df-found.current").evaluate((el) => {
      const box = el.getBoundingClientRect(),
        pane = el.closest(".cm-scroller").getBoundingClientRect();
      return box.top >= pane.top && box.bottom <= pane.bottom;
    }),
    "Search should scroll to hidden result",
  );
  await click("find-close");
  await click("code-refold");
  await click("code-settings");
  await control("code-font").fill("Monaco");
  await control("code-size").fill("18");
  await control("code-tab").fill("6");
  await control("code-context").fill("1");
  await capture("code-settings");
  await click("code-apply");
  await stable();
  await aligned('.df-line[data-hunk="3"]');
  await capture("code-compact");
  const style = await page.locator(".df-right .cm-content").evaluate((el) => {
    const css = getComputedStyle(el);
    return [css.fontFamily, css.fontSize, css.tabSize, css.lineHeight];
  });
  assert.match(style[0], /Monaco/);
  assert.deepEqual(style.slice(1), ["18px", "6", "31px"]);
  await page.setViewportSize(narrow);
  await click("theme");
  await click("language");
  await stable();
  await fits();
  await capture("code-narrow");
  await click("code-settings");
  await click("code-links");
  await click("code-apply");
  assert.equal(await page.locator(".df-links").count(), 0);
  await page.setViewportSize(wide);
  await click("language");
  await click("theme");
  await page.reload();
  await control("code-moves").waitFor();
  assert.equal(await page.locator(".df-links").count(), 0);
  assert.equal(
    await page
      .locator(".df-left .cm-content")
      .evaluate((el) => getComputedStyle(el).tabSize),
    "6",
  );
  assert.deepEqual(
    paths.map((p) => readFileSync(p, "utf8")),
    docs,
  );

  const left = "start\r\nconst limit = 100;\r\nprice(10);\r\nend";
  const right = "start\r\n// fast\r\nconst limit = 256;\r\nprice(25);\r\nend";
  writeFileSync(paths[0], left);
  writeFileSync(paths[1], right);
  await load(paths);
  page = current();
  page.setDefaultTimeout(7000);
  await control("diff-map").waitFor();
  await click("code-align");
  await control("align-left").fill("2");
  await control("align-right").fill("3");
  await capture("code-align");
  await click("align-add");
  await page.locator(".df-left .df-anchor").waitFor();
  await aligned(".df-anchor");
  assert.deepEqual(last("compare_text").args.options.anchors, [[2, 3]]);
  await control("count").filter({ hasText: "2 / 3" }).waitFor();
  await click("merge-right");
  await page.locator("dialog[open]").waitFor();
  assert.deepEqual(last("preview_merge").args.options.anchors, [[2, 3]]);
  assert.equal(last("preview_merge").reply.value, right.replace("256", "100"));
  await page.keyboard.press("Escape");
  await click("code-align");
  await control("align-left").fill("3");
  await control("align-right").fill("2");
  assert.ok(await control("align-add").isDisabled());
  await click("align-clear");
  await page.locator(".df-anchor").first().waitFor({ state: "hidden" });
  await control("diff-map").waitFor();
  for (const [side, n] of [
    ["left", "100"],
    ["right", "256"],
  ]) {
    const line = page
      .locator(".df-" + side + " .cm-line")
      .filter({ hasText: n });
    await line.click();
    await page.keyboard.press("End");
    await page.keyboard.press("ArrowLeft");
    for (let i = 0; i < 3; i++) await page.keyboard.press("Shift+ArrowLeft");
  }
  await click("code-selection");
  await page.locator(".sc-row").first().waitFor();
  assert.equal(last("compare_text").args.left, "100");
  assert.equal(last("compare_text").args.right, "256");
  await capture("code-selection");
  await click("selection-to-right");
  await page.locator(".sc-row").first().waitFor();
  await capture("code-selection-preview");
  await click("selection-confirm");
  await until(
    () => last("compare_text").args.right === right.replace("256", "100"),
    "exact selection merge",
    4000,
  );
  await click("undo");
  await until(
    () => last("compare_text").args.right === right,
    "undo selection merge",
    4000,
  );
  assert.deepEqual(
    paths.map((p) => readFileSync(p, "utf8")),
    [left, right],
  );
  // Mouse selection in both documents must survive the change of focus.
  for (const [side, number] of [
    ["left", "100"],
    ["right", "256"],
  ]) {
    await page
      .locator(".df-" + side + " .tok-number")
      .filter({ hasText: number })
      .dblclick();
  }
  await click("code-selection");
  await page.locator(".sc-row").first().waitFor();
  assert.deepEqual(
    [last("compare_text").args.left, last("compare_text").args.right],
    ["100", "256"],
  );
  await click("selection-to-left");
  await page.locator(".sc-row").first().waitFor();
  await click("selection-confirm");
  await until(
    () => last("compare_text").args.left === left.replace("100", "256"),
    "mouse selection reverse merge",
    4000,
  );
  await click("undo");
  await until(
    () => last("compare_text").args.left === left,
    "undo reverse merge",
    4000,
  );
  // A fold can start exactly where the other side needs an insertion pad.
  const shared = Array.from({ length: 50000 }, (_, i) => "// code " + i).join(
    "\n",
  );
  writeFileSync(paths[0], shared + "\nold");
  writeFileSync(paths[1], "added\n" + shared + "\nnew");
  await load(paths);
  page = current();
  await control("diff-map").waitFor();
  await click("code-settings");
  await control("code-context").fill("0");
  await click("code-apply");
  await click("code-fold");
  await page.locator(".df-left .df-fold").waitFor();
  await aligned(".df-fold");
  await aligned('.df-line[data-hunk="1"]');
  assert.match(await page.locator(".df-left .df-fold").textContent(), /50,000/);
  assert.equal(await page.locator(".df-left .cm-line").count(), 1);
  await click("next");
  await click("merge-right");
  await page.locator("dialog[open]").waitFor();
  assert.equal(last("preview_merge").reply.value, "added\n" + shared + "\nold");
  await page.keyboard.press("Escape");
  await click("code-fold");
  assert.equal(await page.locator(".df-fold").count(), 0);
  // All-equal files retain their real content under a whole-document fold.
  await load([paths[0], paths[0]]);
  page = current();
  await control("count").filter({ hasText: "0 / 0" }).waitFor();
  await click("code-fold");
  await aligned(".df-fold");
  await page.locator(".df-left .df-fold").click();
  await page.locator(".df-left .cm-line").first().waitFor();
  assert.equal(await page.locator(".df-fold").count(), 0);
  const sample = ["baseline", "release"].map((dir) => {
    const folder = join(root, "code", dir);
    mkdirSync(folder, { recursive: true });
    const path = join(folder, "RetryPolicy.ts");
    writeFileSync(
      path,
      readFileSync(join("examples/code", dir, "RetryPolicy.ts")),
    );
    return path;
  });
  await load(sample, { width: 1360, height: 980 });
  page = current();
  await control("code-moves").waitFor();
  await click("code-fold");
  await stable();
  await page.locator(".df-link-move").waitFor({ state: "attached" });
  await capture("code-example");
  // Verify a background tab retains its folded rows, selection and connectors.
  const view = page.locator(".tab-page:not([hidden])");
  await click("tab-new");
  await view.getByTestId("mode-json").click();
  await view
    .locator(".file-tools button")
    .filter({ hasText: "打开示例" })
    .click();
  await view.getByTestId("json-next").waitFor();
  await click("tab-new");
  await view.getByTestId("mode-three").click();
  await view.getByTestId("three-example").click();
  await view.getByTestId("three-count").waitFor();
  await click("tab-new");
  await click("close-tab-4");
  await click("tab-1");
  await view.locator(".df-link-move").waitFor({ state: "attached" });
  await stable();
  await page.mouse.move(2, 2);
  await capture("workspace-example");
  console.log(
    "PASS folded context, move links & navigation, hidden matches, saved typography, manual alignment, selection merge/undo & unchanged files",
  );
}
