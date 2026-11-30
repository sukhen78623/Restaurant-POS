// Keeps the app files on the device so it opens with no internet.
// Bump VERSION whenever any app file changes, so phones pick up the new files.
const VERSION = 'pos-v3-8';
const FILES = [
  './',
  'index.html',
  'manifest.webmanifest',
  'icon.svg',
  'css/app.css',
  'js/app.js',
  'js/core/errors.js',
  'js/core/ids.js',
  'js/core/money.js',
  'js/core/db.js',
  'js/services/index.js',
  'js/services/settings.js',
  'js/services/counters.js',
  'js/services/menu.js',
  'js/services/orders.js',
  'js/services/tables.js',
  'js/services/sections.js',
  'js/services/kots.js',
  'js/services/printers.js',
  'js/services/security.js',
  'js/services/bills.js',
  'js/services/reprints.js',
  'js/services/printing.js',
  'js/print/escpos.js',
  'js/print/render.js',
  'js/print/templates.js',
  'js/print/bluetooth.js',
  'js/print/systemPrint.js',
  'js/ui/dom.js',
  'js/ui/format.js',
  'js/ui/image.js',
  'js/ui/kotText.js',
  'js/screens/dashboard.js',
  'js/screens/newOrder.js',
  'js/screens/order.js',
  'js/screens/review.js',
  'js/screens/orders.js',
  'js/screens/menu.js',
  'js/screens/settings.js',
  'js/screens/tables.js',
  'js/screens/sections.js',
  'js/screens/printers.js',
  'js/screens/security.js',
  'js/screens/lock.js',
  'js/screens/reports.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request).catch(() => caches.match('index.html'))),
  );
});
