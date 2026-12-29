import {
  statuses, ignoredLabels, parseList, saveReview, loadReview, summaryText, reportCsv,
} from "../src/files.mjs";
import { view, swap, slice, size } from "../src/view.mjs";
import { fileRow } from "./rows.mjs";
import { download, readFiles, jsonFile } from "./scan.mjs";

const id = key => document.getElementById(key);
const select = (side, selector) => id(side).querySelector(selector);
const group = document.querySelector(".reports");
const sides = { left: "交付前", right: "收到后" };
const titles = { diff: "差异", ...statuses };
const supplied = SUPPLIED_LIST;
let state = view(supplied ?? undefined), saved, active, messageTimer;
const format = n => n.toLocaleString("zh-CN");
const saveJson = (name, data) => download(name + ".json", JSON.stringify(data, null, 2) + "\n", "application/json");

function announce(value) {
  clearTimeout(messageTimer);
  id("message").textContent = value;
  messageTimer = setTimeout(() => { id("message").textContent = ""; }, 3500);
}

function confirmChange(title, note) {
  const dialog = id("confirm");
  id("question").textContent = title;
  id("consequence").textContent = note;
  return new Promise(resolve => {
    dialog.returnValue = "";
    dialog.onclose = () => resolve(dialog.returnValue === "yes");
    dialog.showModal();
  });
}
id("no").onclick = () => id("confirm").close();
id("yes").onclick = () => id("confirm").close("yes");

function sourceInfo(side) {
  const stats = state.stats[side], list = state[side];
  const info = select(side, ".source-info");
  select(side, ".save-list").disabled = !list;
  const folder = select(side, ".folder");
  folder.textContent = list ? "更换文件夹" : "选择文件夹";
  folder.setAttribute("aria-label", sides[side] + " " + folder.textContent);
  info.replaceChildren();
  if (!list) {
    info.textContent = side === "left" ? "选择发出前保存的版本" : "选择接收方拿到的版本";
    return;
  }
  const count = document.createElement("strong");
  count.textContent = (list === supplied ? "随附清单 " : "") + format(stats.count) + " 份文件";
  const detail = document.createElement("span");
  detail.textContent = size(stats.bytes) + (stats.notices ? "，含 " + stats.notices + " 份许可或声明文件" : "");
  info.append(count, detail);
  if (stats.ignored) {
    const note = document.createElement("p");
    note.className = "ignored";
    note.textContent = "略过" + Object.keys(ignoredLabels).filter(k => list.ignored[k])
      .map(k => ignoredLabels[k] + " " + format(list.ignored[k]) + " 项").join("，");
    info.append(note);
  }
}

function updateSummary() {
  const result = state.comparison;
  group.hidden = !result;
  if (result) {
    const { changes, delta } = result;
    id("summary").textContent = changes ? format(changes) + " 处差异" :
      state.rows.length ? "清单中的文件完全一致" : "两份清单均为空";
    const done = state.reviewed.size;
    const change = delta === 0 ? "两侧文件总大小相同" : "总大小" + (delta > 0 ? "增加 " : "减少 ") + size(Math.abs(delta));
    id("subtitle").textContent = changes
      ? "已核对 " + format(done) + " / " + format(changes) + "，" + change + "。"
      : state.rows.length ? "已比对 " + format(state.rows.length) + " 份文件的路径、字节数和摘要。" : "请检查目录和下方的过滤说明。";
    id("paper").textContent = summaryText(result, state.reviewed);
  } else {
    id("summary").textContent = (state.left ? "交付前" : "收到后") + "的文件";
    id("subtitle").textContent = supplied && state.left === supplied
      ? "请在“收到后”选择对应文件夹，核对其中的文件。"
      : "可以下载这份清单，或选择另一份文件开始核对。";
    id("paper").textContent = "";
  }
}

function rows({ focusNumber } = {}) {
  const { items, total, page, start } = slice(state);
  state.page = page;
  id("empty").hidden = total !== 0;
  id("empty").textContent = state.query ? "换一个路径或摘要片段试试。" :
    state.pending ? "本组差异已核对完毕。" : "本组共有 0 份文件。";
  id("rows").replaceChildren(...items.map(row => fileRow(row, state, { onGroup, onReview })));
  id("counter").textContent = total ? format(start + 1) + " 至 " + format(start + items.length) + "，共 " + format(total) + " 条" : "";
  id("live-count").textContent = "列表共 " + format(total) + " 项。";
  id("prev").disabled = !page;
  id("next").disabled = start + items.length >= total;
  id("pager").hidden = !page && id("next").disabled;
  if (focusNumber) {
    const candidates = Array.from(id("rows").querySelectorAll(".review input"));
    const next = candidates.find(box => Number(box.id.slice(7)) > focusNumber) ?? candidates.at(-1);
    (next || id("pending")).focus();
  }
}

function onReview(row, checked) {
  if (checked) state.reviewed.add(row.number);
  else state.reviewed.delete(row.number);
  updateSummary();
  if (state.pending) rows({ focusNumber: row.number });
  id("live-count").textContent = id("subtitle").textContent;
}

function onGroup(hash) {
  state.query = hash;
  state.page = 0;
  state.filter = "diff";
  state.pending = false;
  refresh();
  id("query").focus();
  id("query").select();
}

const filters = new Map();
for (const key of Object.keys(titles)) {
  const button = document.createElement("button");
  button.type = "button";
  button.onclick = () => {
    state.filter = key;
    if (key === "same") state.pending = false;
    state.page = 0;
    refresh();
  };
  filters.set(key, button);
  id("filters").append(button);
}

function showSources(open) {
  const toggle = id("source-switch");
  const result = state.comparison;
  toggle.hidden = !result;
  toggle.setAttribute("aria-expanded", String(open));
  if (!result) return;
  const { before, after } = result;
  const skipped = before.ignored + after.ignored;
  toggle.textContent = open ? "收起文件选择" :
    "交付前 " + format(before.count) + " 份，收到后 " + format(after.count) + " 份" +
    (skipped ? "，略过 " + format(skipped) + " 项" : "");
}
id("source-switch").onclick = () => showSources(id("source-switch").getAttribute("aria-expanded") !== "true");

function refresh() {
  const blank = !state.left && !state.right;
  id("tagline").textContent = saved ? "滨海手册示例。选文件或退出可回到自己的清单。" : "文件留在本机，按内容逐份比对。";
  id("demo").textContent = saved ? "退出示例" : "打开示例";
  id("start").hidden = !blank;
  id("use-supplied").hidden = !supplied || Boolean(state.left);
  select("right", ".folder").classList.toggle("primary", Boolean(supplied && state.left === supplied && !state.right));
  id("report").hidden = blank;
  id("swap").disabled = id("clear").disabled = blank;
  id("clear").hidden = Boolean(saved);
  id("query").value = state.query;
  id("pending").checked = state.pending;
  const result = state.comparison;
  id("pending-label").hidden = !result || state.filter === "same" || !result.changes;
  id("filters").hidden = !result;
  showSources(result && id("source-switch").getAttribute("aria-expanded") === "true");
  id("report").classList.toggle("inventory", !result);
  for (const side of Object.keys(sides)) sourceInfo(side);
  if (result) {
    for (const [key, button] of filters) {
      const count = key === "diff" ? result.changes : result.counts[key];
      button.textContent = titles[key] + " " + format(count);
      button.setAttribute("aria-pressed", String(key === state.filter));
    }
  }
  updateSummary();
  rows();
}

function busy(value) {
  id("loading").hidden = !value;
  for (const part of document.querySelectorAll(".mast,#source-switch,#sources,#start,#report")) part.inert = value;
  if (value) {
    id("error").textContent = "";
    id("progress").removeAttribute("value");
    id("task-label").textContent = "正在读取";
    id("cancel").focus();
  }
}

function progress(side, data) {
  const { done, bytes, completed, total } = data;
  id("task-label").textContent = sides[side] + "　" + format(completed) + " / " + format(total) + " 份，已读 " + size(done);
  id("progress").max = bytes || 1;
  id("progress").value = done;
}

async function load(read, trigger) {
  const controller = new AbortController();
  active = controller;
  busy(true);
  try {
    const result = await read(controller.signal);
    if (controller.signal.aborted) return;
    // A real selection replaces the matching side of the user's own view.
    // Keep both views intact until the complete replacement is available.
    saved = result.demo ? state : undefined;
    state = result.next;
    showSources(false);
    refresh();
    announce(result.notice);
  } catch (e) {
    if (!controller.signal.aborted) id("error").textContent = e.message;
  } finally {
    active = undefined;
    busy(false);
    if (trigger.getClientRects().length) trigger.focus({ preventScroll: true });
    else id("source-switch").focus({ preventScroll: true });
  }
}

id("cancel").onclick = () => {
  active.abort();
  announce("已取消读取，保留原清单。");
};

async function example() {
  if (saved) {
    state = saved;
    saved = undefined;
    announce("已退出示例。");
    showSources(false);
    id("error").textContent = "";
    refresh();
    return;
  }
  await load(async signal => {
    const left = await readFiles([], "before", data => progress("left", data), signal);
    const right = await readFiles([], "after", data => progress("right", data), signal);
    return { demo: true, next: view(left, right), notice: "示例已打开。点开样点表，比较两份相同长度的文件。" };
  }, id("demo"));
}
id("demo").onclick = id("example").onclick = example;

async function mayReplace() {
  const current = saved ?? state;
  if (!current.reviewed.size) return true;
  return confirmChange("更换自己的清单？",
    "更换后将重新计算差异，清除原来的 " + format(current.reviewed.size) + " 个核对标记。可先返回保存进度。");
}

for (const [side, name] of Object.entries(sides)) {
  const section = id(side);
  for (const kind of ["folder", "files", "load-list"]) {
    const button = section.querySelector("." + kind);
    const input = section.querySelector("." + (kind === "load-list" ? "list" : kind) + "-input");
    button.setAttribute("aria-label", name + " " + button.textContent);
    if (kind === "folder" && !("webkitdirectory" in input)) { button.hidden = true; continue; }
    button.onclick = () => input.click();
    input.onchange = async () => {
      const files = Array.from(input.files);
      input.value = "";
      if (!files.length || !await mayReplace()) return;
      await load(async signal => {
        const list = kind === "load-list" ? parseList(await jsonFile(files[0]))
          : await readFiles(files, null, data => progress(side, data), signal);
        const current = saved ?? state;
        return { next: side === "left" ? view(list, current.right) : view(current.left, list),
          notice: name + "已读入 " + format(list.files.length) + " 份文件。" };
      }, button);
    };
  }
  const save = section.querySelector(".save-list");
  save.setAttribute("aria-label", name + " 下载清单");
  save.onclick = () => saveJson("交付清单-" + name, state[side]);
}

if (supplied) {
  id("use-supplied").textContent = "使用随附清单（" + format(supplied.files.length) + " 份文件）";
  id("use-supplied").onclick = () => {
    state = view(supplied, state.right);
    id("error").textContent = "";
    refresh();
    const focus = state.right ? id("summary") : select("right", ".folder:not([hidden]),.files");
    focus.focus();
  };
}
id("resume").onclick = () => id("review-file").click();
id("review-file").onchange = async event => {
  const [file] = event.target.files;
  event.target.value = "";
  if (!file || !await mayReplace()) return;
  await load(async () => {
    const { left, right, comparison, reviewed } = loadReview(await jsonFile(file));
    const next = view(left, right, comparison);
    next.reviewed = reviewed;
    return { next, notice: "已恢复两份清单与 " + format(reviewed.size) + " 个核对标记。" };
  }, id("resume"));
};
id("clear").onclick = async () => {
  if (!await confirmChange("清空当前核对？", "这会清空页面上的两份清单和核对标记。磁盘中的文件保留原样。")) return;
  state = view();
  id("error").textContent = "";
  refresh();
  id("demo").focus();
};

id("swap").onclick = () => {
  state = swap(state);
  refresh();
  announce("已交换两份清单，保留原有核对标记。");
};
id("query").oninput = event => {
  state.query = event.target.value;
  state.page = 0;
  rows();
};
id("pending").onchange = event => {
  state.pending = event.target.checked;
  state.page = 0;
  rows();
};
function turn(step) {
  state.page += step;
  rows();
  id("rows").querySelector(".record-toggle").focus();
}
id("prev").onclick = () => turn(-1);
id("next").onclick = () => turn(1);
id("save").onclick = () => saveJson("交付核对进度", saveReview(state.left, state.right, state.comparison, state.reviewed));
const exportDialog = id("report-dialog");
id("export").onclick = () => {
  id("names").checked = false;
  id("manual-copy").hidden = true;
  id("manual-copy").value = "";
  id("copy-status").textContent = "";
  id("abstract").textContent = summaryText(state.comparison, state.reviewed);
  exportDialog.showModal();
};
id("close").onclick = () => exportDialog.close();
id("copy").onclick = async () => {
  const text = id("abstract").textContent;
  try {
    await navigator.clipboard.writeText(text);
    id("copy-status").textContent = "已复制数量和字节数。";
  } catch {
    id("manual-copy").hidden = false;
    id("manual-copy").value = text;
    id("manual-copy").focus();
    id("manual-copy").select();
    id("copy-status").textContent = "请使用系统复制键复制已选中的摘要。";
  }
};
id("csv").onclick = () => {
  download("交付核对报告.csv", reportCsv(state.comparison, state.reviewed, id("names").checked), "text/csv");
  exportDialog.close();
  announce("已生成 CSV 报告。");
};

refresh();
if (new URLSearchParams(location.hash.slice(1)).has("example")) example();
