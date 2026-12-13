/* Qreek service worker: makes the app installable and shows push notifications.
   It deliberately caches nothing: balances and payments must always be live. */

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

const OFFLINE_HTML = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Qreek: offline</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#060e1a;color:#f0f4ff;
font-family:Montserrat,system-ui,sans-serif;text-align:center;padding:24px}p{color:#8ba4c0}button{margin-top:16px;background:#00d4aa;
color:#060e1a;border:0;border-radius:12px;padding:12px 22px;font-weight:600;font-size:15px}</style></head><body><div>
<h2>You're offline</h2><p>Qreek needs an internet connection to show your live balances and payments.</p>
<button onclick="location.reload()">Try again</button></div></body></html>`;

// Pages always come from the network; only when there is no connection do we show a friendly offline screen.
self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') return;
  event.respondWith(
    fetch(event.request).catch(() => new Response(OFFLINE_HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }))
  );
});

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (_) { data = { body: event.data && event.data.text() }; }
  const title = data.title || 'Qreek';
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || '',
      icon: '/icons/icon-192.png',
      badge: '/icons/badge-96.png',
      tag: data.tag || undefined,
      renotify: Boolean(data.tag),
      data: { url: data.url || '/dashboard' },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || '/dashboard', self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((w) => w.url.startsWith(self.location.origin) && 'focus' in w);
      if (open) {
        return open.focus().then((w) => (w && 'navigate' in w ? w.navigate(target) : w));
      }
      return self.clients.openWindow(target);
    })
  );
});
