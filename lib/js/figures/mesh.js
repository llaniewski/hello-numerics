// A drawing board: the reader draws a closed shape, R meshes it with triangles.
//
// The figure only draws and handles interaction. The mesh comes from R.
//
//   inputs   x, y        the corners of the shape [m] (vectors, one entry per corner)
//   outputs  nodes       mesh node coordinates, an n x 2 matrix
//            triangles   triangles, an m x 3 matrix of node numbers (from 1)
//
// Drawing: press and draw. The shape closes itself when the line crosses
// itself (the loop that was just closed is kept), or, when the line ends
// without crossing, by joining its end to its start. The line is then
// simplified to at most MAX_CORNERS corners, rounded to 0.1 m (short
// numbers in the code), and sent to R as x and y.
import { ensureDefs } from "../kit/index.js";

export const inputs = ["x", "y"];
export const outputs = ["nodes", "triangles"];
export const colors = { x: "pen1", y: "pen1" };

const W = 10, H = 6;               // the board [m]
const S = 60;                      // px per metre
const MAX_CORNERS = 30;
const MIN_AREA = 0.5;              // smaller shapes are ignored [m²]
export const viewBox = `-12 -12 ${W * S + 24} ${H * S + 24}`;

const px = (x) => x * S;
const py = (y) => (H - y) * S;     // y up
const toPath = (pts, close = true) =>
  pts.length ? "M" + pts.map(([x, y]) => `${px(x).toFixed(1)},${py(y).toFixed(1)}`).join("L") + (close ? "Z" : "") : "";

function layer(svg, name) {
  let g = svg.select(`g.${name}`);
  if (g.empty()) g = svg.append("g").attr("class", name);
  return g;
}

// Column-major R matrix (flattened) -> rows
function rows(values, ncol) {
  const v = [values].flat().map(Number);
  const n = Math.floor(v.length / ncol);
  if (!n || v.some((e) => !Number.isFinite(e))) return [];
  return Array.from({ length: n }, (_, i) => Array.from({ length: ncol }, (_, j) => v[i + j * n]));
}

export function draw(svg, state, opts = {}) {
  ensureDefs();
  svg.classed("hn-figure", true).attr("viewBox", viewBox);
  layer(svg, "hn-board").selectAll("rect").data([0]).join("rect")
    .attr("x", 0).attr("y", 0).attr("width", W * S).attr("height", H * S);

  const fill = layer(svg, "hn-mesh-fills");   // outside the pencil filter, which would make it opaque
  const ink = layer(svg, "hn-pencil");
  const nodes = rows(state.nodes, 2);
  const triangles = rows(state.triangles, 3).filter((t) => t.every((i) => nodes[i - 1]));
  const triPath = triangles.map((t) => toPath(t.map((i) => nodes[i - 1]))).join("");
  fill.selectAll("path.hn-mesh-fill").data([0]).join("path").attr("class", "hn-mesh-fill").attr("d", triPath);
  ink.selectAll("path.hn-mesh").data([0]).join("path").attr("class", "hn-mesh pen2").attr("d", triPath);

  const xs = [state.x].flat(), ys = [state.y].flat();
  const outline = xs.map((x, i) => [x, ys[i]]).filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
  ink.selectAll("path.hn-outline").data([0]).join("path").attr("class", "hn-outline pen1")
    .attr("stroke-linejoin", "round").attr("d", toPath(outline));

  layer(svg, "hn-nodes").selectAll("circle").data(nodes).join("circle")
    .attr("class", "hn-node").attr("r", 2.5)
    .attr("cx", (d) => px(d[0])).attr("cy", (d) => py(d[1]));
}

// ---- geometry of the drawn line

// Crossing of segments p-q and a-b: { t (along p-q), point } or null
function crossing(p, q, a, b) {
  const r = [q[0] - p[0], q[1] - p[1]], s = [b[0] - a[0], b[1] - a[1]];
  const den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-12) return null;
  const d = [a[0] - p[0], a[1] - p[1]];
  const t = (d[0] * s[1] - d[1] * s[0]) / den;
  const u = (d[0] * r[1] - d[1] * r[0]) / den;
  if (t <= 0 || t > 1 || u < 0 || u > 1) return null;
  return { t, point: [p[0] + t * r[0], p[1] + t * r[1]] };
}

// The first crossing of p-q with the segments pts[from..to] (segment j: pts[j]-pts[j+1])
function firstCrossing(pts, p, q, from, to) {
  let best = null;
  for (let j = from; j <= to; j++) {
    const c = crossing(p, q, pts[j], pts[j + 1]);
    if (c && (!best || c.t < best.t)) best = { ...c, j };
  }
  return best;
}

// Douglas-Peucker on an open line
function simplifyOpen(pts, tol) {
  if (pts.length < 3) return pts;
  const [a, b] = [pts[0], pts.at(-1)];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  let worst = -1, at = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i];
    const d = len < 1e-12 ? Math.hypot(p[0] - a[0], p[1] - a[1])
      : Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / len;
    if (d > worst) { worst = d; at = i; }
  }
  if (worst <= tol) return [a, b];
  return [...simplifyOpen(pts.slice(0, at + 1), tol).slice(0, -1), ...simplifyOpen(pts.slice(at), tol)];
}

// ... and on a closed one: split at the point farthest from the first
function simplifyClosed(pts, tol) {
  let far = 0, d = -1;
  pts.forEach((p, i) => { const e = Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]); if (e > d) { d = e; far = i; } });
  if (far === 0) return pts;
  const one = simplifyOpen(pts.slice(0, far + 1), tol);
  const two = simplifyOpen([...pts.slice(far), pts[0]], tol);
  return [...one.slice(0, -1), ...two.slice(0, -1)];
}

const area = (pts) => Math.abs(pts.reduce((s, p, i) => {
  const q = pts[(i + 1) % pts.length];
  return s + p[0] * q[1] - q[0] * p[1];
}, 0)) / 2;

// The closed loop of a drawn line -> corners for R (or null if too small)
function corners(loop) {
  let tol = 0.12, out;
  do {
    out = simplifyClosed(loop, tol)
      .map(([x, y]) => [Math.round(Math.min(W, Math.max(0, x)) * 10) / 10, Math.round(Math.min(H, Math.max(0, y)) * 10) / 10]);
    const seen = new Set();
    out = out.filter(([x, y]) => { const k = `${x},${y}`; if (seen.has(k)) return false; seen.add(k); return true; });
    tol *= 1.4;
  } while (out.length > MAX_CORNERS);
  return out.length >= 3 && area(out) >= MIN_AREA ? out : null;
}

export function interact(svg, state, onChange, opts = {}) {
  const hint = svg.append("text").attr("class", "hn-board-hint").attr("x", 10).attr("y", 22)
    .text("✎ draw a shape here");
  const stroke = svg.append("path").attr("class", "hn-stroke pen1");
  const board = svg.append("rect").attr("class", "hn-draw-area")
    .attr("x", 0).attr("y", 0).attr("width", W * S).attr("height", H * S);

  let pts = null;   // the line being drawn [m]
  const at = (event) => {
    const m = svg.node().getScreenCTM().inverse();
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(m);
    return [Math.min(W, Math.max(0, p.x / S)), Math.min(H, Math.max(0, H - p.y / S))];
  };

  function finish(loop) {
    pts = null;
    stroke.attr("d", null);
    const c = loop && corners(loop);
    if (!c) return;
    hint.remove();
    state = { ...state, x: c.map((p) => p[0]), y: c.map((p) => p[1]) };
    onChange(state);
  }

  board.on("pointerdown", (event) => {
    event.preventDefault();
    board.node().setPointerCapture?.(event.pointerId);
    pts = [at(event)];
  });
  board.on("pointermove", (event) => {
    if (!pts) return;
    const q = at(event), p = pts.at(-1);
    if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.08) return;
    // Crossing an earlier part of the line closes the shape
    const c = pts.length > 2 ? firstCrossing(pts, p, q, 0, pts.length - 3) : null;
    if (c) { finish([c.point, ...pts.slice(c.j + 1)]); return; }
    pts.push(q);
    stroke.attr("d", toPath(pts, false));
  });
  const end = () => {
    if (!pts) return;
    // Closing the line: if the closing segment crosses the line, the loop it makes is kept
    const n = pts.length;
    const c = n > 3 ? firstCrossing(pts, pts[n - 1], pts[0], 1, n - 3) : null;
    finish(c ? [c.point, ...pts.slice(c.j + 1)] : pts);
  };
  board.on("pointerup", end);
  board.on("pointercancel", () => { pts = null; stroke.attr("d", null); });

  return { set(newState) { state = newState; } };
}
