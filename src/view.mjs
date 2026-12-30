import { identity, compare, summarize } from "./files.mjs";
import { stages } from "./round.mjs";

export const batchSize = 50;

export function view(left, right, comparison = left && right ? compare(left, right) : null) {
  const paired = Boolean(comparison);
  const single = left ?? right;
  const rows = paired ? comparison.rows : (single?.files ?? []).map((file, i) => ({
    status: "listed", number: i + 1, before: left ? file : undefined, after: right ? file : undefined,
  }));
  return {
    left, right, comparison, rows,
    stats: paired ? { left: comparison.before, right: comparison.after }
      : { left: left && summarize(left), right: right && summarize(right) },
    reviewed: new Set(), expanded: new Set(),
    filter: paired && !comparison.changes ? "same" : "diff",
    query: "", page: 0, pending: false,
  };
}

export function reviewView({ left, right, comparison, reviewed, round }) {
  const result = view(left, right, comparison);
  result.reviewed = new Set(reviewed);
  if (round) {
    result.round = round;
    result.filter = "round";
    result.timeline = Object.values(round.groups).flat().map(event => ({
      ...event.now, event,
      number: event.now?.number ?? comparison.rows.length + event.last.number,
    }));
  }
  return result;
}

export function showingRound(state) {
  return Boolean(state.round && (state.filter === "round" || Object.hasOwn(stages, state.filter)));
}

export function swap(viewState) {
  const next = view(viewState.right, viewState.left);
  const keys = new Set();
  for (const row of viewState.rows) {
    if (viewState.reviewed.has(row.number)) keys.add(identity({ before: row.after, after: row.before }));
  }
  if (keys.size) {
    for (const row of next.rows) if (keys.has(identity(row))) next.reviewed.add(row.number);
  }
  return next;
}

export function filtered(state) {
  const query = state.query.trim().normalize("NFC").toLowerCase();
  const matches = file => file && (file.path.toLowerCase().includes(query) || file.sha256.includes(query));
  if (showingRound(state)) {
    if (state.filter === "round" && !state.pending && !query) return state.timeline;
    return state.timeline.filter(({ event, number }) => {
      if (state.filter !== "round" && state.filter !== event.stage) return false;
      if (state.pending && (event.stage === "ended" || state.reviewed.has(number))) return false;
      return !query || [event.last, event.now, event.related].some(row => matches(row?.before) || matches(row?.after));
    });
  }
  return state.rows.filter(row => {
    if (state.filter === "diff" ? row.status === "same" : row.status !== state.filter) return false;
    if (state.pending && state.reviewed.has(row.number)) return false;
    return !query || matches(row.before) || matches(row.after);
  });
}

export function slice(state) {
  const rows = filtered(state);
  const page = Math.max(0, Math.min(state.page, Math.ceil(rows.length / batchSize) - 1));
  const start = page * batchSize;
  return { items: rows.slice(start, start + batchSize), total: rows.length, page, start };
}

const formatter = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 1 });
export function size(bytes) {
  if (bytes < 1024) return bytes + " 字节";
  const units = ["KiB", "MiB", "GiB", "TiB", "PiB"];
  let i = 0, value = bytes / 1024;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  return formatter.format(value) + " " + units[i];
}
