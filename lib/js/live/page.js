// Live scopes on a page (HTML produced by filters/live.lua).
//
//   <div class="hn-live" id=… [data-figure] [data-colors]></div>   start of a scope
//     <div class="hn-live-figure"></div>                              if data-figure
//     <div class="hn-live-code [hn-live-hidden]"> …<pre><code>…R…</code></pre>… </div>
//     <div class="hn-live-eq" data-template="…">…</div>
//     <div class="hn-live-slider" data-input="k" data-min data-max data-step>label</div>
//     <div class="hn-live-status"></div>
//   <div class="hn-live-end"></div>                                   end of the scope
//
// Scopes are marked by start and end markers rather than wrapping elements,
// so headings inside a scope stay ordinary sections (table of contents,
// numbering). Scopes nest by the order of the markers in the page.
//
// Scopes: each scope's R environment has the enclosing scope's environment
// as its parent, so code inside sees the variables of the code around it. All
// R blocks of a scope run in page order, in one environment.
//
// Inputs: a figure's `inputs` and a slider's `input` name a variable that is
// assigned a numeric literal (`k <- 2`) or a vector of them (`x <- c(1, 2)`,
// e.g. a drawn shape; the figure passes an array). The literal belongs to the nearest
// scope, going outwards, that assigns it (for a slider outside all scopes:
// the only scope on the page that assigns it). Changing an input reruns its
// scope and every scope inside it, parents first; nothing else runs.
//
// One evaluation at a time: while R is busy, new requests are collected and
// run together afterwards, so R never falls behind the reader's hand.
//
// Figure modules (lib/js/figures/<name>.js) export:
//   inputs   variables the figure changes      outputs  R expressions it needs (numbers)
//   colors   { name: "pen1" }
//   draw(svg, state, opts), interact(svg, state, onChange, opts)
// The figure state uses the R names: { x1, L0, F }. opts = { inputs, outputs,
// data } (data: the div's attributes, for figure-specific settings).
// Optional: inputsFor(data) (inputs from the div's attributes), and
// plot = true: the scope's code runs with an R graphics device open (its
// size: width, height in inches), and state.plot = { coords, pages } holds
// the SVG of each plot (lib/R/plot.R; the rplot figure, `.live .plot`).
// A plot scope needs svglite, which is installed but left out of "Full code".
//
// Running when in view: a scope with run="visible" runs on its own, when it
// is in view: it starts when it scrolls into view and is stopped when it
// leaves, or when anything else on the page needs R (it is then run again
// from the start once R is free and it is visible). A finished run is not
// repeated until its code or an enclosing scope changes.
//
// refresh(plot) (lib/R/live.R), in any scope: while the code runs, it sends
// frames (the scope's plot and equation values) through a BroadcastChannel,
// and asks the book's service worker (isolation.js) whether to stop. The
// page stops a run when the data it depends on change (and a run="visible"
// scope when it leaves the view, or anything else needs R). Without a service
// worker, runs cannot be stopped and run to the end.
//
// Tags and uses: classes on a scope (`.solver`) are tags. uses="#id .tag"
// names scopes whose results this one shows (collected with `<<-` into an
// enclosing scope): it runs only after one of them has finished, and again
// after each one finishes. Its "Full code" includes their code (with the
// scopes around them).
//
// Loading (`.preload` on a scope): the page opens with a loading animation
// (loader.js) that stays until R has started, every package the page needs
// is installed and loaded, and every .preload scope has run. Mark the
// expensive start with it (downloads, library() calls). A .preload scope
// runs in an R call of its own, before the scopes inside it.
//
// Helper blocks (```{.r .hidden .helper}): in "Full code" only when some
// code there calls a function they define. The book's helpers
// (lib/R/helpers/, loaded on every page): in "Full code", each function the
// code calls (and those it calls), unless the page defines it itself.
//
// With ?debug in the page URL, timings are shown under each figure.
import { d3 } from "../kit/index.js";
import { getWebR, installPackages } from "./webr.js";
import { createLiveCode } from "./livecode.js";
import { createLiveEquation } from "./liveeq.js";
import { createSlider } from "./slider.js";
import { addFullCode } from "./fullcode.js";
import { ensureIsolation, controlUrl, setStopFlag, bookRoot } from "./isolation.js";

const STOPPED = "\u0001stopped";   // .hn_stopped in lib/R/live.R

const DEBUG = new URLSearchParams(location.search).has("debug");

const list = (s) => (s ?? "").split(/[\s,]+/).filter(Boolean);
const colorClass = (v) => (v.startsWith("hn-q-") ? v : `hn-q-${v}`);
const colorMap = (obj) => Object.fromEntries(Object.entries(obj ?? {}).map(([k, v]) => [k, colorClass(v)]));
const parseColors = (s) => colorMap(Object.fromEntries(list(s).map((c) => c.split(":"))));
const rStr = (s) => JSON.stringify(s);   // JSON string escapes are valid in R
const rVec = (xs, conv) => (xs.length ? `c(${xs.map(conv).join(", ")})` : "character(0)");

// siteUrl: the book's site-url. Strings in the code that start with it (e.g.
// download.file() of a data file) are rebased to where the book is served,
// in the shown and the executed code alike, so previews work too.
export async function mountPage({ siteUrl = "" } = {}) {
  // The book's service worker: cross-origin isolation, and stop flags for
  // running code (reloads the page once on the first visit)
  const isolation = await ensureIsolation();
  // ---- 1. The scope tree, figures, equations, sliders (no R needed yet)
  // querySelectorAll returns elements in page order, so a stack of open
  // scopes tells which scope each element belongs to.
  const scopes = [];
  const sliderEls = [];
  const stack = [];
  for (const el of document.querySelectorAll(
    ".hn-live, .hn-live-end, .hn-live-figure, .hn-live-status, .hn-live-code pre code, .hn-live-eq, .hn-live-slider")) {
    const s = stack.at(-1) ?? null;
    const is = (c) => el.classList.contains(c);
    if (is("hn-live")) {
      const scope = {
        el, id: el.id, parent: s, children: [], blocks: [], codeEls: [], equationEls: [],
        literals: new Set(), inputs: new Set(), values: {}, colors: {}, inputColors: {},
        figure: null, figureEl: null, status: null,
      };
      s?.children.push(scope);
      scopes.push(scope);
      stack.push(scope);
    } else if (is("hn-live-end")) stack.pop();
    else if (is("hn-live-slider")) sliderEls.push([el, s]);
    else if (!s) continue;
    else if (is("hn-live-figure")) s.figureEl = el;
    else if (is("hn-live-status")) s.status = el;
    else if (is("hn-live-eq")) s.equationEls.push(el);
    else s.codeEls.push(el);
  }
  // The loading animation (loader.js, inlined by the filter): ends once R,
  // the page's packages and its .preload scopes are ready (see `loaded` below)
  const loader = window.hnLoader;
  if (!scopes.length) { loader?.done(); return; }
  const ancestry = (s) => { const out = []; for (; s; s = s.parent) out.unshift(s); return out; };

  const say = (s, html, cls = "") => {
    if (!s.status) return;
    s.status.innerHTML = html;
    s.status.className = `hn-live-status ${cls}`;
  };
  const fail = (s, msg) => say(s, escapeText(msg), "hn-live-error");

  // Initial values straight from the code text, so figures and sliders can
  // be shown (and dragged) before R has loaded. R's parser takes over later.
  const textLiteral = (s, name) => {
    for (const scope of ancestry(s).reverse()) {
      for (const el of scope.codeEls) {
        const m = el.textContent.match(new RegExp(`(?:^|[\\s;{])${name}\\s*(?:<-|=)\\s*(-?[0-9.]+(?:[eE][+-]?[0-9]+)?)`));
        if (m) return Number(m[1]);
        const v = el.textContent.match(new RegExp(`(?:^|[\\s;{])${name}\\s*(?:<-|=)\\s*c\\(([-0-9.eE,\\s]*)\\)`));
        if (v) return v[1].split(",").map((t) => t.trim()).filter(Boolean).map(Number);
      }
    }
    return undefined;
  };

  // Figures
  const early = [];   // inputs changed before R was ready: [scope, name, value]
  let runtime = null;
  await Promise.all(scopes.filter((s) => s.el.dataset.figure).map(async (s) => {
    const name = s.el.dataset.figure;
    try {
      const module = await import(new URL(`../figures/${name}.js`, import.meta.url));
      const svg = d3.select(s.figureEl).append("svg");
      const inputs = s.el.dataset.inputs ? list(s.el.dataset.inputs)
        : (module.inputsFor?.(s.el.dataset) ?? module.inputs ?? []);
      const outputs = s.el.dataset.outputs ? list(s.el.dataset.outputs) : (module.outputs ?? []);
      const state = Object.fromEntries(inputs.map((n) => [n, textLiteral(s, n)]));
      // Options for the module: the input and output names, and the div's
      // other attributes (e.g. figure-specific settings)
      const opts = { inputs, outputs, data: { ...s.el.dataset } };
      const fig = { module, svg, inputs, outputs, state, opts, drag: null };
      s.figure = fig;
      module.draw(svg, state, opts);
      fig.drag = module.interact(svg, state, (next) => {
        for (const n of inputs) fig.state[n] = next[n];
        module.draw(svg, fig.state, opts);         // move at once, with the last known outputs
        setInputs(s, Object.fromEntries(inputs.filter((n) => next[n] !== undefined).map((n) => [n, next[n]])));
      }, opts);
    } catch (e) {
      fail(s, `Figure "${name}": ${e.message}`);
    }
  }));

  // Sliders
  const sliders = sliderEls.map(([el, scope]) => {
    const name = el.dataset.input;
    const value = scope ? textLiteral(scope, name)
      : scopes.map((s) => textLiteral(s, name)).find((v) => v !== undefined);
    const slider = { el, name, scope, owner: null };
    slider.ui = createSlider(el, {
      name, value, min: Number(el.dataset.min ?? 0), max: Number(el.dataset.max ?? 10),
      step: Number(el.dataset.step ?? 0.1), color: el.dataset.color ? colorClass(el.dataset.color) : "",
      onInput: (v) => { if (slider.owner) setInput(slider.owner, name, v, true); else early.push([slider, name, v]); },
    });
    return slider;
  });

  function setInput(scope, name, value, direct = false) {
    if (!runtime) { if (!direct) early.push([scope, name, value]); return; }
    const owner = direct ? scope : scope.owners?.[name];
    if (!owner) return;
    owner.values[name] = value;
    runtime.invalidate(owner);
  }

  // Several inputs of one figure at once: each owner scope reruns once
  function setInputs(scope, values) {
    if (!runtime) { for (const [n, v] of Object.entries(values)) early.push([scope, n, v]); return; }
    const owners = new Set();
    for (const [n, v] of Object.entries(values)) {
      const owner = scope.owners?.[n];
      const same = Array.isArray(v) ? JSON.stringify(v) === JSON.stringify(owner?.values[n]) : owner?.values[n] === v;
      if (owner && !same) { owner.values[n] = v; owners.add(owner); }
    }
    owners.forEach((o) => runtime.invalidate(o));
  }

  // ---- 2. R: tokenize the code, install packages, resolve inputs
  for (const s of scopes) if (s.figure || s.equationEls.length) say(s, "Loading R in your browser…");
  const rebase = siteUrl && siteUrl !== bookRoot ? (str) => (str.startsWith(siteUrl) ? bookRoot + str.slice(siteUrl.length) : str) : null;
  let webR;
  try {
    webR = await getWebR();
    for (const s of scopes) {
      for (const el of s.codeEls) {
        const block = await createLiveCode(webR, el, { rebase });
        block.helper = !!el.closest(".hn-live-helper");
        s.blocks.push(block);
        block.literals().forEach((n) => s.literals.add(n));
      }
    }
  } catch (e) {
    for (const s of scopes) fail(s, `Could not start R: ${e.message}`);
    loader?.done();
    throw e;
  }
  // The book's helpers (lib/R/helpers/): those the code calls, and those
  // these call, minus functions the page defines itself
  const helpers = new Map((webR.hnHelpers ?? []).map((h) => [h.name, h]));
  const helpersFor = (calls, defined = new Set()) => {
    const out = new Set();
    const todo = [...calls];
    while (todo.length) {
      const name = todo.pop();
      const h = helpers.get(name);
      if (!h || out.has(h) || defined.has(name)) continue;
      out.add(h);
      todo.push(...h.calls);
    }
    return [...helpers.values()].filter((h) => out.has(h));   // in the order of lib/R/helpers/
  };
  // Highlighted code of the helpers this page uses (for "Full code")
  for (const h of helpersFor(scopes.flatMap((s) => s.blocks.flatMap((b) => b.calls())))) {
    const el = document.createElement("code");
    el.textContent = h.text;
    h.block = await createLiveCode(webR, el);
  }
  const stats = { initMs: webR.hnInitMs, packagesMs: 0, requests: 0, runs: 0, merged: 0, runMs: [], frames: 0, batches: [] };
  // run="visible", tags (the scope's own classes) and uses="#id .tag"
  for (const s of scopes) {
    s.runVisible = s.el.dataset.run === "visible";
    s.tags = [...s.el.classList].filter((c) => !c.startsWith("hn-"));
    s.refreshes = s.blocks.some((b) => b.calls().includes("refresh"));
    s.preload = s.tags.includes("preload");
    s.usedBy = [];
  }
  for (const s of scopes) {
    s.uses = [];
    for (const sel of list(s.el.dataset.uses)) {
      const found = sel.startsWith("#") ? scopes.filter((x) => x.id === sel.slice(1))
        : sel.startsWith(".") ? scopes.filter((x) => x.tags.includes(sel.slice(1))) : [];
      if (!found.length) say(s, escapeText(`uses="${s.el.dataset.uses}": no scope matches ${sel}`), "hn-live-error");
      for (const u of found) if (u !== s && !s.uses.includes(u)) { s.uses.push(u); u.usedBy.push(s); }
    }
  }
  // Packages: a scope needs those of its own code and of the scopes around
  // it. Only scopes that need a package wait for it; the others run at once.
  // Data files (files="data/S.txt" on a scope, relative to the page) are
  // needed like packages: fetched and copied into webR's file system, at the
  // same path relative to R's working directory.
  for (const s of scopes) {
    const own = s.blocks.flatMap((b) => b.packages());
    own.push(...helpersFor(s.blocks.flatMap((b) => b.calls())).flatMap((h) => h.packages));
    s.files = [...new Set([...(s.parent?.files ?? []), ...list(s.el.dataset.files)])];
    s.explicit = [...new Set([...(s.parent?.explicit ?? []), ...own])];   // what the code itself needs
    s.needs = [...new Set([...(s.parent?.needs ?? []), ...own, ...(s.figure?.module.plot ? ["svglite"] : []),
      ...s.files.map((f) => `file:${f}`)])];
  }
  const loadFile = async (path) => {
    const res = await fetch(new URL(path, location.href));
    if (!res.ok) throw new Error(`${path}: ${res.status}`);
    const data = new Uint8Array(await res.arrayBuffer());
    const home = await (await webR.evalR("getwd()")).toString();
    let dir = home;
    for (const part of path.split("/").slice(0, -1)) {
      dir += `/${part}`;
      try { await webR.FS.mkdir(dir); } catch { /* exists */ }
    }
    await webR.FS.writeFile(`${home}/${path}`, data);
    return [];
  };
  const ready = new Set(), failed = new Set();
  const installed = new Set();   // had to be installed in webR: a reader may need them too
  const isReady = (s) => s.needs.every((p) => ready.has(p));
  const packagesStart = performance.now();
  const needed = [...new Set(scopes.flatMap((s) => s.needs))];
  const packages = needed.filter((p) => !p.startsWith("file:"));
  if (packages.length) loader?.say(`Installing ${packages.join(", ")}…`);
  const jobs = needed.map((p) =>
    (p.startsWith("file:") ? loadFile(p.slice(5)) : installPackages(webR, [p])).then((names) => {
      names.forEach((n) => installed.add(n));
      ready.add(p);
      stats.packagesMs = Math.max(stats.packagesMs, performance.now() - packagesStart);
      for (const s of scopes) if (s.waiting && isReady(s)) { s.waiting = false; runtime?.invalidate(s); }
    }, (e) => {
      failed.add(p);
      for (const s of scopes) {
        if (!s.needs.includes(p)) continue;
        s.waiting = false;
        fail(s, p.startsWith("file:") ? `Could not load the file ${e.message}` : `Could not install the R package ${p}: ${e.message}`);
        s.preloaded = true;   // it can't run: the loading animation doesn't wait for it
      }
      runtime?.settle();
      checkLoaded();
    }));

  // Loaded (the loading animation ends): every package is installed and
  // loaded (loadNamespace: library() in the code then only attaches it),
  // and every .preload scope has run (with or without an error). .preload
  // scopes that run only when visible or after the scopes they use don't count.
  const preloads = scopes.filter((s) => s.preload && !ancestry(s).some((a) => a.runVisible || a.uses.length));
  let namespacesLoaded = false, isLoaded = false, resolveLoaded;
  const loaded = new Promise((r) => { resolveLoaded = r; });
  function checkLoaded() {
    if (isLoaded || !namespacesLoaded || preloads.some((s) => !s.preloaded)) return;
    isLoaded = true;
    stats.loadedMs = performance.now();   // since the page started loading
    loader?.done();
    resolveLoaded();
  }
  Promise.allSettled(jobs).then(async () => {
    const pkgs = packages.filter((p) => ready.has(p));
    if (pkgs.length) {
      loader?.say(`Loading ${pkgs.join(", ")}…`);
      try { await webR.evalRVoid(`for (p in ${rVec(pkgs, rStr)}) loadNamespace(p)`); } catch { /* shown when the code calls it */ }
    }
    namespacesLoaded = true;
    if (preloads.some((s) => !s.preloaded)) loader?.say("Running the first code…");
    checkLoaded();
  });

  const lookup = (s, name) => { for (; s; s = s.parent) if (s.literals.has(name)) return s; return null; };
  const bindInput = (from, name, color) => {
    const owner = lookup(from, name);
    if (!owner) throw new Error(`no scope around this one assigns a number to "${name}" (like ${name} <- 1)`);
    owner.inputs.add(name);
    if (color) owner.inputColors[name] ??= color;
    return owner;
  };
  for (const s of scopes) {
    if (!s.figure) continue;
    s.owners = {};
    const colors = colorMap(s.figure.module.colors);
    try { for (const n of s.figure.inputs) s.owners[n] = bindInput(s, n, colors[n]); }
    catch (e) { fail(s, e.message); s.figure = null; }
  }
  for (const sl of sliders) {
    try {
      if (sl.scope) sl.owner = bindInput(sl.scope, sl.name, sl.ui.color);
      else {
        const owners = scopes.filter((s) => s.literals.has(sl.name));
        if (owners.length !== 1) throw new Error(`${owners.length} scopes assign "${sl.name}"; put the slider inside one of them`);
        sl.owner = owners[0];
        sl.owner.inputs.add(sl.name);
        if (sl.ui.color) sl.owner.inputColors[sl.name] ??= sl.ui.color;
      }
    } catch (e) {
      sl.ui.error(e.message);
    }
  }

  // Colors: inherited from enclosing scopes, plus the scope's own and its figure's
  for (const s of scopes) {   // document order: parents before children
    s.colors = {
      ...(s.parent?.colors ?? {}), ...s.inputColors,
      ...colorMap(s.figure?.module.colors), ...parseColors(s.el.dataset.colors),
    };
  }
  for (const s of scopes) {
    for (const b of s.blocks) b.bind([...s.inputs], s.colors);
    Object.assign(s.values, ...s.blocks.map((b) => b.values()));
    s.equations = s.equationEls.map((el) => createLiveEquation(el, el.dataset.template, { colors: s.colors }));
  }
  for (const [where, name, value] of early) {
    const owner = where.ui ? where.owner : where.owners?.[name];
    if (owner) owner.values[name] = value;
  }

  // ---- 3. Full code buttons
  // The code of a scope and the scopes around it, plus (uses="…") the scopes
  // it uses with the scopes around them, all in page order. Helper blocks
  // only if their functions are called there.
  const fullChain = (s) => {
    const chain = new Set(ancestry(s));
    for (const u of s.uses) ancestry(u).forEach((a) => chain.add(a));
    return scopes.filter((x) => chain.has(x));
  };
  const fullBlocks = (chain) => {
    const blocks = chain.flatMap((c) => c.blocks);
    const keep = new Set(blocks.filter((b) => !b.helper));
    for (let grew = true; grew;) {
      grew = false;
      const called = new Set([...keep].flatMap((b) => b.calls()));
      for (const b of blocks) if (!keep.has(b) && b.defines().some((f) => called.has(f))) { keep.add(b); grew = true; }
    }
    return blocks.filter((b) => keep.has(b));
  };
  const fullCode = (s) => {
    const chain = fullChain(s);
    const blocks = fullBlocks(chain);
    // the book's helpers its code calls, grouped by file
    const used = helpersFor(blocks.flatMap((b) => b.calls()), new Set(blocks.flatMap((b) => b.defines())));
    const files = [...new Set(used.map((h) => h.file))];
    const helperCode = (fmt, comment) => files.map((f) =>
      [comment(`# From the book's helpers (lib/R/helpers/${f})`), ...used.filter((h) => h.file === f).map(fmt)].join("\n\n"));
    const header = ["# Full code of this example: runs as is in R."];
    const pkgs = [...new Set(chain.flatMap((c) => c.explicit))].filter((p) => installed.has(p));
    if (pkgs.length) header.push(`# Needs: install.packages(${pkgs.length > 1 ? `c(${pkgs.map(rStr).join(", ")})` : rStr(pkgs[0])})`);
    for (const f of new Set(chain.flatMap((c) => c.files))) header.push(`# Needs the file ${f} in R's working directory: ${new URL(f, location.href).href}`);
    const pre = [];
    if (blocks.some((b) => b.calls().includes("refresh"))) {
      pre.push("# In the book, refresh() redraws the page while a loop runs; here it does nothing.",
        "refresh <- function(plot) invisible(NULL)");
    }
    const code = (fmt) => blocks.map(fmt).filter(Boolean).join("\n\n");
    const co = (t) => `<span class="co">${escapeText(t)}</span>`;
    return {
      text: [header.join("\n"), ...(pre.length ? [pre.join("\n")] : []),
        ...helperCode((h) => h.text, (t) => t), code((b) => b.text())].join("\n\n") + "\n",
      html: [header.map(co).join("\n"),
        ...(pre.length ? [`${co(pre[0])}\n${escapeText(pre[1])}`] : []),
        ...helperCode((h) => h.block?.html({ live: false }) ?? escapeText(h.text), co),
        code((b) => b.html({ live: false }))].join("\n\n"),
    };
  };
  const panels = [];
  for (const s of scopes) {
    s.codeEls.forEach((el) => {
      if (el.closest(".hn-live-hidden")) return;
      panels.push(addFullCode(el, () => fullCode(s)));
    });
  }

  // ---- 4. Running
  const pageId = Math.random().toString(36).slice(2, 10);
  const channel = `hn-frames-${pageId}`;
  const visible = new Set();
  const runStatus = (s, state, info = "") => {
    const text = {
      pending: s.partial ? "Stopped. It runs again when it is in view." : "Starts when you scroll here.",
      running: `Running…${info}`,
      done: `Done${info}.`,
      waiting: "Shown once one of the runs it uses has finished.",
    }[state];
    if ((state === "done" && !DEBUG) || !text) { say(s, ""); return; }
    say(s, escapeText(text), `hn-live-long hn-live-long-${state}`);
  };
  const frameSetup = (s) => {
    const slots = [];
    const seen = new Set();
    for (const slot of (s.equations ?? []).flatMap((e) => e.slots)) {
      if (!seen.has(slot.key)) { seen.add(slot.key); slots.push(slot); }
    }
    const [w, h] = (plotSize(s) || "NA,NA").split(",");
    return `.hn_frame_setup(${rStr(s.id)}, ${w}, ${h}, ` +
      `${rVec(slots, (x) => rStr(x.key))}, ${rVec(slots, (x) => rStr(x.expr))}, ` +
      `${slots.length ? `c(${slots.map((x) => x.digits ?? -1).join(", ")})` : "numeric(0)"})`;
  };
  const hooks = {
    visible: (s) => visible.has(s),
    stoppable: isolation.stoppable,
    pageId,
    // R code to run before .hn_run, in the same call: the run's id (for
    // stopping) and what the frames of its scopes that call refresh() hold
    startCall: (run, ran) => [
      `.hn_run_start(${rStr(run)}, ${rStr(channel)}, ${rStr(isolation.stoppable ? `${controlUrl}?run=${run}` : "")})`,
      ...ran.filter((s) => s.refreshes).map(frameSetup),
    ].join("; "),
    stop: (run) => setStopFlag(run, 1),
    clear: (run) => setStopFlag(run, 0),
    onState: runStatus,
  };

  // Frames sent by refresh() while code runs in R
  let pendingFrame = null;
  const byId = new Map(scopes.map((s) => [s.id, s]));
  new BroadcastChannel(channel).onmessage = (event) => {
    const m = event.data;
    const current = runtime?.current();
    const s = byId.get(m.scope);
    if (!current || m.run !== current.run || !s) return;   // from a run that was stopped
    stats.frames += 1;
    if (!pendingFrame) requestAnimationFrame(() => { const f = pendingFrame; pendingFrame = null; showFrame(f); });
    pendingFrame = { scope: s, m, t0: current.t0 };
  };
  const showFrame = ({ scope: s, m, t0 }) => {
    const fig = s.figure;
    if (fig?.module.plot && m.pages.length) {
      fig.state.plot = { pages: m.pages, coords: fig.state.plot?.coords };
      fig.module.draw(fig.svg, fig.state, fig.opts);
    }
    const slots = Object.fromEntries(Object.entries(m.slots).filter(([, v]) => v.length)
      .map(([k, v]) => [k, { nrow: Number(v[0]), ncol: Number(v[1]), entries: v.slice(2) }]));
    for (const eq of s.equations) eq.render(slots);
    runStatus(s, "running", ` ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  };

  runtime = createRuntime(webR, scopes, stats, hooks, (s) => {
    if (isReady(s)) return true;
    if (s.needs.some((p) => failed.has(p))) { s.needsFailed = true; return false; }
    if (!s.waiting) say(s, `Loading ${s.needs.filter((p) => !ready.has(p)).map((p) => p.replace(/^file:/, "")).join(", ")}…`);
    s.waiting = true;
    return false;
  }, (ran, result) => {
    ran.forEach((s, i) => {
      const error = result.errors[i];
      if (error === STOPPED) return;   // stopped: it runs again
      if (s.preload) s.preloaded = true;
      const fig = s.figure;
      if (fig) {
        for (const n of fig.inputs) fig.state[n] = s.owners[n].values[n];
        const plotRead = result.reads[s.id]?.plot;
        if (fig.module.plot && plotRead) fig.state.plot = plotRead;   // on an error, the last plot stays
        fig.outputs.forEach((o, j) => {
          const v = result.reads[s.id]?.out[j];
          fig.state[o] = v === undefined ? NaN : v.length === 1 ? v[0] : v;
        });
        fig.module.draw(fig.svg, fig.state, fig.opts);
        fig.drag?.set?.(fig.state);
      }
      const slots = result.reads[s.id]?.slots ?? {};
      for (const eq of s.equations) eq.render(slots);
      const readError = result.reads[s.id]?.error;
      if (error) fail(s, `R error: ${error}`);
      else if (readError) fail(s, `R error: ${readError}`);
      else say(s, DEBUG && fig ? debugText(stats, ran.length) : "", DEBUG ? "hn-live-debug" : "");
      s.el.hnLive = { state: fig?.state, outputs: fig?.outputs ?? [], values: s.values, code: s.code, slots, error, stats, fullCode: () => fullCode(s).text };
    });
    for (const sl of sliders) if (sl.owner) sl.ui.set(sl.owner.values[sl.name]);
    for (const p of panels) p.refresh();
    checkLoaded();
  });
  window.hnLive = { stats, idle: runtime.idle, loaded, scopes, current: runtime.current, stoppable: isolation.stoppable,
    sliders: sliders.map((sl) => ({ el: sl.el, name: sl.name, owner: sl.owner })) };

  // run="visible" scopes start when they are in view, and are stopped when they leave
  const observer = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const s = e.target.hnScope;
      if (e.isIntersecting) visible.add(s); else visible.delete(s);
      runtime.visibility(s);
    }
  });
  for (const s of scopes.filter((x) => x.runVisible)) {
    const el = s.figureEl ?? s.codeEls[0]?.closest(".hn-live-code") ?? s.status;
    if (!el) continue;
    el.hnScope = s;
    observer.observe(el);
  }
  for (const s of scopes) if (!s.parent) runtime.invalidate(s);
  stats.requests = 0;
}

// canRun(scope): false while a scope waits for packages (it is skipped, and
// invalidated again once they are installed). hooks: see mountPage().
function createRuntime(webR, scopes, stats, hooks, canRun, onResult) {
  let busy = false;
  let current = null;   // the evaluation in R: { scope (the run="visible" scope, or null), scopes, run, t0 }
  let runs = 0;
  const dirty = new Set();
  let waiters = [];
  const within = (s, a) => { for (let p = s; p; p = p.parent) if (p === a) return true; return false; };
  // the run="visible" scope a scope belongs to (itself, or one around it), or null
  const visibleOf = (s) => { for (let p = s; p; p = p.parent) if (p.runVisible) return p; return null; };
  // uses="…": a scope (and the scopes inside it) runs once one of the scopes it uses has finished
  const usesReady = (s) => { for (let p = s; p; p = p.parent) if (p.uses.length && !p.uses.some((u) => u.done)) return false; return true; };

  // One R call: run the scopes, read back outputs, slots and plots
  async function evaluate(ran, run, batch) {
    const reads = [];
    for (const s of ran) {
      s.code = s.blocks.map((b) => b.set(s.values)).join("\n");   // shown text == executed text
      for (const o of s.figure?.outputs ?? []) reads.push({ s, kind: "out", expr: o, digits: -1 });
      if (s.figure?.module.plot) reads.push({ s, kind: "plot", expr: "", digits: -1 });
      const seen = new Set();
      for (const slot of (s.equations ?? []).flatMap((e) => e.slots)) {
        if (seen.has(slot.key)) continue;
        seen.add(slot.key);
        reads.push({ s, kind: "slot", expr: slot.expr, digits: slot.digits ?? -1, key: slot.key });
      }
    }
    const call = `.hn_run(${rVec(ran, (s) => rStr(s.id))}, ${rVec(ran, (s) => rStr(s.parent?.id ?? ""))}, ` +
      `${rVec(ran, (s) => rStr(s.code))}, ${rVec(reads, (r) => rStr(r.s.id))}, ${rVec(reads, (r) => rStr(r.kind))}, ` +
      `${rVec(reads, (r) => rStr(r.expr))}, ${reads.length ? `c(${reads.map((r) => r.digits).join(", ")})` : "numeric(0)"}, ` +
      `${rVec(ran, (s) => rStr(plotSize(s)))})`;

    const t0 = performance.now();
    const result = { errors: [], reads: {} };
    try {
      const out = await webR.evalR(`{ ${hooks.startCall(run, ran)}; ${call} }`);
      try {
        const js = await out.toJs();
        const [errors, values, readErrors] = js.values;
        result.errors = errors.values;
        reads.forEach((r, i) => {
          const into = (result.reads[r.s.id] ??= { out: [], slots: {}, error: "" });
          const v = values.values[i].values;
          if (readErrors.values[i]) into.error ||= readErrors.values[i];
          if (r.kind === "out") into.out.push(v.map(Number));
          else if (r.kind === "plot") { if (v.length > 10) into.plot = { coords: v.slice(0, 10).map(Number), pages: v.slice(10) }; }
          else if (v.length) into.slots[r.key] = { nrow: Number(v[0]), ncol: Number(v[1]), entries: v.slice(2) };
        });
      } finally {
        await webR.destroy(out);
      }
    } catch (e) {
      result.errors = ran.map(() => e.message);
    }
    stats.runs += 1;
    stats.runMs.push(performance.now() - t0);
    if (batch) { stats.lastScopes = ran.length; stats.batches.push(ran.length); }   // a batch of changes (not a run="visible" scope)
    return result;
  }

  // Run scopes in one evaluation (scope: the run="visible" scope, or null for
  // a batch of changes). Scopes that finish without an error are done, and
  // the scopes that use them run again; scopes stopped in a batch run again.
  async function runScopes(ran, scope) {
    const run = `${hooks.pageId}-${++runs}`;
    current = { scope, scopes: ran, run, t0: performance.now() };
    if (scope) { scope.runState = "running"; hooks.onState(scope, "running"); }
    const result = await evaluate(ran, run, !scope);
    hooks.clear(run);
    const ms = performance.now() - current.t0;
    current = null;
    const stopped = new Set(ran.filter((s, i) => result.errors[i] === STOPPED));
    if (scope && stopped.has(scope)) {
      scope.runState = "pending";
      scope.partial = true;
      hooks.onState(scope, "pending");
    } else if (scope) {
      scope.runState = "done";
      scope.partial = false;
    }
    if (!scope) stopped.forEach((s) => dirty.add(s));
    ran.forEach((s, i) => {
      if (result.errors[i]) return;
      s.done = true;
      s.usedBy.forEach((u) => dirty.add(u));
    });
    onResult(ran, result);
    if (scope && !stopped.has(scope) && !result.errors[0]) hooks.onState(scope, "done", ` in ${(ms / 1000).toFixed(1)} s`);
  }

  async function pump() {
    if (busy) return;
    busy = true;
    if (dirty.size) {
      // Rerun every dirty scope with all scopes inside it, parents first;
      // run="visible" scopes (and the scopes inside them) wait for their own turn
      const isInside = (s) => { for (let p = s.parent; p; p = p.parent) if (dirty.has(p)) return true; return false; };
      const roots = new Set([...dirty].filter((s) => !isInside(s)));
      dirty.clear();
      const affected = scopes.filter((s) => [...roots].some((r) => within(s, r)));
      for (const s of affected) {
        s.done = false;
        if (s.runVisible) { s.runState = "pending"; hooks.onState(s, "pending"); }
      }
      let ran = [];
      for (const s of affected) {
        if (visibleOf(s)) continue;
        if (!usesReady(s)) { if (s.uses.length) hooks.onState(s, "waiting"); continue; }
        if (canRun(s)) ran.push(s);
      }
      // .preload scopes (and the scopes around them) run in a call of their
      // own, before the scopes inside them: their results end the loading
      // animation without waiting for the rest of the page
      const first = ran.filter((s) => s.preload);
      if (first.length && first.length < ran.length) {
        const own = ran.filter((s) => first.some((p) => within(p, s)));
        ran.filter((s) => !own.includes(s)).forEach((s) => dirty.add(s));
        ran = own;
      }
      if (ran.length) await runScopes(ran, null);
      busy = false;
      return pump();
    }
    // Then the first run="visible" scope that is waiting and in view
    const next = scopes.find((s) => s.runVisible && s.runState === "pending" && hooks.visible(s) && usesReady(s) && canRun(s));
    if (next) await runScopes(scopes.filter((s) => visibleOf(s) === next && usesReady(s) && canRun(s)), next);
    busy = false;
    if (next) pump(); else settle();
  }

  // Resolve idle() once nothing is left to run: no pending changes, no scope
  // waiting for packages, nothing in R (waiting run="visible" scopes that are
  // out of view do not count)
  function settle() {
    if (busy || dirty.size || scopes.some((s) => s.waiting)) return;
    if (scopes.some((s) => s.runState === "pending" && hooks.visible(s) && usesReady(s) && !s.waiting && !s.needsFailed)) return;
    const w = waiters; waiters = []; w.forEach((f) => f());
  }

  // A change stops what runs in R if it changes its data; a run="visible"
  // scope is stopped by any change (it restarts afterwards)
  const preempt = (scope) => {
    if (!current || !hooks.stoppable) return;
    if (current.scope || current.scopes.some((s) => within(s, scope))) hooks.stop(current.run);
  };

  return {
    invalidate(scope) {
      stats.requests += 1;
      if (busy && dirty.has(scope)) stats.merged += 1;
      dirty.add(scope);
      preempt(scope);
      pump();
    },
    // a run="visible" scope came into view or left it
    visibility(scope) {
      if (current?.scope === scope && !hooks.visible(scope) && hooks.stoppable) hooks.stop(current.run);
      pump();
      settle();
    },
    current: () => current,
    // resolves when R has caught up with all requests
    idle: () => new Promise((r) => { waiters.push(r); settle(); }),
    settle,
  };
}

// "width,height" of a plot scope's device [inches], "" for other scopes
function plotSize(s) {
  if (!s.figure?.module.plot) return "";
  const d = s.el.dataset;
  return `${Number(d.width ?? 6)},${Number(d.height ?? 4)}`;
}

function escapeText(s) {
  return String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
}

function debugText(stats, scopes) {
  const recent = stats.runMs.slice(-30);
  const avg = recent.reduce((a, b) => a + b, 0) / recent.length;
  const ms = (v) => `${v.toFixed(0)} ms`;
  return `webR loaded in <b>${(stats.initMs / 1000).toFixed(1)} s</b>` +
    (stats.packagesMs ? `, packages in <b>${(stats.packagesMs / 1000).toFixed(1)} s</b>` : "") +
    `. Changes: <b>${stats.requests}</b>, R runs: <b>${stats.runs}</b> (last one: ${scopes} scope${scopes > 1 ? "s" : ""}), ` +
    `merged while R was busy: <b>${stats.merged}</b>. R time per run (last 30): ` +
    `last <b>${ms(recent.at(-1))}</b>, average <b>${ms(avg)}</b>, max <b>${ms(Math.max(...recent))}</b>`;
}
