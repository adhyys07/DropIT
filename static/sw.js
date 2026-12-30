/* DropIT service worker — caches the app shell only.
   Signalling (/socket.io/) and object URLs are never cached. */

const VERSION = 'dropit-v3';
const SHELL = [
  '/',
  '/index.html',
  '/sender.html',
  '/reciever.html',
  '/css/dropit.css',
  '/js/protocol.js',
  '/js/send-engine.js',
  '/js/recv-engine.js',
  '/js/preview.js',
  '/js/history.js',
  '/js/preferences.js',
  '/js/app-component.js',
  '/js/idb-store.js',
  '/js/extras.js',
  '/js/reconnect.js',
  '/js/uploader.js',
  '/host.html',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/favicon-64.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(VERSION)
      // addAll fails the whole install if any single entry 404s; cache
      // individually so a missing icon cannot break the install.
      .then((c) => Promise.allSettled(SHELL.map((u) => c.add(u))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;

  // PWA share target: the OS POSTs files here. A static page cannot read a
  // POST body, so stash the files in a cache and redirect to a GET.
  if (req.method === 'POST' && new URL(req.url).pathname === '/sender.html') {
    event.respondWith((async () => {
      try {
        const data = await req.formData();
        const files = data.getAll('files').filter((f) => f && f.name);
        const text = data.get('text') || data.get('title') || '';
        const db = await new Promise((resolve, reject) => {
          const opening = indexedDB.open('dropit', 2);
          opening.onupgradeneeded = () => {
            for (const name of ['chunks', 'meta', 'preferences'])
              if (!opening.result.objectStoreNames.contains(name))
                opening.result.createObjectStore(name);
          };
          opening.onsuccess = () => resolve(opening.result);
          opening.onerror = () => reject(opening.error);
        });
        await new Promise((resolve, reject) => {
          const tx = db.transaction('preferences', 'readwrite');
          tx.objectStore('preferences').put({ text, files }, 'dropit.shared');
          tx.oncomplete = resolve;
          tx.onerror = tx.onabort = () => reject(tx.error);
        });
        db.close();
        return Response.redirect('/sender.html?shared=1', 303);
      } catch {
        return new Response('Could not save shared files. Please open DropIT and select them again.', { status: 500 });
      }
    })());
    return;
  }

  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.startsWith('/socket.io/')) return;
  // Hosted uploads and API responses must never enter the app-shell cache.
  if (url.pathname.startsWith('/f/')) return;
  if (url.pathname.startsWith('/api/')) return;   // never cache signalling
  if (url.pathname === '/healthz') return;

  // Navigations: network first, so a deploy is picked up immediately.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(() => caches.match(req).then((hit) => hit || caches.match('/index.html')))
    );
    return;
  }

  const save = (res) => {
    if (res && res.ok && res.type === 'basic') {
      const copy = res.clone();
      caches.open(VERSION).then((c) => c.put(req, copy)).catch(() => {});
    }
    return res;
  };

  // Code is network-first: cache-first with a fixed VERSION meant an edited
  // script was served from cache forever, so deploys silently did nothing.
  // Everything else (icons, manifest) stays cache-first.
  if (/\.(?:js|mjs|css)$/.test(url.pathname)) {
    event.respondWith(fetch(req).then(save).catch(() => caches.match(req)));
    return;
  }

  event.respondWith(caches.match(req).then((hit) => hit || fetch(req).then(save)));
});
