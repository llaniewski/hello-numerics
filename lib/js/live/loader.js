// The loading animation of pages with live code: a stick figure drawing
// circles on a blackboard, above the page title, while R starts, packages
// are installed and loaded, and the page's `.preload` scopes run.
//
// A classic script (no imports), inlined by filters/live.lua at the start of
// the page's content, so it runs while the page is parsed: the animation is
// there from the first paint, before any module has loaded.
//
//   window.hnLoader.say(text)   the line under the drawing (what is happening)
//   window.hnLoader.done()      called by page.js once everything is loaded:
//     the page scrolls down until the title is where it would be without the
//     animation, then the animation is removed (and the scroll position
//     adjusted in the same frame), so it can't be scrolled back to.
(function () {
  if (window.hnLoader) return;
  const script = document.currentScript;
  const header = document.getElementById("title-block-header") ?? script?.parentElement?.firstElementChild;
  if (!header) return;
  const NS = "http://www.w3.org/2000/svg";
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  // Scene (viewBox units): blackboard, chalk circle centre C and radius R,
  // stick figure (shapes.js guy(), twice as large) with its right shoulder at S
  const C = [296, 78], R = 32;
  const S = [212, 92], ARM = 60;   // upper arm = forearm
  const el = document.createElement("div");
  el.className = "hn-loader";
  el.setAttribute("role", "status");
  el.innerHTML = `
<svg viewBox="140 4 256 204" aria-hidden="true">
  <defs><filter id="hn-loader-chalk" x="-10%" y="-10%" width="120%" height="120%">
    <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="3" result="n"/>
    <feDisplacementMap in="SourceGraphic" in2="n" scale="2.5"/>
  </filter></defs>
  <rect class="hn-loader-board" x="150" y="12" width="236" height="140" rx="3"/>
  <line class="hn-loader-tray" x1="166" y1="158" x2="370" y2="158"/>
  <g filter="url(#hn-loader-chalk)"><path class="hn-loader-chalk" d=""/></g>
  <g class="hn-loader-guy">
    <circle cx="212" cy="52" r="20"/>
    <path d="M212,72 L212,142 M212,92 L172,112 M192,202 L212,142 L232,202"/>
    <path class="hn-loader-arm" d=""/>
    <circle class="hn-loader-hand" r="4"/>
  </g>
</svg>
<p class="hn-loader-status">Starting R in your browser…</p>`;
  header.before(el);
  const chalk = el.querySelector(".hn-loader-chalk");
  const arm = el.querySelector(".hn-loader-arm");
  const hand = el.querySelector(".hn-loader-hand");
  const status = el.querySelector(".hn-loader-status");

  // Two-segment arm from the shoulder to the hand, elbow below
  function reach([hx, hy]) {
    const dx = hx - S[0], dy = hy - S[1];
    const d = Math.min(Math.hypot(dx, dy), 2 * ARM - 0.01);
    const phi = Math.atan2(dy, dx), alpha = Math.acos(d / (2 * ARM));
    const e = [phi + alpha, phi - alpha].map((a) => [S[0] + ARM * Math.cos(a), S[1] + ARM * Math.sin(a)]);
    const [ex, ey] = e[0][1] > e[1][1] ? e[0] : e[1];
    arm.setAttribute("d", `M${S[0]},${S[1]} L${ex.toFixed(1)},${ey.toFixed(1)} L${hx.toFixed(1)},${hy.toFixed(1)}`);
    hand.setAttribute("cx", hx.toFixed(1));
    hand.setAttribute("cy", hy.toFixed(1));
  }

  // A hand-drawn circle: slightly wobbly, a bit more than one turn
  function circle(seed) {
    const a0 = Math.PI * (0.75 + 0.3 * Math.sin(seed * 1.7)), turn = 2 * Math.PI + 0.35;
    const w1 = 0.05 * Math.sin(seed * 2.3), p1 = seed * 0.9;
    return Array.from({ length: 97 }, (_, i) => {
      const a = a0 + (turn * i) / 96;
      const r = R * (1 + w1 * Math.sin(2 * a + p1) + 0.02 * Math.sin(5 * a + seed));
      return [C[0] + r * Math.cos(a), C[1] + 0.92 * r * Math.sin(a)];
    });
  }
  const path = (pts) => pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join("");
  const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t));
  const lerp = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];

  // One cycle: draw (2.2 s), hold (0.5 s), wipe while the hand moves to the
  // start of the next circle (0.6 s)
  const DRAW = 2200, HOLD = 500, WIPE = 600, CYCLE = DRAW + HOLD + WIPE;
  let frame = 0, cycle = -1, pts = null, next = circle(0);
  function tick(now) {
    const k = Math.floor(now / CYCLE), t = now - k * CYCLE;
    if (k !== cycle) { cycle = k; pts = next; next = circle(k + 1); }
    if (t < DRAW) {
      const n = Math.max(1, Math.round(ease(t / DRAW) * (pts.length - 1)));
      chalk.setAttribute("d", path(pts.slice(0, n + 1)));
      chalk.style.opacity = 1;
      reach(pts[n]);
    } else if (t < DRAW + HOLD) {
      chalk.setAttribute("d", path(pts));
      reach(pts.at(-1));
    } else {
      const u = ease((t - DRAW - HOLD) / WIPE);
      chalk.style.opacity = 1 - u;
      reach(lerp(pts.at(-1), next[0], u));
    }
    frame = requestAnimationFrame(tick);
  }
  if (reduced) { pts = circle(0); chalk.setAttribute("d", path(pts)); reach(pts.at(-1)); }
  else frame = requestAnimationFrame(tick);

  let finished = false;
  function done() {
    if (finished) return;
    finished = true;
    status.textContent = "Ready.";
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

  window.hnLoader = { el, say: (text) => { if (!finished) status.textContent = text; }, done };
  // If the page never reports (an error before R could start), don't keep the animation forever
  setTimeout(done, 180000);
})();
