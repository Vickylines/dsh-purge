// Match the maximum number of ordered, equal tokens. Strip the common
// ends first. A short list of matching positions is cheap to backtrack.
// Dense repeats use a packed score row and a divide-and-conquer split.
function positions(tokens) {
  const index = new Map();
  for (let j = 0; j < tokens.length; j++) {
    const token = tokens[j];
    if (!index.has(token)) index.set(token, []);
    index.get(token).push(j);
  }
  return index;
}

// Each tail holds the smallest ending column for a subsequence of that
// length. Visit columns right to left so a token cannot match twice.
function sparse(left, index, a, b, out) {
  const tails = [];
  for (let i = 0; i < left.length; i++) {
    const columns = index.get(left[i]);
    if (!columns) continue;
    for (let k = columns.length - 1; k >= 0; k--) {
      const j = columns[k];
      let low = 0, high = tails.length;
      while (low < high) {
        const mid = (low + high) >>> 1;
        if (tails[mid].j < j) low = mid + 1;
        else high = mid;
      }
      if (tails[low]?.j !== j) tails[low] = { i, j, parent: tails[low - 1] };
    }
  }
  const start = out.length;
  out.length += tails.length;
  let node = tails.at(-1);
  for (let j = tails.length - 1; j >= 0; j--) {
    out[start + j] = [a + node.i, b + node.j];
    node = node.parent;
  }
}

// One bit per column marks a one-step rise in the prefix LCS length.
// Shift these rises one place and subtract, carrying the borrow across
// 32-bit word boundaries. Each old rise moves to its first possible match.
function prefix(left, right) {
  const index = positions(right);
  const width = Math.ceil(right.length / 32);
  const row = new Uint32Array(width);
  const mask = new Uint32Array(width);
  const dense = new Map();
  for (const token of left) {
    const columns = index.get(token);
    if (!columns) continue;
    let bits = dense.get(token);
    if (!bits) {
      bits = columns.length >= width ? new Uint32Array(width) : mask.fill(0);
      for (const j of columns) bits[j >>> 5] |= 1 << (j & 31);
      if (bits !== mask) dense.set(token, bits);
    }
    let shift = 1, borrow = 0;
    for (let j = 0; j < width; j++) {
      const old = row[j];
      const available = (old | bits[j]) >>> 0;
      const delta = available - ((old << 1 | shift) >>> 0) - borrow;
      row[j] = available & ~delta;
      shift = old >>> 31;
      borrow = delta < 0 ? 1 : 0;
    }
  }
  const result = new Uint32Array(right.length + 1);
  for (let j = 0; j < right.length; j++) {
    result[j + 1] = result[j] + (row[j >>> 5] >>> (j & 31) & 1);
  }
  return result;
}

function splitAt(left, right, mid) {
  const before = prefix(left.slice(0, mid), right);
  const after = prefix(left.slice(mid).reverse(), right.slice().reverse());
  let best = -1, split = 0;
  for (let j = 0; j <= right.length; j++) {
    const score = before[j] + after[right.length - j];
    if (score > best) {
      best = score;
      split = j;
    }
  }
  return split;
}

function middle(left, right, a, b, out) {
  const index = positions(right);
  let matches = 0;
  for (const token of left) matches += index.get(token)?.length ?? 0;
  if (matches === 0) return;
  if (matches <= 4 * (left.length + right.length)) {
    sparse(left, index, a, b, out);
    return;
  }
  const mid = left.length >>> 1;
  const split = splitAt(left, right, mid);
  visit(left.slice(0, mid), right.slice(0, split), a, b, out);
  visit(left.slice(mid), right.slice(split), a + mid, b + split, out);
}

function visit(left, right, a, b, out) {
  let first = 0;
  let n = left.length, m = right.length;
  while (first < n && first < m && left[first] === right[first]) {
    out.push([a + first, b + first]);
    first++;
  }
  while (n > first && m > first && left[n - 1] === right[m - 1]) {
    n--;
    m--;
  }
  if (first < n && first < m) {
    middle(left.slice(first, n), right.slice(first, m), a + first, b + first, out);
  }
  for (let k = 0; k < left.length - n; k++) out.push([a + n + k, b + m + k]);
}

export function align(left, right) {
  const pairs = [];
  visit(left, right, 0, 0, pairs);
  return pairs;
}
