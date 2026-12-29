import {
  LanguageDescription,
  LanguageSupport,
  StreamLanguage,
} from "@codemirror/language";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import type { Extension } from "@codemirror/state";

// LanguageDescription shares both the pending import and the resolved support
// across panes and tabs. Vite bundles every module inside the desktop app.
const optional = [
  LanguageDescription.of({
    name: "C#",
    extensions: ["cs", "csx"],
    load: async () => {
      const { csharp } = await import("@codemirror/legacy-modes/mode/clike");
      return new LanguageSupport(StreamLanguage.define(csharp));
    },
  }),
  LanguageDescription.of({
    name: "Rust",
    extensions: ["rs"],
    load: async () => (await import("@codemirror/lang-rust")).rust(),
  }),
  LanguageDescription.of({
    name: "Java",
    extensions: ["java"],
    load: async () => (await import("@codemirror/lang-java")).java(),
  }),
  LanguageDescription.of({
    name: "Vue",
    extensions: ["vue"],
    load: async () => (await import("@codemirror/lang-vue")).vue(),
  }),
  LanguageDescription.of({
    name: "Python",
    extensions: ["py", "pyw", "pyi"],
    load: async () => (await import("@codemirror/lang-python")).python(),
  }),
  LanguageDescription.of({
    name: "XML",
    extensions: ["xml", "xaml", "svg", "csproj", "config", "props", "resx"],
    load: async () => (await import("@codemirror/lang-xml")).xml(),
  }),
  LanguageDescription.of({
    name: "SQL",
    extensions: ["sql"],
    load: async () => (await import("@codemirror/lang-sql")).sql(),
  }),
];

export function language(path: string): Extension | Promise<LanguageSupport> {
  // Three-way comparison already loads the JavaScript and JSON parsers.
  if (/\.json$/i.test(path)) return json();
  if (/\.[cm]?[jt]sx?$/i.test(path))
    return javascript({
      typescript: /\.([cm]?ts)x?$/i.test(path),
      jsx: /x$/i.test(path),
    });
  const mode = LanguageDescription.matchFilename(optional, path.toLowerCase());
  return mode?.support ?? mode?.load() ?? [];
}
