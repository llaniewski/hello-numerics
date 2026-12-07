// The loading animation of pages with live code: a stick figure drawing
// circles on the paper with a pen, next to "Just a second…" and a small
// console-like log of what is happening, above the page title, while R
// starts, packages are installed and loaded, and the page's `.preload`
// scopes run.
//
// A classic script (no imports), inlined by filters/live.lua at the start of
// the page's content, so it runs while the page is parsed: the animation is
// there from the first paint, before any module has loaded.
//
//   window.hnLoader.say(text)   adds a line to the log (what is happening now)
//   window.hnLoader.done()      called by page.js once everything is loaded:
//     the page scrolls down until the title is where it would be without the
//     animation, then the animation is removed (and the scroll position
//     adjusted in the same frame), so it can't be scrolled back to.
(function () {
  if (window.hnLoader) return;
  const script = document.currentScript;
  const header = document.getElementById("title-block-header") ?? script?.parentElement?.firstElementChild;
  if (!header) return;
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  // Scene (viewBox units): the stick figure of shapes.js guy(), twice as
  // large, hips at (0, 30); its right shoulder S; the drawing arm (upper arm
  // and forearm, together about as long as the other arm) holds a pen whose
  // tip runs round a circle of radius R around C
  const S = [0, -20], UPPER = 24, FORE = 24;
  const PEN = [8, 16];                   // from the hand to the tip
  const C = [40, 10], R = 15;
  const TRAIL = 0.85, PIECES = 14;       // the line drawn: the last 0.85 turn, fading out
  const TURN = 1800;                     // ms per turn
  const el = document.createElement("div");
  el.className = "hn-loader";
  el.setAttribute("role", "status");
  el.innerHTML = `
<svg viewBox="-52 -86 116 182" aria-hidden="true">
  <g class="hn-loader-line">${'<path/>'.repeat(PIECES)}</g>
  <g class="hn-loader-guy">
    <circle cx="0" cy="-60" r="20"/>
    <path d="M0,-40 L0,30 M0,-20 L-40,0 M-20,90 L0,30 L20,90"/>
    <path class="hn-loader-arm" d=""/>
  </g>
  <path class="hn-loader-pen" d=""/>
</svg>
<div class="hn-loader-text">
  <div class="hn-loader-title">Just a second…</div>
  <pre class="hn-loader-log"></pre>
</div>`;
  header.before(el);
  const pieces = [...el.querySelectorAll(".hn-loader-line path")];
  const arm = el.querySelector(".hn-loader-arm");
  const pen = el.querySelector(".hn-loader-pen");
  const log = el.querySelector(".hn-loader-log");
  const f = (v) => v.toFixed(1);
  const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t));

  // The arm from the shoulder to the hand (elbow below), and the pen in the hand
  function hold([tx, ty]) {
    const hx = tx - PEN[0], hy = ty - PEN[1];
    const dx = hx - S[0], dy = hy - S[1];
    const d = Math.min(Math.max(Math.hypot(dx, dy), Math.abs(UPPER - FORE) + 0.01), UPPER + FORE - 0.01);
    const phi = Math.atan2(dy, dx), alpha = Math.acos((UPPER * UPPER + d * d - FORE * FORE) / (2 * UPPER * d));
    const e = [phi + alpha, phi - alpha].map((a) => [S[0] + UPPER * Math.cos(a), S[1] + UPPER * Math.sin(a)]);
    const [ex, ey] = e[0][1] > e[1][1] ? e[0] : e[1];
    arm.setAttribute("d", `M${f(S[0])},${f(S[1])} L${f(ex)},${f(ey)} L${f(hx)},${f(hy)}`);
    pen.setAttribute("d", `M${f(hx - 0.35 * PEN[0])},${f(hy - 0.35 * PEN[1])} L${f(tx)},${f(ty)}`);
  }

  // Where the pen tip is at angle a: a slightly wobbly circle that slowly
  // changes from turn to turn, as drawn by hand
  const tip = (a) => {
    const r = R * (1 + 0.07 * Math.sin(0.31 * a) + 0.03 * Math.sin(2.3 * a + 1));
    return [C[0] + r * Math.cos(a), C[1] + 0.9 * r * Math.sin(a)];
  };
  // The line behind the pen: PIECES pieces, more transparent towards its end
  function line(a) {
    const span = TRAIL * 2 * Math.PI, steps = 6;
    pieces.forEach((p, i) => {
      const pts = Array.from({ length: steps + 1 }, (_, j) => tip(a - span + (span * (i * steps + j)) / (PIECES * steps)));
      p.setAttribute("d", pts.map(([x, y], j) => `${j ? "L" : "M"}${f(x)},${f(y)}`).join(""));
      p.style.opacity = ((i + 1) / PIECES) ** 1.3;
    });
  }

  let frame = 0;
  function tick(now) {
    const a = (2 * Math.PI * now) / TURN;
    line(a);
    hold(tip(a));
    frame = requestAnimationFrame(tick);
  }
  if (reduced) { line(2 * Math.PI); hold(tip(2 * Math.PI)); }
  else frame = requestAnimationFrame(tick);

  // The log: one line per step, the current one with a cursor
  const say = (text) => {
    for (const l of log.querySelectorAll(".hn-loader-now")) l.classList.remove("hn-loader-now");
    const l = document.createElement("span");
    l.className = "hn-loader-now";
    l.textContent = `> ${text}`;
    log.append(l);
    while (log.children.length > 4) log.firstElementChild.remove();
  };
  say("starting R in your browser");

  let finished = false;
  function done() {
    if (finished) return;
    finished = true;
    say("ready");
    // The browser's own scroll anchoring would also shift the page when the
    // animation is hidden or removed: off while it leaves (set back in remove())
    const root = document.documentElement;
    // instant (Bootstrap makes scrolling smooth, which would animate each step)
    const scrollTo = (top) => window.scrollTo({ top, behavior: "instant" });
    root.style.overflowAnchor = "none";
    // The height the animation adds above the title: measured by hiding it
    // (its margins merge with the title's, so its own size isn't enough),
    // once, before anything scrolls
    const with_ = header.getBoundingClientRect().top;
    el.style.display = "none";
    const h = with_ - header.getBoundingClientRect().top;
    el.style.display = "";
    // A reader who scrolls while it scrolls itself away ends it at once
    let stop = false;
    const interrupt = () => { stop = true; };
    const remove = () => {
      const y = window.scrollY;
      cancelAnimationFrame(frame);
      el.remove();
      scrollTo(Math.max(0, y - h));   // what was on screen stays where it was
      root.classList.remove("hn-loader-leaving");
      root.style.overflowAnchor = "";
      window.removeEventListener("wheel", interrupt);
      window.removeEventListener("touchstart", interrupt);
      window.removeEventListener("keydown", interrupt);
    };
    const from = window.scrollY, to = h;
    if (reduced || from >= to) { remove(); return; }   // already scrolled past it
    window.addEventListener("wheel", interrupt, { passive: true });
    window.addEventListener("touchstart", interrupt, { passive: true });
    window.addEventListener("keydown", interrupt);
    root.classList.add("hn-loader-leaving");   // keeps Quarto's header in place
    const t0 = performance.now(), ms = 700;
    const step = (now) => {
      const t = Math.min(1, (now - t0) / ms);
      if (!stop) scrollTo(from + (to - from) * ease(t));
      if (t < 1 && !stop) requestAnimationFrame(step); else remove();
    };
    requestAnimationFrame(step);
  }

  // Coming back to the page (reload, back/forward): the browser would
  // restore the old scroll position, but the page isn't the same height yet
  // (the animation above, figures not drawn yet), and the reader would land
  // elsewhere. Instead, the first element on screen is remembered (which
  // one, and how far from the top of the window), and put back there: at
  // load, and again each time the page changes height, until the reader
  // scrolls or touches the page.
  const key = `hn-scroll:${location.pathname}`;
  // (elements of the page as written: not the animation's, not the "Full code" panels')
  const marks = () => [...document.querySelectorAll(
    "main p, main h2, main h3, main h4, main .hn-live-figure, main div.sourceCode, main .callout")]
    .filter((m) => !m.closest(".hn-loader, .hn-fullcode"));
  try {
    if ("scrollRestoration" in history) history.scrollRestoration = "manual";
    const type = performance.getEntriesByType?.("navigation")[0]?.type;
    const saved = JSON.parse(sessionStorage.getItem(key) ?? "null");
    if ((type === "reload" || type === "back_forward") && saved && !location.hash) {
      const put = () => {
        const m = marks()[saved.index];
        if (m) window.scrollTo({ top: window.scrollY + m.getBoundingClientRect().top - saved.top, behavior: "instant" });
      };
      const sizes = new ResizeObserver(put);
      const quit = () => {
        sizes.disconnect();
        for (const e of ["wheel", "touchstart", "keydown"]) window.removeEventListener(e, quit);
      };
      for (const e of ["wheel", "touchstart", "keydown"]) window.addEventListener(e, quit, { passive: true });
      const start = () => { put(); sizes.observe(document.body); setTimeout(quit, 60000); };
      if (document.readyState === "complete") start(); else window.addEventListener("load", start, { once: true });
    }
    window.addEventListener("pagehide", () => {
      const all = marks();
      const index = all.findIndex((m) => m.getBoundingClientRect().bottom > 60);
      const state = window.scrollY > 0 && index >= 0 ? { index, top: Math.round(all[index].getBoundingClientRect().top) } : null;
      try { sessionStorage.setItem(key, JSON.stringify(state)); } catch { /* private mode */ }
    });
  } catch { /* no sessionStorage: the browser's own restoring is off, the page opens at the top */ }

  window.hnLoader = { el, say: (text) => { if (!finished) say(text); }, done };
  // If the page never reports (an error before R could start), don't keep the animation forever
  setTimeout(done, 180000);
})();
