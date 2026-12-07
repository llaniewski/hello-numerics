// One webR instance per page, shared by all live figures.
// webR 0.6.0 runs R 4.6.0 (native R for the PDF build: 4.6.x).
import { WebR } from "https://webr.r-wasm.org/v0.6.0/webr.mjs";

let instance = null;
const installed = new Map();

// Starts webR (once) and loads the R side of the runtime (lib/R/tex.R,
// lib/R/live.R and lib/R/plot.R) into the global environment, and
// lib/R/matrix-fast.R (faster plain Matrix arithmetic, same results; webR
// only: "Full code" and the PDF use Matrix as it is), and the book's helper
// functions (lib/R/helpers.R, lib/R/helpers/): webR.hnHelpers is their index
// ({ name, file, text, calls, packages } per function).
export function getWebR() {
  if (!instance) {
    instance = (async () => {
      const t0 = performance.now();
      const webR = new WebR();
      await webR.init();
      const text = async (path) => {
        const res = await fetch(new URL(`../../R/${path}`, import.meta.url));
        if (!res.ok) throw new Error(`cannot load lib/R/${path} (${res.status})`);
        return res.text();
      };
      for (const file of ["tex.R", "live.R", "plot.R", "matrix-fast.R", "helpers.R"]) {
        await webR.evalRVoid(await text(file));
      }
      // The book's helpers (lib/R/helpers/), and their index for "Full code"
      const files = (await text("helpers/index.txt")).split("\n").map((l) => l.trim())
        .filter((l) => l && !l.startsWith("#"));
      const texts = await Promise.all(files.map((f) => text(`helpers/${f}`)));
      const index = await (await webR.evalR(".hn_helpers_attach(files, texts)", { env: { files, texts } })).toJs();
      const col = (name) => index.values[index.names.indexOf(name)].values ?? [];
      const split = (s) => s.split(" ").filter(Boolean);
      webR.hnHelpers = col("name").map((name, i) => ({
        name, file: col("file")[i], text: col("text")[i], calls: split(col("calls")[i]), packages: split(col("packages")[i]),
      }));
      webR.hnInitMs = performance.now() - t0;
      return webR;
    })();
  }
  return instance;
}

// Installs the packages that aren't available yet from repo.r-wasm.org
// (once per page). Returns the names that had to be installed: these are the
// ones a reader may need to install too.
export async function installPackages(webR, packages) {
  const todo = packages.filter((p) => !installed.has(p));
  if (todo.length) {
    const missing = await (await webR.evalR(".hn_missing_packages(pkgs)", { env: { pkgs: todo } })).toJs();
    const names = missing.values ?? [];
    const job = names.length ? webR.installPackages(names, { quiet: true }) : Promise.resolve();
    for (const p of todo) installed.set(p, job.then(() => names.includes(p)));
  }
  const flags = await Promise.all(packages.map((p) => installed.get(p)));
  return packages.filter((_, i) => flags[i]);
}
