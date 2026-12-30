import { parseList } from "../src/files.mjs";
import { recheck } from "../src/round.mjs";
import { reviewView, showingRound } from "../src/view.mjs";
import { readFiles, jsonFile, sampleList } from "./scan.mjs";

const id = key => document.getElementById(key);
const count = n => n.toLocaleString("zh-CN");

export function updateRound(state, sample) {
  const { round } = state;
  const history = showingRound(state);
  const button = id("recheck");
  button.hidden = Boolean(sample && (state.left !== sample || round));
  button.textContent = sample ? "试用补发" : "核对补发";
  button.setAttribute("aria-haspopup", sample ? "false" : "dialog");
  id("round-tools").hidden = !round;
  id("kind-title").textContent = history ? "与上次相比" : "变化";
  id("before-title").textContent = history ? "上次收到" : "交付前";
  id("after-title").textContent = history ? "本次收到" : "收到后";
  if (!round) return;
  const last = round.previous.comparison;
  id("round-note").textContent = "上次收到 " + count(last.after.count) + " 份，发现 " +
    count(last.changes) + " 处差异。本次沿用 " + count(round.inherited.size) + " 个标记。";
  id("timeline").setAttribute("aria-pressed", String(history));
  id("current").setAttribute("aria-pressed", String(!history));
}

export function redelivery({ current, isSample, load, progress, changeFilter, confirmChange, restore }) {
  const dialog = id("again-dialog");
  id("timeline").onclick = () => changeFilter("round");
  id("current").onclick = () => changeFilter(current().comparison.changes ? "diff" : "same");
  id("previous").onclick = async () => {
    if (await confirmChange("回到上次收件？", "将恢复上次的清单和核对标记。若要保留这次补发的记录，请先保存进度。", id("previous"))) {
      restore(reviewView(current().round.previous));
    }
  };

  function receive(files, kind) {
    const original = current();
    return load(async signal => {
      const right = kind === "list" ? parseList(await jsonFile(files[0]))
        : kind === "sample" ? sampleList("redelivery")
        : await readFiles(files, data => progress("right", data), signal);
      const next = reviewView(recheck(original, right));
      return { next, inPlace: true, notice: "已核对补发版本，沿用 " + count(next.round.inherited.size) + " 个标记。" };
    }, id("recheck"));
  }
  id("recheck").onclick = () => {
    if (isSample()) return receive([], "sample");
    // WebKit leaves pointer-activated buttons outside the focus chain.
    id("recheck").focus({ preventScroll: true });
    dialog.showModal();
  };
  id("again-back").onclick = () => dialog.close();
  for (const kind of ["folder", "files", "list"]) {
    const input = id("next-" + kind);
    const button = id("again-" + kind);
    if (kind === "folder" && !("webkitdirectory" in input)) button.hidden = true;
    button.onclick = () => input.click();
    input.onchange = () => {
      const files = Array.from(input.files);
      input.value = "";
      if (!files.length) return;
      dialog.close();
      return receive(files, kind);
    };
  }
}
