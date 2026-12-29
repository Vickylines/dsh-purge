import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium, firefox, webkit } from "playwright-core";
import { openProgress, recheck, saveProgress } from "../src/round.mjs";
import { roundCsv } from "../src/round-report.mjs";

const [engine = "chromium", folder = ".preview/redelivery-test", runs = "3", ...pages] = process.argv.slice(2);
if (!pages.length) pages.push("dist/handoff.html");
const base = resolve(folder);
const json = async name => JSON.parse(await readFile(join(base, name), "utf8"));
const target = recheck(openProgress(await json("progress.json")), await json("list.json"));
const saved = saveProgress(target);
const expectedCsv = roundCsv(target);
const browser = await ({ chromium, firefox, webkit })[engine].launch({
  executablePath: engine === "chromium" ? process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH : undefined,
});
const results = [];
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 }, locale: "zh-CN" });
  page.setDefaultTimeout(180000);
  page.on("pageerror", e => errors.push(e.message));
  await page.route(/^https?:/, route => {
    errors.push(route.request().url());
    return route.abort();
  });
  await page.addInitScript(() => {
    const twoFrames = fn => requestAnimationFrame(() => requestAnimationFrame(fn));
    document.addEventListener("change", event => {
      if (event.target.id !== "next-folder" && event.target.id !== "next-list") return;
      const start = performance.now();
      let beats = 0, last = start, gap = 0;
      const frame = () => {
        const t = performance.now();
        gap = Math.max(gap, t - last);
        last = t;
        beats++;
        if (!window.measured) requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
      const loading = document.querySelector("#loading");
      const observer = new MutationObserver(() => {
        if (!loading.hidden) return;
        observer.disconnect();
        const finished = performance.now();
        twoFrames(() => {
          const ms = value => Math.round(value * 10) / 10;
          window.measured = { ready: ms(finished - start), painted: ms(performance.now() - start), frames: beats, gap: ms(gap) };
        });
      });
      observer.observe(loading, { attributeFilter: ["hidden"] });
    }, true);
  });
  async function download(selector) {
    const [file] = await Promise.all([page.waitForEvent("download"), page.locator(selector).click()]);
    return readFile(await file.path(), "utf8");
  }
  for (let run = 1; run <= Number(runs); run++) {
    for (const file of run % 2 ? pages : [...pages].reverse()) {
      for (const mode of ["list", "folder"]) {
        await page.goto(pathToFileURL(resolve(file)).href);
        await page.locator("#review-file").setInputFiles(join(base, "progress.json"));
        await page.locator("#recheck").click();
        const input = page.locator("#next-" + mode);
        const source = mode === "list" ? "list.json" : "received";
        await input.setInputFiles(join(base, source));
        await page.waitForFunction(() => Boolean(window.measured));
        assert.equal(await page.locator("#error").textContent(), "");
        assert.equal(await page.locator("#rows .record").count(), 50);
        assert.deepEqual(JSON.parse(await download("#save")), saved);
        await page.locator("#export").click();
        assert.equal(await download("#round-csv"), expectedCsv);
        const info = { run, page: basename(file), mode, ...await page.evaluate(() => window.measured) };
        console.error(engine, info.run, info.page, info.mode, info.painted, "ms", info.frames, "frames", info.gap, "ms max gap");
        results.push(info);
      }
    }
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ engine, version: browser.version(), files: target.right.files.length,
    bytes: target.comparison.after.bytes, changes: target.comparison.changes,
    inherited: target.round.inherited.size, counts: target.round.counts, results }, null, 2));
} finally {
  await browser.close();
}
