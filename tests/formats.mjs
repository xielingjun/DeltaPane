// Produces real deflated/stored archives, OOXML workbooks and RGBA PNG files.
import assert from "node:assert/strict";
import { join } from "node:path";
import { writeFileSync, readFileSync } from "node:fs";
import { deflateRawSync, deflateSync, crc32 } from "node:zlib";

function zip(entries) {
  const chunks = [],
    directory = [];
  let offset = 0;
  for (const [name, body, method = 8] of entries) {
    const path = Buffer.from(name),
      bytes = Buffer.from(body),
      compressed = method === 8 ? deflateRawSync(bytes) : bytes;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x800, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc32(bytes), 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(bytes.length, 22);
    local.writeUInt16LE(path.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50);
    entry.writeUInt16LE(20, 4);
    local.copy(entry, 6, 4, 30);
    entry.writeUInt32LE(offset, 42);
    chunks.push(local, path, compressed);
    directory.push(entry, path);
    offset += 30 + path.length + compressed.length;
  }
  const end = Buffer.alloc(22),
    central = Buffer.concat(directory);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, central, end]);
}
function workbook(diff, withKeys = false) {
  const base = "http://schemas.openxmlformats.org";
  const main = base + "/spreadsheetml/2006/main";
  const rel = base + "/officeDocument/2006/relationships";
  const prefix = "application/vnd.openxmlformats-officedocument.spreadsheetml.";
  const types = base + "/package/2006/content-types";
  const relationships = (items) =>
    '<Relationships xmlns="' +
    base +
    '/package/2006/relationships">' +
    items
      .map(
        ([type, target], i) =>
          '<Relationship Id="rId' +
          (i + 1) +
          '" Type="' +
          rel +
          "/" +
          type +
          '" Target="' +
          target +
          '"/>',
      )
      .join("") +
    "</Relationships>";
  const sheet = (body) =>
    '<worksheet xmlns="' +
    main +
    '"><sheetData>' +
    body +
    "</sheetData></worksheet>";
  const keyedSheet = () => {
    const rows = diff
      ? [
          ["端口", "id"],
          ["443", "b"],
          ["8081", "a"],
        ]
      : [
          ["id", "端口"],
          ["a", "8080"],
          ["b", "443"],
        ];
    return rows
      .map(
        (line, i) =>
          '<row r="' +
          (i + 1) +
          '">' +
          line
            .map(
              (v, j) =>
                '<c r="' +
                ("AB"[j] + (i + 1)) +
                '" t="inlineStr"><is><t>' +
                v +
                "</t></is></c>",
            )
            .join("") +
          "</row>",
      )
      .join("");
  };
  return zip([
    [
      "[Content_Types].xml",
      '<Types xmlns="' +
        types +
        '"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
        [
          ["workbook", "sheet.main"],
          ["sharedStrings", "sharedStrings"],
          ["worksheets/sheet1", "worksheet"],
          ["worksheets/sheet2", "worksheet"],
        ]
          .map(
            ([path, type]) =>
              '<Override PartName="/xl/' +
              path +
              '.xml" ContentType="' +
              prefix +
              type +
              '+xml"/>',
          )
          .join("") +
        "</Types>",
    ],
    ["_rels/.rels", relationships([["officeDocument", "xl/workbook.xml"]])],
    [
      "xl/workbook.xml",
      '<workbook xmlns="' +
        main +
        '" xmlns:r="' +
        rel +
        '"><sheets><sheet name="配置" sheetId="1" r:id="rId1"/><sheet name="校验" sheetId="2" r:id="rId2"/></sheets></workbook>',
    ],
    [
      "xl/_rels/workbook.xml.rels",
      relationships([
        ["worksheet", "/xl/worksheets/sheet1.xml"],
        ["worksheet", "worksheets/sheet2.xml"],
        ["sharedStrings", "sharedStrings.xml"],
      ]),
    ],
    [
      "xl/sharedStrings.xml",
      '<sst xmlns="' +
        main +
        '" count="1" uniqueCount="1"><si><r><t>生产</t></r><r><t>配置</t></r></si></sst>',
    ],
    [
      "xl/worksheets/sheet1.xml",
      sheet(
        withKeys
          ? keyedSheet()
          : '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>' +
              (diff ? 8443 : 8080) +
              '</v></c></row><row r="4"><c r="C4" t="inlineStr"><is><t>华东</t></is></c></row>',
      ),
    ],
    [
      "xl/worksheets/sheet2.xml",
      sheet(
        '<row r="8"><c r="AB8"><f>' +
          (diff ? "1+1" : "2*1") +
          "</f><v>2</v></c></row>",
      ),
    ],
  ]);
}
function png(diff) {
  const chunk = (name, data) => {
    const b = Buffer.alloc(data.length + 12);
    b.writeUInt32BE(data.length);
    b.write(name, 4);
    data.copy(b, 8);
    b.writeUInt32BE(crc32(b.subarray(4, -4)), data.length + 8);
    return b;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(4, 0);
  header.writeUInt32BE(2, 4);
  header[8] = 8;
  header[9] = 6;
  const raw = Buffer.from([
    0, 12, 23, 34, 255, 150, 80, 76, 255, 45, 199, 63, 255, 21, 67, 99, 255, 0,
    0, 0, 0, 0, 132, 26, 20, 255, 155, 80, 90, 255, 234, 124, 57, 255,
  ]);
  if (diff) raw[5] = 170;
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
export async function formatsChecks({
  root,
  pickers,
  load,
  current,
  click,
  control,
  capture,
  narrow,
  wide,
}) {
  const original = new Map();
  const files = async (ext, bytes) => {
    const paths = ["old", "new"].map((name, i) => {
      const path = join(root, "比较-" + name + "." + ext);
      const payload = Buffer.from(bytes(i));
      original.set(path, payload);
      writeFileSync(path, payload);
      return path;
    });
    await load(paths);
  };
  const count = async (label) =>
    control("format-count")
      .filter({ hasText: label })
      .waitFor({ timeout: 10000 });
  const report = async (kind, expected) => {
    const page = current(),
      target = join(root, "compare-" + kind + ".html");
    const dialog = page.locator("dialog.report-modal");
    await page.locator(".formats").getByTestId("report-open").click();
    assert.ok(await control("report-redact").isChecked());
    assert.doesNotMatch(await dialog.innerText(), /比较-old|app\/配置/);
    await click("report-redact");
    assert.match(await dialog.innerText(), /比较-old/);
    if (kind === "zip") assert.match(await dialog.innerText(), /app\/配置.ini/);
    await click("report-redact");
    if (kind === "png")
      assert.ok(
        await dialog.locator("img").evaluate((img) => img.naturalWidth > 0),
      );
    await capture("format-report-" + kind);
    pickers.push({ path: target });
    await click("report-path");
    await click("report-confirm");
    await control("report-done").waitFor();
    const html = readFileSync(target, "utf8");
    assert.match(html, expected);
    assert.doesNotMatch(html, /比较-old|比较-new|app\/配置|<script/i);
    assert.ok(!html.includes(root));
    await click("report-cancel");
    return html;
  };
  const fit = async () => {
    const page = current();
    await page.setViewportSize(narrow);
    const check = async () =>
      assert.deepEqual(
        await page.evaluate(() =>
          [
            ...document.querySelectorAll(
              ".formats .summary,.formats footer,.formats .toolbar",
            ),
          ]
            .filter((e) => e.clientWidth && e.scrollWidth > e.clientWidth + 1)
            .map((e) => e.className),
        ),
        [],
      );
    await check();
    await click("language");
    await click("theme");
    await check();
    await capture(
      "format-narrow-" +
        (await page.locator(".formats").getAttribute("aria-label")).split(
          " ",
        )[0] +
        ((await control("format-key").count()) ? "-keyed" : ""),
    );
    await click("language");
    await click("theme");
    await page.setViewportSize(wide);
  };
  await files(
    "csv",
    (i) =>
      'id,name,notes\r\n1,"华东,一组","多行\n测试"\r\n2,北京,' +
      (i ? "上线" : "离线") +
      "\r\n",
  );
  await count("1 处差异 / 9");
  assert.match(await control("format-rows").innerText(), /C3/);
  await click("format-all");
  await control("format-search").fill("华东");
  await count("0 处差异 / 1");
  await capture("format-csv");
  await fit();
  // The first field is intentionally non-unique. The second is the real ID.
  await files("tsv", (i) =>
    (i
      ? "组,id,端口,区域,新项\nx,003,82,北京,n\nx,001,80,上海,n\nx,005,88,成都,n\nx,002,8081,杭州,n"
      : "组,id,区域,端口,旧项\nx,001,上海,80,x\nx,002,杭州,81,y\nx,003,北京,82,z\nx,004,深圳,83,v"
    ).replaceAll(",", "\t"),
  );
  await control("format-alignment").selectOption("key");
  await current()
    .locator(".formats [role=alert]")
    .filter({ hasText: "主键重复" })
    .waitFor();
  assert.equal(
    await current().locator(".formats").getByTestId("report-open").count(),
    0,
  );
  await control("format-key").selectOption("id");
  await count("7 处差异 / 18");
  const rows = await control("format-rows").innerText();
  assert.match(rows, /移动/);
  assert.match(rows, /002 \/ 端口/);
  assert.match(rows, /D3 · 81/);
  assert.match(rows, /C5 · 8081/);
  await capture("format-keyed");
  await fit();
  const keyed = await report("tsv", /002 \/ 端口/);
  assert.match(keyed, /E5/);
  assert.match(keyed, /移动/);
  await control("format-alignment").selectOption("address");
  assert.equal(await control("format-key").count(), 0);
  await files("xlsx", workbook);
  await count("2 处差异 / 4");
  assert.match(await control("format-rows").innerText(), /8443/);
  await control("format-sheet").selectOption("校验");
  await count("1 处差异 / 1");
  assert.match(await control("format-rows").innerText(), /=1\+1/);
  await control("format-sheet").selectOption("");
  await click("format-all");
  assert.match(await control("format-rows").innerText(), /生产配置/);
  await capture("format-xlsx");
  await fit();
  await control("format-alignment").selectOption("key");
  await current()
    .locator(".formats [role=alert]")
    .filter({ hasText: "请先选择一张工作表" })
    .waitFor();
  await control("format-sheet").selectOption("配置");
  await current()
    .locator(".formats [role=alert]")
    .filter({ hasText: "C1" })
    .waitFor();
  await control("format-alignment").selectOption("address");
  await count("1 处差异 / 3");
  await files("keyed.xlsx", (i) => workbook(i, true));
  await control("format-sheet").selectOption("配置");
  await control("format-alignment").selectOption("key");
  await count("3 处差异 / 6");
  assert.equal(await control("format-key").inputValue(), "id");
  const keyedSheet = await control("format-rows").innerText();
  assert.match(keyedSheet, /B2 · 8080/);
  assert.match(keyedSheet, /A3 · 8081/);
  await capture("format-keyed-xlsx");
  await control("format-search").fill("8081");
  await count("1 处差异 / 1");
  const xlsx = await report("xlsx", /8081/);
  assert.doesNotMatch(xlsx, /移动/);
  await files("zip", (i) =>
    zip([
      ["app/配置.ini", "region=华东\r\nport=" + (i ? 8443 : 8080) + "\r\n"],
      ["app/same.txt", "very same bytes", i ? 8 : 0],
      [i ? "new.txt" : "old.txt", "", 0],
      ["bytes.bin", Buffer.from([0, i])],
    ]),
  );
  await count("4 处差异 / 5");
  await capture("format-zip");
  await fit();
  await report("zip", /BLAKE3/);
  await click("format-preview");
  await control("format-text").waitFor({ timeout: 10000 });
  const txt = await control("format-text").innerText();
  assert.match(txt, /8443/);
  assert.match(txt, /8080/);
  await capture("format-text");
  await current().keyboard.press("Escape");
  await files("png", png);
  await control("format-pixels")
    .filter({ hasText: "1 / 8" })
    .waitFor({ timeout: 10000 });
  await click("format-overlay");
  await fit();
  const pixel = async () =>
    control("format-canvas-0").evaluate((c) =>
      Array.from(c.getContext("2d").getImageData(1, 0, 1, 1).data),
    );
  assert.deepEqual(await pixel(), [160, 80, 76, 255]);
  await click("format-delta");
  await control("format-tolerance").focus();
  await current().keyboard.press("End");
  await control("format-pixels")
    .filter({ hasText: "0 / 8" })
    .waitFor({ timeout: 5000 });
  await current().keyboard.press("Home");
  await control("format-pixels").filter({ hasText: "1 / 8" }).waitFor();
  await capture("format-delta");
  const image = await report("png", /data:image\/png;base64,/);
  assert.match(image, /1 \/ 8/);
  assert.match(image, /12.50%/);
  for (const [file, bytes] of original)
    assert.ok(bytes.equals(readFileSync(file)));
  console.log(
    "PASS keyed TSV structural changes, redacted HTML reports, quoted CSV, multi-sheet XLSX + formulas, ZIP content hashes and member preview, PNG overlay and RGBA delta, source bytes unchanged",
  );
}
