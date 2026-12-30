import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { join, resolve } from "node:path";
import { chromium, firefox, webkit } from "playwright-core";
import { fixture } from "./fixture.mjs";

const [kind = "chromium", file = "dist/handoff.html", images] = process.argv.slice(2);
const url = pathToFileURL(resolve(file)).href;
const browser = await ({ chromium, firefox, webkit })[kind].launch({
  executablePath: kind === "chromium" ? process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH : undefined,
});
const work = await fixture();
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 790 } });
  page.setDefaultTimeout(10000);
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", msg => { if (msg.type() === "error") errors.push(msg.text()); });
  await page.route(/^https?:/, route => {
    errors.push(route.request().url());
    return route.abort();
  });
  const at = selector => page.locator(selector);
  const click = selector => at(selector).click();
  const record = path => at("#rows .record").filter({ has: at(".record-toggle .path").filter({ hasText: path }) });
  const wait = async (selector, value) => page.waitForFunction(
    ([selector, expected]) => document.querySelector(selector)?.textContent.includes(expected), [selector, value]);
  const view = () => at("#text-page .text-cell").first().waitFor();
  const open = async path => {
    const row = record(path);
    const toggle = row.locator(".record-toggle");
    if (await toggle.getAttribute("aria-expanded") !== "true") await toggle.press("Enter");
    const trigger = row.locator(".open-text button");
    await trigger.press("Enter");
    await at("#text-dialog[open]").waitFor();
    return trigger;
  };
  const close = async trigger => {
    await page.keyboard.press("Escape");
    await at("#text-dialog").waitFor({ state: "hidden" });
    await page.waitForFunction(() => document.activeElement.matches(".open-text button"));
    assert.ok(await trigger.evaluate(el => el === document.activeElement));
    assert.equal(await at(".original").count(), 0);
  };
  const save = async selector => {
    const [dl] = await Promise.all([page.waitForEvent("download"), click(selector)]);
    return readFile(await dl.path(), "utf8");
  };
  const capture = async name => {
    if (!images || kind !== "chromium") return;
    await mkdir(images, { recursive: true });
    await page.screenshot({ path: join(images, name + ".png") });
  };
  async function widths(name) {
    for (const width of [1366, 780, 721, 720, 415, 390, 360, 320]) {
      await page.setViewportSize({ width, height: width === 780 ? 420 : 814 });
      const failed = await page.evaluate(() =>
        [...document.querySelectorAll("body, #text-dialog, #text-dialog *")].filter(n =>
          !n.matches("input,.accessible,.text-label") && n.clientWidth && n.scrollWidth > n.clientWidth + 1)
          .map(n => [n.id || n.className, n.clientWidth, n.scrollWidth]));
      assert.deepEqual(failed, [], name + " " + width + ": " + JSON.stringify(failed.slice(0, 5)));
      if (width === 1366 || width === 390) await capture(name + "-" + width);
    }
    await page.setViewportSize({ width: 1366, height: 790 });
  }

  await page.goto(url + "#example");
  await wait("#summary", "9 处差异");
  const first = await open("样点表.csv");
  await view();
  assert.deepEqual(await at("#text-page mark").allTextContents(), ["5", "6"]);
  assert.equal(await page.evaluate(() => document.activeElement.id), "text-close");
  await widths("table");
  await close(first);
  await click("#recheck");
  await wait("#summary", "6 处差异");
  const route = await open("路线.md");
  await view();
  assert.equal(await at("#text-pairs button").count(), 3);
  assert.deepEqual(await at("#text-page mark").allTextContents(), ["灯塔", "码头"]);
  await widths("route");
  await click("#text-pairs button:nth-child(2)");
  await view();
  assert.equal(await at(".old .original").innerText(), "在灯塔集合。");
  assert.match(await at(".new .original").innerText(), /码头/);
  await click("#text-pairs button:last-child");
  await view();
  assert.match(await at(".new .original").innerText(), /灯塔/);
  assert.equal(await at(".old .original").innerText(), "在灯塔集合。");
  await close(route);
  const snapshot = await save("#save");
  assert.doesNotMatch(snapshot, /灯塔|码头|南湾,1/);
  console.log("Sample, changed digits, three comparisons and keyboard return");

  await page.goto(url);
  await page.reload();
  await at("#review-file").setInputFiles(await work.put("resume.json", snapshot));
  await wait("#summary", "6 处差异");
  const previous = await open("路线.md");
  await at("#attach-0").waitFor({ state: "attached" });
  const attach = async (n, which) => {
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), click("#text-inputs .attachment:nth-child(" + (n + 1) + ") button")]);
    await chooser.setFiles(work.path(which + "/路线.md"));
  };
  await attach(0, "redelivery");
  await wait("#text-inputs", "清单中的记录不同");
  assert.equal(await page.evaluate(() => document.activeElement === document.querySelector(".attachment button")), true);
  assert.ok(await at("#text-view").isHidden());
  await attach(1, "redelivery");
  await wait("#text-inputs", "已与清单核对");
  await widths("attach");
  await attach(0, "after");
  await view();
  assert.equal(await page.evaluate(() => document.activeElement.id), "text-page");
  assert.deepEqual(await at("#text-page mark").allTextContents(), ["灯塔", "码头"]);
  await close(previous);
  assert.deepEqual(JSON.parse(await save("#save")), JSON.parse(snapshot));
  const linked = await open("路线.md");
  await view();
  await close(linked);
  console.log("Restored review, mismatched original, two reattachments and saved metadata");

  const pick = async (a, b) => {
    await page.reload();
    for (const [side, value] of [["left", a], ["right", b]]) {
      const path = work.path(side + "/文稿.txt");
      await mkdir(work.path(side), { recursive: true });
      await writeFile(path, value);
      await at("#" + side + " .files-input").setInputFiles(path);
      await at("#loading").waitFor({ state: "hidden" });
    }
    return open("文稿.txt");
  };
  const long = "原样\t<img src=asset onerror=broken()>\u202e\n";
  const fileButton = await pick("a\nb\n" + long + "甲\n".repeat(10), "\ufeffa\r\n界\n" + long + "乙\n".repeat(20));
  await view();
  await wait("#text-status", "文件开头");
  assert.equal(await at("#text-total").innerText(), "/ 4");
  await click("#text-next");
  await wait("#text-status", "第 2 处，换行");
  assert.deepEqual(await at("#text-page mark").allTextContents(), ["LF", "CRLF"]);
  await click("#text-content");
  await wait("#text-total", "/ 2");
  assert.equal(await at(".new mark").first().innerText(), "界");
  await click("#text-content");
  await wait("#text-status", "第 3 处");
  await click("#text-back");
  await wait("#text-status", "第 2 处");
  await click("#text-next");
  await wait("#text-status", "第 3 处");
  assert.equal(await at("#text-page img").count(), 0);
  assert.match(await at("#text-page").innerText(), /U\+202E/);
  await click("#text-spaces");
  assert.match(await at("#text-page").innerText(), /→/);
  await click("#text-next");
  await wait("#text-status", "第 4 处");
  assert.equal(await at("#text-count").innerText(), "本处第 1 / 4 页");
  await widths("lines");
  for (let p = 2; p <= 4; p++) {
    await click("#text-more");
    await wait("#text-count", p + " /");
  }
  assert.match(await at(".new .line-number").last().textContent(), /行号 23$/);
  await click("#text-first");
  await wait("#text-count", "3 /");
  await at("#text-number").fill("1");
  await at("#text-number").press("Enter");
  await wait("#text-status", "文件开头");
  await close(fileButton);
  const documentPreview = await save("#save");
  assert.doesNotMatch(documentPreview, /asset|broken|原样|甲|乙/);

  const bad = await pick("文稿\n", Buffer.from([0x00, 0xff, 0xf0]));
  await wait("#text-inputs", "UTF-8");
  assert.ok(await at("#text-view").isHidden());
  await close(bad);
  assert.deepEqual(errors, []);
  console.log(kind, browser.version(), "local files, newlines, text-only rendering, paging and 32 layouts");
} finally {
  await browser.close();
  await work.close();
}
