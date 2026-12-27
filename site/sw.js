/* Service worker : application installable et utilisable avec un réseau faible.
   - Jamais de mise en cache des appels à Supabase ni aux fonctions serveur
   - Page, script et configuration : réseau d'abord (toujours la dernière version)
   - Bibliothèques, polices, icônes : cache d'abord */
const V = 'kit-ecole-202612280033';
const CORE = ['./', 'index.html', 'app.js', 'boot.js', 'config.js', 'manifest.webmanifest', 'vendor/supabase.js', 'vendor/xlsx.full.min.js', 'vendor/fonts.css', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => Promise.all(CORE.map(u => c.add(u).catch(() => {})))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V && k !== 'kit-media').map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (u.pathname.endsWith('/config.js')){ e.respondWith(fetch(r).catch(() => caches.match(r))); return; }
  if (r.method !== 'GET' || u.origin !== location.origin) return;
  if (r.mode === 'navigate'){ e.respondWith(fetch(r).then(res => { if (res.ok){ const cl = res.clone(); caches.open(V).then(c => c.put('index.html', cl)); } return res; }).catch(() => caches.match('index.html'))); return; }
  if (u.search.includes('client=')) return;
  if (/\.(mp4|webm)$/.test(u.pathname)) return;               // vidéos : directement depuis le réseau
  const stat = /\/(vendor|icons)\//.test(u.pathname);
  if (stat){ e.respondWith(caches.match(r).then(m => m || fetch(r).then(res => { if (res.ok){ const cl = res.clone(); caches.open(V).then(c => c.put(r, cl)); } return res; }))); return; }
  e.respondWith(fetch(r).then(res => { if (res.ok && res.type === 'basic'){ const cl = res.clone(); caches.open(V).then(c => c.put(r, cl)); } return res; }).catch(() => caches.match(r).then(m => m || caches.match('index.html'))));
});
