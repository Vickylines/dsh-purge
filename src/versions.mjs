export const textLimit = 2 * 1024 * 1024;

// Offer only the same path with two different contents. An alternative
// name or a same-content group remains a pairing decision in the list.
export function versions(row) {
  const { last, now } = row.event ?? { now: row };
  const source = { label: "交付前", entry: (now ?? last).before };
  const earlier = { label: "上次收到", entry: last?.after };
  const latest = { label: row.event ? "本次收到" : "收到后", entry: now?.after };
  return [[earlier, latest], [source, latest], [source, earlier]].filter(([a, b]) =>
    a.entry && b.entry && a.entry.path === b.entry.path && a.entry.sha256 !== b.entry.sha256);
}
