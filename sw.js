// Offline: pliki aplikacji z pamięci podręcznej, zapytania do bazy produktów zawsze z sieci.
// Zmiana WERSJA wymusza pobranie nowych plików po aktualizacji.
const WERSJA = 'trening-4';
const PLIKI = ['./', 'index.html', 'style.css', 'plan.js', 'progresja.js', 'app.js', 'manifest.webmanifest', 'ikona-180.png', 'ikona-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(WERSJA).then((c) => c.addAll(PLIKI)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((k) => Promise.all(k.filter((n) => n !== WERSJA).map((n) => caches.delete(n)))).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin && !url.hostname.endsWith('jsdelivr.net')) return;
  // najpierw sieć, żeby aktualizacje docierały od razu; pamięć podręczna, gdy sieci brak
  e.respondWith(
    fetch(e.request)
      .then((r) => {
        const kopia = r.clone();
        caches.open(WERSJA).then((c) => c.put(e.request, kopia));
        return r;
      })
      .catch(() => caches.match(e.request))
  );
});
