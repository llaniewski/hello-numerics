# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

"Hello Numerics" is an open-source, interactive book on numerical methods for engineering. It's a **Quarto book** (`_quarto.yml`), with in-browser R through **webR** and a small bridge of our own (`lib/js/live/`), published at https://www.hello-numerics.com/ (hosting not decided yet: Netlify or GitHub Pages).

The project is at an **early stage**: the chapters are placeholders, and the interactive-figure machinery is still being built. The old MkDocs version is on the `legacy` branch.

### Planned content (in reading order)

1. **Math background**: only the linear algebra and calculus needed later (`math/`).
2. **Numerical methods for solving problems**: mainly iterative methods (`basics/`).
3. **Finite Difference Method** (`fdm/`).
4. **Finite Element Method** (`fem/`). `fem/springs.qmd` (spring systems → stiffness matrix) will be the first real page and the showcase of the setup.
5. **Finite Volume Method** (`fvm/`).
6. **Lattice Boltzmann Method** (`lbm/`), possibly.

### Core design goal: the code shown and the code run are the same

- Figures are **interactive**: readers drag, push or draw elements (masses, springs, nodes, meshes…), and the figure updates.
- Each figure comes with a **code snippet showing what is computed**. The same snippet text is what actually computes the figure's values in the browser. It must never be a hand-maintained copy. This guarantees the snippet matches what's on screen exactly.
- Numerics run in an **established numerical language**, not hand-rolled JavaScript numerics. JavaScript (D3) only handles drawing and interaction.
- The language is currently **R, executed in the browser via webR**, because the author knows it well. Python via Pyodide is an option still under consideration. Keep the JS↔language bridge language-agnostic where practical.
- In a few small introductory examples, the values the reader changes by dragging should also update **live inside the shown R snippet and in the LaTeX equations**, so it's clear exactly which quantities change. This matters a lot to the author. It's meant for a few examples only, not every figure.
- The author builds these figures, so the authoring workflow (defining a figure plus its snippet) should stay simple and repeatable.

### Math rendering: KaTeX everywhere (decided)

- Switch from MathJax to **KaTeX for all math**, both static and live. KaTeX renders synchronously and quickly, so equations can be redrawn on every drag. Equation numbering and cross-references come from the site generator (Quarto's `{#eq-…}`), not from the math engine. PDF output uses real LaTeX, so this choice only affects HTML.
- Keep to LaTeX that KaTeX supports. Define shared macros (e.g. `\mat`) once in the KaTeX `macros` config, not per page.

### Live equation templates: values come from R

- Equations can contain **slots** `{{expr}}`, where `expr` is evaluated **in R**, in the snippet's environment after it runs. Typically `expr` is a variable name, but it can be any R expression.
- A slot expands to the **body** of a LaTeX matrix or vector, so the template keeps the surrounding LaTeX readable:
  ```latex
  \left[\begin{matrix}{{A}}\end{matrix}\right] x = \left[\begin{matrix}{{b}}\end{matrix}\right]
  \quad\Rightarrow\quad x = \left[\begin{matrix}{{x}}\end{matrix}\right]
  ```
  A matrix becomes rows joined by `\\` and entries by `&`, **row by row**, even though R stores matrices column by column. A vector becomes a column (`0.12 \\ 0.23`), and a scalar a single number.
- **Formatting is done by R helpers** in `lib/R/tex.R` (`tex_body(x, digits)`, `tex_fill(template, env)`; a slot `{{expr|3}}` uses 3 significant digits, the default is 4). The same helper fills the templates in the browser (webR) and in the PDF build (native R), so both show identical numbers.
- For iterative methods, the snippet returns the iteration history, and the template shows iteration `k` (e.g. `x^{({{k}})}`) as the reader scrubs or animates. Entries that changed are highlighted, per entry, with a fading highlight (KaTeX `\htmlClass`/`\htmlStyle`, which require KaTeX's `trust` option).

The old prototypes (D3 stick figures, webR experiments, the hand-drawn springs page) are in `sandbox/legacy-docs/` for reference; `sandbox/legacy-docs/fem/springs.md` is the reference for the pencil look and drawing helpers.

## Migration in progress

The move to Quarto + webR is tracked step by step in [plan.md](plan.md). Read it before starting work, and update its checkboxes and Log when finishing a step.

## Git conventions

- Work on the `rewrite` branch. The old MkDocs version is kept on `legacy`; don't commit to it.
- Commits are authored by Claude (`--author="Claude <noreply@anthropic.com>"`). The commit message ends with a line stating the work was done under the author's direction: `Done under the direction of L Laniewski-Wollk.`
- `sandbox/` holds old prototypes for local reference only. It is git-ignored; never commit it.

## Tooling (new setup)

- **Quarto 1.11.9** at `~/.local/bin/quarto`; TinyTeX for the PDF.
- **R packages** via `renv`: dependencies are listed in `DESCRIPTION`, renv uses the `explicit` snapshot type, and `renv.lock` pins the versions. To add a package: add it to `DESCRIPTION`, run `renv::install()`, then `renv::snapshot()`. Local R is 4.6.2 (from CRAN's Ubuntu repository plus r2u); webR runs R 4.6.0, the same minor version.
- **Node 26** is on `PATH` through `~/opt/node/bin`, set in the author's `~/.bashrc`. `~/opt/node` is a symlink to `~/opt/node-v26.13.1-linux-x64`; the system Node 18 is too old for Playwright. Non-interactive shells may not read `.bashrc`; if `node --version` isn't 26, run `export PATH=$HOME/opt/node/bin:$PATH` first. Playwright 1.65.1 (pinned) with headless Chromium.
- **webR v0.6.0** (R 4.6.0 in the browser), loaded from webr.r-wasm.org and pinned in `lib/js/live/webr.js`. quarto-live is **not** used (decided in plan.md, step 2.8: our own bridge is faster, runs exactly the shown code, and gives full control over the R environment). If editable "try it yourself" cells are wanted later, decide then between a custom implementation and quarto-live.
- Node scripts in the scratchpad must import Playwright by absolute path (`<repo>/node_modules/playwright/index.mjs`), because ES modules resolve packages relative to the script's location.

## Commands

```bash
quarto preview                 # live-reload preview on localhost
quarto render                  # build the HTML book and the PDF into _book/ (scripts/build.sh checks Node first)
Rscript -e 'renv::restore()'   # install the pinned R packages
npm ci                         # install Playwright (then: npx playwright install chromium)
Rscript -e 'testthat::test_dir("tests/testthat")'   # R helper tests
node tests/browser/live-figures.mjs                    # after quarto render: drag every live figure, check code/equation/figure agree
```

To let the author test on their phone, serve on the Tailscale interface only (computer `big-desktop`, 100.109.112.73), never on all interfaces:

```bash
quarto preview --host 100.109.112.73 --port 4321 --no-browser
# phone: http://big-desktop.tail49f720.ts.net:4321
```

Screenshots for checking layout: a Playwright script against a local server, in light and dark mode (Quarto's dark mode: set `localStorage['quarto-color-scheme'] = 'alternate'` before loading) and at phone width (390 px). Send screenshots to the author with SendUserFile; they often follow along on their phone.

## Architecture / conventions

- **Chapters** are listed in `_quarto.yml` under `book.chapters`, one folder per chapter (`math/`, `basics/`, …, each with `index.qmd`). In a Quarto *book*, **only the listed chapters are project files**: any other `.qmd`, even in the project folder, renders as a standalone document next to its source (wrong output location, no book settings, project extensions not found). So every page, including demos, must be listed in `book.chapters`. `demos/` is a temporary "Development demos" part.
- **Figures and live code** live in `lib/js/` (served as-is through `project.resources`):
  - `kit/`: shared D3 drawing kit; `kit/d3.js` is the one place where the D3 version (7.9.2) is pinned.
  - `figures/`: one module per figure, exporting `draw(svg, state)` and `interact(svg, state, onChange)`. Figures never compute physics; values come from R.
  - `live/`: the webR bridge. `webr.js` (one webR per page, loads `lib/R/tex.R`, installs packages), `livecode.js` (tokenizes the snippet with R's `getParseData` and rewrites only the input literals: shown text = executed text), `bridge.js` (runs the snippet; one evaluation at a time, intermediate states skipped; reads back outputs and slots in one R call), `liveeq.js` (`{{expr|digits}}` templates), `changes.js` (fading highlight), `mount.js` (wires a figure, its snippet and equations; `?debug` shows timings).
- `lib/R/tex.R`: LaTeX formatting of R values, shared by webR and native R. Tests: `tests/testthat/` (`Rscript -e 'testthat::test_dir("tests/testthat")'`).
- **Live scopes** (`filters/live.lua` → `lib/js/live/page.js`; full rules in the header comments of both):
  `````markdown
  :::: {.live #springs}                  outer scope (e.g. a whole section)
  ```r
  k <- 2
  ```
  ```{.r .hidden}                        runs and is in "Full code", not shown
  library(Matrix)
  ```
  ::: {.live figure="spring1"}           inner scope: sees k
  ```r
  x1 <- 3
  F  <- -k * (x1 - 2)
  ```
  $$ F = {{F|3}} $$
  :::
  ::: {.live-slider input="k" min="0.5" max="5" step="0.1" color="pen2"}
  Spring constant
  :::
  ::::
  `````
  - Each scope's R environment has the enclosing scope's environment as parent. All ```` ```r ```` blocks of a scope run in page order (`.static` opts a block out; write ```` ```r ````, not ```` ```{r} ````, so knitr never runs it).
  - An input (a figure's `inputs`, a slider's `input`) is a variable assigned a numeric literal, or a vector of them (`x <- c(1, 2.5)`, rewritten as a whole and wrapped at 44 columns; e.g. a drawn shape); it belongs to the nearest enclosing scope that assigns it. Changing it reruns that scope and all scopes inside it, parents first, with fresh environments. One R call per run; changes made while R is busy are merged.
  - The figure module (`lib/js/figures/<name>.js`) exports `inputs`, `outputs` (R expressions it needs back as numbers), `colors` (`{x1: "pen1"}`), `draw(svg, state, opts)` and `interact(svg, state, onChange, opts)`; its state uses the R names. Div attributes `inputs`, `outputs`, `colors="x1:pen1"` override them; all other div attributes reach the module as `opts.data` (e.g. `length="8"`, `force-scale="20"` → `opts.data.forceScale`). Colors are inherited by inner scopes.
  - Figures so far: `spring1` (wall + one person), `people` (N people joined by springs, all draggable; N from `inputs`), `chain` (wall, free knots, person at the end; positions solved in R), `mesh` (drawing board: the reader draws a closed shape, sent as vectors `x`, `y`; R meshes it with RTriangle; outputs `nodes`, `triangles`), `mesh-view` (the same mesh again without the shape, e.g. next to sliders; put its scope inside the `mesh` scope so it sees `nodes`/`triangles`). Reusable mesh and drawing helpers are in `lib/js/kit/mesh.js` (`frame`, `drawMesh`, `drawOutline`, `drawBoard`, `drawingBoard`, `closedShape`, `matrixRows`). The browser check draws a loop on figures with a `.hn-draw-area`, and only checks figures with neither handles nor a board.
  - A scope's status line (loading, errors) is placed before its first heading or nested scope, so it stays under the scope's own code even when the scope spans sections.
  - **R plots** (`.live .plot`, figure `rplot`; demo: `demos/live-plot.qmd`): the scope's own code runs with an svglite device open (`lib/R/plot.R`, loaded in webR and in native R for the PDF), and `lib/js/kit/rplot.js` restyles the SVG: `col = 1..4` are pen0..pen3 (placeholder palette colours `#000001`..`#000004`, mapped to CSS variables), greys become translucent ink, other colours stay; text in the handwritten font Patrick Hand (Google Fonts, also loaded by the snapshot script). While a plot scope runs, `axis()`, `box()` and `title()` in the graphics namespace are replaced by hand-drawn versions (arrow axes through 0, log ticks 1 2 3 … 10 20 30 … thinned to fit, labels at the arrow tips); outside plot scopes they behave as usual, and the shown code pasted into R makes an ordinary R plot. Attributes: `width`, `height` (inches, default 6 × 4), `drag="px:py"` (pairs of numeric or vector inputs dragged in data units; fix `xlim`/`ylim`). svglite is installed only for plot scopes (about 3.5 s the first time) and left out of the "Full code" header.
  - **Loading animation** (`lib/js/live/loader.js`, a classic script the filter inlines at the start of every page with live code, so it shows from the first paint): a stick figure drawing circles with a pen, without pause, next to "Just a second…" and a small console-like log of the steps (`hnLoader.say()`), above the title, until R has started, every package the page needs is installed and loaded (`loadNamespace`), and every `.preload` scope has run. Mark the expensive start with `.preload` on a scope (downloads, `library()` calls; e.g. `#beam` on the iterative page); it runs in an R call of its own, before the scopes inside it. Then the page scrolls until the title is where it is without the animation, the animation is removed and the scroll position corrected in the same frame (it can't be scrolled back to). Bootstrap makes scrolling smooth, so scrolls from code must pass `behavior: "instant"`; the browser's scroll anchoring is switched off while the animation leaves. On reload/back, the loader restores the reader's place itself (first element on screen, re-applied as the page changes height until the reader scrolls). `window.hnLive.loaded` resolves when loading is done (`stats.loadedMs`).
  - **Running in view** (demo: `demos/iterative.qmd`): `run="visible"` on a scope: it (with the scopes inside it) runs on its own, only while in view: it starts when it scrolls into view, is stopped when it leaves or when anything else on the page needs R (then rerun from the start), and is not repeated once done (until its code or an enclosing scope changes). The author decides this; calling `refresh()` doesn't.
  - **`refresh(plot)`** (`lib/R/live.R`), in any scope: sends frames (its `plot` argument, drawn only when a frame is sent, plus the scope's equation slots; throttled so frames take about a quarter of the time) through a `BroadcastChannel`, and checks a stop flag at most every 0.1 s by a synchronous request to the book's service worker (`sw.js`): webR's worker cannot receive messages while R runs. The page stops what runs in R when data it depends on change (and a `run="visible"` scope also when it leaves the view, or anything else needs R); webR's `interrupt()` is not used. Stopping uses an `hn_stop` condition, not an error. In the PDF and in "Full code", `refresh()` does nothing.
  - **Tags and `uses`**: classes on a scope (`.solver`) are tags. `uses="#id .tag"`: the scope shows results that those scopes collect with `<<-` into an enclosing scope (e.g. a summary of all solver runs). It runs only once one of them has finished, and again after each one finishes; its "Full code" includes their code, with the scopes around them, in page order. Otherwise "Full code" is only the scope and the scopes around it.
  - **Helper blocks** ```` ```{.r .hidden .helper} ````: functions used by some figures; they run as usual, but "Full code" includes them only if code there calls one of their functions (`defines()`/`calls()` in `livecode.js`). Use them for plotting helpers that explanation figures share, so the code of the computations stays lean.
  - **Book helpers** (`lib/R/helpers/*.R`, listed in `index.txt`; loader `lib/R/helpers.R`): shared functions such as `show.sparse()`, `plot.eigenvals()`, `plot.iteration.eigenvals()`. Loaded on every page (webR and the PDF build) into an environment attached behind the global one (`hn:helpers`), so pages call them without `library()`, and a page's own function of the same name wins. "Full code" includes each helper its code calls (and the helpers those call), one function at a time with the comment lines above it, unless the page defines it. Files contain only function definitions; helpers use `pkg::f`, not `library()` (packages found from `pkg::` are installed for the scopes that call them). Name helpers for what students recognise (`eigenvals`, not `spectrum`). Move a page's `.helper` block here once a second page needs it. Tests: `tests/testthat/test-helpers.R`.
  - **Service worker** `sw.js` (site root, registered by `lib/js/live/isolation.js`, one reload on the first visit): adds COOP/COEP (cross-origin isolation, also on GitHub Pages) and serves the stop flags (`__hn/ctl?run=`). Service workers need HTTPS or localhost: on the plain-http phone preview runs cannot be stopped and run to the end (`tailscale serve --bg --https=8443 http://100.109.112.73:4321` gives HTTPS on the tailnet: https://big-desktop.tail49f720.ts.net:8443).
  - **Data files**: preferably downloaded by the code itself, with the book's URL: `download.file("https://www.hello-numerics.com/demos/data/S.txt", file <- tempfile())`. Strings starting with the `site-url` are rebased to where the book is served (shown and run alike, so previews and tests work before the site is online), and to `file://<project>/` in the PDF build (no network needed). Or `files="data/S.txt"` on a scope: fetched relative to the page and copied into webR's file system at the same path (scopes inside wait for it, like for packages). Native R (PDF, browser check) runs with the page's folder as working directory. Add the folder to `project.resources`.
  - Packages are found from `library()`/`require()`/`pkg::` in the code and installed in webR; only the scopes that need a package (and the scopes inside them) wait for it. `Matrix` costs about 3 s (download + load), so keep it in the scope that uses it, not in an outer one.
  - Every shown block has a **Full code** button: the code of all enclosing scopes (hidden blocks included) and its own, with current values. `tests/browser/live-figures.mjs` runs it in native R and compares with the browser.
  - Scopes are emitted as start/end marker divs, not wrapping divs, because Pandoc leaves headings inside divs out of the table of contents.
  - **PDF**: the same filter evaluates every scope in native R (`lib/R/static.R`, one `Rscript` call per page, run in the project directory so renv applies; scopes run once each, in page order, in persistent environments, so `<<-` across scopes works as in the browser; extra `pdf-states` run separately), fills equations with `tex_fill()`, and draws figures with `scripts/snapshot-figures.mjs` (Playwright, PNG into `_figs/`). Shown code is as written; hidden blocks are dropped; sliders become a one-line note; each figure links to its interactive version (`site-url`). `pdf-states="x1=1.4 | x1=3"` gives one captioned figure per state. The filter reads a module's default `inputs`/`outputs` from its source text, so keep them as literal one-line arrays (`export const outputs = ["L0", "F"];`). Use `content-visible when-format="html"` for text about dragging.
- In **inline** code, Quarto turns a leading `{{…}}` into `{…}` (its escape for inline executable code); write `` `{{{expr}}}` `` to show `{{expr}}`. Code blocks and math are not affected.
  - Pages import these with relative paths (`../lib/js/...`).
- Use `engine: markdown` on pages without native R chunks (otherwise Quarto picks Jupyter). A page's own `filters` replace the book-wide list, so avoid page-level `filters`.
- Quarto styles the direct children of a code block as lines (`pre > code.sourceCode > span`). Code re-rendered from JavaScript must wrap its token spans in one wrapper span, or the token colors are lost.
- **Themes**: Bootswatch `cosmo` (light) and `darkly` (dark), adjusted in `assets/css/theme-{light,dark}.scss` (Roboto fonts, colors). `assets/css/paper.css` gives the kraft-paper look (`assets/img/craft.png`): the content column is a paper card on wide screens, the whole page is paper on narrow ones, and dark mode darkens the paper with `background-blend-mode: multiply`. Dark-mode CSS uses the `body.quarto-dark` selector.
- **Math**: KaTeX **0.19.1**, pinned through `html-math-method.url` (Quarto would otherwise load `katex@latest`). Shared macros live only in `assets/tex/macros.tex` (plain `\newcommand`, KaTeX-compatible). `filters/macros.lua` embeds that file into each HTML page, and `assets/js/katex-setup.html` (included after the body) wraps `katex.render`/`renderToString` so every render gets the macros and `trust` for `\htmlClass` and `\htmlStyle`. The PDF will include `macros.tex` in the LaTeX preamble.
- Quarto loads KaTeX only on pages that contain math; live equations always contain placeholder math, so this is covered.
- **Asset paths** in CSS are relative (`../img/craft.png`). `assets/img/` is copied to the output through `project.resources`. Don't use root-absolute paths (`/assets/...`), because the site may be hosted under a subpath (`*.github.io/hello-numerics/`).
- **Matrix speed in webR**: `lib/R/matrix-fast.R` (loaded by `webr.js` only; not in "Full code", the PDF or native test runs) replaces Matrix's arithmetic between two plain `dgeMatrix` objects of equal size (`x + alpha * p`, `r * Ap`: `S %*% x` returns `dgeMatrix`). Matrix builds those results with `new()`, whose validity check costs ~0.5 ms natively and ~2 ms in webR per operation; the replacement copies the operand and sets its slots, with identical results (other cases run Matrix's own method). `tests/testthat/test-matrix-fast.R` checks `identical()` results against Matrix for all operators and edge cases; rerun it when Matrix is updated. Not covered yet (also slow): comparisons, logic, sparse + sparse. Other webR costs (measured): R code 3–14× slower than native (no JIT; byte-compiling makes it slower), dense BLAS ~11× (reference BLAS), sparse (CHOLMOD) 2–3×; no threads.
- **R packages in the browser**: webR installs packages from repo.r-wasm.org, which has the same versions of `Matrix` (1.7-6), `RTriangle` (1.6-0.15) and `svglite` (2.2.2) as `renv.lock` (svglite's `systemfonts` differs: 1.3.2 in webR, 1.3.5 natively; text measurements differ slightly, which only affects log-axis label thinning). The old custom package image (`vfs/`) was dropped.
- SVG filters with the default `filterUnits="objectBoundingBox"` make perfectly horizontal or vertical lines disappear (their bounding box has zero size). Apply filters to groups, or use `userSpaceOnUse`.
- "Edit this page" links point to the `master` branch, so they only work once `rewrite` is merged.
