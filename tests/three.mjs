// Called from tests/desktop.mjs with the same private Rust-backed fixture.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";

export async function testThreeReview({
  root,
  read,
  load,
  control,
  click,
  capture,
  pageRef,
  narrow,
  wide,
  modal,
  dismiss,
}) {
  const paths = ["base", "local", "incoming"].map((name) => {
    const path = join(root, name + "-line.ts");
    writeFileSync(path, read("examples/three/" + name + "/service.ts"));
    return path;
  });
  const inputs = paths.map(read);
  await load(paths);
  const page = pageRef();
  const field = page.locator(".tri-editor");
  await control("three-count").filter({ hasText: "2 处冲突" }).waitFor();
  await click("three-lines");
  await capture("three-lines");
  await click("three-line-left");
  await click("three-line-next");
  await click("three-line-delete");
  assert.equal(await control("three-line-edit").inputValue(), "");
  await control("three-line-edit").fill("    timeoutMs: 4500,");
  await click("three-lines-done");
  assert.equal(
    await field.inputValue(),
    "    port: 8081,\n    timeoutMs: 4500,\n",
  );
  await click("three-lines");
  assert.equal(
    await control("three-line-left").getAttribute("aria-pressed"),
    "true",
  );
  await click("three-line-next");
  await click("three-line-right");
  await page.setViewportSize(narrow);
  await capture("three-lines-narrow");
  await click("three-lines-done");
  assert.equal(
    await field.inputValue(),
    "    port: 8081,\n    timeoutMs: 12000,\n",
  );
  await click("three-syntax");
  assert.match(await control("three-syntax-status").innerText(), /未发现/);
  await control("three-syntax-language").selectOption("JSON");
  assert.match(
    await control("three-syntax-status").innerText(),
    /发现语法问题/,
  );
  await click("three-syntax-close");
  await click("three-accept");
  await field.fill("    maxRetries: ,\n    batchSize: 72,\n");
  await click("three-syntax");
  await capture("three-syntax-error");
  assert.match(await control("three-syntax-issue-0").innerText(), /11:17/);
  await click("three-syntax-issue-0");
  await page.waitForFunction(() =>
    document.activeElement?.matches(".tri-editor"),
  );
  assert.equal(await field.evaluate((el) => el.selectionStart), 16);
  await click("three-accept");
  await click("three-preview");
  await click("three-syntax-continue");
  await modal().waitFor();
  await dismiss("cancel");
  assert.deepEqual(paths.map(read), inputs);
  await click("language");
  await click("theme");
  await capture("three-narrow-done");
  await page.setViewportSize(wide);
  console.log(
    "PASS three-way line choices, draft edits, syntax navigation, preview warning and unchanged files",
  );

  const many = ["base", "left", "right"].map((side) => {
    const path = join(root, side + "-queue.txt");
    const blocks = Array.from(
      { length: 96 },
      (_, i) => side + i + "\ncommon" + i + "\n",
    );
    writeFileSync(path, "shared\n".repeat(9999) + blocks.join(""));
    return path;
  });
  await load(many, narrow);
  const queue = pageRef().locator(".tri-queue");
  const first = control("three-row-0");
  await first.waitFor();
  assert.equal(await first.getAttribute("aria-setsize"), "96");
  // The same pane shows both four- and five-digit line numbers.
  const gutters = await pageRef()
    .locator(".tri-code .tri-line span")
    .evaluateAll((cells) =>
      cells.map((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const digits = range.getBoundingClientRect();
        const box = el.getBoundingClientRect();
        return {
          width: box.width,
          fits: digits.left >= box.left && digits.right < box.right,
        };
      }),
    );
  assert.ok(
    gutters.length > 3 &&
      gutters.every((g) => g.fits && g.width === gutters[0].width),
  );
  await queue.evaluate((el) => (el.scrollTop = el.scrollHeight));
  await first.waitFor({ state: "detached" });
  assert.equal(await queue.getAttribute("aria-activedescendant"), null);
  await queue.press("End");
  const last = queue.locator('[aria-selected="true"][aria-posinset="96"]');
  await last.waitFor();
  assert.equal(
    await queue.getAttribute("aria-activedescendant"),
    await last.getAttribute("id"),
  );
  console.log(
    "PASS three-way aligned five-digit gutters and virtual queue navigation",
  );
}
