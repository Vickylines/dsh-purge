import { el } from "./elements.mjs";

// Render literal document content as text. Spell out invisible formatting
// characters which would change the visual order of surrounding labels.
function visible(value, spaces) {
  const plain = value.replace(/[\u00ad\u061c\u200b\u200e\u200f\u2028-\u202e\u2060\u2066-\u2069\ufeff]/gu,
    c => "〔U+" + c.codePointAt(0).toString(16).toUpperCase().padStart(4, "0") + "〕");
  return spaces ? plain.replaceAll(" ", "·").replaceAll("\t", "→   ").replaceAll("\u00a0", "⍽") : plain;
}

function column(label, side, line, kind, spaces, flag) {
  const cell = el("div", "text-cell " + side);
  const name = el("span", "text-label", label);
  cell.append(name);
  if (!line) {
    cell.append(el("span", "text-absent", "此侧空缺"));
    return cell;
  }
  if (kind === "bom") {
    cell.append(el("mark", "", flag ? "含 UTF-8 签名" : "无 UTF-8 签名"));
    return cell;
  }
  const number = el("span", "line-number", String(line.n));
  number.prepend(el("span", "accessible", "行号 "));
  const body = el("code", "original");
  body.dir = "auto";
  for (let i = 0; i < line.runs.length; i++) {
    const part = visible(line.runs[i], spaces);
    if (part) body.append(i % 2 ? el("mark", "", part) : document.createTextNode(part));
  }
  if (!body.hasChildNodes()) body.append(el("span", "text-empty", "空行"));
  const end = el(kind === "format" ? "mark" : "span", "line-end", line.end);
  cell.append(number, body, end);
  return cell;
}

export function columns(view, pair, spaces) {
  const [a, b] = pair.map(item => item.label);
  const fragment = document.createDocumentFragment();
  const heading = el("div", "text-grid text-legend");
  heading.append(el("b", "", a), el("b", "", b));
  heading.setAttribute("aria-hidden", "true");
  fragment.append(heading);
  if (view.kind === "bom") {
    const row = el("div", "text-grid signature");
    row.append(column(a, "old", true, "bom", false, view.bom[0]),
      column(b, "new", true, "bom", false, view.bom[1]));
    fragment.append(row);
  } else {
    for (const { left, right, context } of view.rows) {
      const row = el("div", "text-grid" + (context ? " context" : ""));
      row.append(column(a, "old", left, context ? "" : view.kind, spaces),
        column(b, "new", right, context ? "" : view.kind, spaces));
      fragment.append(row);
    }
  }
  return fragment;
}
