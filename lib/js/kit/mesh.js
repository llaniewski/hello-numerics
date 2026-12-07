// Meshes and shapes: drawing a triangle mesh, and a board on which the reader
// draws a closed shape. Used by the mesh figures (lib/js/figures/mesh*.js);
// reuse them in any figure that shows or makes a 2D mesh.
//
// All functions work in world units (e.g. metres, y up) through a frame:
//   const f = frame({ width: 10, height: 6, scale: 60 });
//   f.px(x), f.py(y)       world -> SVG coordinates
//   f.path(points, close)  SVG path through [[x, y], ...]
//   f.viewBox(margin)      viewBox of the whole board
//
// drawMesh(g, f, { nodes, triangles }, { nodeRadius })
//   nodes: [[x, y], ...]; triangles: [[i, j, k], ...] with node numbers from 1
//   (as R gives them). Draws into g: a light fill (no pencil filter, which
//   would make it opaque), the edges (pencil), and the nodes.
// drawOutline(g, f, points)  the shape's boundary (pencil, pen1)
// drawBoard(g, f)            the dashed edge of the drawing board
// matrixRows(values, ncol)   an R matrix read back as a flat column-major
//                            vector -> rows (empty if anything is missing)
// drawingBoard(svg, f, onShape, options)  freehand drawing; see below.
// closedShape(line, options)  a drawn line -> the corners of a closed shape.
import { ensureDefs } from "./defs.js";

export function frame({ width, height, scale }) {
  const px = (x) => x * scale;
  const py = (y) => (height - y) * scale;   // y up
  return {
    width, height, scale, px, py,
    path: (pts, close = true) =>
      pts.length ? "M" + pts.map(([x, y]) => `${px(x).toFixed(1)},${py(y).toFixed(1)}`).join("L") + (close ? "Z" : "") : "",
    viewBox: (m = 12) => `${-m} ${-m} ${width * scale + 2 * m} ${height * scale + 2 * m}`,
    // SVG pointer event -> world point, clamped to the board
    world(svg, event) {
      const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.node().getScreenCTM().inverse());
      return [Math.min(width, Math.max(0, p.x / scale)), Math.min(height, Math.max(0, height - p.y / scale))];
    },
  };
}

// A child group of g with this class (created once)
export function layer(g, name) {
  let l = g.select(`:scope > g.${name}`);
  if (l.empty()) l = g.append("g").attr("class", name);
  return l;
}

export function matrixRows(values, ncol) {
  const v = [values].flat().map(Number);
  const n = Math.floor(v.length / ncol);
  if (!n || v.length !== n * ncol || v.some((e) => !Number.isFinite(e))) return [];
  return Array.from({ length: n }, (_, i) => Array.from({ length: ncol }, (_, j) => v[i + j * n]));
}

export function drawMesh(g, f, { nodes = [], triangles = [] }, { nodeRadius = 2.5 } = {}) {
  ensureDefs();
  const tris = triangles.filter((t) => t.every((i) => nodes[i - 1]));
  const d = tris.map((t) => f.path(t.map((i) => nodes[i - 1]))).join("");
  layer(g, "hn-mesh-fills").selectAll("path").data([0]).join("path").attr("class", "hn-mesh-fill").attr("d", d);
  layer(g, "hn-pencil").selectAll("path.hn-mesh").data([0]).join("path").attr("class", "hn-mesh pen2").attr("d", d);
  layer(g, "hn-nodes").selectAll("circle").data(nodeRadius > 0 ? nodes : []).join("circle")
    .attr("class", "hn-node").attr("r", nodeRadius)
    .attr("cx", (p) => f.px(p[0])).attr("cy", (p) => f.py(p[1]));
}

export function drawOutline(g, f, points) {
  ensureDefs();
  const pts = points.filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
  layer(g, "hn-pencil").selectAll("path.hn-outline").data([0]).join("path")
    .attr("class", "hn-outline pen1").attr("stroke-linejoin", "round").attr("d", f.path(pts));
}

export function drawBoard(g, f) {
  layer(g, "hn-board").selectAll("rect").data([0]).join("rect")
    .attr("x", 0).attr("y", 0).attr("width", f.px(f.width)).attr("height", f.py(0));
}

// ---- Geometry of a drawn line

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

// The first crossing of p-q with the segments of pts from..to (segment j: pts[j]-pts[j+1])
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
export function simplifyClosed(pts, tol) {
  let far = 0, d = -1;
  pts.forEach((p, i) => { const e = Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]); if (e > d) { d = e; far = i; } });
  if (far === 0) return pts;
  const one = simplifyOpen(pts.slice(0, far + 1), tol);
  const two = simplifyOpen([...pts.slice(far), pts[0]], tol);
  return [...one.slice(0, -1), ...two.slice(0, -1)];
}

export const polygonArea = (pts) => Math.abs(pts.reduce((s, p, i) => {
  const q = pts[(i + 1) % pts.length];
  return s + p[0] * q[1] - q[0] * p[1];
}, 0)) / 2;

// A closed loop -> corners: simplified to at most maxCorners, rounded to
// `grid` (short numbers in the code), without duplicates (Triangle rejects
// them). null if the result is smaller than minArea.
export function closedShape(loop, { maxCorners = 30, grid = 0.1, tolerance = 0.12, minArea = 0.5, bounds } = {}) {
  const snap = (v, lo, hi) => Math.round(Math.min(hi, Math.max(lo, v)) / grid) * grid;
  const [x0, y0, x1, y1] = bounds ?? [-Infinity, -Infinity, Infinity, Infinity];
  let tol = tolerance, out;
  do {
    const seen = new Set();
    out = simplifyClosed(loop, tol)
      .map(([x, y]) => [Number(snap(x, x0, x1).toFixed(6)), Number(snap(y, y0, y1).toFixed(6))])
      .filter(([x, y]) => { const k = `${x},${y}`; if (seen.has(k)) return false; seen.add(k); return true; });
    tol *= 1.4;
  } while (out.length > maxCorners);
  return out.length >= 3 && polygonArea(out) >= minArea ? out : null;
}

// Freehand drawing on the whole board of frame f. The shape closes itself
// when the line crosses itself (the loop just made is kept), or, when the
// pen is lifted, by joining the end to the start (if that join crosses the
// line, the loop it makes is kept). onShape(corners) gets the corners from
// closedShape(); options go to closedShape, plus `hint` (text shown until
// the first shape is drawn; "" for none) and `step` (smallest pen move).
export function drawingBoard(svg, f, onShape, { hint = "✎ draw a shape here", step = 0.08, ...shape } = {}) {
  const hintEl = hint ? svg.append("text").attr("class", "hn-board-hint").attr("x", 10).attr("y", 22).text(hint) : null;
  const stroke = svg.append("path").attr("class", "hn-stroke pen1");
  const area = svg.append("rect").attr("class", "hn-draw-area")
    .attr("x", 0).attr("y", 0).attr("width", f.px(f.width)).attr("height", f.py(0));
  const bounds = [0, 0, f.width, f.height];

  let pts = null;   // the line being drawn
  function finish(loop) {
    pts = null;
    stroke.attr("d", null);
    const corners = loop && closedShape(loop, { bounds, ...shape });
    if (!corners) return;
    hintEl?.remove();
    onShape(corners);
  }

  area.on("pointerdown", (event) => {
    event.preventDefault();
    area.node().setPointerCapture?.(event.pointerId);
    pts = [f.world(svg, event)];
  });
  area.on("pointermove", (event) => {
    if (!pts) return;
    const q = f.world(svg, event), p = pts.at(-1);
    if (Math.hypot(q[0] - p[0], q[1] - p[1]) < step) return;
    const c = pts.length > 2 ? firstCrossing(pts, p, q, 0, pts.length - 3) : null;
    if (c) { finish([c.point, ...pts.slice(c.j + 1)]); return; }
    pts.push(q);
    stroke.attr("d", f.path(pts, false));
  });
  area.on("pointerup", () => {
    if (!pts) return;
    const n = pts.length;
    const c = n > 3 ? firstCrossing(pts, pts[n - 1], pts[0], 1, n - 3) : null;
    finish(c ? [c.point, ...pts.slice(c.j + 1)] : pts);
  });
  area.on("pointercancel", () => { pts = null; stroke.attr("d", null); });
  // A touch on the board draws instead of scrolling the page. touch-action
  // in CSS is not enough: browsers ignore it on shapes inside an SVG (only
  // the <svg> itself counts, and the figure must let the page scroll).
  for (const type of ["touchstart", "touchmove"]) {
    area.node().addEventListener(type, (event) => event.preventDefault(), { passive: false });
  }
  return { remove: () => { hintEl?.remove(); stroke.remove(); area.remove(); } };
}
