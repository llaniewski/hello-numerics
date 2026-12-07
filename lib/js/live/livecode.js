// Live R snippet: the shown text and the executed text are built from the
// same token list, so they cannot differ.
//
// R's own parser (getParseData) splits the snippet into tokens once. Every
// numeric literal assigned to a name (`x1 <- 3`, also `x1 = -3`) can become an
// input, and so can a vector of numeric literals (`x <- c(1, 2.5, -3)`, e.g.
// a shape the reader draws); the page decides which ones are (bind). On each update only those
// literal tokens change; the snippet text is rebuilt from the tokens and the
// original whitespace between them, shown with syntax highlighting, and that
// exact string is run in R.
import { changeTracker } from "./changes.js";

// Pandoc's highlighting classes, so the snippet looks like other code blocks
const TOKEN_CLASS = {
  NUM_CONST: "fl", STR_CONST: "st", COMMENT: "co", SYMBOL_FUNCTION_CALL: "fu",
  LEFT_ASSIGN: "ot", EQ_ASSIGN: "ot", RIGHT_ASSIGN: "ot", SPECIAL: "sc",
  FUNCTION: "cf", IF: "cf", ELSE: "cf", FOR: "cf", WHILE: "cf", REPEAT: "cf",
  NULL_CONST: "cn", SYMBOL_PACKAGE: "fu",
};
const PACKAGE_CALLS = ["library", "require", "requireNamespace"];

export const escapeHtml = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// A JavaScript number as an R literal, without floating-point noise
// (3.4699999999999998 -> "3.47").
export const rLiteral = (v) => String(Number(Number(v).toPrecision(12)));

// A vector as `c(1, 2, 3)`, wrapped so that no line is longer than `width`
// (continuation lines are aligned after the opening parenthesis).
const WRAP = 44;   // fits the text column on wide screens
function rVector(values, column, width = WRAP) {
  if (!values.length) return "c()";
  const indent = " ".repeat(column + 2);
  const lines = [];
  let line = "c(", start = column;   // start: column of the line's first character
  values.map(rLiteral).forEach((item, i) => {
    const piece = item + (i < values.length - 1 ? "," : ")");
    if (/[(\s]$/.test(line)) line += piece;
    else if (start + line.length + 1 + piece.length > width) { lines.push(line); line = indent + piece; start = 0; }
    else line += " " + piece;
  });
  lines.push(line);
  return lines.join("\n");
}

// options.rebase(url): for string constants (e.g. a URL starting with the
// book's site-url, rebased to where the book is served); shown and run alike
export async function createLiveCode(webR, codeEl, { rebase = null } = {}) {
  const source = codeEl.textContent.replace(/\n$/, "");

  // 1. Tokenize with R's parser (terminal tokens only), in document order
  const parsed = await webR.evalR(`
    pd <- getParseData(parse(text = src, keep.source = TRUE))
    pd <- pd[pd$terminal, c("line1", "col1", "line2", "col2", "token", "text")]
    pd[order(pd$line1, pd$col1), ]
  `, { env: { src: source } });
  const pd = await parsed.toJs();
  await webR.destroy(parsed);
  const col = (name) => pd.values[pd.names.indexOf(name)].values;
  const [l1, c1, l2, c2, tok] = ["line1", "col1", "line2", "col2", "token"].map(col);

  // character offsets of line starts (parse data uses 1-based line/column)
  const lineStart = [0];
  for (let i = 0; i < source.length; i++) if (source[i] === "\n") lineStart.push(i + 1);
  const offset = (line, column) => lineStart[line - 1] + column - 1;

  // 2. Segments: [gap, token, gap, token, ..., gap]
  let tokens = [];
  let pos = 0;
  for (let i = 0; i < tok.length; i++) {
    const start = offset(l1[i], c1[i]), end = offset(l2[i], c2[i]) + 1;
    tokens.push({ gap: source.slice(pos, start), type: tok[i], text: source.slice(start, end) });
    pos = end;
  }
  const tail = source.slice(pos);

  // 3. Literal assignments: SYMBOL, an assignment, then a number (with an
  //    optional minus) or `c(` numbers separated by commas `)`.
  //    A minus sign is merged into the number token, so the value can change
  //    sign; a vector becomes one token (type VECTOR) whose text is rewritten
  //    as a whole. A name assigned a literal more than once can't be an input (null).
  const number = (i) => {   // [value text, next index] for `NUM_CONST` or `- NUM_CONST`
    if (tokens[i]?.type === "NUM_CONST") return [tokens[i].text, i + 1];
    if (tokens[i]?.type === "'-'" && tokens[i + 1]?.type === "NUM_CONST") return ["-" + tokens[i + 1].text, i + 2];
    return null;
  };
  const literals = new Map();
  for (let i = 0; i + 2 < tokens.length; i++) {
    const [a, b, c] = tokens.slice(i, i + 3);
    if (a.type !== "SYMBOL" || c.removed) continue;
    if (b.type !== "LEFT_ASSIGN" && b.type !== "EQ_ASSIGN") continue;
    let lit = null;
    const num = number(i + 2);
    if (num) {
      const [text, next] = num;
      lit = tokens[next - 1];
      if (next - 1 > i + 2) { lit.gap = c.gap; c.removed = true; }
      lit.text = text;
    } else if (c.type === "SYMBOL_FUNCTION_CALL" && c.text === "c" && tokens[i + 3]?.type === "'('") {
      // c( number , number , ... )
      const values = [];
      let j = i + 4;
      while (tokens[j]?.type !== "')'") {
        const n = number(j);
        if (!n) { j = -1; break; }
        values.push(Number(n[0]));
        j = n[1];
        if (tokens[j]?.type === "','") j += 1;
        else if (tokens[j]?.type !== "')'") { j = -1; break; }
      }
      if (j < 0) continue;
      const text = tokens.slice(i + 2, j + 1).map((t, k) => (k ? t.gap : "") + t.text).join("");
      for (let k = i + 3; k <= j; k++) tokens[k].removed = true;
      Object.assign(c, { type: "VECTOR", text, vector: values });
      lit = c;
    }
    if (!lit) continue;
    literals.set(a.text, literals.has(a.text) ? null : lit);
  }
  tokens = tokens.filter((t) => !t.removed);
  if (rebase) {
    for (const t of tokens) {
      if (t.type !== "STR_CONST") continue;
      const q = t.text[0];
      const value = rebase(t.text.slice(1, -1));
      if (value !== t.text.slice(1, -1)) t.text = q + value + q;
    }
  }

  // 4. Packages used: library(x), require("x"), x::f
  const packages = new Set();
  tokens.forEach((t, i) => {
    if (t.type === "SYMBOL_PACKAGE") packages.add(t.text);
    if (t.type === "SYMBOL_FUNCTION_CALL" && PACKAGE_CALLS.includes(t.text)) {
      const arg = tokens[i + 2];
      if (arg && (arg.type === "SYMBOL" || arg.type === "STR_CONST")) packages.add(arg.text.replace(/^["']|["']$/g, ""));
    }
  });

  // Functions the code calls, and those it defines (`name <- function(...)`;
  // "Full code" keeps a helper block only if its functions are called)
  const calls = new Set(tokens.filter((t) => t.type === "SYMBOL_FUNCTION_CALL").map((t) => t.text));
  const defines = new Set(tokens.filter((t, i) => t.type === "SYMBOL"
    && ["LEFT_ASSIGN", "EQ_ASSIGN"].includes(tokens[i + 1]?.type) && tokens[i + 2]?.type === "FUNCTION").map((t) => t.text));

  const text = () => tokens.map((t) => t.gap + t.text).join("") + tail;
  // Column at which a token starts (for wrapping vectors)
  const column = (token) => {
    let before = "";
    for (const t of tokens) { before += t.gap; if (t === token) break; before += t.text; }
    return before.length - before.lastIndexOf("\n") - 1;
  };
  const changes = changeTracker();
  let colors = {};

  // Highlighted HTML of the code; with `live`, inputs are colored and
  // changed values get the fading highlight.
  function html({ live = true } = {}) {
    const now = performance.now();
    return tokens.map((t) => {
      let cls = t.type === "VECTOR" ? "fl" : (TOKEN_CLASS[t.type] || "");
      let style = "";
      if (live && t.input) {
        cls += ` hn-input ${colors[t.input] || ""}`;
        const age = changes.mark(t.input, t.text, now);
        if (age !== null) { cls += " hn-changed"; style = ` style="--hn-age:${-age}ms"`; }
      }
      cls = cls.trim().replace(/\s+/g, " ");
      return escapeHtml(t.gap) +
        (cls ? `<span class="${cls}"${style}>${escapeHtml(t.text)}</span>` : escapeHtml(t.text));
    }).join("") + escapeHtml(tail);
  }

  // Wrapper span: Quarto styles the direct children of a code block as
  // *lines* (pre > code.sourceCode > span), which would override token colors.
  const render = () => { codeEl.innerHTML = `<span class="hn-code-lines">${html()}</span>`; };
  render();

  return {
    literals: () => [...literals.keys()],
    packages: () => [...packages],
    calls: () => [...calls],
    defines: () => [...defines],
    // Make these names inputs (their literals change with set())
    bind(names, inputColors = {}) {
      for (const name of names) {
        const lit = literals.get(name);
        if (lit === null) throw new Error(`live code: "${name}" is assigned more than once`);
        if (lit) lit.input = name;
      }
      colors = { ...colors, ...inputColors };
      render();
    },
    // The current input values, read from the literals
    values: () => Object.fromEntries([...literals].filter(([, t]) => t?.input)
      .map(([n, t]) => [n, t.vector ? [...t.vector] : Number(t.text)])),
    // Set input literals; returns the exact code string to run (= shown text)
    set(values) {
      for (const [name, v] of Object.entries(values)) {
        const lit = literals.get(name);
        if (!lit?.input) continue;
        if (lit.vector) {
          const vs = [v].flat().map(Number);
          if (vs.length === lit.vector.length && vs.every((x, k) => x === lit.vector[k])) continue;
          lit.vector = vs;
          lit.text = rVector(vs, column(lit));
        } else {
          lit.text = rLiteral(v);
        }
      }
      render();
      return text();
    },
    text,
    html,
  };
}
