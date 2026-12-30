import { compare, loadReview, parseList, restoreReview, saveReview } from "./files.mjs";

export const stages = { fresh: "本次出现", revised: "再次变化", stable: "保持原样", ended: "不再单列" };
const format = "handoff-review/2";

// Both rounds share one sender list. Original entries serve as keys by
// reference. An extra path is a string, so it cannot alias an original.
const anchor = row => row.before ?? row.after.path;

function candidates(rows) {
  const groups = new Map();
  for (const row of rows) {
    if (!row.alternatives?.length) continue;
    const id = (row.before ?? row.after).sha256;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(anchor(row));
  }
  return groups;
}

// Each ambiguous group is already in status/path order. Walk it once, even
// if thousands of members have the same digest.
function changedGroups(last, current) {
  const before = candidates(last), after = candidates(current);
  const changed = new Set();
  for (const [id, keys] of before) {
    const matching = after.get(id);
    if (keys.length !== matching?.length || keys.some((key, i) => key !== matching[i])) changed.add(id);
  }
  for (const id of after.keys()) if (!before.has(id)) changed.add(id);
  return changed;
}

// Once anchored to the sender's path, the original is already fixed.
// Compare only the two receipts. Persisted marks still bind both sides.
function sameReceipt(a, b) {
  return a === b || (a && b && a.path === b.path && a.bytes === b.bytes && a.sha256 === b.sha256);
}

function movedByTarget(rows) {
  return new Map(rows.filter(row => row.status === "moved").map(row => [row.after.path, row]));
}

function timeline(previous, current) {
  const before = previous.comparison.rows;
  const changed = changedGroups(before, current.rows);
  const remaining = new Map();
  for (const row of before) remaining.set(anchor(row), row);
  const oldMoves = movedByTarget(before), newMoves = movedByTarget(current.rows);
  const groups = { fresh: [], revised: [], stable: [], ended: [] };
  const inherited = new Set();
  function add(stage, last, now, related) {
    const kept = stage === "stable" && previous.reviewed.has(last.number);
    if (kept) inherited.add(now.number);
    groups[stage].push({ stage, last, now, related, kept });
  }
  for (const now of current.rows) {
    const key = anchor(now), last = remaining.get(key);
    remaining.delete(key);
    if (now.status === "same") {
      if (last.status !== "same") add("ended", last, now);
    } else if (!last || last.status === "same") {
      add("fresh", last, now, !last ? oldMoves.get(now.after.path) : undefined);
    } else {
      const ambiguous = (now.status === "missing" || now.status === "added") &&
        changed.has((now.before ?? now.after).sha256);
      add(!ambiguous && sameReceipt(last.after, now.after) ? "stable" : "revised", last, now);
    }
  }
  for (const last of remaining.values()) add("ended", last, undefined, newMoves.get(last.after.path));
  const counts = Object.fromEntries(Object.entries(groups).map(([key, rows]) => [key, rows.length]));
  return { previous, groups, counts, inherited };
}

export function recheck(state, right) {
  const { left } = state;
  const previous = { left, right: state.right, comparison: state.comparison, reviewed: new Set(state.reviewed) };
  const comparison = compare(left, right);
  const round = timeline(previous, comparison);
  return { left, right, comparison, reviewed: new Set(round.inherited), round };
}

function snapshot({ left, right, comparison, reviewed }) {
  return saveReview(left, right, comparison, reviewed);
}

// Store only one previous receipt. Both comparisons can be recomputed with
// the same sender list. Current decisions include any manual changes since.
export function saveProgress(state) {
  const current = snapshot(state);
  if (!state.round) return current;
  const { right, decisions } = snapshot(state.round.previous);
  return { ...current, format, previous: { right, decisions } };
}

export function openProgress(data) {
  if (data?.format !== format) return loadReview(data);
  if (!Array.isArray(data.decisions) || !Array.isArray(data.previous?.decisions)) {
    throw new Error("请选择包含上次和本次核对标记的补发进度文件。");
  }
  const left = parseList(data.left);
  const current = restoreReview(left, parseList(data.right), data.decisions);
  const previous = restoreReview(left, parseList(data.previous.right), data.previous.decisions);
  return { ...current, round: timeline(previous, current.comparison) };
}
