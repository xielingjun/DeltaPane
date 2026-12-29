// Browser integration only. Playwright drives the normal React application,
// while the test-only stdin adapter calls the real Rust core on private files.
// Native Tauri windows, cancellation signals and OS dialogs need separate tests.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomInt } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { build as viteBuild, preview as vitePreview } from "vite";

process.chdir(fileURLToPath(new URL("../", import.meta.url)));
const shots = process.env.SHOTS && resolve(process.env.SHOTS);
if (shots) mkdirSync(shots, { recursive: true });
const read = (path) => readFileSync(path, "utf8");
const build = execFileSync(
  "cargo",
  [
    "build",
    "--locked",
    "-p",
    "deltapane-core",
    "--example",
    "test_bridge",
    "--message-format=json",
  ],
  { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 },
);
const binary = build
  .trim()
  .split("\n")
  .map((line) => JSON.parse(line))
  .find(
    (item) => item.executable && item.target.name === "test_bridge",
  )?.executable;
assert.ok(binary, "Missing Rust test_bridge executable");

function bridge(root) {
  const child = spawn(binary, [root], { stdio: ["pipe", "pipe", "inherit"] });
  const pending = new Map();
  let id = 0;
  const fail = (error) => {
    for (const { reject } of pending.values()) reject(error);
    pending.clear();
  };
  child.on("error", fail);
  child.stdin.on("error", fail);
  child.on("exit", (code) =>
    fail(new Error("test_bridge exited with " + code)),
  );
  createInterface({ input: child.stdout, crlfDelay: Infinity }).on(
    "line",
    (line) => {
      const reply = JSON.parse(line);
      pending.get(reply.id)?.resolve(reply);
      pending.delete(reply.id);
    },
  );
  return {
    invoke(cmd, args) {
      return new Promise((resolve, reject) => {
        if (child.exitCode !== null)
          return reject(new Error("test_bridge unavailable"));
        pending.set(++id, { resolve, reject });
        child.stdin.write(JSON.stringify({ id, cmd, args }) + "\n");
      });
    },
    close() {
      child.stdin.end();
      if (child.exitCode !== null) return;
      return new Promise((done) => child.once("close", done));
    },
  };
}

async function until(check, description, timeout = 30000) {
  const end = Date.now() + timeout;
  do {
    if (await check()) return;
    await pause(30);
  } while (Date.now() < end);
  assert.fail("Timed out waiting for " + description);
}

const root = realpathSync(mkdtempSync(join(tmpdir(), "deltapane-test-")));
const rust = bridge(root);
const errors = [];
const commands = [];
const pickers = [];
const wide = { width: 1260, height: 800 };
const narrow = { width: 840, height: 540 };
const last = (cmd) => commands.findLast((item) => item.cmd === cmd);
let dirty = false;
let browser, server, page;

async function load(startupPaths, viewport = wide, simulateMac = false) {
  if (page) await page.close();
  const nextPage = await browser.newPage({
    viewport,
    ...(simulateMac && {
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/" +
        browser.version() +
        " Safari/537.36",
    }),
    locale: "zh-CN",
    colorScheme: "light",
  });
  nextPage.setDefaultTimeout(30000);
  const url = server.resolvedUrls.local[0];
  await nextPage.route("**/*", (route) => {
    if (route.request().url().startsWith(url)) return route.continue();
    errors.push("Unexpected external request " + route.request().url());
    return route.abort();
  });
  nextPage.on("pageerror", (error) => errors.push(String(error)));
  nextPage.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  await nextPage.exposeFunction("__fixture", async (cmd, args) => {
    if (cmd === "finder_requests") return { value: [], ok: true };
    if (cmd === "startup_paths") return { value: startupPaths, ok: true };
    if (cmd === "set_dirty") {
      dirty = args.dirty;
      return { ok: true };
    }
    if (cmd === "plugin:dialog|open" || cmd === "plugin:dialog|save") {
      const choice = pickers.shift();
      assert.ok(choice, "Unexpected file picker");
      assert.equal(!!args.options?.directory, !!choice.directory);
      return { ok: true, value: choice.path };
    }
    const reply = await rust.invoke(cmd, args);
    commands.push({ cmd, args, reply });
    if (!reply.ok && reply.error !== "FILE_CHANGED")
      errors.push(cmd + " failed with " + reply.error);
    return reply;
  });
  await nextPage.addInitScript(() => {
    const handlers = new Map();
    let next = 0;
    window.isTauri = true;
    window.__TAURI_INTERNALS__ = {
      metadata: {
        currentWindow: { label: "main" },
        currentWebview: { windowLabel: "main", label: "main" },
      },
      transformCallback(fn) {
        handlers.set(++next, fn);
        return next;
      },
      unregisterCallback(id) {
        handlers.delete(id);
      },
      async invoke(cmd, args = {}) {
        if (cmd === "configure_menu") {
          window.__menuConfig = args;
          return;
        }
        if (cmd === "compare_finder_right") {
          if (args.path !== window.__finderLeft || args.right === args.path)
            throw Error("INVALID_PAIR");
          window.__leftFixture(null);
          window.__finderFixture([[args.path, args.right]]);
          return;
        }
        if (cmd === "finder_left") return window.__finderLeft ?? null;
        if (cmd === "clear_finder_left") {
          if (args.path === window.__finderLeft) window.__finderLeft = null;
          return window.__finderLeft;
        }
        if (cmd === "finder_requests" && window.__finderGroups)
          return window.__finderGroups.splice(0);
        if (cmd === "plugin:event|listen") {
          const emit = (payload) =>
            handlers.get(args.handler)?.({
              event: args.event,
              payload,
              id: args.handler,
            });
          if (args.event === "menu-command") window.__menuFixture = emit;
          if (args.event === "finder-left")
            window.__leftFixture = (path) => {
              window.__finderLeft = path;
              emit(path);
            };
          if (args.event === "finder-open")
            window.__finderFixture = (groups) => {
              window.__finderGroups = groups;
              emit();
            };
          if (args.event === "tauri://drag-drop")
            window.__dropFixture = (paths, x) =>
              handlers.get(args.handler)?.({
                event: args.event,
                payload: { paths, position: { x, y: 40 } },
                id: args.handler,
              });
          return args.handler;
        }
        if (cmd === "plugin:event|unlisten") return;
        const reply = await window.__fixture(cmd, args);
        if (!reply.ok) throw reply.error;
        return reply.value;
      },
    };
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
      unregisterListener: (_, id) => handlers.delete(id),
    };
  });
  await nextPage.goto(url);
  page = nextPage;
}

const control = (id) => page.getByTestId(id);
const click = (id) => control(id).click();
const editors = () => page.locator(".cm-content");
const area = (side) => editors().nth(side);
const count = async (n, index) =>
  until(
    async () => {
      const label = await control("count").textContent();
      const m = label?.match(/(\d+)\s*\/\s*(\d+)/);
      return (
        m &&
        Number(m[2]) === n &&
        (index === undefined || Number(m[1]) === index)
      );
    },
    "difference " + (index ?? "*") + " / " + n,
  );
async function capture(name) {
  if (process.env.DELTAPANE_AUDIT !== "0")
    await (await import("./accessibility.mjs")).auditExtra(page, name);
  if (shots)
    await page.screenshot({
      path: join(shots, name + ".png"),
      animations: "disabled",
    });
}
async function fit(viewport) {
  await page.setViewportSize(viewport);
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
  const size = await page.evaluate(() => [
    document.documentElement.scrollWidth,
    document.documentElement.scrollHeight,
  ]);
  assert.ok(
    size[0] <= viewport.width && size[1] <= viewport.height,
    "Unexpected outer overflow " + size,
  );
  for (const controlName of [
    "mode-text",
    "mode-json",
    "mode-directory",
    "prev",
    "next",
    "merge-right",
    "save",
  ]) {
    const box = await control(controlName).boundingBox();
    assert.ok(
      box && box.x >= -1 && box.x + box.width <= viewport.width + 1,
      controlName + " must remain accessible",
    );
  }
  for (const i of [0, 1]) {
    const view = await area(i).boundingBox();
    assert.ok(
      view && view.width > 150 && view.height > 150,
      "Editor unavailable at " + viewport.width,
    );
  }
}
const modal = () => page.locator("dialog[open]");
async function preview(direction) {
  await click("merge-" + direction);
  await modal().waitFor();
  assert.equal(last("preview_merge").args.toRight, direction === "right");
  const body = await modal().innerText();
  assert.ok(
    body.includes("8080") && body.includes("8443"),
    "Missing old or new text in preview",
  );
}
async function dismiss(id) {
  await click(id);
  await modal().waitFor({ state: "hidden" });
}

const folders = ["baseline", "release"].map((name) => join(root, name));
const [left, right] = folders.map((dir) => join(dir, "service.json"));
const source = read("examples/baseline/service.json");
const original = read("examples/release/service.json");
const merged = original.replace("8443", "8080").replace("12000", "5000");
async function singleInput() {
  const prior = last("compare_text");
  await load([left]);
  const prompt = page.locator(".open-pane");
  const summary = page.locator(".summary b").first();
  const assertWaiting = async (side, label) => {
    await summary.filter({ hasText: label }).waitFor();
    await prompt.waitFor();
    const pane = await area(side).boundingBox();
    const button = await prompt.boundingBox();
    assert.ok(
      button.x >= pane.x && button.x + button.width <= pane.x + pane.width,
    );
    assert.equal(await control("count").textContent(), "—");
    for (const id of ["prev", "next", "merge-left", "merge-right"])
      assert.ok(await control(id).isDisabled());
    assert.equal(
      await page
        .locator(
          ".df-editors [data-hunk], .df-pin, .df-map, .summary [data-testid=report-open]",
        )
        .count(),
      0,
    );
  };
  await area(0).filter({ hasText: "8080" }).waitFor();
  await area(0).focus();
  await assertWaiting(1, "等待右侧内容");
  await capture("waiting-right");
  await page.waitForTimeout(220);
  assert.equal(last("compare_text"), prior);
  await click("mode-json");
  await page
    .locator(".json-view .notice")
    .filter({ hasText: "请打开右侧 JSON 文件" })
    .waitFor();
  await click("mode-text");
  pickers.push({ path: right });
  await prompt.click();
  await count(3, 1);
  await click("clear-0");
  await fit(narrow);
  await click("theme");
  await click("language");
  await assertWaiting(0, "Waiting for left input");
  await capture("waiting-left-narrow");
  pickers.push({ path: [left] });
  await page.keyboard.press("Control+o");
  await count(3, 1);
  assert.equal(last("compare_text").args.right, original);

  await click("language");
  await click("new");
  await prompt.nth(1).waitFor();
  await area(0).focus();
  await area(0).evaluate((el) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", "one\r\n");
    el.dispatchEvent(
      new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData,
      }),
    );
  });
  await assertWaiting(1, "等待右侧内容");
  await area(1).focus();
  await page.keyboard.insertText("two");
  await count(1, 1);
  assert.equal(last("compare_text").args.left, "one\r\n");
  await click("undo");
  await assertWaiting(1, "等待右侧内容");
  await click("redo");
  await count(1, 1);
  console.log(
    "PASS waiting for either file, JSON, keyboard open and undo/redo of pasted text",
  );
}

async function textAndMerge() {
  await load([left, right]);
  await count(3, 1);
  assert.equal(last("compare_text").reply.value.hunks.length, 3);
  assert.equal(last("compare_text").args.left, source);
  assert.equal(last("compare_text").args.right, original);
  await area(0).getByText("8080", { exact: false }).first().waitFor();
  await fit(wide);
  const firstTokens = page.locator(
    '.df-line.df-chosen[data-hunk="0"] .df-token',
  );
  await firstTokens.first().waitFor();
  assert.ok(
    (await firstTokens.count()) >= 4,
    "Inline highlights on both sides",
  );
  await page.locator(".df-pin.df-current").waitFor();
  const aligned = await page.locator(".df-pin").evaluateAll((pins) =>
    pins.every((pin) => {
      const i =
        Number(
          pin
            .querySelector("button")
            .getAttribute("aria-label")
            .match(/\((\d+)\)/)[1],
        ) - 1;
      const where = pin.getBoundingClientRect();
      return Array.from(
        document.querySelectorAll('.df-left [data-hunk="' + i + '"]'),
      ).some((row) => {
        const line = row.getBoundingClientRect();
        return line.top <= where.top + 1 && line.bottom >= where.bottom - 1;
      });
    }),
  );
  assert.ok(aligned, "Gutter buttons must remain on changed rows");
  await capture("text");
  await click("theme");
  await click("language");
  await page.locator('html[data-theme="dark"][lang="en"]').waitFor();
  assert.equal(await control("mode-directory").textContent(), "Folders");
  assert.equal(await area(1).getAttribute("aria-label"), "Right text");
  await capture("dark-en");
  await click("theme");
  await click("language");
  await page.locator('html[data-theme="light"][lang="zh-CN"]').waitFor();
  console.log("PASS inline highlights, Chinese and English, dark/light themes");
  await fit(narrow);
  await capture("narrow");
  await fit(wide);
  await click("next");
  await count(3, 2);
  await click("prev");
  await count(3, 1);
  await page.keyboard.press("Shift+F7");
  await count(3, 3);
  await page.keyboard.press("F7");
  await count(3, 1);
  await preview("left");
  await dismiss("cancel");
  await count(3, 1);
  assert.equal(read(left), source);
  assert.equal(read(right), original);
  assert.equal(dirty, false);
  // Apply in the opposite direction from the gutter, then undo in memory.
  await page.locator(".df-pin.df-current button").first().click();
  await modal().waitFor();
  assert.equal(last("preview_merge").args.toRight, false);
  await dismiss("confirm");
  await count(2);
  assert.equal(
    last("compare_text").args.left,
    source.replace("8080", "8443").replace("5000", "12000"),
  );
  assert.equal(read(left), source);
  await page.keyboard.press("ControlOrMeta+z");
  await count(3, 1);
  assert.equal(last("compare_text").args.left, source);
  await preview("right");
  await capture("preview");
  await dismiss("confirm");
  await count(2);
  assert.equal(last("compare_text").args.right, merged);
  assert.equal(last("compare_text").args.left, source);
  assert.equal(read(right), original);
  await until(() => dirty, "dirty after merge");
  await click("undo");
  await count(3);
  assert.equal(last("compare_text").args.right, original);
  await click("redo");
  await count(2);
  assert.equal(last("compare_text").args.right, merged);
  await click("save");
  await modal().waitFor();
  assert.ok((await modal().innerText()).includes("service.json"));
  await dismiss("cancel");
  assert.equal(read(right), original);
  assert.equal(last("save_document"), undefined);
  await click("save");
  await modal().waitFor();
  assert.equal(read(right), original);
  await dismiss("confirm");
  await until(
    () => read(right) === merged && !dirty,
    "saved contents and cleared dirty state",
  );
  assert.equal(last("save_document").args.confirmed, true);
  assert.equal(realpathSync(last("save_document").args.path), right);
  assert.equal(read(left), source);
  console.log(
    "PASS text, navigation, two-way preview, cancel, merge, undo/redo and confirmed save",
  );
}

async function externalChange() {
  await click("merge-right");
  await modal().waitFor();
  await dismiss("confirm");
  await count(1);
  await click("save");
  await modal().waitFor();
  // The file changes while the confirmation is visible.
  const external = '{"changedByAnotherEditor":true}\n';
  writeFileSync(right, external);
  await dismiss("confirm");
  await control("error").waitFor();
  assert.equal(last("save_document").reply.error, "FILE_CHANGED");
  assert.equal(read(right), external);
  assert.equal(read(left), source);
  assert.ok(dirty, "Conflict must retain unsaved buffer");
  await capture("conflict");
  const recovery = join(root, "recovered.json");
  pickers.push({ path: recovery });
  await click("save-as");
  await modal().waitFor();
  assert.ok((await modal().textContent()).includes(recovery));
  assert.ok(!existsSync(recovery));
  await dismiss("confirm");
  await until(
    () => existsSync(recovery) && !dirty,
    "confirmed save-as after conflict",
  );
  assert.equal(
    read(recovery),
    merged.replace('"batchSize": 64', '"batchSize": 32'),
  );
  assert.equal(read(right), external);
  console.log(
    "PASS external modification blocked and local edits recovered via Save As",
  );
}

async function structuredAndDirectories() {
  writeFileSync(right, original);
  await load([left, right]);
  await count(3, 1);
  await click("mode-json");
  const rows = page.locator(".json-row");
  await until(async () => (await rows.count()) === 4, "four JSON changes");
  const actual = last("compare_json").reply.value;
  assert.deepEqual(actual.map((item) => item.path).sort(), [
    "/features/metrics",
    "/queue/batchSize",
    "/server/port",
    "/server/timeoutMs",
  ]);
  const port = actual.find((c) => c.path === "/server/port");
  assert.equal(port.left, "8080");
  assert.equal(port.right, "8443");
  assert.ok(
    (await rows.allTextContents()).some(
      (s) => s.includes("8080") && s.includes("8443"),
    ),
  );
  await capture("json");
  // Ensure object order alone cannot create a row. Open another physical
  // pair while still in JSON mode, then inspect the actual computed values.
  const reordered = [join(root, "before.json"), join(root, "after.json")];
  writeFileSync(reordered[0], '{"nested":{"甲":1,"乙":2},"enabled":true}');
  writeFileSync(reordered[1], '{"enabled":true,"nested":{"乙":2,"甲":1}}');
  pickers.push({ path: reordered });
  await click("open");
  await page
    .locator(".json-view .notice")
    .filter({ hasText: "JSON 内容一致" })
    .waitFor();
  assert.deepEqual(last("compare_json").reply.value, []);
  await click("mode-directory");
  for (const [i, dir] of folders.entries()) {
    pickers.push({ directory: true, path: dir });
    if (!i) {
      await page.locator(".df-paths > div").first().getByRole("button").click();
    } else {
      assert.ok(await page.locator(".df-rules button.primary").isDisabled());
      await capture("waiting-folder");
      await page.getByRole("button", { name: "选择右侧目录" }).click();
    }
    await until(
      async () =>
        (await page.locator(".df-paths input").nth(i).inputValue()) === dir,
      "chosen directory",
    );
  }
  await page
    .locator(".df-dir-empty")
    .filter({ hasText: "点击“比较目录”开始扫描" })
    .waitFor();
  await page.getByTestId("df-exclude").fill("*.tmp; cache/");
  await page.locator(".df-rules button.primary").click();
  const result = page.locator(".df-dir-row");
  await result.filter({ hasText: "service.json" }).waitFor();
  const compared = last("compare_directories").reply.value;
  assert.deepEqual(
    compared.map((r) => [r.path, r.status]).sort(),
    [
      ["README.txt", "same"],
      ["service.json", "modified"],
      ["legacy.txt", "leftOnly"],
      ["changes.txt", "rightOnly"],
      ["nested", "same"],
      ["nested/配置.txt", "modified"],
    ].sort(),
  );
  for (const item of compared)
    await page
      .locator(".df-dir-row.df-" + item.status)
      .filter({ hasText: item.path })
      .first()
      .waitFor();
  await capture("directory");
  await result.filter({ hasText: "legacy.txt" }).dblclick();
  await count(1, 1);
  assert.equal(last("compare_text").args.right, "");
  assert.equal(last("compare_text").args.left, "legacy");
  await click("mode-directory");
  await page.locator(".df-filters select").selectOption("modified");
  assert.equal(await result.count(), 2);
  await page.locator(".df-filters input[type=search]").fill("配置");
  assert.equal(await result.count(), 1);
  await result.dblclick();
  await count(1, 1);
  assert.equal(last("compare_text").args.left, "甲");
  assert.equal(last("compare_text").args.right, "乙");
  console.log(
    "PASS JSON pointers, physical directory scan, exclusions, filtering and opening a changed file",
  );
}

async function optionsAndEdit() {
  const pair = ["a.txt", "b.txt"].map((f) => join(root, f));
  writeFileSync(pair[0], "A\r\n\r\n中文 A\r\n");
  writeFileSync(pair[1], "A\n\n中 文A\n");
  await load(pair);
  await count(1);
  const rail = page.locator(".df-rail");
  const before = await rail.boundingBox();
  const rules = page.locator(".summary .rules");
  await rules.press("Enter");
  assert.ok(
    await control("ignore-whitespace").evaluate(
      (el) => el === document.activeElement,
    ),
  );
  await page.keyboard.press("Escape");
  assert.ok(await rules.evaluate((el) => el === document.activeElement));
  await click("options");
  await click("ignore-eol");
  await until(
    () => last("compare_text").args.options.ignoreEol,
    "ignore EOL request",
  );
  assert.equal(last("compare_text").reply.value.hunks[0].leftStart, 2);
  if (!(await control("ignore-whitespace").isVisible())) await click("options");
  await click("ignore-whitespace");
  await until(
    () => last("compare_text").args.options.ignoreWhitespace,
    "ignore whitespace request",
  );
  assert.deepEqual(last("compare_text").reply.value.hunks, []);
  await page.keyboard.press("Escape");
  await count(0);
  assert.equal((await rail.boundingBox()).x, before.x);
  assert.ok(
    await control("options").evaluate((el) => el === document.activeElement),
  );
  await area(0).locator(".cm-line").first().click();
  await page.keyboard.press("End");
  await page.keyboard.insertText("甲");
  await until(
    () => last("compare_text").args.left.startsWith("A甲\r\n"),
    "mixed platform edit",
  );
  await count(1);
  assert.equal(read(pair[0]), "A\r\n\r\n中文 A\r\n");
  await click("undo");
  await until(
    () => last("compare_text").args.left === read(pair[0]),
    "undo typed character",
  );
  console.log(
    "PASS whitespace and EOL toggles, manual edit and CRLF preservation",
  );
}

async function binaries() {
  const pair = ["left.bin", "right.bin"].map((name) => join(root, name));
  for (const [i, path] of pair.entries())
    writeFileSync(path, Buffer.from([0, 255, i]));
  pickers.push({ path: pair });
  await click("open");
  await page.locator(".binary").waitFor();
  assert.ok(
    (await page.locator(".binary .summary").innerText()).includes("内容不同"),
  );
  assert.equal(await editors().count(), 0);
  assert.ok(await control("save").isDisabled());
  assert.ok(await control("save-as").isDisabled());
  const hashes = await page.locator(".byte-cols code").allTextContents();
  assert.equal(hashes.length, 2);
  assert.notEqual(hashes[0], hashes[1]);
  assert.ok(hashes.every((hash) => /^[a-f0-9]{64}$/.test(hash)));
  await capture("binary");
  console.log(
    "PASS binary files opened read-only with distinct BLAKE3 digests",
  );
}
async function largeDocuments() {
  const pair = ["left.log", "right.log"].map((f) => join(root, f));
  const total = Number(process.env.DELTAPANE_BENCH_LINES || "50000");
  assert.ok(Number.isSafeInteger(total) && total >= 50000 && total <= 1000000);
  const rows = Array.from(
    { length: total },
    (_, n) => "任务 " + String(n + 1).padStart(6, "0") + " 已完成",
  );
  writeFileSync(pair[0], rows.join("\n"));
  rows[3] += "，等待确认";
  rows[total - 5] += "，需要重试";
  writeFileSync(pair[1], rows.join("\n"));
  const start = performance.now();
  await load(pair);
  await count(2, 1);
  await page.locator(".df-right .df-line.df-chosen").first().waitFor();
  const elapsed = Math.round(performance.now() - start);
  const rendered = await page.locator(".cm-content .cm-line").count();
  assert.ok(
    rendered > 0 && rendered < 500,
    "Expected CodeMirror virtualized line DOM",
  );
  const offsets = () =>
    page
      .locator(".cm-scroller")
      .evaluateAll((panes) => panes.map((pane) => pane.scrollTop));
  await page.locator(".df-left .cm-scroller").hover();
  await page.mouse.wheel(0, 1024);
  await until(async () => {
    const [a, b] = await offsets();
    return a > 500 && Math.abs(a - b) < 2;
  }, "synchronized scroll");
  await click("next");
  await count(2, 2);
  await area(1).locator(".df-chosen").filter({ hasText: "需要重试" }).waitFor();
  // CodeMirror mounts the destination before its scroll measurement settles.
  await until(async () => {
    const [a, b] = await offsets();
    return a > 500000 && Math.abs(a - b) < 2;
  }, "final synchronized jump");
  await page.locator(".df-pin.df-current").waitFor();
  await capture("large");
  console.log(
    "PASS synchronized scroll and virtual navigation, " +
      total +
      " lines per side, " +
      rendered +
      " rendered DOM lines on both sides, " +
      elapsed +
      " ms including a new browser page, Vite and the debug bridge",
  );
}

async function pagedPerformance() {
  await load([left, right]);
  await count(3);
  const visible = async (n) => control("session-row-" + n).waitFor();
  const selected = async (n) =>
    page.locator('[data-testid="session-row-' + n + '"].is-selected').waitFor();
  const hugeA = join(root, "left.events.log"),
    hugeB = join(root, "right.events.log");
  const rec =
    "来自现场的采样点 station=081 role=reader group=abc payload=1234567890\r\n";
  const physical = rec.repeat(2000000);
  const targetIndex = 2000000;
  writeFileSync(hugeA, physical + "steady\n");
  writeFileSync(hugeB, physical + "changed\n");
  pickers.push({ path: [hugeA, hugeB] });
  const t0 = Date.now();
  await click("open");
  await visible(0);
  const elapsed0 = Date.now() - t0;
  const pauseButton = page.locator('.session-view [title="暂停建立索引"]');
  await pauseButton.click();
  await page.locator('.session-view [title="继续建立索引"]').waitFor();
  await page.waitForTimeout(120);
  const n = commands.filter((c) => c.args?.request?.op === "index").length;
  await page.waitForTimeout(120);
  assert.equal(
    commands.filter((c) => c.args?.request?.op === "index").length,
    n,
  );
  await page.locator('.session-view [title="继续建立索引"]').click();
  await until(() => control("session-next").isEnabled(), "index complete");
  await page.keyboard.press("F7");
  await page
    .locator('.session-view button[title="停止查找"]')
    .waitFor({ timeout: 4000 });
  await page.keyboard.press("Escape");
  await until(() => control("session-next").isEnabled(), "search stopped");
  const firstSearchCalls = commands.filter(
    (c) => c.args?.request?.op === "find",
  ).length;
  await page.keyboard.press("Home");
  await selected(0);
  const t1 = Date.now();
  await page.keyboard.press("F7");
  await selected(targetIndex);
  const elapsed1 = Date.now() - t1;
  assert.ok(
    commands.filter((c) => c.args?.request?.op === "find").length -
      firstSearchCalls >=
      10,
  );
  assert.ok(
    (
      await page.locator(".session-row.is-selected").last().innerText()
    ).includes("changed"),
  );
  await capture("paged-large");
  const t2 = Date.now();
  await control("session-input").fill("276383");
  await page.keyboard.press("Enter");
  await selected(276382);
  const elapsed2 = Date.now() - t2;
  assert.equal(await page.locator(".session-scroll .session-row").count(), 192);
  assert.ok(
    commands.filter(
      (x) => x.cmd === "read_document" && [hugeA, hugeB].includes(x.args.path),
    ).length === 0,
  );
  await click("session-hex");
  await visible(0);
  await control("session-input").fill("0x1F7");
  await page.keyboard.press("Enter");
  await selected(31);
  await page
    .locator('.session-view .session-row .session-pin[data-byte="7"]')
    .first()
    .waitFor();
  assert.ok(
    (await page.locator(".session-view footer").innerText()).includes("0x1F7"),
  );
  console.log(
    "PASS",
    Buffer.byteLength(physical) + 7,
    "bytes/file. Open to DOM ready",
    elapsed0,
    "ms, F7 to last change",
    elapsed1,
    "ms, enter line to DOM ready",
    elapsed2,
    "ms; pause, resume, stop, pinpoint, bounded 192 DOM.",
  );
}
async function keyedList() {
  let data = Array.from({ length: 8000 }, (_, id) => ({
    id,
    message: "消息 " + id,
  }));
  const arr = (data) =>
    "[" + data.map((x) => JSON.stringify(x)).join(",\n") + "]";
  writeFileSync(left, arr(data));
  writeFileSync(
    right,
    arr(data.map(({ id }) => ({ id, message: "当前 " + id }))),
  );
  await load([left, right], narrow);
  const virtualRows = page.locator(".json-row");
  await count(1);
  await click("mode-json");
  await virtualRows.first().waitFor();
  await control("json-key").fill("id");
  await page.keyboard.press("Enter");
  await until(
    async () =>
      last("compare_json").args.arrayKey === "id" &&
      (await virtualRows.count()) > 1,
    "key via enter",
  );
  assert((await virtualRows.count()) < 30);
  assert.equal(last("compare_json").reply.value.length, 8000);
  const panel = page.locator(".json-list");
  await until(
    () => panel.evaluate((el) => el === document.activeElement),
    "Enter focuses current array",
  );
  await page.keyboard.press("Shift+F6");
  assert(
    await control("json-key").evaluate((el) => el === document.activeElement),
  );
  await control("json-key").fill("draft");
  await page.keyboard.press("Escape");
  assert.equal(await control("json-key").inputValue(), "id");
  await page.keyboard.press("F6");
  assert(await panel.evaluate((el) => el === document.activeElement));
  await page.keyboard.press("End");
  await page.locator("[id$='-json-row-7999'][aria-selected=true]").waitFor();
  assert.equal(
    await panel.getAttribute("aria-activedescendant"),
    await panel.locator("[aria-selected=true]").getAttribute("id"),
  );
  await capture("json-last");
  await page.keyboard.press("PageUp");
  await until(
    async () =>
      Number(
        (await panel.getAttribute("aria-activedescendant")).split("-").at(-1),
      ) < 7999,
    "page up",
  );
  await page.keyboard.press("Home");
  await page.locator("[id$='-json-row-0'][aria-selected=true]").waitFor();
  await page.keyboard.press("Shift+F7");
  await page.locator("[id$='-json-row-7999'][aria-selected=true]").waitFor();
  await page.keyboard.press("ArrowUp");
  await page.locator("[id$='-json-row-7998'][aria-selected=true]").waitFor();
  await page.keyboard.press("Alt+ArrowLeft");
  await modal().waitFor();
  assert((await modal().innerText()).includes("消息 7998"));
  await page.keyboard.press("Escape");
  await modal().waitFor({ state: "hidden" });
  assert.equal(read(left), arr(data));
  console.log(
    "PASS 8000 keyed records with virtualization, keyboard navigation, Alt+Left and Esc",
  );
  const miniL = JSON.stringify(data),
    miniR = miniL.replace('"消息 7997"', '"更改 7997"');
  assert(Buffer.byteLength(miniL) > 262144);
  writeFileSync(left, miniL);
  writeFileSync(right, miniR);
  pickers.push({ path: [left, right] });
  await click("open");
  await until(
    async () =>
      last("compare_json").args.left === miniL &&
      (await virtualRows.count()) === 1,
    "minified JSON explicitly loaded",
  );
  assert.equal(last("compare_json").reply.value[0].path, "/7997/message");
  assert.equal(await control("mode-json").getAttribute("aria-pressed"), "true");
  console.log(
    "PASS explicitly opened minified JSON in JSON view with " +
      Buffer.byteLength(miniL) +
      " bytes on one line",
  );
  await control("json-key").fill("unknown");
  await page.keyboard.press("Enter");
  await page
    .locator(".json-view .notice")
    .filter({ hasText: "未找到此主键" })
    .waitFor();
  assert.equal(await control("json-merge-right").isDisabled(), true);
  assert.equal(errors.pop(), "compare_json failed with KEY_UNKNOWN");
  await page.getByRole("button", { name: "恢复按下标比较" }).click();
  await virtualRows.first().waitFor();
  assert.equal(last("compare_json").args.arrayKey, null);
  console.log("PASS invalid key refusal and recovery");

  writeFileSync(left, source);
  writeFileSync(right, original);
}

async function reviewRecovery() {
  const paths = ["base", "local", "incoming"].map((v) => {
    const path = join(root, v + "-副本.ts");
    writeFileSync(path, read("examples/three/" + v + "/service.ts"));
    return path;
  });
  const before = paths.map(read),
    file = join(root, "冲突.dpane");
  await load(paths);
  await control("three-count").filter({ hasText: "2 处冲突" }).waitFor();
  await click("three-use-left");
  await click("three-accept");
  await page
    .locator(".tri-editor")
    .fill("    maxRetries: 6,\n    batchSize: 72,\n");
  pickers.push({ path: file }, { path: file });
  await page.keyboard.press("ControlOrMeta+s");
  await modal().waitFor();
  assert.match(await modal().innerText(), /明文/);
  await dismiss("cancel");
  assert.ok(!existsSync(file));
  await click("three-save-session");
  await modal().waitFor();
  await dismiss("confirm");
  await until(
    () => existsSync(file) && last("save_review")?.reply.ok,
    "create review",
  );
  const raw = read(file);
  assert.ok(!raw.includes(root));
  assert.deepEqual(
    JSON.parse(last("save_review").args.raw).decisions.map((d) => d.confirmed),
    [true, false],
  );
  // A new page instance, with an original changed after the snapshot.
  writeFileSync(paths[2], "// newer on disk\n");
  await load([file]);
  await modal().waitFor();
  assert.match(await modal().innerText(), /2 项草稿/);
  await capture("review-restore");
  await dismiss("cancel");
  assert.equal(await control("mode-text").getAttribute("aria-pressed"), "true");
  await click("mode-three");
  pickers.push({ path: file });
  await page.keyboard.press("ControlOrMeta+o");
  await modal().waitFor();
  await dismiss("confirm");
  await control("three-count").filter({ hasText: "2 处冲突" }).waitFor();
  assert.ok(await control("three-preview").isDisabled());
  assert.match(await page.locator(".tri-editor").inputValue(), /maxRetries: 6/);
  await capture("review-resumed");
  await click("three-accept");
  await click("three-accept");
  await click("three-preview");
  await modal().waitFor();
  await dismiss("confirm");
  await count(2);
  assert.match(last("compare_text").args.right, /maxRetries: 6/);
  const saved = join(root, "merged.ts");
  pickers.push({ path: saved });
  await click("save");
  await modal().waitFor();
  assert.ok((await modal().innerText()).includes(saved));
  await dismiss("confirm");
  await until(() => existsSync(saved) && !dirty, "save detached merge");
  assert.match(read(saved), /maxRetries: 6/);
  assert.deepEqual(paths.map(read), [
    before[0],
    before[1],
    "// newer on disk\n",
  ]);
  assert.equal(read(file), raw);
  // An empty, detached input must remain a real input, not become missing.
  writeFileSync(paths[1], "");
  await load(paths);
  await control("three-count").waitFor();
  const blank = join(root, "empty-input.dpane");
  pickers.push({ path: blank });
  await click("three-save-session");
  await modal().waitFor();
  await dismiss("confirm");
  await until(() => existsSync(blank), "snapshot with empty text");
  await load([blank]);
  await modal().waitFor();
  await dismiss("confirm");
  await control("three-count").waitFor();
  assert.equal(last("compare_three").args.left, "");
  console.log(
    "PASS create-only portable session, cancel, restart, re-confirmation, detached save, untouched originals, empty source",
  );
}

async function threeWay() {
  const paths = ["base", "local", "incoming"].map((v) => join(root, v + ".ts"));
  for (const [index, name] of ["base", "local", "incoming"].entries())
    writeFileSync(paths[index], read("examples/three/" + name + "/service.ts"));
  const start = paths.map(read);
  await load(paths);
  await control("three-count").filter({ hasText: "2 处冲突待解决" }).waitFor();
  assert.deepEqual(
    last("compare_three").reply.value.blocks.map((b) => b.kind),
    ["conflict", "conflict", "left", "right"],
  );
  await capture("three");
  await page.setViewportSize(narrow);
  await click("language");
  await click("theme");
  await capture("three-narrow");
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    840,
  );
  await click("language");
  await click("theme");
  await page.setViewportSize(wide);
  await page.keyboard.press("F6");
  await page.keyboard.press("F6");
  await page.keyboard.press("F6");
  assert(
    await page
      .locator(".tri-queue")
      .evaluate((el) => document.activeElement === el),
  );
  await page.keyboard.press("F7");
  assert.equal(
    await control("three-row-1").getAttribute("aria-selected"),
    "true",
  );
  await page.keyboard.press("Shift+F7");
  await page.keyboard.press("Alt+ArrowLeft");
  assert(await control("three-preview").isDisabled());
  await page.keyboard.press("ControlOrMeta+Enter");
  await until(() => dirty, "keep unsaved conflict decisions");
  await click("mode-text");
  await modal().waitFor();
  await dismiss("cancel");
  assert.equal(
    await control("three-row-1").getAttribute("aria-selected"),
    "true",
  );
  await page
    .locator(".tri-editor")
    .fill("    maxRetries: 5,\n    batchSize: 72,\n");
  await capture("three-edit");
  await click("three-accept");
  await click("three-preview");
  await modal().waitFor();
  await capture("three-preview");
  await dismiss("cancel");
  assert.deepEqual(paths.map(read), start);
  await click("three-preview");
  await modal().waitFor();
  await dismiss("confirm");
  await count(2);
  const expected = start[2]
    .replace("8443", "8081")
    .replace("12000", "8000")
    .replace("maxRetries: 3", "maxRetries: 5")
    .replace("batchSize: 64", "batchSize: 72")
    .replace('"info"', '"debug"');
  assert.equal(last("compare_text").args.right, expected);
  assert.deepEqual(paths.map(read), start);
  await click("undo");
  await until(() => !dirty, "undo three-way");
  await click("redo");
  await until(() => dirty, "redo three-way");
  await click("save");
  await modal().waitFor();
  await dismiss("cancel");
  assert.deepEqual(paths.map(read), start);
  await click("save");
  await modal().waitFor();
  await dismiss("confirm");
  await until(
    () => !dirty && read(paths[2]) === expected,
    "three-way confirmed save",
  );
  assert.deepEqual(paths.map(read), [start[0], start[1], expected]);
  console.log(
    "PASS three-way queue, F6/F7, draft protection, manual resolution, full preview, cancel, undo, redo and separate confirmed save",
  );
}
async function sessionAndEncoding() {
  const disk = ["01", "02"].map((i) => join(root, i + ".log"));
  const long = "ab中".repeat(80000);
  writeFileSync(disk[0], long + "abc");
  writeFileSync(disk[1], long + "xyz");
  await load(disk);
  await control("session-row-0").waitFor();
  assert.equal(
    await control("mode-session").getAttribute("aria-pressed"),
    "true",
  );
  assert(
    !commands.some(
      (c) => c.cmd === "read_document" && disk.includes(c.args.path),
    ),
  );
  await click("session-next");
  await until(
    () =>
      commands.some(
        (c) =>
          c.cmd === "session_action" &&
          c.args.request.op === "find" &&
          c.reply.value?.row > 100,
      ),
    "locate giant-line difference",
  );
  await page
    .locator(".session-row")
    .filter({ hasText: "abc" })
    .first()
    .waitFor();
  await capture("session-text");
  await click("session-hex");
  await until(
    async () =>
      (await control("session-hex").getAttribute("aria-pressed")) === "true",
    "hex",
  );
  await capture("hex");
  const path = join(root, "le.txt");
  writeFileSync(path, Buffer.from("中文配置\n", "utf16le"));
  await load([path]);
  await control("encoding").waitFor();
  await control("encoding").selectOption("UTF-16LE");
  await until(
    () => last("read_with_encoding")?.reply.value?.text === "中文配置\n",
    "lossless UTF16 reload",
  );
  await page
    .locator(".summary b")
    .filter({ hasText: "等待右侧内容" })
    .waitFor();
  const emptyFile = join(root, "empty.txt");
  writeFileSync(emptyFile, "");
  pickers.push({ path: [emptyFile] });
  await click("open");
  await count(1);
  assert.equal(last("compare_text").args.left, "中文配置\n");
  assert.equal(last("compare_text").args.right, "");
  await click("clear-1");
  await page
    .locator(".summary b")
    .filter({ hasText: "等待右侧内容" })
    .waitFor();
  assert.equal(await page.locator(".df-editors [data-hunk]").count(), 0);
  console.log(
    "PASS giant line auto paging and search without full-file IPC, hex display, explicit UTF-16LE",
  );
}

async function keyedJson() {
  const l =
    '{"clients":[{"id":"eu","port":9007199254740993123},{"id":"cn","title":"中文"},{"id":"jp","port":9443}],"servers":[42,5,19]}';
  const r =
    '{"clients":[{"id":"cn","title":"中文"},{"id":"jp","port":9443},{"id":"eu","port":4040}],"servers":[42,5,19]}';
  writeFileSync(left, l);
  writeFileSync(right, r);
  await load([left, right]);
  await count(1);
  await click("mode-json");
  const rows = page.locator(".json-row");
  await rows.first().waitFor();
  await control("json-key").fill("id");
  assert.equal(await control("json-merge-right").isDisabled(), true);
  await click("json-apply-key");
  await until(
    async () =>
      (await rows.count()) === 2 && last("compare_json").args.arrayKey === "id",
    "keyed comparison",
  );
  await capture("json-keyed");
  assert.equal(last("compare_json").reply.value[0].kind, "moved");
  await click("json-merge-right");
  await modal().waitFor();
  await capture("json-move-preview");
  assert((await modal().innerText()).includes("4040"));
  assert(!dirty);
  await dismiss("cancel");
  assert.equal(await rows.count(), 2);
  await page.keyboard.press("F7");
  await page
    .locator('.json-row[aria-selected="true"]')
    .filter({ hasText: "4040" })
    .waitFor();
  await page.keyboard.press("Alt+ArrowRight");
  await modal().waitFor();
  await page.locator("dialog summary").click();
  assert((await modal().innerText()).includes("9007199254740993123"));
  await capture("json-field-preview");
  await dismiss("confirm");
  await until(
    async () =>
      (await rows.count()) === 1 &&
      dirty &&
      last("compare_json").args.right ===
        r.replace("4040", "9007199254740993123"),
    "field merge",
  );
  assert.equal(read(right), r);
  await page.setViewportSize(narrow);
  await click("theme");
  await click("language");
  await capture("json-narrow-dark");
  await click("json-merge-left");
  await modal().waitFor();
  await capture("json-narrow-preview");
  await dismiss("confirm");
  await page
    .locator(".json-view .notice")
    .filter({ hasText: "JSON values match" })
    .waitFor();
  assert.equal(read(left), l);
  assert.equal(read(right), r);
  assert(
    last("compare_json").args.left === r.replace("4040", "9007199254740993123"),
  );
  console.log(
    "PASS two keyed changes, blocked uncommitted key, cancel and F7 / Alt+Right, field precision and bidirectional move, no writes",
  );

  await click("undo");
  await until(async () => (await rows.count()) === 1, "undo keyed move");
  await click("redo");
  await page
    .locator(".json-view .notice")
    .filter({ hasText: "JSON values match" })
    .waitFor();
  await click("language");
  await click("theme");
  writeFileSync(left, source);
  writeFileSync(right, original);
}

async function advancedFolders() {
  writeFileSync(join(folders[0], "old.txt"), "shared");
  writeFileSync(join(folders[1], "new.txt"), "shared");
  await load([left, right]);
  await count(3, 1);
  await click("mode-directory");
  for (const [i, dir] of folders.entries())
    await page.locator(".df-paths input").nth(i).fill(dir);
  await page.getByTestId("df-exclude").fill("*.tmp; cache/");
  const scan = () => page.locator(".df-rules button.primary").click();
  await scan();
  const result = page.locator(".df-dir-row");
  await result.filter({ hasText: "service.json" }).waitFor();
  await capture("dir");
  await scan();
  await page.locator(".df-dir-footer").filter({ hasText: "复用" }).waitFor();
  await page.setViewportSize(narrow);
  await capture("dir-narrow");
  await click("folder-patch");
  await page.locator(".df-patch").waitFor();
  await capture("patch");
  const path = join(root, "result.patch");
  pickers.push({ path });
  await click("folder-confirm");
  await page
    .locator(".df-review")
    .filter({ hasText: "新建补丁文件" })
    .waitFor();
  assert.equal(existsSync(path), false);
  await click("folder-confirm");
  await modal().waitFor({ state: "hidden" });
  assert.ok(read(path).includes("rename from old.txt"));
  execFileSync("git", ["apply", "--check", path], { cwd: folders[0] });
  await page.locator(".df-filters input[type=search]").fill("配置");
  await click("folder-to-right");
  await page.locator(".df-plan").waitFor();
  await capture("dir-review");
  await click("folder-confirm");
  await page.locator("dialog .warn").waitFor();
  assert.equal(read(join(folders[1], "nested/配置.txt")), "乙");
  await capture("dir-confirm");
  await click("folder-confirm");
  await modal().waitFor({ state: "hidden" });
  await result.filter({ hasText: "配置" }).waitFor();
  assert.equal(read(join(folders[1], "nested/配置.txt")), "甲");
  await capture("dir-done");
  await click("folder-restore");
  await click("folder-pick-backup");
  await page.locator(".df-plan").waitFor();
  await capture("dir-restore");
  await click("folder-confirm");
  await page.locator("dialog .warn").waitFor();
  await click("folder-confirm");
  await modal().waitFor({ state: "hidden" });
  await result.filter({ hasText: "配置" }).waitFor();
  assert.equal(read(join(folders[1], "nested/配置.txt")), "乙");
  console.log(
    "PASS cached rescan, rename, git apply --check, reviewed sync, recovery with content verification",
  );
}

try {
  for (const [i, dir] of folders.entries()) {
    mkdirSync(join(dir, "nested"), { recursive: true });
    mkdirSync(join(dir, "cache"));
    writeFileSync(join(dir, "README.txt"), "相同文件\n");
    writeFileSync(join(dir, "nested", "配置.txt"), i ? "乙" : "甲");
    writeFileSync(join(dir, "nested", "noise.tmp"), String(i));
    writeFileSync(join(dir, "cache", "secret.txt"), String(i));
    writeFileSync(
      join(dir, i ? "changes.txt" : "legacy.txt"),
      i ? "" : "legacy",
    );
  }
  writeFileSync(left, source);
  writeFileSync(right, original);
  // Build in a private temporary directory to avoid both stale dev-server
  // dependency caches and interference with concurrent desktop packaging.
  const config = { logLevel: "error", build: { outDir: join(root, "dist") } };
  await viteBuild(config);
  server = await vitePreview({
    ...config,
    preview: {
      host: "127.0.0.1",
      port: randomInt(20000, 45000),
      strictPort: false,
    },
  });

  browser = await chromium.launch(
    existsSync(chromium.executablePath()) ? {} : { channel: "chrome" },
  );
  console.log("Chromium " + browser.version() + ", local Rust test_bridge");
  await (
    await import("./codeReview.mjs")
  ).codeReview({
    root,
    load,
    current: () => page,
    control,
    click,
    capture,
    last,
    until,
    narrow,
    wide,
  });
  await (
    await import("./customKeys.mjs")
  ).customKeys({ load, current: () => page, capture, until, narrow, wide });
  await (
    await import("./workspaceRestore.mjs")
  ).workspaceRestore({
    root,
    load,
    current: () => page,
    capture,
    until,
    pickers,
    narrow,
    wide,
  });
  await singleInput();
  if (!["0", "extra"].includes(process.env.DELTAPANE_AUDIT))
    await (
      await import("./accessibility.mjs")
    ).auditViews({
      load,
      current: () => page,
      click,
      control,
      modal,
      folders,
      left,
      right,
      narrow,
      wide,
      count,
      capture,
    });
  await textAndMerge();
  await externalChange();
  await (
    await import("./phase5.mjs")
  ).phaseFive({
    root,
    load,
    current: () => page,
    capture,
    pickers,
    narrow,
    wide,
    until,
    dirty: () => dirty,
    commands,
  });
  await (
    await import("./workspace.mjs")
  ).workspaceChecks({
    root,
    load,
    current: () => page,
    capture,
    pickers,
    narrow,
    wide,
    until,
    dirty: () => dirty,
  });
  await (
    await import("./find.mjs")
  ).testFind({
    root,
    load,
    current: () => page,
    control,
    click,
    capture,
    narrow,
    wide,
  });
  await (
    await import("./formats.mjs")
  ).formatsChecks({
    pickers,
    root,
    load,
    current: () => page,
    click,
    control,
    capture,
    narrow,
    wide,
  });
  await structuredAndDirectories();
  await optionsAndEdit();
  await binaries();
  await threeWay();
  await reviewRecovery();
  await (
    await import("./history.mjs")
  ).historyChecks({
    root,
    read,
    load,
    pageRef: () => page,
    click,
    pickers,
    modal,
    capture,
  });
  await (
    await import("./three.mjs")
  ).testThreeReview({
    root,
    read,
    load,
    control,
    click,
    capture,
    pageRef: () => page,
    narrow,
    wide,
    modal,
    dismiss,
  });
  await sessionAndEncoding();
  await (
    await import("./paged.mjs")
  ).pagedTools({ root, load, current: () => page, commands, pickers, capture });
  await advancedFolders();
  await (
    await import("./folder.mjs")
  ).folderChecks({ page, folders, capture, click, modal, root, pickers });
  await keyedJson();
  await keyedList();
  if (process.env.DELTAPANE_BENCH_PAGED === "1") await pagedPerformance();
  await largeDocuments();
  assert.deepEqual(pickers, []);
  assert.deepEqual(errors, []);
  console.log("PASS no browser errors or external HTTP requests");
} catch (error) {
  if (page && !page.isClosed()) {
    await capture("failure").catch(() => {});
    console.error((await page.locator("body").innerText()).slice(0, 900));
  }
  console.error(
    "Recent commands",
    commands
      .slice(-10)
      .map(({ cmd, reply }) => cmd + (reply.error ? " " + reply.error : "")),
    errors,
  );
  throw error;
} finally {
  await browser?.close();
  await server?.close();
  await rust.close();
  rmSync(root, { recursive: true, force: true });
}
