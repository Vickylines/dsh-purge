import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium, firefox, webkit } from "playwright-core";
import { compare, loadReview, parseList, reportCsv, summaryText } from "../src/files.mjs";
import { scanFolder } from "../src/node.mjs";
import { fixture } from "./fixture.mjs";
import { roundBrowser } from "./round-browser.mjs";
import { streamBrowser } from "./stream-browser.mjs";

const [engine = "chromium", file, source] = process.argv.slice(2);
const url = file ? pathToFileURL(resolve(file)) : new URL("../dist/handoff.html", import.meta.url);
const browser = await ({ chromium, firefox, webkit })[engine].launch({
  executablePath: engine === "chromium" ? process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH : undefined,
});
const work = await fixture();
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 840 } });
  page.setDefaultTimeout(30000);
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
  await page.route(/^https?:/, route => {
    errors.push(route.request().url());
    return route.abort();
  });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: {
      async writeText(value) {
        if (window.denyCopy) throw new Error("Denied");
        window.buffer = value;
      },
    } });
  });
  const at = selector => page.locator(selector);
  const click = selector => at(selector).click();
  const text = selector => at(selector).textContent();
  const count = () => at("#rows .record").count();
  const wait = async (selector, fragment) => page.waitForFunction(
    ([selector, fragment]) => document.querySelector(selector)?.textContent.includes(fragment), [selector, fragment]);
  const ready = () => at("#loading").waitFor({ state: "hidden" });
  const download = async selector => {
    const [download] = await Promise.all([page.waitForEvent("download"), click(selector)]);
    assert.equal(await download.failure(), null);
    return readFile(await download.path(), "utf8");
  };
  const reset = async () => {
    await click("#clear");
    await click("#yes");
    await at("#start").waitFor({ state: "visible" });
  };
  const before = await scanFolder(work.path("before")), after = await scanFolder(work.path("after"));
  const result = compare(before, after);
  await page.goto(url.href);
  if (source) {
    const expected = await scanFolder(resolve(source));
    await wait("#left .source-info", "随附清单");
    const present = parseList(JSON.parse(await download("#left .save-list")));
    assert.deepEqual(present, expected);
    await at("#right .folder-input").setInputFiles(resolve(source));
    await wait("#summary", "完全一致");
    const received = parseList(JSON.parse(await download("#right .save-list")));
    assert.deepEqual(received, expected);
    await reset();
    await click("#use-supplied");
    assert.equal(await page.evaluate(() => document.activeElement.closest("section").id), "right");
    await reset();
    console.log("Attached inventory and selected folder match:", expected.files.length, "files");
  }
  assert.ok(await at("#swap").isDisabled());
  await click("#example");
  await wait("#summary", "9 处差异");
  assert.equal(await count(), 9);
  assert.ok(await at("#clear").isHidden());
  assert.deepEqual(parseList(JSON.parse(await download("#left .save-list"))), before);
  assert.deepEqual(parseList(JSON.parse(await download("#right .save-list"))), after);
  await at("#row-1").press("Enter");
  assert.match(await text("#detail-1"), /长度相同/);
  assert.deepEqual(await at("#detail-1 .hash").allTextContents(),
    [result.rows[0].before.sha256, result.rows[0].after.sha256]);
  await at("#row-1").press("Space");
  assert.equal(await at("#row-1").getAttribute("aria-expanded"), "false");
  await click("#review-1");
  await click("#pending");
  assert.equal(await count(), 8);
  await click("#review-2");
  assert.equal(await count(), 7);
  assert.equal(await page.evaluate(() => document.activeElement.id), "review-3");
  await click("#pending");
  await click("#review-2");
  assert.match(await text("#subtitle"), /1 \/ 9/);
  await at("#filters button").filter({ hasText: "缺少" }).click();
  assert.equal(await count(), 3);
  assert.equal(await text("#filters [aria-pressed=true]"), "缺少 3");
  await click("#row-5");
  await click("#detail-5 button");
  assert.equal((await at("#query").inputValue()).length, 64);
  assert.equal(await count(), 3);
  assert.equal(await at("#rows .added").count(), 1);
  await at("#query").fill("礁石");
  assert.equal(await count(), 1);
  await click("#review-3");
  await at("#query").clear();
  await click("#swap");
  assert.match(await text("#subtitle"), /2 \/ 9.*减少 12/);
  assert.ok(await at("#review-3").isChecked());
  await click("#swap");
  assert.ok(await at("#review-1").isChecked());
  const review = await download("#save");
  const reviewed = new Set([1, 3]);
  assert.deepEqual(loadReview(JSON.parse(review)).reviewed, reviewed);
  await click("#export");
  const digest = summaryText(result, reviewed);
  assert.equal(await text("#abstract"), digest);
  await click("#copy");
  await wait("#copy-status", "已复制");
  assert.equal(await page.evaluate(() => window.buffer), digest);
  assert.equal(await download("#csv"), reportCsv(result, reviewed));
  await click("#export");
  await page.evaluate(() => { window.denyCopy = true; });
  await click("#copy");
  await at("#manual-copy").waitFor();
  assert.equal(await at("#manual-copy").inputValue(), digest);
  await click("#names");
  assert.equal(await download("#csv"), reportCsv(result, reviewed, true));
  await click("#export");
  assert.ok(!await at("#names").isChecked());
  await page.keyboard.press("Escape");
  await click("#demo");
  assert.ok(await at("#start").isVisible());
  console.log("Sample, keyboard, grouping, filters, swap, manifests, progress, summary and CSV");

  const progress = await work.put("progress.json", review);
  const broken = await work.put("broken.json", "{");
  const first = await work.put("before.json", JSON.stringify(before));
  await at("#review-file").setInputFiles(progress);
  await wait("#subtitle", "2 / 9");
  await click("#demo");
  await wait("#demo", "退出示例");
  await at("#left .list-input").setInputFiles(broken);
  await click("#yes");
  await wait("#error", "JSON");
  assert.equal(await text("#demo"), "退出示例");
  await click("#demo");
  assert.match(await text("#subtitle"), /2 \/ 9/);
  await at("#left .list-input").setInputFiles(first);
  await click("#no");
  assert.ok(await at("#review-1").isChecked());
  await click("#clear");
  await page.keyboard.press("Escape");
  assert.match(await text("#subtitle"), /2 \/ 9/);
  await reset();
  console.log("Saved progress, replacement declined, invalid JSON and return from the sample");
  await roundBrowser({ page, work, progress, broken, reset, download, wait });

  await click("#demo");
  await wait("#demo", "退出示例");
  await at("#right .folder-input").setInputFiles(work.path("after"));
  await wait("#summary", "收到后的文件");
  assert.equal(await text("#demo"), "打开示例");
  assert.equal(await count(), 10);
  assert.deepEqual(parseList(JSON.parse(await download("#right .save-list"))), after);
  await at("#left .list-input").setInputFiles(first);
  await wait("#summary", "9 处差异");
  assert.equal(await download("#save").then(s => loadReview(JSON.parse(s)).reviewed.size), 0);
  await at("#left .folder-input").setInputFiles(work.path("after"));
  await wait("#summary", "完全一致");
  assert.equal(await at("#rows .same").count(), 10);
  await reset();
  console.log("Directories and list files agree with the Node scanner");

  const data = Buffer.alloc(2 * 1024 * 1024 + 47, 17);
  const bin = await work.put("big.dat", data);
  const skipped = await work.put(".env.local", "demo");
  await at("#left .files-input").setInputFiles([bin, skipped]);
  await wait("#left .source-info", "本机配置 1");
  const inventory = parseList(JSON.parse(await download("#left .save-list")));
  assert.deepEqual(inventory.files, [{
    path: "big.dat", bytes: data.length, sha256: createHash("sha256").update(data).digest("hex"),
  }]);
  // Cancel in the same browser task. No dependence on the worker's speed.
  await page.evaluate(() => {
    const input = document.querySelector("#left .files-input");
    const transfer = new DataTransfer();
    transfer.items.add(new File(["new"], "other.txt"));
    input.files = transfer.files;
    input.dispatchEvent(new Event("change"));
    queueMicrotask(() => document.getElementById("cancel").click());
  });
  await wait("#message", "已取消");
  await ready();
  assert.deepEqual(parseList(JSON.parse(await download("#left .save-list"))), inventory);
  await streamBrowser({ page, work, ready, wait, download, inventory });
  await reset();
  console.log("Chunked read, omitted configuration and cancellation");

  const many = Array.from({ length: 52 }, (_, i) => ({
    name: "item-" + String(i).padStart(2, "0") + ".txt",
    mimeType: "text/plain", buffer: Buffer.from(String(i)),
  }));
  await at("#left .files-input").setInputFiles(many);
  await wait("#counter", "52 条");
  assert.equal(await count(), 50);
  await click("#next");
  assert.equal(await count(), 2);
  assert.equal(await page.evaluate(() => document.activeElement.id), "row-51");
  await click("#prev");
  assert.equal(await count(), 50);
  await reset();
  await page.setViewportSize({ width: 320, height: 740 });
  await click("#example");
  await wait("#summary", "9 处差异");
  assert.ok(await at("#sources").isHidden());
  await click("#source-switch");
  assert.ok(await at("#sources").isVisible());
  await click("#source-switch");
  await click("#row-1");
  for (const width of [320, 390, 720, 721, 980, 1366]) {
    await page.setViewportSize({ width, height: 740 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    assert.equal(await at("#sources").isVisible(), width > 720);
  }
  await ready();
  assert.deepEqual(errors, []);
  console.log(engine, browser.version(), "passed, including paging and six viewport sizes");
} catch (error) {
  if (errors.length) console.error(errors);
  throw error;
} finally {
  await browser.close();
  await work.close();
}
