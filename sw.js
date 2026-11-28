// Guarda as telas do app para abrir sem internet. Os dados não passam por aqui:
// as chamadas ao Supabase vão sempre direto para a rede.
const VERSAO = "meus-gastos-v3";
const ARQUIVOS = [
  "./", "index.html", "style.css", "app.js", "store.js", "config.js", "manifest.webmanifest",
  "icons/icon-192.png", "icons/icon-512.png",
];
const CDN = "https://cdn.jsdelivr.net/";

self.addEventListener("install", (ev) => {
  ev.waitUntil(caches.open(VERSAO).then((c) => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (ev) => {
  ev.waitUntil(
    caches.keys()
      .then((chaves) => Promise.all(chaves.filter((k) => k !== VERSAO).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (ev) => {
  const req = ev.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const doApp = url.origin === self.location.origin;
  const daCdn = req.url.startsWith(CDN);
  if (!doApp && !daCdn) return;

  if (daCdn) {
    ev.respondWith(caches.match(req).then((r) => r || fetch(req).then((resp) => {
      const copia = resp.clone();
      caches.open(VERSAO).then((c) => c.put(req, copia));
      return resp;
    })));
    return;
  }

  ev.respondWith(
    fetch(req)
      .then((resp) => {
        const copia = resp.clone();
        caches.open(VERSAO).then((c) => c.put(req, copia));
        return resp;
      })
      .catch(() => caches.match(req).then((r) => r || caches.match("index.html"))),
  );
});
