import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { align } from "./align.mjs";
import { textLimit } from "./versions.mjs";

export const pageRows = 6;

export function readText(entry, data) {
  if (entry.bytes > textLimit) throw new Error("可对照的原件大小为每份 2 MiB 以内。");
  if (entry.bytes !== data.length || entry.sha256 !== bytesToHex(sha256(data))) {
    throw new Error("这份原件和清单中的记录不同。请选择对应版本。");
  }
  let value;
  try {
    value = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(data);
  } catch {
    throw new Error("原文对照支持 UTF-8 文本。");
  }
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)) {
    throw new Error("文件含二进制控制字符。请用对应的应用查看。");
  }
  const bom = value.startsWith("\ufeff");
  const lines = [], endings = [];
  const add = (text, separator) => {
    if (lines.length === 32768) throw new Error("每份原文可对照 32,768 行。");
    if (text.length > 4096) throw new Error("单行可对照 4,096 个 UTF-16 代码单元。");
    lines.push(text);
    endings.push(separator);
  };
  let from = bom ? 1 : 0;
  for (const match of value.matchAll(/\r\n?|\n/g)) {
    add(value.slice(from, match.index), match[0]);
    from = match.index + match[0].length;
  }
  if (from < value.length) add(value.slice(from), "");
  return { bom, lines, endings };
}

// Indices are zero-based and ends are exclusive. Keep line endings separate
// so a CRLF conversion cannot displace the actual text changes.
export function compareText(a, b) {
  const chunks = [];
  const counts = { before: a.lines.length, after: b.lines.length, removed: 0, added: 0, endings: 0 };
  if (a.bom !== b.bom) chunks.push({ kind: "bom" });
  let i = 0, j = 0;
  function gap(x, y) {
    if (i === x && j === y) return;
    chunks.push({ kind: "text", a: i, b: j, endA: x, endB: y });
    counts.removed += x - i;
    counts.added += y - j;
  }
  for (const [x, y] of align(a.lines, b.lines)) {
    gap(x, y);
    if (a.endings[x] !== b.endings[y]) {
      const last = chunks.at(-1);
      if (last?.kind === "format" && last.endA === x && last.endB === y) {
        last.endA++;
        last.endB++;
      } else chunks.push({ kind: "format", a: x, b: y, endA: x + 1, endB: y + 1 });
      counts.endings++;
    }
    i = x + 1;
    j = y + 1;
  }
  gap(a.lines.length, b.lines.length);
  const text = [];
  for (const [index, chunk] of chunks.entries()) {
    chunk.nextText = text.length;
    if (chunk.kind === "text") text.push(index);
  }
  return { a, b, chunks, counts, text };
}

let segmenter;
function clusters(text) {
  segmenter ??= new Intl.Segmenter("und", { granularity: "grapheme" });
  return Array.from(segmenter.segment(text), item => item.segment);
}

// Runs are [matched, changed, matched, ...]. Empty runs at the start and
// end keep their parity, including a wholly inserted or deleted line.
function runs(tokens, pairs, side) {
  const pieces = [""];
  let prev = 0;
  for (const pair of pairs) {
    const i = pair[side];
    if (i > prev) pieces.push(tokens.slice(prev, i).join(""), "");
    pieces[pieces.length - 1] += tokens[i];
    prev = i + 1;
  }
  if (prev < tokens.length) pieces.push(tokens.slice(prev).join(""), "");
  return pieces;
}

export function inline(left, right) {
  if (left === right) return [[left], [right]];
  if (!left || !right) return [["", left, ""], ["", right, ""]];
  const a = clusters(left), b = clusters(right);
  const pairs = align(a, b);
  return [runs(a, pairs, 0), runs(b, pairs, 1)];
}

const ending = { "\n": "LF", "\r\n": "CRLF", "\r": "CR", "": "无换行" };

export function pageOf(comparison, index, page, onlyText = false) {
  const { a, b, chunks, counts, text } = comparison;
  const absolute = onlyText ? text[index] : index;
  const chunk = chunks[absolute];
  const { kind } = chunk;
  const info = {
    index, page, kind, absolute, counts, total: onlyText ? text.length : chunks.length,
    nextText: Math.min(text.length - 1, chunk.nextText), mixed: text.length > 0 && text.length < chunks.length,
  };
  if (kind === "bom") return { ...info, pages: 1, bom: [a.bom, b.bom] };
  const countA = chunk.endA - chunk.a, countB = chunk.endB - chunk.b;
  const size = Math.max(countA, countB), pages = Math.ceil(size / pageRows);
  const rows = [];
  function add(x, y, context) {
    const [l, r] = inline(a.lines[x] ?? "", b.lines[y] ?? "");
    const left = x >= 0 ? { n: x + 1, runs: l, end: ending[a.endings[x]] } : null;
    const right = y >= 0 ? { n: y + 1, runs: r, end: ending[b.endings[y]] } : null;
    rows.push({ left, right, context });
  }
  function neighbor(x, y) {
    if (x < 0 || y < 0 || x >= a.lines.length || y >= b.lines.length) return;
    if (a.lines[x] === b.lines[y] && a.endings[x] === b.endings[y]) add(x, y, true);
  }
  if (page === 0) neighbor(chunk.a - 1, chunk.b - 1);
  for (let k = page * pageRows; k < Math.min(size, (page + 1) * pageRows); k++) {
    add(k < countA ? chunk.a + k : -1, k < countB ? chunk.b + k : -1, false);
  }
  if (page === pages - 1) neighbor(chunk.endA, chunk.endB);
  return { ...info, pages, rows };
}
