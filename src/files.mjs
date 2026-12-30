export const format = "file-list/1";
export const resumeFormat = "handoff-review/1";
export const statuses = {
  changed: "内容改变",
  moved: "路径变化",
  missing: "缺少",
  added: "新增",
  same: "一致",
};
export const ignoredLabels = { personal: "本机配置", generated: "缓存与依赖", link: "链接及特殊文件" };

export function pathOf(value) {
  if (typeof value !== "string" || !value || !value.isWellFormed() || /^[a-z]:/i.test(value) ||
      /[\\\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(value) ||
      value.split("/").some(part => part === "." || part === ".." || !part.trim())) {
    throw new Error("请使用文件夹内的相对路径，目录层级用 / 分隔。");
  }
  return value.normalize("NFC");
}

const generated = new Set([".git", ".svn", ".hg", "node_modules", "__pycache__", ".venv",
  ".ds_store", "thumbs.db", ".cache", "__macosx", ".idea"]);
const personal = new Set([".aws", ".ssh", ".gnupg", ".npmrc", ".pypirc", ".netrc",
  "id_rsa", "id_dsa", "id_ed25519", "id_ecdsa", "credentials.json", "local.properties"]);

// Count an excluded directory once. Neither its name nor its descendants enter a list.
export function exclusion(path) {
  const parts = path.split("/");
  for (const [i, name] of parts.entries()) {
    const p = name.toLowerCase();
    let kind;
    if (generated.has(p) || p.startsWith("._")) kind = "generated";
    if (personal.has(p) || /^\.env(?:\.|$)/.test(p) ||
        /\.(?:pem|p12|pfx|jks|keystore|key|kdbx|mobileprovision)$/.test(p)) kind = "personal";
    if (kind) return { kind, path: parts.slice(0, i + 1).join("/") };
  }
}

export function selection() {
  const ignored = { personal: 0, generated: 0, link: 0 };
  const skipped = new Set();
  const seen = new Set();
  function include(path) {
    const reason = exclusion(path);
    if (!reason) return true;
    if (!skipped.has(reason.path)) {
      ignored[reason.kind]++;
      skipped.add(reason.path);
    }
    return false;
  }
  function accept(path) {
    if (!include(path)) return false;
    if (seen.has(path)) throw new Error("文件路径重复。请选择共同的上层目录，保留每份文件的子目录。");
    seen.add(path);
    return true;
  }
  return { include, accept, ignored };
}

function bytes(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error("请检查清单中的字节数和忽略项数量。");
  return value;
}

function sorted(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function makeList(entries, skip = { personal: 0, generated: 0, link: 0 }) {
  const ignored = Object.fromEntries(Object.keys(ignoredLabels).map(key => [key, bytes(skip?.[key])]));
  const included = selection();
  const sizes = new Map();
  let total = 0;
  const files = entries.map(entry => {
    const path = pathOf(entry?.path);
    if (!included.accept(path)) throw new Error("清单包含本机专用项目。请用当前规则重新生成。");
    const size = bytes(entry.bytes);
    total = bytes(total + size);
    if (typeof entry.sha256 !== "string" || !/^[0-9a-f]{64}$/i.test(entry.sha256)) {
      throw new Error("文件摘要应为 64 位十六进制 SHA-256。");
    }
    const sha256 = entry.sha256.toLowerCase();
    if (sizes.has(sha256) && sizes.get(sha256) !== size) throw new Error("相同摘要对应了不同的文件长度。");
    sizes.set(sha256, size);
    return { path, bytes: size, sha256 };
  }).sort((a, b) => sorted(a.path, b.path));
  return { format, algorithm: "SHA-256", ignored, files };
}

export function parseList(data) {
  if (data?.format !== format || data.algorithm !== "SHA-256" || !Array.isArray(data.files) || !data.ignored) {
    throw new Error("请选择由交付核对台生成的文件清单。");
  }
  return makeList(data.files, data.ignored);
}

export function summarize(list) {
  return {
    count: list.files.length,
    bytes: list.files.reduce((sum, file) => sum + file.bytes, 0),
    ignored: Object.values(list.ignored).reduce((sum, n) => sum + n, 0),
    notices: list.files.filter(f => /(?:^|\/)(?:license|licence|notice|copying)(?:[.-]|$)/i.test(f.path)).length,
  };
}

function byContent(files) {
  const groups = new Map();
  for (const file of files) {
    const id = file.sha256 + "/" + file.bytes;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(file);
  }
  return groups;
}

// Exact paths take priority. Only a unique remaining pair with the same
// length and digest can be displayed as a path change.
export function compare(left, right) {
  const groups = Object.fromEntries(Object.keys(statuses).map(status => [status, []]));
  // makeList orders both sides by normalized path. Only files that
  // remain after this merge need a digest lookup.
  const missing = [], pending = [];
  let j = 0;
  for (const before of left.files) {
    while (j < right.files.length && right.files[j].path < before.path) pending.push(right.files[j++]);
    const after = right.files[j];
    if (after?.path !== before.path) {
      missing.push(before);
      continue;
    }
    const same = before.sha256 === after.sha256 && before.bytes === after.bytes;
    groups[same ? "same" : "changed"].push({ before, after });
    j++;
  }
  while (j < right.files.length) pending.push(right.files[j++]);
  const old = byContent(missing), incoming = byContent(pending);
  for (const [id, before] of old) {
    const after = incoming.get(id) ?? [];
    incoming.delete(id);
    if (before.length === 1 && after.length === 1) {
      groups.moved.push({ before: before[0], after: after[0] });
      continue;
    }
    // Shared references keep a group of n identical files linear in memory.
    for (const file of before) groups.missing.push({ before: file, alternatives: after });
    for (const file of after) groups.added.push({ after: file, alternatives: before });
  }
  for (const files of incoming.values()) {
    for (const after of files) groups.added.push({ after });
  }
  const counts = {};
  const rows = [];
  for (const [status, group] of Object.entries(groups)) {
    counts[status] = group.length;
    const name = row => (row.before ?? row.after).path;
    if (status === "missing" || status === "added") group.sort((a, b) => sorted(name(a), name(b)));
    for (const row of group) {
      row.status = status;
      row.number = rows.length + 1;
      row.delta = (row.after?.bytes ?? 0) - (row.before?.bytes ?? 0);
      rows.push(row);
    }
  }
  const before = summarize(left), after = summarize(right);
  return { before, after, rows, counts, changes: rows.length - counts.same, delta: after.bytes - before.bytes };
}

// A saved decision identifies both file versions, not a row number that could
// be reassigned by filtering, a new sort order or an edited manifest.
export function identity(row) {
  return JSON.stringify([row.before, row.after].map(file => file ? [file.path, file.bytes, file.sha256] : null));
}

export function saveReview(left, right, comparison, reviewed) {
  const decisions = comparison.rows.filter(row => row.status !== "same" && reviewed.has(row.number)).map(identity);
  return { format: resumeFormat, left, right, decisions };
}

export function loadReview(data) {
  if (data?.format !== resumeFormat || !Array.isArray(data.decisions)) {
    throw new Error("请选择交付核对台的进度文件，单份清单可在两侧分别打开。");
  }
  return restoreReview(parseList(data.left), parseList(data.right), data.decisions);
}

export function restoreReview(left, right, decisions) {
  const comparison = compare(left, right);
  const matched = new Map(comparison.rows.filter(row => row.status !== "same").map(row => [identity(row), row.number]));
  const reviewed = new Set(decisions.map(key => matched.get(key)));
  if (reviewed.has(undefined) || reviewed.size !== decisions.length) {
    throw new Error("进度记录与文件清单有冲突，请使用同一次保存的完整文件。");
  }
  return { left, right, comparison, reviewed };
}

export function csvCell(value) {
  const content = String(value);
  const safe = typeof value === "string" && /^\s*[=+@\-＝＋＠－]/u.test(content) ? "'" + content : content;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export function reportCsv(comparison, reviewed = new Set(), withNames = false) {
  const header = ["序号", "变化", "交付前字节", "收到后字节", "增减字节", "复核", "同内容备选数"];
  if (withNames) header.push("交付前路径", "收到后路径", "交付前 SHA-256", "收到后 SHA-256");
  const lines = [header.map(csvCell).join(",")];
  for (const row of comparison.rows) {
    const { before, after, number, status, delta, alternatives } = row;
    const cells = [number, statuses[status], before?.bytes ?? "", after?.bytes ?? "", delta,
      status === "same" ? "" : reviewed.has(number) ? "已核对" : "需复核", alternatives?.length ?? 0];
    if (withNames) cells.push(before?.path ?? "", after?.path ?? "", before?.sha256 ?? "", after?.sha256 ?? "");
    lines.push(cells.map(csvCell).join(","));
  }
  return "\ufeff" + lines.join("\r\n") + "\r\n";
}

export function summaryText(comparison, reviewed = new Set()) {
  const { before, after, counts, changes, delta } = comparison;
  return [
    "交付文件核对",
    "交付前 " + before.count + " 份，收到后 " + after.count + " 份，合计变化 " + (delta > 0 ? "+" : "") + delta + " 字节。",
    Object.entries(statuses).map(([key, label]) => label + " " + counts[key]).join("，") + "。",
    "差异复核 " + reviewed.size + " / " + changes + "。两侧分别略过 " + before.ignored + " 和 " + after.ignored + " 项。",
    "按相对路径、字节数和 SHA-256 比较。",
  ].join("\n");
}
