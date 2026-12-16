const CACHE = "mala-v5";
const CORE = ["./", "./index.html", "./manifest.webmanifest", "./icon-192.png", "./icon-512.png", "./icon-maskable-512.png", "./apple-touch-icon.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});
// Cache first for the app files; fonts are saved the first time they load so the app works offline.
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;
  const fonts = url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com";
  if (!sameOrigin && !fonts) return;
  if (url.pathname.endsWith("firebase-config.js")) return;
  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req).then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put("./index.html", copy)); return res; })
        .catch(() => caches.match("./index.html"))
    );
    return;
  }
  e.respondWith(
    caches.match(req).then((hit) => {
      const net = fetch(req).then((res) => {
        if (res && (res.ok || res.type === "opaque")) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      }).catch(() => hit);
      return hit || net;
    })
  );
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) { if ("focus" in c) return c.focus(); }
      return self.clients.openWindow("./");
    })
  );
});

// ---- Daily reminder (runs from Periodic Background Sync, where the phone allows it) ----
function localDayKey(d) { const p = (n) => (n < 10 ? "0" + n : "" + n); return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()); }
function shouldRemind(rec, now) {
  if (!rec || !rec.on) return false;
  const h = now.getHours();
  if (h < 6 || h >= 22) return false;
  if (rec.lastMala === localDayKey(now)) return false;
  if (rec.lastNote && now.getTime() - rec.lastNote < (rec.hours || 5) * 3600 * 1000 * 0.8) return false;
  return true;
}
self.__shouldRemind = shouldRemind;
function kv(mode, fn) {
  return new Promise((res, rej) => {
    const r = indexedDB.open("mala-sw", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("kv");
    r.onerror = () => rej(r.error);
    r.onsuccess = () => {
      const db = r.result, tx = db.transaction("kv", mode), out = fn(tx.objectStore("kv"));
      tx.oncomplete = () => { db.close(); res(out && out.result); };
      tx.onerror = () => rej(tx.error);
    };
  });
}
async function remind() {
  const rec = await kv("readonly", (st) => st.get("reminder"));
  const now = new Date();
  if (!shouldRemind(rec, now)) return;
  await self.registration.showNotification("Radhe Radhe, " + (rec.name || ""), {
    body: "No mala yet today. A few quiet minutes for your japa?",
    tag: "mala-remind", icon: "icon-192.png", badge: "icon-192.png", vibrate: [100, 50, 100]
  });
  rec.lastNote = now.getTime();
  await kv("readwrite", (st) => st.put(rec, "reminder"));
}
self.addEventListener("periodicsync", (e) => { if (e.tag === "mala-remind") e.waitUntil(remind()); });
