export const el = (type, className, text = "") => {
  const node = document.createElement(type);
  node.className = className;
  node.textContent = text;
  return node;
};
export const labeled = (label, value) => {
  const span = el("span", "number", value);
  span.prepend(el("span", "accessible", label));
  return span;
};

export function fileInfo(title, file) {
  const group = el("div", "file-info");
  group.append(el("h3", "", title + "  " + file.bytes.toLocaleString("zh-CN") + " 字节"));
  group.append(el("bdi", "path", file.path), el("code", "hash", file.sha256));
  return group;
}
