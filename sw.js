// Service worker of the book (registered by lib/js/live/page.js on pages with
// live content). It sits at the site root, so it serves every page.
//
// 1. Cross-origin isolation: adds COOP/COEP headers to every response, so
//    pages are crossOriginIsolated (webR's faster channel, SharedArrayBuffer)
//    also on hosts that cannot set headers (GitHub Pages).
// 2. Stop flags for running code: refresh() in R asks, with a synchronous request
//    from webR's worker, whether its run should stop:
//      GET <root>/__hn/ctl?run=<id>   ->   "1" (stop) or "0"
//    The page sets flags with postMessage({ type: "hn-flag", run, value }).
//    (webR's worker cannot receive messages while R runs; a synchronous
//    request to this separate worker is the one way in.)
const flags = new Map();

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("message", (event) => {
  const m = event.data;
  if (m?.type !== "hn-flag") return;
  if (m.value) flags.set(String(m.run), m.value);
  else flags.delete(String(m.run));
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin === self.location.origin && url.pathname.endsWith("/__hn/ctl")) {
    const value = flags.get(url.searchParams.get("run") ?? "") ?? 0;
    event.respondWith(new Response(String(value), {
      headers: { "content-type": "text/plain", "cache-control": "no-store" },
    }));
    return;
  }
  if (request.cache === "only-if-cached" && request.mode !== "same-origin") return;
  event.respondWith(fetch(request).then((response) => {
    if (response.status === 0) return response;   // opaque: nothing to add
    const headers = new Headers(response.headers);
    headers.set("Cross-Origin-Embedder-Policy", "credentialless");
    headers.set("Cross-Origin-Opener-Policy", "same-origin");
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }).catch(() => fetch(request)));
});
