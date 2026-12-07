// Browser check of the live scopes in the built book (_book/).
//
//   quarto render && node tests/browser/live-figures.mjs [page ...]
//
// For the given pages (default: demos/live-spring.html):
//  - waits until R has run every scope,
//  - drags each figure's first handle in small steps, like a hand would
//    (a drawing board, like the mesh figure's, gets a shape drawn on it
//    instead; figures with neither are only checked), then moves every slider,
//  - checks after each change that every scope shows exactly the code R ran,
//    that equations show the values R formatted, and that changed values are
//    highlighted,
//  - runs each figure's "Full code" in native R (Rscript) and checks that it
//    gives the same outputs and equation values as the browser (with
//    --vanilla, but with the project's renv library, for packages like
//    RTriangle),
//  - prints timings.
// Screenshots go to $SHOTS (default: no screenshots).
import http from "node:http";
import { execFileSync } from "node:child_process";
import { readFile, writeFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, extname, join, normalize } from "node:path";
import { chromium } from "playwright";

const REPO = new URL("../../", import.meta.url).pathname;
const ROOT = join(REPO, "_book");
// The project's package library (renv), so --vanilla R finds the packages
const R_LIBS = execFileSync("Rscript", ["-e", "cat(.libPaths(), sep = ':')"], { cwd: REPO, encoding: "utf8" });
const pages = process.argv.slice(2).length ? process.argv.slice(2) : ["demos/live-spring.html"];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".R": "text/plain", ".ico": "image/x-icon",
  ".woff2": "font/woff2" };

// Minimal static server for _book/
const server = http.createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^(\.\.[/\\])+/, "");
  try {
    const body = await readFile(join(ROOT, path.endsWith("/") ? path + "index.html" : path));
    res.writeHead(200, { "content-type": TYPES[extname(path)] ?? "application/octet-stream" });
    res.end(body);
  } catch {
    res.writeHead(404); res.end();
  }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const work = await mkdtemp(join(tmpdir(), "hn-live-"));

let failures = 0;
const check = (ok, msg) => { console.log(`    ${ok ? "ok  " : "FAIL"} ${msg}`); if (!ok) failures += 1; };

// Everything a scope shows, read from the page
const snapshot = (tab) => tab.evaluate(() => window.hnLive.scopes.map((s) => ({
  id: s.id,
  live: s.el.hnLive && { ...s.el.hnLive, fullCode: s.el.hnLive.fullCode(), stats: undefined },
  shown: s.codeEls.map((c) => c.textContent).join("\n"),
  eqText: s.equationEls.flatMap((e) => [...e.querySelectorAll(".katex-mathml annotation")].map((a) => a.textContent)),
  changed: [...s.codeEls, ...s.equationEls].reduce((n, e) => n + e.querySelectorAll(".hn-changed").length, 0),
  plot: s.figure?.module.plot ? {
    pages: s.el.hnLive?.state?.plot?.pages ?? [],
    drawn: !!s.figureEl?.querySelector("g.hn-rplot-content"),
    size: [Number(s.el.dataset.width ?? 6), Number(s.el.dataset.height ?? 4)],
  } : null,
  error: s.status?.classList.contains("hn-live-error") ? s.status.textContent : "",
  uses: s.uses.map((u) => u.id), runVisible: s.runVisible, runState: s.runState, usesAllDone: s.uses.length > 0 && s.uses.every((u) => u.done),
  // not run yet: inside a run="visible" scope that has not finished, or
  // uses="…" scopes none of which has finished
  notYet: (() => {
    for (let p = s; p; p = p.parent) {
      if (p.runVisible && p.runState !== "done") return true;
      if (p.uses.length && !p.uses.some((u) => u.done)) return true;
    }
    return false;
  })(),
  // Full code: has the code of every scope it uses, and a helper block only
  // when its functions are called there (and always then, for the scopes around)
  fullOk: (() => {
    const fc = s.el.hnLive?.fullCode();
    if (!fc) return "";
    const bad = [];
    for (const u of s.uses) if (!u.blocks.every((b) => fc.includes(b.text()))) bad.push(`misses #${u.id}`);
    const chain = []; for (let p = s; p; p = p.parent) chain.push(p);
    for (const x of window.hnLive.scopes) {
      for (const b of x.blocks.filter((b) => b.helper)) {
        const included = fc.includes(b.text());
        const rest = included ? fc.replace(b.text(), "") : fc;
        const called = b.defines().some((f) => new RegExp(`(^|[^\\w.])${f.replace(/\./g, "\\.")}\\(`).test(rest));
        if (included && !called) bad.push(`has unused helper ${b.defines().join(", ")}`);
        if (!included && called && chain.includes(x)) bad.push(`misses helper ${b.defines().join(", ")}`);
      }
    }
    return bad.join("; ");
  })(),
})));

// Run the full code in native R; return outputs and slot entries as R computes them
async function native(scope) {
  const outs = scope.live.outputs ?? [];
  const slots = Object.keys(scope.live.slots ?? {});
  const file = join(work, `${scope.id}.R`);
  // URLs of this server (e.g. download.file() of a data file) read from
  // _book/ directly: Rscript runs synchronously, so the server cannot answer
  const code = scope.live.fullCode.replaceAll(base, `file://${ROOT}/`);
  // a plot scope: the full code runs with the same device as in the browser
  const run = scope.plot ? [
    `source(${JSON.stringify(join(REPO, "lib/R/plot.R"))})`,
    `.hn_p <- .hn_plot(${JSON.stringify(code)}, globalenv(), ${scope.plot.size.join(", ")})`,
    `for (.hn_s in gsub("(?s)<clipPath.*?</clipPath>", "", .hn_p$pages, perl = TRUE)) cat("plot", ${JSON.stringify(SHAPES.join(" "))} |> strsplit(" ") |> unlist() |> ` +
      `vapply(function(t) lengths(regmatches(.hn_s, gregexpr(paste0("<", t, "[ >]"), .hn_s))), 0), sep = "\t", fill = TRUE)`,
  ] : [code];
  await writeFile(file, [
    ...run,
    `source(${JSON.stringify(join(REPO, "lib/R/tex.R"))})`,
    ...outs.map((o) => `cat("out", format(as.numeric(${o}), digits = 15), sep = "\\t"); cat("\\n")`),
    ...slots.map((k) => {
      const m = k.match(/^(.*?)\s*\|\s*(\d+)\s*$/);
      const [expr, digits] = m ? [m[1], m[2]] : [k, "4"];
      return `cat("slot", t(tex_entries(${expr}, ${digits})), sep = "\\t"); cat("\\n")`;
    }),
  ].join("\n"));
  const lines = execFileSync("Rscript", ["--vanilla", file], { encoding: "utf8", cwd: pageDir, env: { ...process.env, R_LIBS } }).trim().split("\n");
  const rows = lines.map((l) => l.split("\t"));
  return {
    outs: rows.filter((r) => r[0] === "out").map((r) => r.slice(1).map(Number)),
    plots: rows.filter((r) => r[0] === "plot").map((r) => r.slice(1).map(Number).join(" ")),
    slots: rows.filter((r) => r[0] === "slot").map((r) => r.slice(1)),
  };
}

// Drawing elements of an SVG plot, counted by tag (text is left out: label
// thinning depends on font measurements, which differ a little between
// webR and native R)
const SHAPES = ["line", "polyline", "polygon", "path", "rect", "circle"];
// (clip paths are left out too: svglite's clipping bookkeeping differs a
// little between R versions)
const shapeCounts = (svg) => {
  const drawn = svg.replace(/<clipPath[\s\S]*?<\/clipPath>/g, "");
  return SHAPES.map((t) => (drawn.match(new RegExp(`<${t}[ >]`, "g")) ?? []).length).join(" ");
};
const lastPlots = new Map();

const nativeChecked = new Map();   // scope id -> what was compared with native R last time

// expectChanged: scopes whose values (or plot) must have changed;
// expectRerun: plot scopes that ran again (their plot may stay the same)
async function verify(tab, label, { expectChanged = [], expectRerun = [] } = {}) {
  console.log(`  after ${label}:`);
  let waiting = 0;
  for (const s of await snapshot(tab)) {
    if (s.notYet) { waiting += 1; continue; }   // waits to be scrolled to, or for the runs it uses
    if (s.plot) {
      check(s.plot.pages.length > 0 && s.plot.drawn, `#${s.id} plot drawn (${s.plot.pages.length} page(s))`);
      const now = s.plot.pages.join("");
      if (expectChanged.includes(s.id) && !expectRerun.includes(s.id)) check(now !== lastPlots.get(s.id), `#${s.id} plot changed`);
      lastPlots.set(s.id, now);
    }
    if (!s.live) { check(false, `#${s.id} has a result`); continue; }
    check(!s.error, `#${s.id} no errors${s.error ? ": " + s.error : ""}`);
    check(s.shown === s.live.code, `#${s.id} shown code == code R ran`);
    check(!s.fullOk, `#${s.id} full code has what it uses, and only the helpers it calls${s.fullOk ? ": " + s.fullOk : ""}`);
    const entries = Object.values(s.live.slots).flatMap((v) => v.entries);
    check(entries.every((e) => s.eqText.some((t) => t.includes(e))), `#${s.id} equations show R's values (${entries.join(", ")})`);
    if (expectChanged.includes(s.id) && !s.plot && !expectRerun.includes(s.id)) check(s.changed > 0, `#${s.id} ${s.changed} changed value(s) highlighted`);
    const seen = JSON.stringify([s.live.fullCode, s.live.slots, s.live.outputs.map((o) => s.live.state[o]), s.plot?.pages]);
    if ((s.live.outputs.length || entries.length || s.plot) && nativeChecked.get(s.id) !== seen) {
      nativeChecked.set(s.id, seen);
      const r = await native(s);
      const outsOk = s.live.outputs.every((o, i) => {
        const b = [s.live.state[o]].flat(), n = r.outs[i];
        return n && b.length === n.length && b.every((v, j) => Math.abs(v - n[j]) < 1e-9 * (1 + Math.abs(v)));
      });
      const slotsOk = Object.values(s.live.slots).every((v, i) => JSON.stringify(v.entries) === JSON.stringify(r.slots[i]));
      check(outsOk && slotsOk, `#${s.id} full code run in native R gives the same values` +
        (slotsOk ? "" : ` (browser: ${JSON.stringify(Object.values(s.live.slots).map((v) => v.entries))}; native: ${JSON.stringify(r.slots)})`));
      // Plots of run="visible" scopes and of uses="…" scopes can show results
      // collected on the page by other runs (with <<-), which their full code
      // does not run: compare the number of plots only. A uses="…" scope is
      // compared fully when all the scopes it uses have finished.
      if (s.plot && (s.runVisible || (s.uses?.length && !s.usesAllDone))) {
        check(s.plot.pages.length === r.plots.slice(-s.plot.pages.length).length, `#${s.id} native R draws as many plots (${s.plot.pages.length})`);
      } else if (s.plot) {
        const browser = s.plot.pages.map(shapeCounts);
        // the full code may also draw the plots of the scopes around it or
        // of those it uses: compare its own (last) pages
        r.plots = r.plots.slice(-browser.length);
        // equal, except up to 2 more or fewer <line>s: axis ticks can come and
        // go when the data's range differs by rounding (webR's and native R's
        // maths libraries differ in the last bits)
        const same = browser.length === r.plots.length && browser.every((b, i) => {
          const [x, y] = [b, r.plots[i]].map((c) => c.split(" ").map(Number));
          return Math.abs(x[0] - y[0]) <= 2 && x.slice(1).every((v, j) => v === y[j + 1]);
        });
        check(same,
          `#${s.id} native R draws the same plot (shapes by tag: ${browser.join(" | ")}${JSON.stringify(browser) === JSON.stringify(r.plots) ? "" : "; native: " + r.plots.join(" | ")})`);
      }
    }
  }
  if (waiting) console.log(`    (${waiting} scope(s) waiting to be scrolled to, or for the runs they use)`);
}

let pageDir = REPO;
const browser = await chromium.launch();
try {
  for (const page of pages) {
    console.log(page);
    pageDir = join(REPO, dirname(page));
    const tab = await browser.newPage({ viewport: { width: 1200, height: 900 } });
    const errors = [];
    tab.on("pageerror", (e) => errors.push(e.message));
    tab.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    await tab.goto(base + page + "?debug");
    await tab.waitForFunction(() => window.hnLive, null, { timeout: 60000 });
    // the loading animation: there until R, the packages and the .preload
    // scopes are ready, then gone, with the title back at the top of the page
    check(await tab.evaluate(() => !!window.hnLoader), "loading animation shown");
    await tab.evaluate(() => window.hnLive.loaded);
    await tab.waitForFunction(() => !document.querySelector(".hn-loader"), null, { timeout: 5000 }).catch(() => {});
    const top = await tab.evaluate(() => ({ y: window.scrollY, gone: !document.querySelector(".hn-loader") }));
    check(top.gone && top.y === 0, `loading animation removed after ${((await tab.evaluate(() => window.hnLive.stats.loadedMs)) / 1000).toFixed(1)} s, page at the top (scrollY ${top.y})`);
    await tab.evaluate(() => window.hnLive.idle());
    const stats = () => tab.evaluate(() => ({ ...window.hnLive.stats }));
    console.log(`  webR + R helpers loaded in ${((await stats()).initMs / 1000).toFixed(1)} s`);
    await verify(tab, "loading");

    // run="visible" scopes: scroll to each, in page order, and wait until it is done
    const longs = await tab.evaluate(() => window.hnLive.scopes.filter((s) => s.runVisible).map((s) => s.id));
    const state = (id) => tab.evaluate((id) => { const s = window.hnLive.scopes.find((x) => x.id === id); return `${s.runState}${s.partial ? "/partial" : ""}`; }, id);
    if (longs.length && await tab.evaluate(() => window.hnLive.stoppable)) {
      // stopping: start the first one, then scroll away
      const first = longs.find(() => true);
      await tab.locator(`#${first}-figure`).evaluate((e) => e.scrollIntoView({ block: "center" }));
      await tab.waitForFunction((id) => window.hnLive.scopes.find((x) => x.id === id).runState === "running", first, { timeout: 60000, polling: 50 });
      await tab.evaluate(() => window.scrollTo(0, 0));
      await tab.waitForFunction((id) => window.hnLive.scopes.find((x) => x.id === id).runState !== "running", first, { timeout: 3000, polling: 50 }).catch(() => {});
      const st = await state(first);
      if (st === "done") console.log(`    #${first} finished before it could be stopped`);
      else check(st === "pending/partial", `run #${first} stops when scrolled out of view (${st})`);
    }
    for (const id of longs) {
      await tab.locator(`#${id}-figure, #${id} ~ .hn-live-code`).first().evaluate((e) => e.scrollIntoView({ block: "center" }));
      const t0 = Date.now();
      const done = await tab.waitForFunction((id) => {
        const s = window.hnLive.scopes.find((x) => x.id === id);
        return s.runState === "done" || s.status?.classList.contains("hn-live-error");
      }, id, { timeout: 240000, polling: 250 }).then(() => true, () => false);
      check(done, `run #${id} ran to the end (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
    }
    if (longs.length) {
      await tab.evaluate(() => window.hnLive.idle());
      check(await tab.evaluate(() => window.hnLive.stats.frames > 0), "runs sent frames while running");
      await verify(tab, "the runs in view");
    }

    // Drag each figure
    const figures = await tab.$$eval(".hn-live[data-figure]", (els) => els.map((e) => e.id));
    for (const id of figures) {
      const fig = tab.locator(`#${id}-figure`);
      await fig.scrollIntoViewIfNeeded();
      const before = await stats();
      const handle = fig.locator(".hn-pickers circle").first();
      const board = fig.locator(".hn-draw-area");
      if (!(await handle.count()) && !(await board.count())) {
        console.log(`  #${id}: nothing to drag (a view)`);
        continue;
      }
      if (await handle.count()) {
        const box = await handle.boundingBox();
        const x0 = box.x + box.width / 2, y0 = box.y + box.height / 2;
        await tab.mouse.move(x0, y0);
        await tab.mouse.down();
        for (let i = 1; i <= 120; i++) { await tab.mouse.move(x0 - i, y0); await tab.waitForTimeout(16); }
        await tab.mouse.up();
      } else {
        // A drawing board: draw a wobbly closed loop
        const box = await board.boundingBox();
        const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
        const at = (a) => [cx + box.width * 0.3 * Math.cos(a) * (1 + 0.15 * Math.sin(5 * a)), cy + box.height * 0.3 * Math.sin(a)];
        await tab.mouse.move(...at(0));
        await tab.mouse.down();
        for (let i = 1; i <= 100; i++) { await tab.mouse.move(...at(2 * Math.PI * i / 96)); await tab.waitForTimeout(8); }
        await tab.mouse.up();
      }
      await tab.evaluate(() => window.hnLive.idle());
      const after = await stats();
      const ms = after.runMs.slice(before.runMs.length);
      console.log(`  drag #${id}: ${after.requests - before.requests} changes, ${after.runs - before.runs} R runs; ` +
        `R time avg ${(ms.reduce((a, b) => a + b, 0) / ms.length).toFixed(1)} ms, max ${Math.max(...ms).toFixed(1)} ms`);
      await verify(tab, `dragging #${id}`, { expectChanged: [id] });
    }

    // Move each slider in steps, and check that every scope inside its owner reran
    const sliders = await tab.$$eval(".hn-live-slider input", (els) => els.length);
    for (let i = 0; i < sliders; i++) {
      const input = tab.locator(".hn-live-slider input").nth(i);
      await input.scrollIntoViewIfNeeded();
      const before = await stats();
      for (const v of [2.5, 3, 3.5, 4]) {
        await input.evaluate((el, v) => { el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); }, v);
        await tab.waitForTimeout(16);
      }
      await tab.evaluate(() => window.hnLive.idle());
      const after = await stats();
      console.log(`  slider ${i + 1}: ${after.requests - before.requests} changes, ${after.runs - before.runs} R runs ` +
        `(last one ran ${after.lastScopes} scopes)`);
      const inside = await input.evaluate((el) => {
        const owner = window.hnLive.sliders.find((sl) => sl.el === el.closest(".hn-live-slider")).owner;
        const inside = (s) => { for (let p = s.parent; p; p = p.parent) if (p === owner) return true; return false; };
        const visibleRun = (s) => { for (let p = s; p; p = p.parent) if (p.runVisible) return true; return false; };
        return window.hnLive.scopes.filter((s) => inside(s) && s.figure && !visibleRun(s) && !s.uses.length).map((s) => s.id);
      });
      const biggest = Math.max(0, ...after.batches.slice(before.batches.length));
      check(biggest >= 1 + inside.length, `slider reran its scope and the ${inside.length} figure scope(s) inside (${biggest} scopes in one run)`);
      // scopes inside reran; plots that do not depend on the input stay the same
      await verify(tab, `slider ${i + 1}`, { expectChanged: inside, expectRerun: inside });
    }

    // Full code panel opens and shows the full code
    const firstButton = tab.locator(".hn-fullcode-button").last();
    await firstButton.scrollIntoViewIfNeeded();
    await firstButton.click();
    const panel = await tab.locator(".hn-fullcode:not([hidden]) code").first().textContent();
    check(panel.includes("spring_matrix <- function") || panel.length > 0, "full code panel opens");

    check(errors.length === 0, `no page errors${errors.length ? ": " + errors.join(" | ") : ""}`);
    if (process.env.SHOTS) {
      const file = join(process.env.SHOTS, page.replace(/[/.]/g, "_") + ".png");
      await tab.screenshot({ path: file, fullPage: true });
      console.log(`  screenshot: ${file}`);
    }
    await tab.close();
  }
} finally {
  await browser.close();
  server.close();
}
console.log(failures ? `${failures} check(s) failed` : "all checks passed");
process.exit(failures ? 1 : 0);
