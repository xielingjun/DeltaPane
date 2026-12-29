// Runs through the same private filesystem fixture and Rust adapter as desktop.mjs.
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export async function pagedTools({
  root,
  load,
  current,
  commands,
  pickers,
  capture,
}) {
  const left = join(root, "paged-base.log"),
    right = join(root, "paged-updated.log");
  const output = join(root, "new-range.bin");
  const rows = Array.from(
    { length: 280 },
    (_, i) => String(i).padStart(4, "0") + "  任务调度 · retry policy = safe\n",
  );
  const boundary = 2 * 1024 * 1024 - 2;
  const split =
    rows.join("") + "A".repeat(boundary - Buffer.byteLength(rows.join("")));
  const a = split + "🌕中文 marker\nEND\n";
  const b =
    rows.slice(0, 95).join("") +
    "插入 · 1\n插入 · 2\n" +
    a.slice(rows.slice(0, 95).join("").length);
  writeFileSync(left, a);
  writeFileSync(right, b);
  await load([left, right]);
  const page = current();
  const control = (name) => page.getByTestId("session-" + name);
  const click = (name) => control(name).click();
  const selected = (n) =>
    page.locator('[data-testid="session-row-' + n + '"].is-selected').waitFor();
  const geometry = async () => {
    const controls = page.locator(
      ".app-header,.session-view .toolbar, .session-view .paths > div, .session-view .summary, .session-searchbar",
    );
    const dimensions = await controls.evaluateAll((xs) =>
      xs.map((e) => [e.className, e.clientWidth, e.scrollWidth]),
    );
    for (const [name, client, scroll] of dimensions)
      assert(
        scroll <= client + 1,
        name + " overflow " + client + " < " + scroll,
      );
  };
  await control("row-0").waitFor();
  await click("next");
  await selected(95);
  assert.equal((await control("row-95").textContent()).trim(), "");
  await page.keyboard.press("F7");
  await selected(96);
  assert.ok((await control("row-97").innerText()).includes("0095"));
  assert(
    !(await control("row-97").getAttribute("class")).includes("is-different"),
  );
  await capture("paged-align");
  await page.keyboard.press("ControlOrMeta+f");
  await control("query").fill("🌕中文 marker");
  await page.keyboard.press("Enter");
  await page.locator(".session-scroll .session-match").first().waitFor();
  const searchCalls = () =>
    commands.filter((c) => c.args?.request?.op === "search");
  assert.equal(searchCalls().at(-1).reply.value.hit, boundary);
  await capture("paged-match");
  await control("query").fill("任务调度");
  await page.keyboard.press("Shift+Enter");
  await selected(281);
  await page.keyboard.press("Shift+Enter");
  await selected(280);
  await click("hex");
  await control("query").fill("F0 9F 8C 95 E4 B8 AD");
  await page.keyboard.press("Enter");
  await selected(Math.floor(boundary / 16));
  assert.equal(searchCalls().at(-1).reply.value.hit, boundary);
  await page.locator(".session-pin").first().waitFor();
  await page.getByTestId("language").click();
  await page.getByTestId("theme").click();
  for (const width of [1260, 1140, 1030, 976, 911, 840]) {
    await page.setViewportSize({ width, height: 540 });
    await geometry();
  }
  await page.waitForFunction(() => {
    const pin = document.querySelector(".session-pin");
    const viewport = pin.closest(".session-scroll").getBoundingClientRect();
    const row = pin.getBoundingClientRect();
    return row.top >= viewport.top && row.bottom <= viewport.bottom;
  });

  await capture("paged-search-hex");
  await click("export");
  await control("export-range").selectOption("part");
  await control("export-start").fill(String(boundary));
  await control("export-end").fill(String(boundary + 10));
  pickers.push({ path: output });
  await click("export-preview");
  await control("export-review").waitFor();
  assert.equal(existsSync(output), false);
  assert.ok((await page.locator("dialog[open]").innerText()).includes(output));
  await capture("paged-export-preview");
  await click("export-review");
  await control("export-confirm").waitFor();
  assert.equal(existsSync(output), false);
  await click("export-cancel");
  assert.equal(existsSync(output), false);
  await click("export");
  await control("export-side").selectOption("1");
  await control("export-range").selectOption("part");
  await control("export-start").fill("0x0A");
  await control("export-end").fill("0x80");
  pickers.push({ path: output });
  await click("export-preview");
  await click("export-review");
  assert.equal(existsSync(output), false);
  await click("export-confirm");
  await page.locator("dialog[open]").waitFor({ state: "hidden" });
  assert.deepEqual(readFileSync(output), Buffer.from(b).subarray(10, 128));
  assert.equal(readFileSync(left, "utf8"), a);
  assert.equal(readFileSync(right, "utf8"), b);
  assert(
    !commands.some(
      (c) => c.cmd === "read_document" && [left, right].includes(c.args.path),
    ),
  );
  const binary = join(root, "long.bin");
  writeFileSync(binary, Buffer.alloc(24 * 1024 * 1024));
  pickers.push({ path: [binary, binary] });
  await click("open");
  await page
    .locator(".session-view .paths b")
    .filter({ hasText: "long.bin" })
    .first()
    .waitFor();
  await control("row-0").waitFor();
  await control("query").fill("AB CD EF AA 67");
  await page.keyboard.press("Enter");
  await page.locator('.session-view button[title="Stop search"]').waitFor();
  await page.keyboard.press("Escape");
  await page
    .locator(".session-view footer")
    .filter({ hasText: "Search stopped" })
    .waitFor();
  await page
    .locator('.session-view button[title="Stop search"]')
    .waitFor({ state: "hidden" });
  await control("query").fill("00 00 00 00");
  await page.keyboard.press("Enter");
  await selected(0);
  assert.equal(searchCalls().at(-1).reply.value.hit, 0);
  console.log(
    "PASS cancellable scan, paged alignment, text and Hex search across chunks, reverse keyboard lookup, range preview, cancel, verified create-only export",
  );
}
