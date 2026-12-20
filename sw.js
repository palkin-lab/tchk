// The offline shell contains only files generated for this client.
self.oninstall = (event) =>
  event.waitUntil(
    (async () => {
      const store = await caches.open(cache)
      await Promise.all(
        files.map(async (path) => {
          const response = await fetch(path, {
            cache: 'reload',
            credentials: 'omit',
            redirect: 'error',
          })
          if (!response.ok) throw Error('Missing asset ' + path)
          await store.put(path, response)
        }),
      )
    })(),
  )
self.onfetch = (event) => {
  const url = new URL(event.request.url)
  if (
    event.request.method !== 'GET' ||
    url.origin !== self.location.origin ||
    !files.includes(url.pathname)
  )
    return
  event.respondWith(
    (async () => {
      const store = await caches.open(cache)
      return (await store.match(url.pathname)) || fetch(event.request)
    })(),
  )
}
self.onactivate = (event) =>
  event.waitUntil(
    (async () => {
      const old = (await caches.keys()).filter(
        (key) => key.startsWith('tchk-matrix-') && key !== cache,
      )
      await Promise.all(old.map((key) => caches.delete(key)))
      await clients.claim()
    })(),
  )
self.onmessage = (e) => {
  if (e.data !== 'apply') return
  e.waitUntil(
    (async () => {
      const tabs = (
        await clients.matchAll({ type: 'window', includeUncontrolled: true })
      ).filter((t) => t.url.startsWith(self.registration.scope))
      const answers = await Promise.all(
        tabs.map(
          (t) =>
            new Promise((resolve) => {
              const ch = new MessageChannel()
              ch.port1.onmessage = (ev) => resolve(ev.data === true)
              t.postMessage('ready?', [ch.port2])
              setTimeout(() => resolve(false), 2200)
            }),
        ),
      )
      if (answers.every(Boolean)) await self.skipWaiting()
      else e.source.postMessage('blocked')
    })(),
  )
}
