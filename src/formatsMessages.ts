import type { Pair } from "./formats";

export type Translate = (zh: string, en: string) => string;
const messages: Record<string, Pair<string>> = {
  FORMAT_SELECT_SHEET: [
    "请先选择一张工作表，再按主键比较。",
    "Choose one worksheet to compare by key.",
  ],
  FORMAT_KEY_SHEET: [
    "两侧需有同名工作表，请选择其他工作表。",
    "Choose a worksheet present on both sides.",
  ],
  FORMAT_HEAD: [
    "首行列名须唯一、非空且不含公式。请检查列名或改用坐标。",
    "Each column needs a unique, nonempty header without a formula in row 1. Check headers or compare by address.",
  ],
  FORMAT_KEY_SIZE: [
    "主键值和列名最多 256 个字符，请改用坐标。",
    "Keys and headers must be at most 256 UTF-16 units. Compare by address.",
  ],
  FORMAT_KEY_COLUMN: [
    "未找到同名列，请检查首行或改用坐标。",
    "No matching column. Check the first row or compare by address.",
  ],
  FORMAT_KEY_EMPTY: [
    "主键为空或包含公式，请选择其他列。",
    "Empty key or formula in key. Choose a different column.",
  ],
  FORMAT_KEY_DUP: [
    "主键重复，请选择值唯一的列。",
    "Duplicate key. Choose a column with unique values.",
  ],
  FORMAT_LIMIT: [
    "文件、图像尺寸或解压数据超过安全限制。请缩小输入。",
    "File, image dimensions or uncompressed data exceed limits. Use a smaller input.",
  ],
  FORMAT_ZIP: [
    "ZIP 目录、内容或 CRC 校验无效。请重新生成压缩包。",
    "Invalid ZIP directory, data or CRC. Recreate the archive.",
  ],
  FORMAT_ZIP_TYPE: [
    "仅支持未加密的单卷 ZIP，使用存储或 Deflate 压缩。",
    "Use a single unencrypted ZIP with stored or Deflate entries.",
  ],
  FORMAT_IMAGE: [
    "无法解码图片，请使用 PNG、JPEG、WebP 或 BMP 静态图片。",
    "Use a supported still PNG, JPEG, WebP or BMP image.",
  ],
  FORMAT_XLSX: [
    "工作簿结构或单元格无效。请另存为标准 XLSX。",
    "Invalid workbook structure or cells. Save a standard XLSX file.",
  ],
  FORMAT_FORMULA: [
    "遇到未展开的共享公式。请先将公式展开或导出为 CSV。",
    "Expand shared formulas or export to CSV first.",
  ],
  FORMAT_CSV: [
    "引号或分隔符不匹配。请核对文件和分隔符。",
    "Unexpected quote or separator. Check the file and delimiter.",
  ],
  FORMAT_CELLS: [
    "单侧最多 15 万个单元格、16,384 列。",
    "Limit of 150,000 cells and 16,384 columns per side.",
  ],
  FORMAT_SHEETS: [
    "与 CSV 对照时，请使用只有一张工作表的 XLSX。",
    "Use a single-sheet XLSX when comparing against CSV.",
  ],
  FORMAT_TEXT: [
    "无法无损解码为文本，原始字节仍按哈希比较。",
    "Cannot decode as text without loss. Byte comparisons still use the original hash.",
  ],
  FORMAT_PREVIEW: [
    "文本预览限 1 MiB 且最多 5 万行。",
    "Text preview is limited to 1 MiB and 50,000 lines.",
  ],
  FORMAT_PAIR: ["一次最多打开两个文件。", "Open at most two files at a time."],
  FILE_LINK: [
    "不跟随符号链接，请选择普通文件。",
    "Select a regular file instead of a symlink.",
  ],
  FILE_MISSING: [
    "文件不存在，请重新选择。",
    "File missing. Choose a different file.",
  ],
  FILE_CHANGED: [
    "文件已改动，请重新载入后再比较。",
    "File changed. Reload before comparing.",
  ],
  FILE_TYPE: ["请选择普通文件。", "Choose a regular file."],
};
export function formatError(e: unknown, zh: boolean) {
  const message = e instanceof Error ? e.message : String(e);
  return messages[message]?.[zh ? 0 : 1] ?? message;
}
