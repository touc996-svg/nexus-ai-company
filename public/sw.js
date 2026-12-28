const offline = 'nexus-offline-v15'
self.addEventListener('install', event => {
 event.waitUntil(caches.open(offline).then(cache => cache.add('/offline.html')))
 self.skipWaiting()
})
self.addEventListener('activate', event => {
 event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('nexus-offline-') && k !== offline).map(k => caches.delete(k)))).then(() => self.clients.claim()))
})
// Authenticated pages, API responses and documents never enter the offline cache.
self.addEventListener('fetch', event => {
 if(event.request.method === 'GET' && event.request.mode === 'navigate' && new URL(event.request.url).origin === self.location.origin)
  event.respondWith(fetch(event.request).catch(() => caches.match('/offline.html')))
})
self.addEventListener('push', event => {
 event.waitUntil(self.registration.showNotification('Nexus', {body:'An update is available in your account.',icon:'/icon-192.png',tag:'nexus-update',data:{url:'/'}}))
})
self.addEventListener('notificationclick', event => {
 event.notification.close()
 event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(windows => {
  const open=windows.find(w=>new URL(w.url).origin===self.location.origin)
  return open ? open.focus() : self.clients.openWindow('/')
 }))
})
