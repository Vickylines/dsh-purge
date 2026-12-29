import assert from "node:assert/strict";
import { scanFolder } from "../src/node.mjs";
import { chunk } from "../src/scan.mjs";
import { parseList } from "../src/files.mjs";

export async function streamBrowser({ page, work, ready, wait, download, inventory }) {
  const input = page.locator("#left .files-input");
  const current = async () => parseList(JSON.parse(await download("#left .save-list")));
  // Keep a BYOB request open after the first transferred block. Verify
  // the scanner closes that reader before accepting another selection.
  await page.evaluate(() => {
    const stream = File.prototype.stream;
    window.releaseProbe = () => { File.prototype.stream = stream; };
    window.scanProbe = { pulls: 0, cancelled: false };
    File.prototype.stream = function () {
      if (this.name === "interrupted.dat") return new ReadableStream({
        type: "bytes",
        pull(control) {
          window.scanProbe.pulls++;
          if (window.scanProbe.pulls === 1) {
            const request = control.byobRequest;
            request.view.fill(75);
            request.respond(request.view.byteLength);
          }
        },
        cancel() { window.scanProbe.cancelled = true; },
      });
      if (this.name === "unreadable.dat") return new ReadableStream({
        type: "bytes", pull(control) { control.error(new Error("device disconnected")); },
      });
      return stream.call(this);
    };
  });
  try {
    await input.setInputFiles(await work.put("interrupted.dat", "test"));
    await page.waitForFunction(() => window.scanProbe.pulls > 1);
    await page.locator("#cancel").click();
    await ready();
    assert.ok(await page.evaluate(() => window.scanProbe.cancelled));
    assert.deepEqual(await current(), inventory);
    await input.setInputFiles(await work.put("unreadable.dat", "test"));
    await wait("#error", "中断");
    await ready();
    assert.deepEqual(await current(), inventory);
  } finally {
    await page.evaluate(() => window.releaseProbe());
  }

  for (const [name, n] of [["a", 0], ["b", chunk], ["c", 2 * chunk + 19], ["d", 1]]) {
    const bytes = Buffer.alloc(n);
    for (let i = 0; i < n; i += 1951) bytes[i] = (i * 7 + 3) % 251;
    await work.put("boundaries/" + name + ".bin", bytes);
  }
  const folder = work.path("boundaries");
  await page.locator("#left .folder-input").setInputFiles(folder);
  await wait("#left .source-info", "4 份文件");
  await ready();
  assert.deepEqual(await current(), await scanFolder(folder));
  assert.equal(await page.locator("#error").textContent(), "");
  console.log("Reader cancellation after the first block, file I/O interruption, empty and multi-block streams");
}
