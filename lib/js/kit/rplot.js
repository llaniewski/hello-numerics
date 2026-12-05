// R plots in pen style: restyles an SVG made by svglite (lib/R/plot.R).
//
// penPlot(svgText, { prefix })  -> an <svg> element (not yet in the page)
//   - the background is removed, the plot scales to the column width;
//   - R's placeholder pen colours (palette 1..4, and black) become the pens
//     (CSS variables, so dark mode works); greys become ink with
//     transparency; other colours stay as they are;
//   - filled areas in a pen colour get a light tint, small marks (points)
//     stay solid;
//   - lines get thicker and go under the pencil filter; text stays crisp,
//     in the handwritten font (CSS: .hn-rplot text);
//   - clip-path ids get `prefix`, so several plots on a page don't collide.
//
// plotFrame(coords)  -> { toSvg([x, y]), fromSvg([sx, sy]), region }
//   coords as returned by .hn_plot: usr (4), xlog, ylog, and the SVG
//   coordinates of the plot region's edges (x0, x1, y0, y1). Converts
//   between data values (also on log axes) and SVG coordinates.
import { ensureDefs } from "./defs.js";

const NS = "http://www.w3.org/2000/svg";
const PENS = { "#000000": 0, "#000001": 0, "#000002": 1, "#000003": 2, "#000004": 3 };
const LINE_SCALE = 3;      // R's lwd = 1 is 0.75 pt: too thin for a pencil
const TEXT_SCALE = 1.25;   // the handwritten font is smaller than R's sans

const parseStyle = (s) => Object.fromEntries((s ?? "").split(";").map((d) => d.split(":").map((t) => t.trim()))
  .filter(([k, v]) => k && v !== undefined));
const writeStyle = (o) => Object.entries(o).map(([k, v]) => `${k}: ${v}`).join("; ");

// A colour as { pen } (pen index), { grey } (0 black .. 1 white), or null (keep)
function classify(color) {
  if (!color || color === "none") return null;
  const c = color.toUpperCase();
  if (c.toLowerCase() in PENS) return { pen: PENS[c.toLowerCase()] };
  const m = c.match(/^#([0-9A-F]{2})([0-9A-F]{2})([0-9A-F]{2})$/);
  if (m && m[1] === m[2] && m[2] === m[3]) return { grey: parseInt(m[1], 16) / 255 };
  return null;
}

function isSmall(el) {
  if (el.tagName === "circle") return Number(el.getAttribute("r")) < 6;
  const pts = (el.getAttribute("points") ?? el.getAttribute("d") ?? "").match(/-?[\d.]+/g)?.map(Number) ?? [];
  if (el.tagName === "rect") return Number(el.getAttribute("width")) < 8 && Number(el.getAttribute("height")) < 8;
  if (pts.length < 4) return false;
  const xs = pts.filter((_, i) => i % 2 === 0), ys = pts.filter((_, i) => i % 2 === 1);
  return Math.max(...xs) - Math.min(...xs) < 10 && Math.max(...ys) - Math.min(...ys) < 10;
}

export function penPlot(svgText, { prefix = "hn-rp" } = {}) {
  ensureDefs();
  const doc = new DOMParser().parseFromString(svgText, "image/svg+xml");
  const src = doc.documentElement;
  if (src.tagName !== "svg") throw new Error("not an SVG plot");
  src.querySelectorAll("style").forEach((e) => e.remove());
  src.querySelectorAll("rect[width='100%']").forEach((e) => e.remove());

  // unique clip-path ids
  src.querySelectorAll("clipPath[id]").forEach((cp, i) => {
    const old = cp.id, id = `${prefix}-cp${i}`;
    cp.id = id;
    src.querySelectorAll(`[clip-path="url(#${CSS.escape(old)})"]`).forEach((e) => e.setAttribute("clip-path", `url(#${id})`));
  });

  const texts = [];
  for (const el of src.querySelectorAll("line, polyline, polygon, path, rect, circle, text")) {
    if (el.closest("clipPath")) continue;
    const st = parseStyle(el.getAttribute("style"));
    if (el.tagName === "text") {
      delete st["font-family"];
      if (st["font-size"]) st["font-size"] = `${(parseFloat(st["font-size"]) * TEXT_SCALE).toFixed(2)}px`;
      const fill = classify(st.fill ?? "#000000");
      if (fill?.pen !== undefined) st.fill = `var(--hn-pen${fill.pen})`;
      el.removeAttribute("textLength");
      el.removeAttribute("lengthAdjust");
      el.setAttribute("style", writeStyle(st));
      texts.push(el);
      continue;
    }
    // stroke (svglite leaves it out when it is black)
    const stroke = classify(st.stroke ?? "#000000");
    if (st.stroke !== "none") {
      if (stroke?.pen !== undefined) st.stroke = `var(--hn-pen${stroke.pen})`;
      else if (stroke?.grey !== undefined) { st.stroke = "var(--hn-pen0)"; st["stroke-opacity"] = Math.max(0.15, 1 - stroke.grey).toFixed(2); }
    }
    st["stroke-width"] = `${(parseFloat(st["stroke-width"] ?? "0.75") * LINE_SCALE).toFixed(2)}px`;
    // fill (svglite leaves it out when there is none)
    if (st.fill === undefined) st.fill = "none";
    const fill = classify(st.fill);
    if (fill) {
      const small = isSmall(el);
      if (fill.pen !== undefined) {
        st.fill = `var(--hn-pen${fill.pen})`;
        if (!small) st["fill-opacity"] = "0.25";
      } else {
        st.fill = "var(--hn-pen0)";
        st["fill-opacity"] = small ? Math.max(0.3, 1 - fill.grey).toFixed(2) : Math.max(0.06, 0.4 * (1 - fill.grey)).toFixed(2);
      }
    }
    el.setAttribute("style", writeStyle(st));
  }

  // The result: drawing under the pencil filter, text on top (crisp)
  const out = document.createElementNS(NS, "svg");
  out.setAttribute("viewBox", src.getAttribute("viewBox"));
  out.setAttribute("class", "hn-figure hn-rplot");
  const pencil = document.createElementNS(NS, "g");
  pencil.setAttribute("class", "hn-pencil");
  const labels = document.createElementNS(NS, "g");
  labels.setAttribute("class", "hn-rplot-text");
  for (const t of texts) {
    // keep the clipping of the text's group, on a group around it (on the
    // text itself, the clip would turn with rotated text)
    const clip = t.parentNode?.getAttribute?.("clip-path");
    if (clip) {
      const g = document.createElementNS(NS, "g");
      g.setAttribute("clip-path", clip);
      g.append(t);
      labels.append(g);
    } else labels.append(t);
  }
  for (const child of [...src.childNodes]) pencil.append(document.importNode(child, true));
  out.append(pencil, labels);
  return out;
}

export function plotFrame(coords) {
  const [u1, u2, u3, u4, xlog, ylog, x0, x1, y0, y1] = coords.map(Number);
  const lin = (v, a, b, p, q) => p + (v - a) / (b - a) * (q - p);
  const fwd = (v, log) => (log ? Math.log10(v) : v);
  const back = (v, log) => (log ? 10 ** v : v);
  return {
    region: { x0, x1, y0, y1 },
    xlog: !!xlog, ylog: !!ylog,
    toSvg: ([x, y]) => [lin(fwd(x, xlog), u1, u2, x0, x1), lin(fwd(y, ylog), u3, u4, y0, y1)],
    fromSvg: ([sx, sy]) => [back(lin(sx, x0, x1, u1, u2), xlog), back(lin(sy, y0, y1, u3, u4), ylog)],
    // a sensible rounding step for dragged values (about 1/200 of the axis)
    round([x, y]) {
      const r = (v, a, b, log) => {
        if (log) { const d = 10 ** (Math.floor(Math.log10(Math.abs(v))) - 2); return Math.round(v / d) * d; }
        const step = 10 ** Math.floor(Math.log10(Math.abs(b - a) / 200));
        return Number((Math.round(v / step) * step).toPrecision(12));
      };
      return [r(x, u1, u2, xlog), r(y, u3, u4, ylog)];
    },
  };
}
