'use strict';

const CACHE_VERSION = 'galgame-catalog-v5.0.4';
const COVER_CACHE = 'galgame-covers-v5';
const MAX_COVER_CACHE = 80;
const COVER_HOSTS = new Set(['lain.bgm.tv', 't.vndb.org']);

const SHELL_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './assets/whale/whale-idle.webp',
  './assets/whale/whale-light-on.webp',
  './assets/whale/whale-light-off.webp',
  './galgame-catalog-data.json',
  './covers.json',
  './synopses.json',
  './manifest.webmanifest',
  './icons/favicon.png',
  './icons/brand-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then((cache) => cache.addAll(SHELL_ASSETS)).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('galgame-catalog-') && k !== CACHE_VERSION)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

async function putBoundedCoverCache(req, res) {
  try {
    const cache = await caches.open(COVER_CACHE);
    await cache.put(req, res);
    const keys = await cache.keys();
    if (keys.length > MAX_COVER_CACHE) {
      const overflow = keys.length - MAX_COVER_CACHE;
      for (let i = 0; i < overflow; i += 1) {
        await cache.delete(keys[i]);
      }
    }
  } catch (_) {}
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Bounded runtime cache for external Bangumi / VNDB cover images (never pre-cached)
  if (COVER_HOSTS.has(url.hostname)) {
    event.respondWith(
      caches.open(COVER_CACHE).then((cache) =>
        cache.match(req).then((cached) => {
          if (cached) return cached;
          return fetch(req).then((res) => {
            if (res && (res.ok || res.type === 'opaque')) {
              putBoundedCoverCache(req, res.clone());
            }
            return res;
          });
        }),
      ),
    );
    return;
  }

  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const clone = res.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put('./index.html', clone));
          }
          return res;
        })
        .catch(() => caches.match('./index.html').then((cached) => cached || caches.match('./'))),
    );
    return;
  }

  if (
    url.pathname.endsWith('/galgame-catalog-data.json') ||
    url.pathname.endsWith('/covers.json') ||
    url.pathname.endsWith('/synopses.json')
  ) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const clone = res.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put(req, clone));
          }
          return res;
        })
        .catch(() => caches.match(req)),
    );
    return;
  }

  // Network-first for shell code so updates apply on refresh; cache is offline fallback.
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok) {
          const clone = res.clone();
          caches.open(CACHE_VERSION).then((cache) => cache.put(req, clone));
        }
        return res;
      })
      .catch(() => caches.match(req)),
  );
});
