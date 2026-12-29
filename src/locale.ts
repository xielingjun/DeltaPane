// Keep visible nav labels concise. The accessible name includes the full label
// even when a translation needs to wrap at the minimum window width.
export const modes = ["text", "directory", "json", "three", "session"] as const;
export type Mode = (typeof modes)[number];
export type Language = "zh-CN" | "en";
type Patterns = Partial<Record<Intl.LDMLPluralRule, string>> & {
  other: string;
};
type Catalog = {
  nav: Record<Mode, string>;
  changes: Patterns;
  drafts: Patterns;
};
export const messages: Record<Language, Catalog> = {
  "zh-CN": {
    nav: {
      text: "文本",
      directory: "目录",
      json: "JSON",
      three: "三方合并",
      session: "大文件 / Hex",
    },
    changes: { other: "{n} 处差异" },
    drafts: { other: "{n} 项草稿需要重新确认。" },
  },
  en: {
    nav: {
      text: "Text",
      directory: "Folders",
      json: "JSON",
      three: "3-way",
      session: "Large / Hex",
    },
    changes: { one: "{n} change", other: "{n} changes" },
    drafts: {
      one: "{n} draft requires confirmation.",
      other: "{n} drafts require confirmation.",
    },
  },
};
export function formatCount(locale: string, n: number, patterns: Patterns) {
  const rule = new Intl.PluralRules(locale).select(n);
  return (patterns[rule] ?? patterns.other).replace(
    "{n}",
    new Intl.NumberFormat(locale).format(n),
  );
}

export function directionFor(language: string) {
  const locale = new Intl.Locale(language);
  const modern = locale as Intl.Locale & {
    getTextInfo?: () => { direction: "ltr" | "rtl" };
  };
  if (modern.getTextInfo) return modern.getTextInfo().direction;
  // Fallback for WebViews without the ECMA-402 text info API.
  return /^(Arab|Hebr|Thaa|Syrc|Adlm|Nkoo|Rohg)$/.test(
    locale.maximize().script || "",
  )
    ? "rtl"
    : "ltr";
}
