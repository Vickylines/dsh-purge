// Two generated comparisons. Time from the activate event through the
// first layout of the new rows. Browser startup and folder scans are separate.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { chromium, firefox, webkit } from "playwright-core";
import { fixture } from "../tests/fixture.mjs";

const [engine = "chromium", output] = process.argv.slice(2);
const browser = await ({ chromium, firefox, webkit })[engine].launch({
  executablePath: engine === "chromium" ? process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH : undefined,
});
const work = await fixture();
const records = { engine, version: browser.version(), trials: [] };
const median = values => values.slice().sort((a, b) => a - b)[Math.floor(values.length / 2)];
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 850 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const at = selector => page.locator(selector);
  async function measure(name, left, right, focus, locations) {
    const a = await work.put(name + "/a/样点表.csv", left);
    const b = await work.put(name + "/b/样点表.csv", right);
    await page.goto(new URL("../dist/handoff.html", import.meta.url).href);
    for (const [key, path] of [["left", a], ["right", b]]) {
      await at("#" + key + " .files-input").setInputFiles(path);
      await at("#loading").waitFor({ state: "hidden" });
    }
    await at(".record-toggle").click();
    const result = await page.evaluate(async ({ focus, locations }) => {
      const one = selector => document.querySelector(selector);
      const button = one(".open-text button");
      const box = one("#text-page");
      const times = [];
      async function measureChange(action) {
        const done = new Promise(resolve => {
          const observer = new MutationObserver(() => {
            if (box.children.length === 0) return;
            observer.disconnect();
            if (!box.offsetHeight || !one("#text-page .original")) throw Error("Empty layout");
            resolve(performance.now());
          });
          observer.observe(box, { childList: true });
        });
        const start = performance.now();
        action();
        return (await done) - start;
      }
      const check = (selector, text) => {
        const value = one(selector)?.textContent;
        if (value !== text) throw Error(selector + ": expected " + text + ", got " + value);
      };
      for (let i = 0; i < 8; i++) {
        const open = await measureChange(() => button.click());
        const filter = focus ? await measureChange(() => one("#text-content").click()) : null;
        check("#text-total", "/ " + locations.length);
        const move = [];
        for (const [index, line] of locations.entries()) {
          if (index) move.push(await measureChange(() => one("#text-next").click()));
          check(".text-grid:not(.context) .line-number", "行号 " + line);
          if (focus) {
            check(".old mark", "5");
            check(".new mark", "6");
          } else check(".text-cell mark", "北湾");
        }
        if (i > 0) times.push({ open, filter, move });
        one("#text-close").click();
      }
      return times;
    }, { focus, locations });
    const ms = {
      open: median(result.map(r => r.open)),
      filter: focus ? median(result.map(r => r.filter)) : null,
      next: median(result.flatMap(r => r.move)),
    };
    const bytes = [Buffer.byteLength(left), Buffer.byteLength(right)];
    console.log(name, bytes, ms);
    records.trials.push({ name, bytes, locations, ms, runs: result });
  }

  const locations = [125, 14999, 29983];
  const lines = Array.from({ length: 30000 }, (_, i) =>
    String(i + 1).padStart(5, "0") + ",海岸样带,南湾,午后,15");
  const after = lines.map((v, i) => locations.includes(i + 1) ? v.slice(0, -1) + "6" : v);
  await measure("table", lines.join("\r\n") + "\r\n", after.join("\n") + "\n", true, locations);
  const repeated = "南湾\n".repeat(32767);
  await measure("repeated", "北湾\n" + repeated, repeated + "北湾\n", false, [1, 32768]);
  assert.deepEqual(errors, []);
  if (output) await writeFile(output, JSON.stringify(records, null, 2) + "\n");
} finally {
  await work.close();
  await browser.close();
}
