// Cross-origin isolation and the stop flags of running code, through the book's
// service worker (sw.js at the site root).
//
// ensureIsolation(): on the first visit, registers the service worker and
// reloads the page once, so that it is served with the isolation headers.
// Without service workers (plain http other than localhost, some private
// modes) the page simply stays as it is: code then runs to the end.
const ROOT = new URL("../../../", import.meta.url);
const TRIED = "hn-sw-reload";

export const controlUrl = new URL("__hn/ctl", ROOT).href;
// Where the book is served (its root folder)
export const bookRoot = ROOT.href;

export async function ensureIsolation() {
  if (!("serviceWorker" in navigator) || !window.isSecureContext) return { stoppable: false };
  const controlled = !!navigator.serviceWorker.controller;
  if (!controlled) {
    try {
      await navigator.serviceWorker.register(new URL("sw.js", ROOT), { scope: ROOT.pathname });
      await navigator.serviceWorker.ready;
      let tried = null;
      try { tried = sessionStorage.getItem(TRIED); sessionStorage.setItem(TRIED, "1"); } catch { /* no storage */ }
      if (!tried) { location.reload(); await new Promise(() => {}); }   // reload once, wait for it
    } catch {
      return { stoppable: false };
    }
  }
  return { stoppable: !!navigator.serviceWorker.controller };
}

// Ask the service worker to stop (value 1) or clear (0) the flag of a run
export function setStopFlag(run, value) {
  navigator.serviceWorker?.controller?.postMessage({ type: "hn-flag", run, value });
}
