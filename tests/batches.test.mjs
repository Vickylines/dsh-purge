import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { chunk, firstBlock, initialSlices, maxSlices, scanBatches } from "../src/scan.mjs";
import { makeList } from "../src/files.mjs";
import { openFiles } from "../web/streams.mjs";

const files = lengths => lengths.map((size, index) => ({
  index, size, name: String(index) + ".bin",
  data: Buffer.alloc(size, index % 256),
}));
const expected = input => makeList(input.map(file => ({
  path: file.name, bytes: file.size, sha256: createHash("sha256").update(file.data).digest("hex"),
})));
const extract = requests => requests.map(({ file, offset, limit }) => ({
  data: file.data.subarray(offset, offset + limit), done: offset + limit >= file.size,
}));

async function measure(lengths) {
  const input = files(lengths);
  const units = [], batches = [];
  const list = await scanBatches(input, value => units.push(value), undefined, requests => {
    const bytes = requests.reduce((total, r) => total + r.limit, 0);
    assert.ok(bytes > 0 && bytes <= chunk);
    assert.ok(requests.length <= maxSlices);
    batches.push(requests);
    return extract(requests);
  });
  assert.deepEqual(list, expected(input));
  const bytes = lengths.reduce((a, b) => a + b, 0);
  assert.deepEqual(units.at(-1), { bytes, done: bytes, total: lengths.length, completed: lengths.length });
  for (const [i, unit] of units.entries()) {
    if (i > 0) {
      assert.ok(unit.completed >= units[i - 1].completed);
      assert.ok(unit.done >= units[i - 1].done);
    }
  }
  return batches;
}

test("the last packet is read exactly once on either side of the limit", async () => {
  for (const count of [0, 1, initialSlices - 1, initialSlices, initialSlices + 1, maxSlices, initialSlices + maxSlices - 1,
    initialSlices + maxSlices, initialSlices + maxSlices + 1, 2 * maxSlices, 2 * maxSlices + 3]) {
    const batches = await measure(Array(count).fill(7));
    assert.equal(batches.length, count ? 1 + Math.ceil(Math.max(0, count - initialSlices) / maxSlices) : 0);
    assert.deepEqual(batches.flat().map(item => item.file.index), Array.from({ length: count }, (_, i) => i));
  }
});

test("mixed batches reuse freed slots and keep large reads within budget", async () => {
  const sizes = Array(2 * maxSlices).fill(7);
  sizes[0] = 2 * chunk + 11;
  sizes[initialSlices] = firstBlock + 1;
  const groups = await measure(sizes);
  assert.equal(groups[0].length, initialSlices);
  assert.ok(groups[0].every(r => r.limit === firstBlock));
  assert.equal(groups[1][0].offset, firstBlock);
  assert.equal(groups[1][0].limit, chunk - firstBlock * (initialSlices - 1));
  assert.equal(groups[1][1].file.index, initialSlices);
  assert.equal(groups[2][1].file.index, initialSlices);
  assert.equal(groups[2][1].offset, firstBlock);
  assert.ok(groups.flat().filter(r => r.file.index === 0).length >= 3);
});

test("a larger wave can switch back to long streams without losing a block", async () => {
  const sizes = Array(initialSlices + maxSlices + 17).fill(1);
  for (let i = initialSlices; i < initialSlices + maxSlices; i++) sizes[i] = firstBlock + i;
  const groups = await measure(sizes);
  assert.deepEqual(groups.map(group => group.length), [initialSlices, maxSlices, maxSlices, 17]);
  assert.ok(groups[2].every(r => r.offset === firstBlock && r.limit === chunk / maxSlices));
});

test("remaining streams share at most 2 MiB, even when the group shrinks", async () => {
  await measure(Array(maxSlices + 1).fill(0));
  const batches = await measure([3, 2 * chunk + 4, 7, 13, 0, chunk - 24, 1, 0]);
  assert.deepEqual(batches.map(batch => batch.map(item => item.file.index)),
    [[0, 1, 2, 3, 4, 5, 6, 7], [1, 5], [1, 5], [1]]);
  assert.deepEqual(batches.map(batch => batch[0].limit), [chunk / 8, chunk / 2, chunk / 2, chunk]);
});

test("a real browser-style reader completes random files, partial blocks, empty and exact-boundary streams", async () => {
  const input = files([0, 1, chunk / 8, chunk, 5 * chunk + 1024, 76, 0, 10]);
  for (const file of input) for (let i = 0; i < file.size; i += 15) file.data[i] = (i * 37) % 251;
  const items = input.map(({ index, name }) => ({ index, name }));
  const source = openFiles(input.map(f => new File([f.data], f.name)), new AbortController().signal);
  const update = [];
  const result = await scanBatches(items, state => update.push(state), undefined, async requests => {
    const answers = await source.read(requests.map(({ file, limit }) => ({ index: file.index, limit })));
    assert.ok(answers.reduce((n, b) => n + b.data.buffer.byteLength, 0) <= chunk);
    return structuredClone(answers, { transfer: answers.map(b => b.data.buffer) });
  });
  await source.close();
  assert.deepEqual(result, expected(input));
  assert.equal(update.at(-1).done, input.reduce((sum, f) => sum + f.size, 0));
});

test("multiple short reads fit in a single transferred block and a final zero-byte read closes it", async () => {
  const blocks = [2, 1, 7];
  let released = false;
  const file = {
    stream() {
      return new ReadableStream({
        type: "bytes",
        pull(controller) {
          if (blocks.length) controller.enqueue(new Uint8Array(blocks.shift()).fill(70));
          else {
            controller.close();
            controller.byobRequest?.respond(0);
            released = true;
          }
        },
      });
    },
  };
  const source = openFiles([file], new AbortController().signal);
  const next = () => source.read([{ index: 0, limit: 5 }]);
  for (let i = 0; i < 2; i++) assert.deepEqual(await next(), [{ data: new Uint8Array(5).fill(70), done: false }]);
  assert.deepEqual(await next(), [{ data: new Uint8Array(), done: true }]);
  assert.ok(released);
  await source.close();
});

test("duplicate paths and excluded entries are resolved before requesting bytes", async () => {
  const input = files([10, 500, 10]);
  input[1].name = ".env";
  const seen = [];
  await scanBatches(input, undefined, undefined, requests => {
    seen.push(...requests.map(r => r.file.index));
    return extract(requests);
  });
  assert.deepEqual(seen, [0, 2]);
  await assert.rejects(scanBatches([...input, input[0]], undefined, undefined, () => assert.fail("unexpected read")), /重复/);
});

test("a mismatched length or cancelled scan never starts another group", async () => {
  const input = files(Array(maxSlices + 4).fill(77));
  await assert.rejects(scanBatches(input, undefined, undefined, requests => {
    const buffers = extract(requests);
    buffers[2].data = buffers[2].data.subarray(1);
    return buffers;
  }), /发生变化/);
  let calls = 0;
  const controller = new AbortController();
  await assert.rejects(scanBatches(input, undefined, controller.signal, requests => {
    calls++;
    controller.abort();
    return extract(requests);
  }), { name: "AbortError" });
  assert.equal(calls, 1);
});

test("cancelling a browser scan closes each unfinished file", async () => {
  const controller = new AbortController();
  const closed = [];
  const source = openFiles([0, 1, 2].map(index => ({
    stream: () => new ReadableStream({ type: "bytes", cancel() { closed.push(index); } }),
  })), controller.signal);
  const reading = source.read([0, 1, 2].map(index => ({ index, limit: 50 })));
  controller.abort();
  await source.close();
  await assert.rejects(reading, { name: "AbortError" });
  assert.deepEqual(closed, [0, 1, 2]);
});
