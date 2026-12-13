// Carnet : notifications et ouverture hors connexion.
const CACHE = "carnet-v5";
const SHELL = ["/", "/app.css?v=4", "/js/core.js?v=5", "/js/today.js?v=5", "/js/agenda.js?v=5", "/js/tasks.js?v=5", "/js/projects.js?v=5", "/js/messages.js?v=5", "/js/memories.js?v=5", "/js/habits.js?v=5", "/js/vault.js?v=5", "/js/settings.js?v=5"];
self.addEventListener("install", (e) => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {})); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || u.pathname.startsWith("/api/")) return;
  // Réseau d'abord (pour avoir toujours la dernière version), copie de secours hors connexion.
  e.respondWith(fetch(e.request).then((r) => { if (r.ok) { const c = r.clone(); caches.open(CACHE).then((x) => x.put(e.request, c)); } return r; }).catch(() => caches.match(e.request).then((r) => r || caches.match("/"))));
});
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data.json(); } catch { d = { title: "Carnet", body: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.title || "Carnet", { body: d.body || "", tag: d.tag, renotify: !!d.tag, icon: "/icon-192.png", badge: "/badge.png", data: { url: d.url || "/" } }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || "/", location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((cs) => {
    for (const c of cs) if (new URL(c.url).origin === location.origin) { c.postMessage({ url: e.notification.data?.url || "/" }); return c.focus(); }
    return self.clients.openWindow(url);
  }));
});
