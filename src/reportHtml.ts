import type { Diff, Options } from "./types.ts";
export type Audit = {
  dual?: boolean;
  title: string;
  paths: string[];
  columns: string[];
  rows: string[][];
  summary?: string;
  png?: string;
};
const escapeCell = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
export const maxReportBytes = 16 * 1024 * 1024;
export function renderHtml(input: Audit, redact: boolean, zh: boolean) {
  const { title, columns, rows, summary, png } = input;
  const safe = escapeCell;
  const lang = zh ? "zh-CN" : "en";
  const figure =
    png && /^data:image\/png;base64,[\da-z+/]+=*$/i.test(png)
      ? '<img alt="' + safe(title) + '" src="' + png + '">'
      : "";
  let html =
    '<!doctype html><html lang="' +
    lang +
    '"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; base-uri \'none\'; form-action \'none\'"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
    safe(title) +
    " · DeltaPane</title><style>body{max-width:1320px;margin:32px auto;padding:0 3%;font:14px/1.55 system-ui,sans-serif;color:#243143;overflow-wrap:anywhere}header{color:#205bbd;font-weight:650}h1{font-size:24px}table{width:100%;border-collapse:collapse;table-layout:fixed}td,th{border:1px solid #cdd4df;padding:7px 10px;text-align:left;vertical-align:top;white-space:pre-wrap;unicode-bidi:plaintext}th{background:#eef3fb;color:#335885}tbody tr:nth-child(even){background:#f8f9fb}.dual :is(td,th):nth-child(odd){width:7%;color:#536379}.dual td:nth-child(2):not(:empty){background:#ffe9e9}.dual td:nth-child(4):not(:empty){background:#def6e8}.dual td{font-family:monospace}img{max-width:100%;max-height:460px}small{font-size:13px}code{display:block}footer{margin-top:16px;color:#536379}@media print{tr{break-inside:avoid}thead{display:table-header-group}}</style></head><body><header>DeltaPane</header><h1>" +
    safe(title) +
    "</h1>";
  if (!redact)
    html += input.paths
      .filter(Boolean)
      .map((path) => "<code>" + safe(path) + "</code>")
      .join("");
  html +=
    "<p>" +
    safe(summary || "") +
    "</p>" +
    figure +
    (input.dual ? '<table class="dual">' : "<table>") +
    "<thead><tr>" +
    columns.map((c) => "<th>" + safe(c) + "</th>").join("") +
    "</tr></thead><tbody>";
  for (const row of rows) {
    html +=
      "<tr>" + row.map((v) => "<td>" + safe(v) + "</td>").join("") + "</tr>";
    if (html.length > maxReportBytes) throw Error("REPORT_LARGE");
  }
  html +=
    "</tbody></table><footer>DeltaPane · " +
    rows.length.toLocaleString(lang) +
    "</footer></body></html>";
  if (new TextEncoder().encode(html).length > maxReportBytes)
    throw Error("REPORT_LARGE");
  return html;
}

export function textAudit(
  diff: Diff,
  left: string,
  right: string,
  paths: string[],
  zh: boolean,
  options: Options,
): Audit {
  const lines = (s: string) =>
    s.match(/[^\r\n]*(?:\r\n|\n|\r)|[^\r\n]+$/g) ?? [];
  const a = lines(left),
    b = lines(right);
  const row = (arr: string[], start: number, n: number, i: number) =>
    i < n
      ? [
          String(start + i + 1),
          arr[start + i]
            .replace(/\r\n$/, " ⟨CRLF⟩")
            .replace(/\n$/, " ⟨LF⟩")
            .replace(/\r$/, " ⟨CR⟩"),
        ]
      : ["", ""];
  const rows: string[][] = [];
  for (const h of diff.hunks) {
    if (rows.length + Math.max(h.leftLen, h.rightLen) > 100000)
      throw Error("REPORT_LARGE");
    for (let i = 0; i < Math.max(h.leftLen, h.rightLen); i++)
      rows.push([
        ...row(a, h.leftStart, h.leftLen, i),
        ...row(b, h.rightStart, h.rightLen, i),
      ]);
  }
  const t = (cn: string, en: string) => (zh ? cn : en);
  const rules = [
    options.ignoreWhitespace && t("空白", "whitespace"),
    options.ignoreEol && t("换行符", "EOL"),
    options.ignoreCase && t("大小写", "case"),
    options.ignoreBlank && t("空行", "blank lines"),
    options.ignoreComments && t("注释", "comments"),
    options.ignorePattern && t("正则匹配行", "regex matches"),
  ].filter(Boolean);
  return {
    title: t("文本差异", "Text differences"),
    paths,
    dual: true,
    columns: [
      t("行号", "Line"),
      t("左侧", "Left"),
      t("行号", "Line"),
      t("右侧", "Right"),
    ],
    rows,
    summary:
      diff.hunks.length +
      t(" 处差异", " changes") +
      (rules.length ? t(" · 已忽略 ", " · Ignored ") + rules.join(" / ") : ""),
  };
}
