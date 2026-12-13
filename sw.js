/*
  Permite usar la app sin internet.
  Siempre intenta traer la versión más nueva; si no hay conexión, usa la última guardada.
*/
const CACHE = 'vocabulaire-v4';
const BASICOS = [
  './',
  'index.html',
  'styles.css?v=3.5',
  'script.js?v=3.6',
  'vocabulario.json',
  'manifest.json',
  'icons/icon-192.png',
  'https://unpkg.com/lucide@1.91.0/dist/umd/lucide.min.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(BASICOS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  event.respondWith(
    fetch(req)
      .then(resp => {
        // Una respuesta con error o vacía (como una publicación dañada) no reemplaza la copia buena
        const empty = resp.type !== 'opaque' && resp.headers.get('content-length') === '0';
        if (!resp || empty || !(resp.ok || resp.type === 'opaque')) throw new Error('respuesta no válida');
        const copy = resp.clone();
        caches.open(CACHE).then(cache => cache.put(req, copy));
        return resp;
      })
      .catch(() => caches.match(req, { ignoreSearch: req.mode === 'navigate' })
        .then(hit => hit || (req.mode === 'navigate' ? caches.match('index.html') : undefined))
        .then(hit => hit || fetch(req)))
  );
});
