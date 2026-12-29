import assert from "node:assert/strict";
import { createRequire } from "node:module";
const axePath = createRequire(import.meta.url).resolve("axe-core/axe.min.js");

// Inspect the final theme and layout even on slower runners. Avoid waiting
// for unrelated, potentially infinite animations such as the progress spinner.
async function waitForTransitions(page) {
  await page.evaluate(async () => {
    await new Promise(requestAnimationFrame);
    await document.fonts.ready;
    await Promise.allSettled(
      document
        .getAnimations()
        .filter((a) => a instanceof CSSTransition)
        .map((a) => a.finished),
    );
  });
}

export async function auditViews({
  load,
  current,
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
}) {
  let page,
    scans = 0,
    needsReview = 0;
  const violations = [];
  async function audit(mode) {
    const nav = control("mode-" + (mode === "hex" ? "session" : mode));
    for (const size of [wide, narrow]) {
      await page.setViewportSize(size);
      for (const dark of [false, true]) {
        if (dark) await click("theme");
        for (const english of [false, true]) {
          if (english) await click("language");
          const key = [
            mode,
            size.width,
            dark ? "dark" : "light",
            english ? "en" : "zh",
          ].join("-");
          await waitForTransitions(page);
          assert.ok(
            await page
              .locator(".app-header nav button")
              .evaluateAll((el) => el.every((b) => b.offsetHeight <= 33)),
            key + " nav label wrap",
          );
          const info = await page.evaluate(async () => {
            const r = await window.axe.run(document, {
              runOnly: {
                type: "tag",
                values: [
                  "wcag2a",
                  "wcag2aa",
                  "wcag21a",
                  "wcag21aa",
                  "wcag22aa",
                ],
              },
              resultTypes: ["violations", "incomplete"],
            });
            const clips = [
              ...document.querySelectorAll(
                ".app-header, .toolbar, .summary, .df-filters, footer, .paths>div, .tri-caption, .json-controls, .df-rules, .session-range, .dialog-buttons",
              ),
            ]
              .filter((e) => e.clientWidth && e.scrollWidth > e.clientWidth + 1)
              .map((e) => [e.className, e.clientWidth, e.scrollWidth]);
            return {
              clips,
              outer: document.body.scrollWidth > innerWidth,
              incomplete: r.incomplete.map((x) => x.id),
              fail: r.violations.map((x) => ({
                id: x.id,
                nodes: x.nodes
                  .slice(0, 4)
                  .map((n) => [n.target, n.failureSummary]),
              })),
            };
          });
          scans++;
          needsReview += info.incomplete.length;
          const unnamed = await page
            .getByRole("button", { name: "", exact: true })
            .count();
          if (info.clips.length || info.outer || info.fail.length || unnamed) {
            console.error("A11Y", key, JSON.stringify(info), unnamed);
            violations.push(key);
            await capture(key);
          }
          assert.equal(
            await page.locator("html").getAttribute("lang"),
            english ? "en" : "zh-CN",
          );
          await nav.focus();
          let cycle = 0;
          for (let i = 1; i <= 10; i++) {
            await page.keyboard.press("F6");
            if (await nav.evaluate((el) => el === document.activeElement)) {
              cycle = i;
              break;
            }
          }
          assert.ok(cycle >= 3, key + " F6 focus cycle");
          if (english) await click("language");
        }
        if (dark) await click("theme");
      }
      const stress = await page.evaluate(() => {
        const header = document.querySelector(".app-header");
        const buttons = [...header.querySelectorAll("nav button")];
        const original = buttons.map((x) => x.innerText);
        const errors = [];
        const examples = [
          [
            "ltr",
            [
              "Textvergleich",
              "Ordnervergleich",
              "JSON",
              "Drei-Wege-Abgleich",
              "Große Dateien / Hex",
            ],
          ],
          [
            "rtl",
            [
              "مقارنة النصوص",
              "مقارنة المجلدات",
              "JSON",
              "دمج ثلاثي الاتجاهات",
              "الملفات الكبيرة",
            ],
          ],
        ];
        const root = document.documentElement,
          old = root.dir;
        const sameSides = () =>
          [...document.querySelectorAll(".workspace:not([hidden])")].every(
            (x) => getComputedStyle(x).direction === "ltr",
          );
        for (const [dir, labels] of examples) {
          root.dir = dir;
          buttons.forEach((x, i) => (x.firstChild.nodeValue = labels[i]));
          const fits = [header, ...buttons].every(
            (x) => x.scrollWidth <= x.clientWidth + 1,
          );
          const navDirection =
            buttons[0].getBoundingClientRect().x <
            buttons[4].getBoundingClientRect().x;
          if (!sameSides() || !fits || navDirection !== (dir === "ltr"))
            errors.push(dir);
        }
        root.dir = old;
        buttons.forEach((x, i) => (x.firstChild.nodeValue = original[i]));
        return errors;
      });
      assert.deepEqual(
        stress,
        [],
        mode + " width " + size.width + " long labels and RTL",
      );
    }
    await page.setViewportSize(wide);
    console.log("AUDIT", mode, scans, "views, issues", violations.length);
  }
  async function start() {
    await load([left, right]);
    page = current();
    await count(3, 1);
    await page.addScriptTag({ path: axePath });
  }
  await start();
  await audit("text");
  await control("merge-right").focus();
  await page.keyboard.press("Enter");
  await modal().waitFor();
  // A modal under a hidden/inert tab ancestor can lose its AX children in WKWebView.
  assert.ok(
    await modal().evaluate(
      (el) =>
        el.parentElement === document.body &&
        document.getElementById("root").inert &&
        el.getAttribute("aria-modal") === "true" &&
        document
          .getElementById(el.getAttribute("aria-labelledby"))
          ?.textContent?.trim().length > 0,
    ),
  );
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press("Tab");
    assert.ok(
      await modal().evaluate((el) => el.contains(document.activeElement)),
    );
  }
  await page.keyboard.press("Escape");
  await modal().waitFor({ state: "hidden" });
  assert.ok(
    await control("merge-right").evaluate(
      (el) => el === document.activeElement,
    ),
  );
  await click("mode-directory");
  for (const [i, path] of folders.entries())
    await page.locator(".df-paths input").nth(i).fill(path);
  await page.locator(".df-rules button.primary").click();
  await page.locator(".df-dir-row").first().waitFor();
  await audit("directory");
  await click("mode-json");
  await page.locator(".json-row").first().waitFor();
  await audit("json");
  await click("mode-three");
  await click("three-example");
  await control("three-count").waitFor();
  await audit("three");
  await start();
  await click("mode-session");
  await control("session-row-0").waitFor();
  await audit("session");
  await click("session-hex");
  await control("session-row-0").waitFor();
  await audit("hex");
  assert.deepEqual(violations, []);
  console.log(
    "PASS axe",
    scans,
    "views,",
    needsReview,
    "manual review entries, keyboard focus, long labels and RTL",
  );
}

const extendedViews = new Set([
  "shortcuts",
  "shortcuts-narrow",
  "workspace-closed",
  "workspace-drag",
  "finder-pending",
  "code-fold",
  "code-compact",
  "code-settings",
  "code-narrow",
  "code-align",
  "code-selection",
  "code-selection-preview",
  "waiting-right",
  "waiting-left-narrow",
  "waiting-folder",
  "memory",
  "watch",
  "rules-narrow",
  "report-code",
  "git-branches",
  "git-branches-narrow",
  "git-branches-merge",
  "folder-tree",
  "folder-tree-narrow",
  "folder-favorites",
  "folder-tree-report",
  "format-keyed-xlsx",
  "format-keyed",
  "format-narrow-Table-keyed",
  "format-report-png",
  "format-report-tsv",
  "format-report-xlsx",
  "format-report-zip",
  "tabs",
  "recent",
  "workspace-narrow",
  "git-history",
  "git-history-narrow",
  "find-text-map",
  "find-review",
  "find-narrow",
  "format-csv",
  "format-xlsx",
  "format-zip",
  "format-text",
  "format-delta",
  "format-narrow-Image",
  "format-narrow-Table",
  "format-narrow-ZIP",
  "folder-audit-report",
  "three-disk",
  "three-disk-narrow",
]);
export async function auditExtra(page, name) {
  if (!extendedViews.has(name)) return;
  if (!(await page.evaluate(() => !!window.axe)))
    await page.addScriptTag({ path: axePath });
  await waitForTransitions(page);
  const result = await page.evaluate(async () => {
    const r = await window.axe.run(document, {
      runOnly: {
        type: "tag",
        values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
      },
      resultTypes: ["violations", "incomplete"],
    });
    return {
      violations: r.violations.map((x) => [
        x.id,
        x.nodes.slice(0, 3).map((n) => [n.target, n.failureSummary]),
      ]),
      incomplete: r.incomplete.map((x) => [
        x.id,
        x.nodes.slice(0, 4).map((n) => n.target),
      ]),
    };
  });
  console.log("AUDIT extended", name, JSON.stringify(result));
  assert.deepEqual(result.violations, [], name + " WCAG");
}
