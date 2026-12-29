import { join } from "node:path";
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
export async function phaseFive({
  root,
  load,
  current,
  capture,
  pickers,
  narrow,
  wide,
  until,
  dirty,
  commands,
}) {
  const left = join(root, "基线 计算.cs"),
    right = join(root, "发布 计算.cs"),
    report = join(root, "代码.html");
  const one =
    'class Main { // 前一版\n\nDEBUG X\n  string tag = "</td><script>alert(5)</script>";\n}\n';
  const two = 'class MAIN { // 新版\n  string tag = "测试";\n}\n';
  writeFileSync(left, one);
  writeFileSync(right, two);
  await load([left, right], narrow);
  const page = current(),
    ui = (id) => page.getByTestId(id),
    active = () => page.locator(".tab-page:not([hidden])"),
    editor = () => active().locator(".cm-content").first();
  await editor().locator(".tok-keyword").first().waitFor();
  await ui("options").click();
  for (const id of ["ignore-blank", "ignore-comments", "ignore-case"])
    await ui(id).check();
  await ui("ignore-pattern").fill("^DEBUG ");
  await until(
    async () => /1\s*\/\s*1/.test(await ui("count").textContent()),
    "ignore case, comments, blank and regex",
  );
  await active().locator(".df-align").first().waitFor();
  await capture("rules-narrow");
  await page.locator(".prefs-actions button").last().click();
  await page.setViewportSize(wide);
  await active().locator('.summary [data-testid="report-open"]').click();
  await ui("report-redact").waitFor();
  assert.ok(await ui("report-redact").isChecked());
  await capture("report-code");
  pickers.push({ path: report });
  await ui("report-path").click();
  await ui("report-confirm").click();
  await ui("report-done").waitFor();
  const html = readFileSync(report, "utf8");
  assert.ok(
    html.includes('class="dual"') &&
      html.includes("&lt;script&gt;") &&
      !html.includes("<script>") &&
      !html.includes(root) &&
      !html.includes("DEBUG") &&
      html.includes("测试"),
  );
  await ui("report-cancel").click();
  await editor().click();
  await page.keyboard.press("End");
  await page.keyboard.insertText(" // 重要草稿");
  await until(dirty, "dirty");
  writeFileSync(left, "class Changed {}\n");
  await ui("disk-reload-left").waitFor();
  await capture("watch");
  await ui("disk-reload-left").click();
  await ui("cancel").click();
  assert.match(await editor().innerText(), /重要草稿/);
  await ui("disk-ignore-left").click();
  writeFileSync(left, "class SavedAgain {}\n");
  await ui("disk-reload-left").click();
  await ui("confirm").click();
  await editor().filter({ hasText: "SavedAgain" }).waitFor();
  await until(() => !dirty(), "clean after manual reload");
  await ui("tab-new").click();
  await ui("recent").click();
  await ui("release").click();
  await ui("memory-usage").filter({ hasText: "休眠 1" }).waitFor();
  await capture("memory");
  await page.keyboard.press("Escape");
  await ui("sleep-1").waitFor();
  writeFileSync(left, "class Restored {}\n");
  await ui("tab-1").click();
  await editor().filter({ hasText: "Restored" }).waitFor();
  await active().getByTestId("options").click();
  assert.equal(
    await active().getByTestId("ignore-pattern").inputValue(),
    "^DEBUG ",
  );
  await page.keyboard.press("Escape");
  assert.equal(readFileSync(right, "utf8"), two);
  const languages = {
    py: "def parse(x):\n    return x",
    rs: "fn main() { let x = 1; }",
    java: "public class App {}",
    xml: "<demo key='value'/>",
    sql: "SELECT id FROM events",
    vue: "<template><p>Hello</p></template>",
  };
  for (const [ext, s] of Object.entries(languages)) {
    const file = join(root, "语言." + ext);
    writeFileSync(file, s);
    await load([file]);
    await current()
      .locator('.cm-content [class*="tok-"]')
      .first()
      .waitFor({ timeout: 5000 });
  }
  const paged = join(root, "分页释放.log");
  writeFileSync(paged, "x".repeat(1024).concat("\n").repeat(34000));
  const closed = () =>
    commands.filter(
      (x) => x.cmd === "session_action" && x.args.request.op === "close",
    ).length;
  await load([paged]);
  const view = current();
  await until(
    () =>
      commands.some(
        (x) =>
          x.cmd === "session_action" &&
          x.args.request.op === "open" &&
          JSON.stringify(x.args.request).includes(paged),
      ),
    "paged open",
  );
  const prior = closed();
  await view.getByTestId("tab-new").click();
  await view.getByTestId("recent").click();
  await view.getByTestId("release").click();
  await until(() => closed() > prior, "Rust session closed on suspend");
  console.log(
    "PASS 7 syntax modes, ignore rules, escaped offline code report, external reload guard, tab suspension, paged session release",
  );
}
