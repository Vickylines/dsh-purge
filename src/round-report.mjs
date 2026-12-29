import { csvCell, statuses, summaryText } from "./files.mjs";
import { stages } from "./round.mjs";

export function reviewSummary({ comparison, reviewed, round }) {
  const text = summaryText(comparison, reviewed);
  if (!round) return text;
  const delta = Object.entries(stages).map(([key, title]) => title + " " + round.counts[key]);
  return text + "\n与上次收件相比，" + delta.join("，") + "。接收时沿用 " + round.inherited.size + " 个标记。";
}

export function eventStatus(event, side) {
  const row = event[side];
  if (row) return statuses[row.status];
  return event.related ? "归入路径变化" : "无此路径";
}

export function roundCsv({ reviewed, round }, withNames = false) {
  const header = ["本轮变化", "上次序号", "本次序号", "上次状态", "本次状态",
    "交付前字节", "上次收到字节", "本次收到字节", "上次同内容备选数", "本次同内容备选数",
    "上次已核对", "接收时沿用", "本次已核对"];
  if (withNames) {
    for (const name of ["交付前", "上次收到", "本次收到"]) header.push(name + "路径", name + " SHA-256");
    header.push("关联的原路径");
  }
  const rows = [header];
  const flag = (row, set) => row && row.status !== "same" ? set.has(row.number) ? "是" : "否" : "";
  const alternatives = row => row ? row.alternatives?.length ?? 0 : "";
  for (const events of Object.values(round.groups)) {
    for (const event of events) {
      const { stage, last, now, related, kept } = event;
      const files = [(last ?? now).before, (last ?? related)?.after, (now ?? related)?.after];
      const cells = [stages[stage], last?.number ?? "", now?.number ?? "",
        eventStatus(event, "last"), eventStatus(event, "now"), ...files.map(file => file?.bytes ?? ""),
        alternatives(last), alternatives(now), flag(last, round.previous.reviewed), kept ? "是" : "否", flag(now, reviewed)];
      if (withNames) {
        for (const file of files) cells.push(file?.path ?? "", file?.sha256 ?? "");
        cells.push(related?.before.path ?? "");
      }
      rows.push(cells);
    }
  }
  return "\ufeff" + rows.map(row => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
