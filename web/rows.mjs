import { statuses } from "../src/files.mjs";
import { size } from "../src/view.mjs";

const el = (type, className, text = "") => {
  const node = document.createElement(type);
  node.className = className;
  node.textContent = text;
  return node;
};
const labeled = (label, value) => {
  const span = el("span", "number", value);
  span.prepend(el("span", "accessible", label));
  return span;
};

function fileInfo(title, file) {
  const group = el("div", "file-info");
  group.append(el("h3", "", title + "  " + file.bytes.toLocaleString("zh-CN") + " 字节"));
  group.append(el("bdi", "path", file.path), el("code", "hash", file.sha256));
  return group;
}

function explain(row) {
  if (row.status === "moved") return "两侧各有一份相同内容。文件位置或名称发生变化。";
  if (row.status === "changed") {
    if (row.delta === 0) return "文件长度相同，SHA-256 不同。请对照两份文件的具体内容。";
    return "收到的文件比原来" + (row.delta > 0 ? "多 " : "少 ") + size(Math.abs(row.delta)) + "。";
  }
  if (row.alternatives?.length) return "同一份内容对应多个位置，以下是另一侧内容相同的文件。";
  if (row.status === "added") return "这份文件仅出现在收到的版本中。";
  if (row.status === "missing") return "这份文件只在交付前的清单中。";
  if (row.status === "same") return "相对路径、字节数和 SHA-256 均一致。";
  return "清单显示摘要的前 12 位，下面是完整的 SHA-256。";
}

function detail(row, onGroup) {
  const panel = el("div", "detail");
  panel.id = "detail-" + row.number;
  panel.append(el("p", "why", explain(row)));
  if (row.alternatives?.length) {
    const names = el("ul", "possibilities");
    for (const file of row.alternatives.slice(0, 4)) names.append(el("li", "path", file.path));
    panel.append(names);
    const group = el("button", "link", "只看这组相同内容");
    group.onclick = () => onGroup((row.before ?? row.after).sha256);
    panel.append(group);
  }
  const pair = el("div", "pair");
  if (row.before) pair.append(fileInfo("交付前", row.before));
  if (row.after) pair.append(fileInfo("收到后", row.after));
  panel.append(pair);
  return panel;
}

export function fileRow(row, state, { onGroup, onReview }) {
  const { number, status, before, after } = row;
  const item = el("li", "record " + status);
  const lines = el("div", "record-head");
  const toggle = el("button", "record-toggle");
  toggle.type = "button";
  toggle.id = "row-" + number;
  const statusCell = el("span", "kind", statuses[status]);
  statusCell.setAttribute("data-kind", status);
  const title = el("span", "names");
  const path = el("bdi", "path", (before ?? after).path);
  title.append(path);
  if (status === "moved") {
    title.append(el("span", "moved-label", "改为 "), el("bdi", "path target", after.path));
  }
  if (row.alternatives?.length) title.append(el("span", "tag", "多份同内容"));
  toggle.append(statusCell, title);
  if (status === "listed") {
    const file = before ?? after;
    const short = labeled("摘要 ", file.sha256.slice(0, 12));
    short.classList.add("prefix");
    toggle.append(labeled("大小 ", size(file.bytes)), short);
  } else {
    toggle.append(
      labeled("交付前 ", before ? size(before.bytes) : "—"),
      labeled("收到后 ", after ? size(after.bytes) : "—"));
  }
  lines.append(toggle);
  item.append(lines);
  let panel;
  function expand(open) {
    toggle.setAttribute("aria-expanded", String(open));
    if (open) {
      state.expanded.add(number);
      panel = detail(row, onGroup);
      item.append(panel);
      toggle.setAttribute("aria-controls", panel.id);
    } else {
      state.expanded.delete(number);
      panel?.remove();
      toggle.removeAttribute("aria-controls");
    }
  }
  expand(state.expanded.has(number));
  toggle.onclick = () => expand(!state.expanded.has(number));
  if (state.comparison && status !== "same") {
    const label = el("label", "review");
    const box = el("input", "");
    box.type = "checkbox";
    box.id = "review-" + number;
    const target = (after ?? before).path;
    box.setAttribute("aria-label", "已核对 " + target);
    box.checked = state.reviewed.has(number);
    item.classList.toggle("checked", box.checked);
    label.append(box);
    lines.append(label);
    box.onchange = () => {
      item.classList.toggle("checked", box.checked);
      onReview(row, box.checked);
    };
  }
  return item;
}
