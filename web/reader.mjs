import { textLimit, versions } from "../src/versions.mjs";
import { el } from "./elements.mjs";
import { original, linkOriginal } from "./originals.mjs";
import { columns } from "./columns.mjs";
import { openWorker } from "./scan.mjs";

const at = key => document.getElementById("text-" + key);
const dialog = at("dialog");
const count = n => n.toLocaleString("zh-CN");
const topics = { text: "正文", format: "换行", bom: "文件开头" };

function controls(pair) {
  const worker = openWorker();
  const sources = [];
  let active = true, manual = false;
  const report = text => { at("status").textContent = text; };
  const buffer = at("page");
  let view;
  function paint() {
    buffer.replaceChildren(columns(view, pair, at("spaces").checked));
    buffer.scrollTop = 0;
  }
  function navigate(index, page = 0) {
    worker.postMessage({ type: "page", index, page, onlyText: at("content").checked });
  }
  function update(preview) {
    const opening = at("view").hidden;
    view = preview;
    const { counts, index, page, pages, total, kind } = view;
    at("inputs").hidden = true;
    at("view").hidden = false;
    at("jump").hidden = total === 1;
    at("mixed").hidden = !view.mixed;
    const headline = total === 1 && kind === "text" ? "" : "第 " + (index + 1) + " 处，" + topics[kind] + "变化。";
    const notes = [];
    if (counts.removed && counts.removed === counts.added) notes.push("正文改动 " + count(counts.added) + " 行");
    else {
      if (counts.removed) notes.push("移除 " + count(counts.removed) + " 行");
      if (counts.added) notes.push("加入 " + count(counts.added) + " 行");
    }
    if (counts.endings) notes.push(count(counts.endings) + " 行只改换行");
    const bytes = pair.map(v => v.entry.bytes);
    const length = bytes[0] === bytes[1] ? "两份都是 " + count(bytes[0]) + " 字节"
      : "从 " + count(bytes[0]) + " 字节变为 " + count(bytes[1]) + " 字节";
    report(headline + [length, ...notes].join("，") + "。");
    at("number").max = total;
    at("number").value = index + 1;
    at("total").textContent = "/ " + count(total);
    at("back").disabled = index === 0;
    at("next").disabled = index === total - 1;
    at("first").disabled = page === 0;
    at("more").disabled = page === pages - 1;
    at("count").textContent = "本处第 " + (page + 1) + " / " + count(pages) + " 页";
    at("pages").hidden = pages === 1;
    paint();
    if (opening && manual) buffer.focus();
  }
  function jump() {
    const n = at("number").valueAsNumber;
    if (Number.isInteger(n) && n > 0 && n <= view.total) {
      if (n !== view.index + 1) navigate(n - 1);
      else update(view);
    } else {
      at("number").value = view.index + 1;
      report("请输入 1 到 " + view.total + " 之间的整数。");
    }
  }
  at("content").checked = false;
  at("content").onchange = () => navigate(at("content").checked ? view.nextText : view.absolute);
  at("spaces").onchange = paint;
  at("back").onclick = () => navigate(view.index - 1);
  at("next").onclick = () => navigate(view.index + 1);
  at("number").onkeydown = event => { if (event.key === "Enter") jump(); };
  at("number").onchange = jump;
  at("first").onclick = () => navigate(view.index, view.page - 1);
  at("more").onclick = () => navigate(view.index, view.page + 1);

  function attach({ label, entry }, side) {
    const item = el("div", "attachment");
    const picker = el("input", "");
    picker.type = "file";
    picker.hidden = true;
    picker.id = "attach-" + side;
    const choose = el("button", "", "选择" + label + "的原件");
    const info = el("p", "");
    item.append(el("b", "", label), el("code", "", entry.sha256.slice(0, 12)), info, picker, choose);
    at("inputs").append(item);
    let selected;
    function problem(message) {
      info.textContent = message;
      choose.hidden = false;
      choose.disabled = false;
      report(label + "需要重新选择原件。");
      if (manual) choose.focus();
    }
    async function read(file) {
      if (file.size !== entry.bytes) return problem("文件长度与清单不同，请选择对应的原件。");
      selected = file;
      info.textContent = "正在读取并核对原件";
      choose.disabled = true;
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (active) worker.postMessage({ type: "original", side, entry, bytes }, [bytes.buffer]);
      } catch {
        if (active) problem("读取中断，请重新选择原件。");
      }
    }
    choose.onclick = () => picker.click();
    picker.onchange = () => {
      const [file] = picker.files;
      picker.value = "";
      if (file) {
        manual = true;
        read(file);
      }
    };
    const file = original(entry);
    if (file) read(file);
    else info.textContent = "请按清单选择原件，" + count(entry.bytes) + " 字节。";
    function accepted() {
      linkOriginal(entry, selected);
      info.textContent = "已与清单核对";
      choose.hidden = true;
      if (manual) at("inputs").querySelector("button:not([hidden]):enabled")?.focus();
    }
    return { accepted, problem };
  }

  at("view").hidden = true;
  buffer.replaceChildren();
  at("inputs").replaceChildren();
  at("inputs").hidden = false;
  report("两份原件与清单一致后显示差异。");
  worker.onmessage = ({ data }) => {
    if (data.preview) update(data.preview);
    else if (data.accepted) sources[data.side].accepted();
    else sources[data.side].problem(data.problem);
  };
  worker.onerror = () => report("读取原文时中断。请返回清单重新打开。");
  sources.push(...pair.map(attach));

  return () => {
    active = false;
    worker.terminate();
    at("inputs").replaceChildren();
    buffer.replaceChildren();
    for (const id of ["back", "next", "first", "more", "spaces", "number", "content"]) {
      at(id).onclick = at(id).onchange = at(id).onkeydown = null;
    }
  };
}

function openText(pairs, trigger) {
  let stop;
  const list = at("pairs");
  function select(index) {
    stop?.();
    for (const [i, button] of [...list.children].entries()) button.setAttribute("aria-pressed", String(i === index));
    stop = controls(pairs[index]);
  }
  list.replaceChildren(...pairs.map(([a, b], i) => {
    const short = label => label === "交付前" ? "原件" : label.slice(0, 2);
    const button = el("button", "", short(a.label) + "与" + short(b.label));
    button.title = a.label + "与" + b.label;
    button.onclick = () => select(i);
    return button;
  }));
  list.hidden = pairs.length === 1;
  at("path").textContent = pairs[0][0].entry.path;
  at("spaces").checked = false;
  function close() {
    stop();
    list.replaceChildren();
    at("path").textContent = "";
    at("status").textContent = "";
    at("close").onclick = dialog.oncancel = null;
    dialog.close();
    trigger.focus({ preventScroll: true });
  }
  at("close").onclick = close;
  dialog.oncancel = event => {
    event.preventDefault();
    close();
  };
  select(0);
  trigger.focus({ preventScroll: true });
  dialog.showModal();
}

export function addReader(panel, row) {
  const pairs = versions(row);
  if (!pairs.length) return;
  const eligible = pairs.filter(pair => pair.every(item => item.entry.bytes <= textLimit));
  const box = el("div", "open-text");
  if (eligible.length) {
    const button = el("button", "", "对照原文");
    button.setAttribute("aria-haspopup", "dialog");
    button.onclick = () => openText(eligible, button);
    box.append(button);
  }
  const note = el("span", "", eligible.length < pairs.length
    ? "每份原件在 2 MiB 以内的版本可逐行对照。"
    : "查看 UTF-8 文本中改动的字句与换行。");
  box.append(note);
  panel.insertBefore(box, panel.querySelector(".pair"));
}
