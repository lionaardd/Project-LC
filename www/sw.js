// Cambia VERSION a ogni release per forzare l'aggiornamento della PWA
const VERSION = 'plc-0.5.2';
const ASSETS = [
  './', 'index.html', 'style.css', 'manifest.webmanifest', 'vendor/peerjs.min.js', 'vendor/mqtt.min.js',
  'src/main.js', 'src/game.js', 'src/render.js', 'src/map.js', 'src/light.js', 'src/audio.js',
  'src/input.js', 'src/net.js', 'src/font.js', 'src/sprites.js', 'src/data.js', 'src/rng.js', 'src/scenes.js', 'src/monsters.js', 'src/voice.js', 'font/lcpixel.ttf',
  'sfx/scare.mp3', 'sfx/grab.mp3', 'sfx/hit.mp3', 'sfx/descent.mp3',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-180.png', 'img/scare.png',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// network-first per avere sempre l'ultima versione quando c'è rete; cache come fallback offline
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    fetch(req).then(res => {
      const copy = res.clone();
      caches.open(VERSION).then(c => c.put(req, copy));
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }))
  );
});
