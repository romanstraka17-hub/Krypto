// Service worker jen pro systémová upozornění (nic neukládá do mezipaměti).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const id = e.notification.data && e.notification.data.id;
  const mk = e.notification.data && e.notification.data.mk;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    if (cs.length) { cs[0].postMessage({ open: id, mk }); return cs[0].focus(); }
    return self.clients.openWindow('./');
  }));
});
