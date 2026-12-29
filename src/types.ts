export type Side = 0 | 1;
export type Inline = {
  row: number;
  left: [number, number][];
  right: [number, number][];
  leftEol?: string;
  rightEol?: string;
};
export type Hunk = {
  leftStart: number;
  leftLen: number;
  rightStart: number;
  rightLen: number;
  inline: Inline[];
};
export type Anchor = [number, number];
export type Diff = {
  moves?: { leftStart: number; rightStart: number; len: number }[];
  leftLines: number;
  rightLines: number;
  hunks: Hunk[];
  spaces?: [Side, number, number][];
  inlineTruncated: boolean;
};
export type Options = {
  anchors?: Anchor[];
  ignoreWhitespace: boolean;
  ignoreEol: boolean;
  ignoreCase?: boolean;
  ignoreBlank?: boolean;
  ignoreComments?: boolean;
  commentStyle?: "slash" | "sql" | "hash" | "xml";
  ignorePattern?: string;
};
export type FileDoc = {
  path: string;
  text: string;
  encoding: string;
  hash: string;
  size: number;
  binary: boolean;
};
export type JsonChange = {
  path: string;
  left: string | null;
  right: string | null;
  kind: "modified" | "leftOnly" | "rightOnly" | "moved";
  leftPath?: string;
  rightPath?: string;
  identity?: string;
};
