# Migration plan: Quarto + webR

This file lists the steps for moving the book to the new setup and tracks progress. The goals and design decisions behind it are in [CLAUDE.md](CLAUDE.md).

Status: `[ ]` to do · `[~]` in progress · `[x]` done · `[-]` dropped (with a reason).
Record finished steps in the **Log** at the bottom, with date and commit.

---

## Phase 0: Installation and tooling

Already on the dev machine: R 4.3.3, Node 18.19.1 (system), Python 3.
Everything is installed **in user space, without sudo**. The only possible exception is a missing system library for Playwright's Chromium (see 0.4).

- [x] **0.1 Install the Quarto CLI** from the release tarball (`quarto-<ver>-linux-amd64.tar.gz`, https://quarto.org/docs/download/). Unpack it to `~/opt/quarto-<ver>` and symlink `bin/quarto` into `~/.local/bin`. Check with `quarto check`. Record the version used, and pin the same version in CI.
  - Done: Quarto **1.11.9** in `~/opt/quarto-1.11.9`, linked as `~/.local/bin/quarto`. `quarto check` passes (R and knitr found; Quarto also found the system Chromium).
- [x] **0.2 Install a LaTeX engine for the PDF build**: `quarto install tinytex`, which installs into `~/.TinyTeX`. Missing LaTeX packages are installed automatically on the first PDF render.
  - Done: TinyTeX v2026.11.
- [x] **0.3 Pin R packages with `renv`** (decided). Run `renv::init()`, then install `knitr`, `rmarkdown`, `jsonlite`, `glue` and `testthat`, plus `Matrix` and `RTriangle` for later chapters. Use the Posit Package Manager repository, which provides precompiled Ubuntu binaries, so packages install quickly without needing system development libraries. Commit `renv.lock` so CI installs the same versions.
  - Done: dependencies are listed in `DESCRIPTION` (`Type: project`), and renv uses the `explicit` snapshot type, so `renv.lock` pins exactly those packages and their dependencies (61 packages, R 4.3.3).
  - `testthat` is under `Imports`, not `Suggests`, because renv skips `Suggests`.
  - `Matrix` was first pinned to 1.6-5 for R 4.3.3; unpinned after the R 4.6.2 upgrade.
- [x] **0.4 Set up Node tooling for PDF figure snapshots**: a `package.json` with `playwright` as a dev dependency, then `npx playwright install chromium`, which downloads into `~/.cache/ms-playwright`. If Chromium reports missing system libraries, `npx playwright install-deps` needs sudo; ask the author to run it. Node 18 works, but use Node 20 LTS in CI.
  - Done, with a change: Playwright 1.65 requires Node ≥ 20, so **Node 26.13.1 LTS** is installed in `~/opt/node-v26.13.1-linux-x64`. It is **not on `PATH`**, so the system Node 18 stays the default; for now use `export PATH=~/opt/node-v26.13.1-linux-x64/bin:$PATH`. `.node-version` says `26`, and CI uses the same version.
  - `playwright@1.65.1` is pinned exactly in `package.json`. Headless Chromium 159 is installed with no extra system libraries needed (no sudo).
  - Checked: headless Chromium renders the pencil `feTurbulence`/`feDisplacementMap` filter correctly at 3× scale.
- [x] **0.5 Add the quarto-live extension**: `quarto add r-wasm/quarto-live`. This commits it into `_extensions/`. Record the extension version and the webR version it loads.
  - Done: quarto-live **v0.2.0** (released 2026-05-22; its `_extension.yml` still says `0.1.3-dev`). It loads **webR v0.6.0**, which runs **R 4.6.0** in the browser. webR v0.6.1 (2026-11-10) exists and can be selected with the `engine-url` option, but keep the version quarto-live was released with unless there's a reason to change.
  - Later **removed** (2.8): the book uses plain webR 0.6.0 directly.
- [x] **0.6 Write a short "Getting started" section in `README.md`** with the commands above and how to preview (`quarto preview`) and build.
- [x] **0.7 Update `CLAUDE.md`**: replace the MkDocs commands and conventions with the Quarto ones (repeat whenever the conventions change). Done in Phase 1.
- [x] **0.8 `.gitignore`**: `sandbox/`, Quarto output (`_book/`, `.quarto/`), PDF intermediates (`_figstate/`, `_figs/`), `node_modules/`.

## Phase 1: Move the project to Quarto

Planned layout (adjust in this step if needed):

```
_quarto.yml            book config (HTML + PDF), KaTeX, theme
index.qmd              preface
math/ basics/ fdm/ fem/ fvm/ lbm/   chapters (.qmd)
assets/                css, images, svg defs, favicon
lib/js/                figure kit + webR bridge (ES modules)
lib/R/                 R helpers (tex_body, …)
filters/               Lua filters (KaTeX macros, live figures)
scripts/               PDF snapshot and build scripts
tests/                 R helper tests (testthat), browser checks (Playwright)
sandbox/               old prototypes, not rendered, git-ignored
```

The old MkDocs version is kept on the `legacy` branch (pushed to origin). This work happens on the `rewrite` branch.

- [x] **1.1 Create `_quarto.yml`** with `project: type: book`: title, author, `site-url` (https://www.hello-numerics.com/), repo link, an "edit this page" link, chapters in the order from CLAUDE.md, and the output directory `_book/`.
  - Done. Only `.qmd` files are rendered (`sandbox/`, `renv/`, `node_modules/` excluded). Chapters: Preface, Mathematical background, Solving problems numerically, FDM, FEM, FVM, LBM. "Edit this page" points to `master`, so it only works after merging.
- [x] **1.2 HTML format**: `html-math-method: katex`, a light/dark theme pair, code copy buttons, the favicon, and the paper background (`craft.png`) through a custom SCSS/CSS file.
  - Done. Bootswatch `cosmo`/`darkly` plus `assets/css/theme-{light,dark}.scss` (Roboto fonts, teal links). `assets/css/paper.css`: the content column is a kraft-paper card on wide screens and the whole page is paper on narrow ones; dark mode darkens the paper with `background-blend-mode: multiply`. Checked with screenshots: light/dark × desktop/phone, no console errors.
- [x] **1.3 KaTeX macros**: define `\mat` and other shared macros once, in a KaTeX config include for HTML and a LaTeX preamble include for PDF, so both formats understand the same macros. Remove the per-page `\newcommand`s.
  - Done for HTML: KaTeX pinned to **0.19.1** (Quarto would load `katex@latest`). Macros live only in `assets/tex/macros.tex`. `filters/macros.lua` embeds the file in each page, and `assets/js/katex-setup.html` wraps `katex.render` so every render (including Quarto's later typesetting) gets the macros and `trust` for `\htmlClass`. Checked: `\mat` renders. The PDF part is in Phase 4.
- [x] **1.4 Convert pages from `.md` to `.qmd`**: `index`, `math`, `basics`, `fdm`, `fem`, `fvm`, `lbm` (mostly placeholders). Convert the tabbed code samples in `index.md` to Quarto `::: {.panel-tabset}`.
  - Done: `index.qmd` (with `panel-tabset`) and placeholder chapters with a short note on what each will cover. The old springs page isn't converted here; it is rebuilt in Phase 3.
- [x] **1.5 Move the prototypes** (`basics/*.html`, `test.md`, `test2.md`, `lit.md`, `rpdf.html`, `test.R`) to `sandbox/` for local reference. Add `sandbox/` to `.gitignore` and exclude it from rendering. In git they are deleted on `rewrite`; the originals stay on `legacy`.
  - Done: the whole old `docs/` tree and `mkdocs.yml` are in `sandbox/legacy-docs/`, and `test.R` is in `sandbox/`.
- [x] **1.6 Webr package image**: decide whether the custom `vfs/` library image is still needed. quarto-live can install packages from repo.r-wasm.org. If it is needed, move it to `assets/vfs/` and document how it is rebuilt.
  - Done, **dropped**: repo.r-wasm.org has `Matrix` 1.7-6 and `RTriangle` 1.6-0.15, the same versions as `renv.lock`, so webR installs them directly and browser and native R use identical package versions.
- [x] **1.7 Check that `quarto render` (HTML) works locally** and the site looks right in light and dark mode.
  - Done: renders without warnings.
- [x] **1.8 Remove `mkdocs.yml` and the old `docs/` tree** once nothing still needs them. Keep the `CNAME` for the custom domain, if one is used.
  - Done: `docs/` and `mkdocs.yml` removed; `craft.png` and `favicon.ico` moved to `assets/img/`. `CNAME` waits for the hosting decision.

## Phase 2: Shared libraries and assets

- [x] **2.1 Color palette**: `assets/css/pencil.css` defines the pen colors as CSS variables (`--hn-pen0` …) with light and dark variants. Dark mode is tied to Quarto's dark theme (the `.quarto-dark` body class), not Material variables. The same colors are used to highlight quantities in code and equations.
  - Done: `assets/css/pencil.css`. Roles: pen0 ink, pen1 bodies (walls, people), pen2 springs/elements, pen3 forces. The light colors are darker than the old ones for contrast on kraft paper (the old yellow pen3 became blue). `.hn-q-pen*` classes color quantities in code and equations; `.hn-changed` flashes a changed value. The colors are placeholders for the author to tune.
- [x] **2.2 SVG defs**: move the pencil-texture filters and arrow markers from `springs.md` into `assets/svg/defs.svg`. A JS helper `ensureDefs()` puts them on the page once, and figures reference them by id.
  - Watch out: with the default `filterUnits="objectBoundingBox"`, a filter applied to a perfectly horizontal or vertical line has a zero-size region, and **the line disappears**. Apply filters to groups, or use `filterUnits="userSpaceOnUse"` (found while testing in 0.4).
  - Done, as a JS module rather than an `.svg` file: `lib/js/kit/defs.js` (a synchronous insert, which also works in the headless PDF snapshot). Ids: `hn-pencil` (old pencilTexture4), `hn-head`, `hn-head-open`, `hn-hatch`.
- [x] **2.3 Figure kit** `lib/js/kit/`: drawing primitives as ES modules (stick figure "guy", spring, wall, node, force arrow, dimension line) and drag helpers (dragging along x/y only, snapping). Each figure exports `draw(svg, state)` and `interact(svg, state, onChange)`.
  - Done: `lib/js/kit/` (`d3.js` pins **D3 7.9.2** in one place; `shapes.js`: guy, wall, springPath, arrow; `drag.js`: pickers via d3.drag, mouse and touch). First figure: `lib/js/figures/spring1.js` (`draw(svg, state)` + `interact(svg, state, onChange)`; never computes physics).
- [x] **2.4 webR bridge** `lib/js/live/bridge.js`:
  - Run a snippet with the given inputs, return the named list as JavaScript data via `toJs()`.
  - Throttle while dragging: one evaluation at a time, and only the latest pending state runs next.
  - A debug overlay, turned on with `?debug` in the URL, showing webR load time, the R evaluation time per update (last/average/max), and how many intermediate drag states were skipped.
  - Done: plain webR 0.6.0 (`webr.js`: one instance per page, loads `lib/R/tex.R` into R's global environment, installs packages once). Each figure runs in its own environment; outputs and equation slots come back in one R call. `?debug` shows the timings under each figure. Measured (headless, desktop): webR ready in 1.4 s, R ~15 ms per update, 0 of 121 drag states skipped.
- [x] **2.5 Live code**: rewrite the input literals in the shown snippet (`x1 <- 1.35`), finding them with R's `getParseData()`, and run exactly the displayed text. Color the inputs and highlight values that just changed.
  - Done: `livecode.js`. Negative literals (`x1 <- -3`) are handled. Changed values get a highlight that fades over 1 s (`changes.js` + `.hn-changed` in `pencil.css`; it stays lit while dragging and continues smoothly across re-renders). Colors and duration are CSS variables (`--hn-changed-bg`, `--hn-changed-fade`).
- [x] **2.6 Live equations** `lib/js/live/liveeq.js` + `lib/R/tex.R`: fill `{{expr}}` slots (with an optional digits setting such as `{{x|3}}`) using `tex_body()` evaluated in R, and render with KaTeX (with `trust` on, for `\htmlClass`). Use the same `tex_body()` in native R for the PDF.
  - Done: `tex.R` has `tex_number`, `tex_entries`, `tex_body`, `tex_fill` (for the PDF) and the slot parser; tested in `tests/testthat/test-tex.R`. In the browser, R formats every entry and JavaScript only joins them, so each matrix entry is highlighted separately when it changes. KaTeX loading: the live equation starts as placeholder math, which makes Quarto load KaTeX.
- [x] **2.7 Authoring interface**: one Quarto shortcode or filter (e.g. `{{< live-figure springs >}}`) that ties together the figure module, the snippet chunk and the equation templates, and outputs the right content for HTML or PDF.
  - Done: a div `::: {.live-figure figure="spring1"}` around an ```` ```r ```` snippet and `$$…{{expr}}…$$` equations (`filters/live.lua` → `lib/js/live/mount.js`). The figure module declares `inputs`, `outputs` and `colors`. Non-HTML output gets the snippet and the equations with `?` for now (Phase 4). (Superseded by 2.9: `.live` scopes and `page.js`.)
  - Automated check: `tests/browser/live-figures.mjs` (serves `_book/`, drags every live figure, checks shown code = run code, figure and equation values = R's, highlight present, no page errors).
  - Known limitation: numbered live equations (`$$ … $$ {#eq-…}`) are not supported yet.
- [x] **2.9 Nested live scopes, sliders, full code** (asked by the author after 2.7):
  - `::: {.live}` scopes nest; an inner scope's R environment has the outer one's as parent. Changing an input reruns its scope and everything inside it (fresh environments, parents first, one R call); changing an inner input reruns only that scope.
  - `::: {.live-slider input="k" …}` anywhere on the page (e.g. at the end of a section: "now change the spring everywhere").
  - Hidden blocks (`{.r .hidden}`) and a **Full code** button on every shown block, giving runnable code for plain R (enclosing scopes + own, current values, `install.packages` hint for packages webR had to install). Packages come from `library()` calls (the `packages` attribute is gone).
  - Replaces `bridge.js`/`mount.js` with `page.js`, `slider.js`, `fullcode.js`; R side in `lib/R/live.R`.
  - Tested: `tests/browser/live-figures.mjs` drags each figure and moves each slider; checks shown = run code, equation values, highlights, and that each figure's full code run in native R gives the browser's values. Headless desktop: ~10 ms per R run.
- [x] **2.8 First evaluate quarto-live's own reactivity** (OJS `input`/`define` options on webR cells) on a small example. **Author decides after this step.** Prepare:
  - a demo page in `sandbox/` with a draggable point feeding a quarto-live webR cell, showing what it can and can't do (live literals in code? redrawing equations? latency?);
  - a short written comparison: quarto-live's reactivity vs. our own bridge on plain webR.

  Record the decision here; steps 2.4–2.5 build on it.

  **Demos built** (book part "Development demos"; same figure and snippet in both):
  - `demos/quarto-live.qmd`: **A**, quarto-live only (OJS view → `{webr}` cell with `input`/`define` → OJS redraw + KaTeX; an interpolated block shows the code with the value).
  - `demos/own-bridge.qmd`: **B**, own bridge on plain webR 0.6.0 (`lib/js/live/`: `webr.js`, `bridge.js`, `livecode.js`, `liveeq.js`).

  **Measured** (headless Chromium on the desktop, 120 drag events at ~60/s, 2 runs each):

  | | A: quarto-live | B: own bridge |
  |---|---|---|
  | first R result after page load | 5.8–6.4 s (webR + knitr and its dependencies) | 1.9 s |
  | updates during the drag | 104 of 120 results; every event queued | all 121 evaluated, none needed skipping |
  | lag behind the hand | avg 130–140 ms, max ~360 ms | R time 5–6 ms avg, max 9 ms |
  | shown code = executed code | no: the interpolated block is a second copy | yes, by construction (same token list) |
  | values in the equation | formatted in JavaScript | formatted by R (`{{expr}}` slots) |

  **quarto-live pitfalls found:**
  1. `define` works only with `edit: false` (editable cells never pass values back).
  2. Values arrive as arrays (`[-2]`).
  3. It needs `knitr` in webR, an extra download.
  4. Interpolation skips one-letter names (`${x}`), because its pattern requires two or more characters.
  5. Without placeholders, OJS cells show "is not defined" errors until R has loaded.
  6. In a book, `format: live-html` on a page is ignored; enable it with `filters: [.../live.lua]` + `ojs-engine: true`, and repeat the book-wide filters, since a page's `filters` replace them.
  7. No throttling: every drag position is queued in R.

  quarto-live's strengths: editable exercise cells (readers change code and rerun it), grading, Pyodide support, and it is maintained by the webR author.

  **Decision (author): B, own bridge; quarto-live removed completely.** Reasons: speed, and more control over the R environment. No editable snippets are planned for now; if they are wanted later, decide then between a custom implementation and quarto-live. Demo A and `_extensions/r-wasm/live` were removed; demo B became `demos/live-spring.qmd`.

## Phase 3: Springs showcase (`fem/springs.qmd`)

- [x] **3.1 Text**: Hooke's law, force balance at both ends, the 2×2 stiffness matrix, then assembly for a chain of springs. Math rendered with KaTeX.
  - Done: `fem/springs.qmd` (FEM is now a book part with this page as its first chapter). Sections: Hooke's law, two ends (element matrix, singular $K_e$), assembly (`assemble()` shown in the page scope), solving with fixed and free points, very many springs (sparse `Matrix`), changing the springs everywhere (sliders for `k` and `L0`), exercises. Example text for the author to rewrite.
  - Ingredients shown: page-wide scope, static numbered equations with cross-references (`@eq-…`, `@sec-…`), callouts (tip, collapsible note, exercises), a `.static` code block, a hidden `library(Matrix)` block, expression slots (`{{K[free, free]}}`, `{{nnzero(K)}}`), two sliders.
- [x] **3.2 Single-spring figure with live values**: dragging the end node updates the R snippet (live literals), the equation `K u = F` (slots `{{K}}`, `{{u}}`, `{{F}}`) and the force arrows. Colors match across figure, code and equation.
  - Done with the new `people` figure (two people, both draggable: `f = K_e u` live), after the one-spring `spring1` figure.
- [x] **3.3 Chain of springs figure**: R assembles `K` and solves it; the figure shows displacements and reaction forces. Plain "snippet + figure" (no live literals).
  - Done: `people` with three people (assembly) and the new `chain` figure (wall, knots, person; R solves for the knots; spring thickness shows stiffness). Went further than planned: live literals and equations everywhere.
- [ ] **3.4 PDF version**: two or three fixed states shown side by side, plus a link to the live page.
- [x] **3.5 Automated checks (Claude)**: Playwright script against `quarto preview` that loads the page, waits for webR, simulates drags, and checks that the code, equation and figure all show the same values as R. It records timings: webR load, evaluation time per drag, skipped states. Also screenshots in light/dark mode and at phone width.
  - Done: `tests/browser/live-figures.mjs fem/springs.html` (drags all five figures, moves both sliders, compares every figure's full code run in native R with the browser). Headless desktop: webR ready in 1.5 s, 5–9 ms per R run. Screenshots at desktop and phone width, light and dark, checked by Claude.
- [~] **3.6 Manual check (author)**: Claude runs `quarto preview` in the background (live reload at `http://localhost:<port>`); the author drags with a real mouse (and a touchscreen, if available), with `?debug` on for timings. The author's feedback goes to the Log below and turns into fixes. Repeat until dragging feels right.

## Phase 4: PDF build

- [x] **4.1 PDF format** in `_quarto.yml`: book class, the shared macro preamble, code highlighting, and `downloads: [pdf]` so the website links to the PDF.
  - Done: `scrreprt`, A4, `assets/tex/macros.tex` in the preamble, wrapped code. `quarto render` builds the site and the PDF together (about 20 s); the site's download button links to `Hello-Numerics.pdf`.
- [x] **4.2 Figure states** (changed): no separate export step. For non-HTML formats, `filters/live.lua` evaluates every scope of the page in **native R** with one `Rscript` call (`lib/R/static.R`: same nesting of environments as in the browser), and fills the equations with `tex_fill()`. A book's PDF is one combined document; the filter follows Quarto's `quarto-file-metadata` markers to know each chapter's file, so ids and links match the HTML.
- [x] **4.3 `scripts/snapshot-figures.mjs`**: Playwright draws each figure with its own `draw(svg, state, opts)` and `pencil.css`, saved as PNG (3×) to `_figs/`. Called by the filter once per page.
  - PNG rather than vector PDF: the pencil filter is a raster effect anyway.
- [x] **4.4 `scripts/build.sh`**: checks Node ≥ 20, then `quarto render` (extra arguments pass through, e.g. `--to pdf`).
- [x] **4.5 Content per format**: the filter replaces figures with images plus a link to the interactive version, drops hidden blocks, and turns sliders into a one-line note. `pdf-states="x1=1.4 | x1=3"` draws one captioned figure per state. Page text that only makes sense online uses `content-visible when-format="html"` (example in `fem/springs.qmd`).
- [x] **4.6 Check**: the PDF renders; figures keep the pencil look; code, equations and figures show the same numbers (all from native R). Checked by rendering the pages to images.

## Phase 5: GitHub Actions

- [x] **5.1 Snippet tests** (changed): no separate snippet extraction. Every snippet already runs in native R in the PDF build (the filter stops the build on any R error), and the browser check runs each figure's full code in native R and compares the numbers with webR's. `tests/testthat/` tests the R helpers.
- [x] **5.2 Workflow `.github/workflows/book.yml`** on push, pull requests and by hand: R 4.6.2 + renv (`r-lib/actions`), Quarto 1.11.9 + TinyTeX, Node (`.node-version`) + Playwright Chromium (cached), then R helper tests → `scripts/build.sh` (site + PDF) → browser check of the live figures → artifacts `book-site` and `book-pdf`.
  - First run passed on GitHub (2026-11-22, about 4 min): 21 R tests, site + PDF, all browser checks. Tested on a throwaway `ci-test` branch first, so no fix commits were needed. Action versions checked with `git ls-remote` on 2026-11-22.
- [x] **5.3 Deployment**: the GitHub Pages job is written and commented out, with the Netlify note (`_headers` for cross-origin isolation vs. `coi-serviceworker`). The site has no hard-coded domain beyond `site-url`.
- [x] **5.4 Smoke test**: the browser check (`tests/browser/live-figures.mjs`) runs in CI.

## Phase 5b: R plots in pen style (`demos/live-plot.qmd`)

Plain R plotting code in a live scope, drawn in the pencil style. R draws, JavaScript only restyles. Decided with the author: handwritten text, `col = 1..4` = the pens, hand-drawn axes with log ticks 1 2 3 … 10 20 30 …, dragging points on plots; no ggplot2, no Python for now.

- [x] **5b.0 Spike**: `svglite` 2.2.2 is on repo.r-wasm.org for R 4.6. In webR: install about 2 s, load about 1.5 s, first plot about 1 s (fonts), then about 14 ms per plot. Added to `DESCRIPTION`/`renv.lock` (same version; `systemfonts` is 1.3.5 natively vs 1.3.2 in webR).
- [x] **5b.1 R side** `lib/R/plot.R` (webR and native R): `.hn_plot(code, env, width, height)` runs a scope's code with `svglite::svgstring()` open and returns the SVG pages and the plot's coordinates. Pen palette (placeholder colours `#000001`..`#000004`), hand-drawn `axis()` (arrow line through 0 if in range; log ticks with labels thinned to fit; plotmath powers of ten), `box()` off, `title()` puts `xlab`/`ylab` at the arrow tips. Installed in the graphics namespace; active only while a plot scope runs. `.hn_run` gets a `plots` argument and a read kind `"plot"`.
- [x] **5b.2 Pen styling** `lib/js/kit/rplot.js`: `penPlot()` (pens as CSS variables, greys as translucent ink, tints for filled areas, thicker lines under the pencil filter, crisp text in Patrick Hand, unique clip ids) and `plotFrame()` (data ↔ SVG, also log axes; rounding of dragged values).
- [x] **5b.3 Filter and page**: `.live .plot` → figure `rplot` (`width`, `height` in inches; `drag="px:py"` pairs of inputs, vectors give one handle per entry). svglite is installed for plot scopes only and left out of "Full code".
- [x] **5b.4 PDF**: `hn_static(..., plot = c(w, h))`; the snapshot script loads the handwritten font.
- [x] **5b.5 Demo** `demos/live-plot.qmd`: slider in an outer scope, pen colours, log axes, dragging measurements under a least-squares fit, "how this page is written".
- [x] **5b.6 Tests**: `tests/testthat/test-plot.R`; the browser check verifies plot scopes (drawn, changed after drag/slider, same shapes as the full code in native R, tick lines ±2). CI checks all four live pages.

## Phase 5c: Long runs with `refresh()` (`demos/iterative.qmd`)

Snippets that run long (iterative methods on real-size systems) update the page while they run, and are stopped and restarted cleanly. Decided with the author: cross-origin isolation assumed; stopping is done by `refresh()` itself (R's own condition mechanism), webR's `interrupt()` is kept for later; a long run starts when it scrolls into view and is stopped when it leaves (rerun from the start when it comes back).

Spikes (2026-12-06): R -> page messages (`BroadcastChannel` from `webr::eval_js`) arrive during a run. Page -> R messages cannot reach webR's worker (in the isolated, SharedArrayBuffer mode it waits in `Atomics.wait` and never runs its event loop), but a **synchronous request** from the worker to our own **service worker** can: the loop stopped 8 ms after the flag was set; one check costs about 4 ms, so checks are throttled. The same service worker makes the page cross-origin isolated (adds COOP/COEP), as GitHub Pages cannot set headers. Service workers need HTTPS or localhost: on the plain-http phone preview, long runs just run to the end.

- [x] **5c.1 Isolation**: `sw.js` at the site root (COOP/COEP on every response, stop-flag endpoint `__hn/ctl`), registered by `page.js` on pages with live content (one reload on the first visit). Check that the whole book works isolated (fonts, KaTeX, webR, packages).
- [x] **5c.2 `refresh(plot)`** (`lib/R/live.R`): checks the stop flag (throttled), stops with an `hn_stop` condition (not an error, so `tryCatch(error =)` does not swallow it); sends frames (throttled): the `plot` argument drawn on a fresh svglite device only when a frame is sent, and the scope's equation slots, evaluated where `refresh()` is called.
- [x] **5c.3 Scheduling** (`page.js`): scopes whose code calls `refresh()` are long runs, run alone: started when visible, stopped when out of view or when the reader changes something elsewhere (then restarted), not repeated when done. Status line with the state. Without a service worker: run to the end.
- [x] **5c.4 Shared state**: `<<-` into an enclosing scope across sibling scopes. PDF: scopes evaluated in page order in one session (persistent environments); `refresh()` does nothing. "Full code" of a long run includes the earlier long runs of the same parent, and defines `refresh()` as a no-op.
- [x] **5c.5 Data files**: `files="data/S.txt"` on a scope: copied into webR's file system (page-relative), read with the page's directory as working directory in native R.
- [x] **5c.6 Page** `demos/iterative.qmd`: the author's course script (metnum_skrypt02, Polish) translated, with live and long-running parts.
- [x] **5c.7 Tests and docs.**

## Phase 5d: Running in view, tags and `uses` (`demos/iterative.qmd`)

Goal: no special treatment of code that calls `refresh()`. The author says in the `.qmd` what runs in view and what a summary collects; "Full code" stays as small as possible.

- [x] **5d.1 `run="visible"`** decides running in view (not `refresh()` calls). `refresh()` works in any scope: frames, and stopping when the data a run depends on change (stop flag, not webR's `interrupt()`).
- [x] **5d.2 Tags and `uses="#id .tag"`**: the scope runs after one of the used scopes finishes (again after each), and its "Full code" includes theirs. Default "Full code": the scope and the scopes around it only.
- [x] **5d.3 Helper blocks** (`.helper`): in "Full code" only when their functions are called there.
- [x] **5d.4 Page**: `Pdiagonal` (`Diagonal(x = diag(S))`, fast solves), `Ptriangular`, `invS`; explanations (inverse, eigenvalues, lake) in leaf scopes, solvers tagged `.solver`, summary `uses=".solver"`; `#spd-only` and the β equation inside `#run-spd` (β was read from a scope where it did not exist).
- [x] **5d.5 Data by `download.file()`** with the book's URL, rebased to where the book is served (browser) or to the project (PDF).
- [x] **5d.6 Tests and docs**: the browser check runs the `run="visible"` scopes, and checks that "Full code" has the used scopes and only the helpers it calls.

## Phase 5e: Loading time and loading experience

Goal: know where a page's loading time goes, and show something friendly while it lasts.

- [x] **5e.1 Measured** (headless, fast network): webR 1.5 s; each package install costs the repository index (`available.packages()`, 1.5 MB: 1.8 s the first time, 0.6 s after); loading in R: `library(Matrix)` 2.1 s (0.6 s natively), svglite 1.25 s; svglite pulls `stringi` (14 MB download). `webR.interrupt()` stops plain R loops within ~2 ms (cross-origin isolated).
- [ ] **5e.2 Packages without the index**: mount the pinned package images (from `renv.lock`, dependencies listed at build time) directly, or one image of our own: 0.15 s instead of ~2 s for Matrix + RTriangle, 0.6–1 s instead of 1.75 s for svglite. Not done yet.
- [ ] **5e.3 One persistent webR** (content swapped on navigation): saves webR's start and the packages' loading on every page after the first; needs cleanup of R state between pages and redoing Quarto's per-page setup (anchors, cross-reference previews, table of contents). Not done yet.
- [x] **5e.4 Loading animation** (`lib/js/live/loader.js`) until R, the packages and the `.preload` scopes are ready; then the page scrolls to the title and the animation is removed. The reader's place is kept on reload/back.

## Phase 6: Later (not part of this migration)

- [ ] Write the content chapters (math → iterative methods → FDM → FEM → FVM → LBM).
- [ ] Iterative-method figures with iteration history and highlighting of changed entries.
- [ ] Enable deployment, and decide on `coi-serviceworker` for cross-origin isolation.

---

## Decisions

- [x] **R package pinning**: use `renv`.
- [x] **Old prototypes**: move to `sandbox/` for local reference, git-ignored and never committed; the originals stay on the `legacy` branch.
- [x] **Git**: commit to the `rewrite` branch. Commits are authored by Claude, and the message states the work was done under L Laniewski-Wollk's direction.
- [x] **quarto-live reactivity vs. own bridge**: own bridge on plain webR; quarto-live removed (2.8).
- [x] **R version**: native R upgraded to **4.6.2** by the author (CRAN repository plus r2u). `Matrix` is unpinned (now 1.7-6), `renv.lock` records R 4.6.2, and `quarto check` passes.
- [x] **Node on `PATH`**: use Node 26 globally (decided). The symlink `~/opt/node` → `~/opt/node-v26.13.1-linux-x64` is in place (for a future upgrade, only the symlink changes). The author added `export PATH="$HOME/opt/node/bin:$PATH"` to `~/.bashrc`.
- [ ] **Hosting**: Netlify with the custom domain vs. GitHub Pages on `github.io`. The author decides later; this also settles `CNAME` and the cross-origin isolation headers.

## Log

| Date | Step | Notes / commit |
|---|---|---|
| 2026-11-22 | — | Plan written; decisions on renv, sandbox, git and testing recorded |
| 2026-11-22 | Phase 0 | Tools installed (Quarto 1.11.9, TinyTeX, renv, Node 26 + Playwright 1.65.1, quarto-live v0.2.0 / webR 0.6.0). Open: native R 4.3.3 vs. webR's R 4.6.0. Matrix pinned to 1.6-5 because of the old R. |
| 2026-11-22 | Phase 0 follow-up | R 4.6.2 installed by the author; renv.lock refreshed (Matrix 1.7-6). Node 26 on `PATH` globally. |
| 2026-11-22 | Phase 1 | Quarto book in place: config, themes, kraft paper, KaTeX 0.19.1 with shared macros, placeholder chapters. MkDocs tree removed (copy in `sandbox/`). Custom webR package image dropped. Remote preview over Tailscale tested with the author's phone. |
| 2026-11-22 | Phase 2 (2.1–2.3, 2.8) | Palette, SVG defs, D3 kit and first figure done. Demos A (quarto-live) and B (own bridge) built and measured; decision pending. Found: only book chapters belong to a Quarto book project, so demos are a temporary book part. |
| 2026-11-22 | Phase 2 (2.4–2.8) | Author chose the own bridge; quarto-live removed. Bridge, live code with fading highlight, `tex.R` + live equations, `.live-figure` filter, R tests and browser check done. Fixed stale renv sandbox links left by the R upgrade. |
| 2026-11-22 | 2.9 | Nested live scopes, sliders, hidden blocks and "Full code" (checked against native R). Highlight fade shortened to 1 s. |
| 2026-11-22 | Phase 3 (3.1–3.3, 3.5) | `fem/springs.qmd` with five live figures, two sliders and example text; figures `people` and `chain`; figure modules get `opts`; packages only block the scopes that need them; "Full code" button moved under the code block. Waiting for the author's manual check (3.6). |
| 2026-11-22 | Phase 4 | PDF build: native R evaluation of live scopes in the filter, Playwright figure snapshots, `pdf-states`, slider notes, links to interactive versions; `scripts/build.sh`; site links the PDF. |
| 2026-11-22 | Phase 5 | GitHub Actions workflow (tests, site + PDF, browser check, artifacts; Pages deployment commented out). Not run on GitHub yet. |
| 2026-11-22 | 5.2 | `rewrite` pushed; the workflow passed on its first GitHub run (about 4 min). |
| 2026-12-01 | Content | `fem/mesh.qmd`: draw a shape, RTriangle meshes it (figure `mesh`; vector inputs in live code and in the PDF filter; sliders for `max_area`, `min_angle`). Browser check draws on figures without handles and runs native R with the renv library. |
| 2026-12-01 | Content | Mesh helpers moved to `lib/js/kit/mesh.js`; figure `mesh-view` repeats the mesh above the sliders (nested inside the drawing figure's scope); status line placed before a scope's first heading or nested scope. |
| 2026-12-06 | 5b | R plots in pen style: `lib/R/plot.R` (svglite device, pen palette, hand-drawn axes, log ticks, titles at arrow tips), `lib/js/kit/rplot.js`, figure `rplot` (`.live .plot`, dragging with `drag=`), PDF snapshots, demo page, R and browser tests. |
| 2026-12-06 | 5c | Long runs with `refresh()`: service worker `sw.js` (isolation + stop flags), frames through a BroadcastChannel, visibility scheduling and preemption, `run="visible"`, data files, PDF evaluation in page order, `demos/iterative.qmd` (the author's course script, translated), browser check of long runs. |
| 2026-12-07 | 5d | `run="visible"` instead of long runs detected from `refresh()`; stopping on data changes in any scope; tags, `uses`, `.helper` blocks; site-url rebasing for `download.file()`; iterative page restructured (`Pdiagonal`, `Ptriangular`, `invS`). |
| 2026-12-07 | 5d | `lib/R/matrix-fast.R`: faster plain `dgeMatrix` arithmetic in webR (same results, checked with `identical()` in `tests/testthat/test-matrix-fast.R`); iterative page runs 4–7× faster. |
| 2026-12-07 | 5d | Book helpers in `lib/R/helpers/` (`show.sparse`, `plot.eigenvals`, `plot.iteration.eigenvals`), loaded on every page; "Full code" includes the helpers it calls, per function. `show.sparse()` draws `name = [ entries ]`. |
| 2026-12-07 | 5e | Loading: measured where the time goes (webR 1.5 s; package index ~0.6–1.8 s per install; `library(Matrix)` 2.1 s, svglite 1.25 s; `stringi` 14 MB); preinstalled images and a single-page site evaluated, not done yet. Loading animation (`lib/js/live/loader.js`) and `.preload` scopes. |
