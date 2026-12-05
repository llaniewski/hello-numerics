// An R plot, live, in pen style: `::: {.live .plot}` (or figure="rplot").
// The scope's own code runs with an SVG device open (lib/R/plot.R); every
// plot() it makes is shown, restyled (lib/js/kit/rplot.js).
//
// Settings (div attributes):
//   width, height   size of R's device [inches] (default 6 x 4): sets the
//                   proportions and the text size, not the size on screen
//   drag            points the reader can drag on the (last) plot, as
//                   "x:y" pairs of inputs, separated by spaces:
//                     drag="x0:y0"      a point (two numbers in the code)
//                     drag="px:py"      one handle per entry (two vectors)
//                     drag="a:0"        along a line (a number for the other
//                                       coordinate: only a is an input)
//                   Values are in data units (also on log axes) and rounded
//                   to about 1/200 of the axis. Fix xlim/ylim in the plot
//                   if the axes would otherwise move while dragging.
import { penPlot, plotFrame, pickers } from "../kit/index.js";

export const inputs = [];
export const outputs = [];
export const plot = true;

const isName = (s) => /^[A-Za-z.][\w.]*$/.test(s);

// "x0:y0 px:py" -> [{ x: "x0", y: "y0" }, ...]; a number stays a number
function dragPairs(data) {
  return (data?.drag ?? "").split(/\s+/).filter(Boolean).map((pair) => {
    const [x, y] = pair.split(":");
    return { x: isName(x) ? x : Number(x), y: isName(y) ? y : Number(y) };
  });
}

// The inputs of a plot scope: the names in its drag pairs
export function inputsFor(data) {
  return [...new Set(dragPairs(data).flatMap((p) => [p.x, p.y]).filter((v) => typeof v === "string"))];
}

let counter = 0;

export function draw(svg, state, opts = {}) {
  const w = Number(opts.data?.width ?? 6), h = Number(opts.data?.height ?? 4);
  const node = svg.node();
  node.__hnId ??= `hn-rp${counter++}`;
  svg.classed("hn-figure", true).classed("hn-rplot", true);
  if (!svg.attr("viewBox")) svg.attr("viewBox", `0 0 ${w * 72} ${h * 72}`);
  const plotState = state.plot;
  if (!plotState?.pages?.length || node.__hnPlot === plotState) return;
  node.__hnPlot = plotState;

  // the first page in this svg, under the drag handles
  const first = penPlot(plotState.pages[0], { prefix: `${node.__hnId}-0` });
  svg.attr("viewBox", first.getAttribute("viewBox"));
  svg.select(":scope > g.hn-rplot-content").remove();
  const content = document.createElementNS("http://www.w3.org/2000/svg", "g");
  content.setAttribute("class", "hn-rplot-content");
  content.append(...first.childNodes);
  node.prepend(content);

  // more pages (several plot() calls): further svgs after this one
  const holder = node.parentNode;
  holder.querySelectorAll(":scope > svg.hn-rplot-more").forEach((e) => e.remove());
  plotState.pages.slice(1).forEach((page, i) => {
    const more = penPlot(page, { prefix: `${node.__hnId}-${i + 1}` });
    more.classList.add("hn-rplot-more");
    holder.append(more);
  });
}

export function interact(svg, state, onChange, opts = {}) {
  const pairs = dragPairs(opts.data);
  if (!pairs.length) return { set() {} };
  const value = (v, i) => (typeof v === "number" ? v : [state[v]].flat()[i]);
  // one handle per pair, or per entry for vector inputs
  const picks = pairs.flatMap((p) => {
    const n = Math.max(...[p.x, p.y].map((v) => (typeof v === "string" ? [state[v]].flat().length : 1)));
    return Array.from({ length: n }, (_, i) => ({
      pair: p, i, x: -1000, y: -1000,
      axis: typeof p.x === "number" ? "y" : typeof p.y === "number" ? "x" : "xy",
    }));
  });
  let frame = null;
  const place = () => {
    frame = state.plot?.coords ? plotFrame(state.plot.coords) : null;
    for (const pk of picks) {
      const xy = frame && [value(pk.pair.x, pk.i), value(pk.pair.y, pk.i)];
      const [sx, sy] = xy && xy.every(Number.isFinite) ? frame.toSvg(xy) : [-1000, -1000];
      Object.assign(pk, { x: sx, y: sy });
      if (frame) {
        const { x0, x1, y0, y1 } = frame.region;
        Object.assign(pk, { min: Math.min(x0, x1), max: Math.max(x0, x1), minY: Math.min(y0, y1), maxY: Math.max(y0, y1) });
      }
    }
  };
  place();
  const handles = pickers(svg, picks, (pk) => {
    if (!frame) return;
    const [x, y] = frame.round(frame.fromSvg([pk.x, pk.y]));
    const next = { ...state };
    const put = (name, v) => {
      if (typeof name !== "string") return;
      if (Array.isArray(next[name])) { next[name] = [...next[name]]; next[name][pk.i] = v; } else next[name] = v;
    };
    put(pk.pair.x, x);
    put(pk.pair.y, y);
    state = next;
    onChange(state);
  }, { radius: 14 });
  return {
    set(newState) {
      state = newState;
      place();
      handles.update();
    },
  };
}
