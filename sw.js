// Service worker jen pro systémová upozornění (nic neukládá do mezipaměti).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const id = e.notification.data && e.notification.data.id;
  const mk = e.notification.data && e.notification.data.mk;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    // Akcie mají vlastní stránku akcie.html, kryptoměny hlavní stránku.
    const page = c => /akcie\.html/.test(c.url) === (mk === 'st');
    const c = cs.find(page) || cs[0];
    if (c) { c.postMessage({ open: id, mk }); return c.focus(); }
    return self.clients.openWindow(mk === 'st' ? 'akcie.html' : './');
  }));
});
