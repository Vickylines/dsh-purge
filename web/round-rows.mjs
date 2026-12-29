import { stages } from "../src/round.mjs";
import { eventStatus } from "../src/round-report.mjs";
import { el, labeled, fileInfo } from "./elements.mjs";

const origin = event => (event.now ?? event.last).before;
const name = event => (origin(event) ?? event.now?.after ?? event.last.after).path;

export function eventLine(toggle, event) {
  const status = el("span", "kind", stages[event.stage]);
  status.dataset.kind = event.stage;
  const title = el("span", "names");
  title.append(el("bdi", "path", name(event)));
  if (event.kept) title.append(el("span", "tag inherited", "收件时沿用"));
  toggle.append(status, title,
    labeled("上次 ", eventStatus(event, "last")), labeled("本次 ", eventStatus(event, "now")));
}

function explanation({ stage, last, now, kept, related }) {
  if (stage === "stable") return kept
    ? "文件和配对与上次相同，接收时沿用了原标记。可以在右侧调整本次核对结果。"
    : "两次收到的版本和配对相同，原差异继续保留。";
  if (stage === "ended") {
    if (now) return "这份文件已恢复到原来的路径，字节数和内容也与交付前一致。";
    if (related) return "这份文件现在与原件一一对应，已归入路径变化，本次只计一次。";
    return "上次多出的这份文件已从本次目录移除。";
  }
  if (stage === "fresh") {
    if (related) return "上次按路径变化配对的文件，本次作为新增文件单独核对。";
    return last ? "上次这份文件与交付前一致，本次出现差异。" : "这个路径首次出现在收到的目录中。";
  }
  if (last.status !== now.status) return "配对方式发生变化，请按本次结果重新核对。";
  if (last.after?.path !== now.after?.path) return "内容相同，收到的路径再次变化。请核对本次位置。";
  if (last.after?.sha256 === now.after?.sha256 && last.after?.bytes === now.after?.bytes) {
    return "相同内容的候选文件有变化，整组重新核对。";
  }
  return last.after.bytes === now.after.bytes
    ? "两次收到的文件大小相同，摘要不同。请重新核对内容。"
    : "两次收到的文件大小不同，请重新核对内容。";
}

function received(event, side, label) {
  const row = event[side] ?? event.related;
  const title = label + "　" + eventStatus(event, side);
  const box = row?.after ? fileInfo(title, row.after) : el("div", "file-info");
  if (!row?.after) box.append(el("h3", "", title));
  if (row?.alternatives?.length) {
    const files = row.alternatives;
    box.append(el("p", "candidates", "同内容备选 " + files.length + " 份"));
    const list = el("ul", "possibilities");
    for (const file of files.slice(0, 4)) list.append(el("li", "path", file.path));
    box.append(list);
    if (files.length > 4) box.append(el("p", "candidates", "另有 " + (files.length - 4) + " 份"));
  }
  return box;
}

export function eventDetail(row, previous) {
  const { event, number } = row;
  const panel = el("div", "detail");
  panel.id = "detail-" + number;
  panel.append(el("p", "why", explanation(event)));
  const pair = el("div", "pair");
  const file = origin(event) ?? event.related?.before;
  if (file) pair.append(fileInfo(origin(event) ? "交付前" : "关联的原件", file));
  pair.append(received(event, "last", "上次收到"), received(event, "now", "本次收到"));
  panel.append(pair);
  const notes = [];
  if (event.last) {
    const state = previous.reviewed.has(event.last.number) ? "，已核对" : "";
    notes.push("上次第 " + event.last.number + " 项" + state);
  }
  if (event.now) notes.push("本次第 " + event.now.number + " 项");
  if (event.related) notes.push((event.now ? "上次" : "本次") + "关联第 " + event.related.number + " 项");
  panel.append(el("p", "reference", notes.join("。") + "。"));
  return panel;
}
