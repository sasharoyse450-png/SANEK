const files = FILES_HERE,
  key = 'sanek5-' + self.registration.scope + '-VERSION_HERE'
const urls = new Set(files.map((x) => new URL(x, self.registration.scope).href))
self.oninstall = (e) => e.waitUntil(caches.open(key).then((c) => c.addAll(files)))
self.onactivate = (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((x) => x.startsWith('sanek5-' + self.registration.scope + '-') && x !== key)
            .map((x) => caches.delete(x)),
        ),
      ),
  )
self.onfetch = (e) => {
  const r = e.request
  if (r.method !== 'GET' || (!urls.has(r.url) && r.mode !== 'navigate')) return
  e.respondWith(
    (async () => {
      const c = await caches.open(key)
      if (r.mode === 'navigate') {
        try {
          return await fetch(r)
        } catch {
          return c.match('./index.html', { ignoreVary: true })
        }
      }
      return (await c.match(r.url, { ignoreVary: true })) || fetch(r)
    })(),
  )
}
self.onpush = (e) =>
  e.waitUntil(self.registration.showNotification('SANEK', { body: 'Новое сообщение', icon: './192.png' }))
self.onnotificationclick = (e) => {
  e.notification.close()
  e.waitUntil(clients.openWindow(self.registration.scope))
}
