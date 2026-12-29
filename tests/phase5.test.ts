import test from "node:test";
import assert from "node:assert/strict";
import { textAudit, renderHtml } from "../src/reportHtml.ts";
import {
  blank,
  toRelease,
  persistable,
  type TabInfo,
} from "../src/workspace.ts";
test("HTML escapes markup, suppresses paths and rule expressions, rejects external images", () => {
  const opts = {
    ignoreEol: false,
    ignoreWhitespace: false,
    ignorePattern: "password=secret",
  };
  const audit = textAudit(
    {
      leftLines: 1,
      rightLines: 1,
      hunks: [
        { leftStart: 0, rightStart: 0, leftLen: 1, rightLen: 1, inline: [] },
      ],
      inlineTruncated: false,
    },
    "<svg onload=alert(1)>\r\n",
    '"&>\n',
    ["/secret/a", "/secret/b"],
    true,
    opts,
  );
  const html = renderHtml(
    { ...audit, png: "https://example.org/a.png" },
    true,
    true,
  );
  assert.match(html, /&lt;svg/);
  assert.match(html, /&quot;&amp;&gt;/);
  assert.match(html, /⟨CRLF⟩/);
  assert.doesNotMatch(html, /secret|<svg|<img|<script/);
  assert.ok(renderHtml(audit, false, false).includes("/secret/a"));
});
test("least recently used inactive disk tabs release first and never release drafts or busy tabs", () => {
  const list = [1, 2, 3, 4, 5, 6].map((id) => ({ id }));
  const meta: Record<number, TabInfo> = {};
  for (const { id } of list)
    meta[id] = {
      saved: blank(),
      title: "",
      gitPath: "",
      canPark: true,
      transferable: true,
      busy: id === 1,
      dirty: id === 2,
      bytes: 2,
    };
  const usage = new Map([
    [3, 3],
    [4, 2],
    [5, 1],
  ]);
  assert.deepEqual([...toRelease(list, meta, 6, usage)], [5, 4]);
  meta[6].bytes = 65 * 1024 * 1024;
  assert.deepEqual([...toRelease(list, meta, 6, usage)], [5, 4, 3]);
  assert.equal(
    toRelease(
      list.map((x) => ({ ...x, parked: x.id === 5 })),
      meta,
      6,
      usage,
      true,
    ).size,
    2,
  );
});
test("saved comparisons allow only bounded ignore options", () => {
  const options = {
    ignoreCase: true,
    ignoreWhitespace: false,
    ignoreEol: false,
    ignoreBlank: true,
    ignorePattern: "^DEBUG",
    ignoreComments: true,
    commentStyle: "hash",
  };
  assert.deepEqual(
    persistable({
      mode: "text",
      paths: ["/a", "/b"],
      options: { ...options, raw: "data" },
    })?.options,
    options,
  );
});
