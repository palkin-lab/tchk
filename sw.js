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

// Ask tabs for a matching account and room. Never open a different session
// or expose room names, homeservers or account identifiers in the URL.
self.onnotificationclick = event => {
  const tag = event.notification.tag
  event.notification.close()
  event.waitUntil((async () => {
    const tabs = await clients.matchAll({ type: 'window' })
    for (const tab of tabs) {
      if (!tab.url.startsWith(self.registration.scope)) continue
      const match = await new Promise(resolve => {
        const channel = new MessageChannel()
        const timeout = setTimeout(() => { channel.port1.close(); resolve(false) }, 500)
        channel.port1.onmessage = e => {
          clearTimeout(timeout)
          channel.port1.close()
          resolve(e.data === true)
        }
        tab.postMessage({ alertTag: tag }, [channel.port2])
      })
      if (match) {
        await tab.focus()
        tab.postMessage({ openAlert: tag })
        return
      }
    }
    if (event.notification.data?.push && /^[a-f0-9]{64}$/.test(tag)) {
      await clients.openWindow(self.registration.scope + '#alert=' + tag)
    }
  })())
}

// The gateway sends two opaque digests. Resolve them only on this device,
// using the verified account and its own Matrix notification history.
function readPreview() {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('tchk-remembered-login-v1')
    open.onupgradeneeded = () => open.transaction.abort()
    open.onerror = open.onblocked = () => reject(Error('Login unavailable'))
    open.onsuccess = () => {
      const db = open.result
      try {
        const tx = db.transaction('session', 'readonly')
        const store = tx.objectStore('session')
        const login = store.get('active')
        const preview = store.get('preview')
        tx.oncomplete = () => resolve({login: login.result, preview: preview.result})
        tx.onabort = () => reject(tx.error)
      } catch (e) { reject(e) }
      finally { db.close() }
    }
  })
}

async function hashPair(a, b) {
  const bytes = new TextEncoder().encode(JSON.stringify([a, b]))
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), x => x.toString(16).padStart(2, '0')).join('')
}

async function resolvePreview({tag, id}, signal) {
  const {login, preview} = await readPreview()
  if (!login || !preview?.tags?.includes(tag) || signal.aborted) return
  const {server, user_id: user, access_token: token} = login
  const origin = new URL(server)
  if (origin.origin !== server || !user || !token ||
      (origin.protocol !== 'https:' && !(origin.protocol === 'http:' &&
       ['127.0.0.1','localhost','[::1]'].includes(origin.hostname)))) return
  const options = {cache: 'no-store', redirect: 'error', credentials: 'omit',
    referrerPolicy: 'no-referrer', signal}
  const profile = await fetch('/chat/servers.json', options)
  if (!profile.ok) return
  const cfg = await profile.json()
  const allowed = [...new Set(cfg.servers.map(x => new URL(x).origin))]
  const viaApp = proxyServer(cfg, self.registration.scope) === server
  const push = cfg.workspaces?.[server]?.webPush
  if (!push || push.probeOnly || push.app !== preview.app ||
      JSON.stringify(allowed) !== login.policy ||
      (allowed.length && !allowed.includes(server))) return

  const prefix = 'tchk:matrix:' + encodeURIComponent(server) + ':' + encodeURIComponent(user) + ':'
  const stillEnabled = async () => {
    const now = await readPreview()
    return !signal.aborted && now.login?.access_token === token &&
      now.login.user_id === user && now.login.server === server &&
      now.preview?.app === preview.app && now.preview?.tags?.includes(tag)
  }
  // A large history can outlive the iOS delivery window. Normally only one
  // event is needed. Widen once for out-of-order delivery or concurrent chats.
  for (const limit of [1, 12]) {
    if (limit > 1 && !await stillEnabled()) return
    const response = await fetch((viaApp ? '/chat' : server) + '/_matrix/client/v3/notifications?limit=' + limit, {
      ...options, ...(viaApp ? {mode: 'same-origin'} : {}),
      headers: {Authorization: 'Bearer ' + token, ...(viaApp ? {'X-Tchk-Matrix':'1'} : {})},
    })
    if (!response.ok) return
    const {notifications} = await response.json()
    if (!notifications.length) return
    for (const {room_id: room, event: ev} of notifications.slice(0, limit)) {
      if (!room || !ev?.event_id || await hashPair(tag, ev.event_id) !== id) continue
      if (await hashPair(prefix, encodeURIComponent(room)) !== tag ||
          ev.type !== 'm.room.message' || ev.sender === user || ev.unsigned?.redacted_because ||
          (ev.room_id && ev.room_id !== room) ||
          !['m.text','m.notice','m.emote'].includes(ev.content?.msgtype) ||
          typeof ev.content.body !== 'string' ||
          ev.content['m.relates_to']?.rel_type === 'm.replace') return
      let text = ev.content.body
      if (ev.content['m.relates_to']?.['m.in_reply_to'])
        text = text.replace(/^(?:>[^\n]*\n)+\n/, '')
      if (!await stillEnabled()) return
      return Array.from(text.trim().replace(/\s+/g, ' ')).slice(0,110).join('')
    }
  }
}

async function previewBody(data) {
  const controller = new AbortController()
  let timer
  try {
    return await Promise.race([
      resolvePreview(data, controller.signal),
      new Promise(resolve => {
        timer = setTimeout(() => { controller.abort(); resolve() }, 4500)
      }),
    ])
  } catch { return undefined }
  finally { clearTimeout(timer) }
}

// Delivery contains only digests. An open tab may already have shown the
// same event. Use its room tag, and serialize both paths where supported.
self.onpush = event => {
  event.waitUntil((async () => {
    let data
    try { data = event.data.json() } catch { return }
    const digest = /^[a-f0-9]{64}$/
    if (typeof data?.tag !== 'string' || !digest.test(data.tag) ||
        typeof data.id !== 'string' || !digest.test(data.id)) return
    const deliver = async () => {
      const existing = await self.registration.getNotifications({tag:data.tag})
      if (existing.some(n => n.data?.id === data.id)) return
      const lang = self.navigator.language.split('-')[0]
      const check = /^[a-f0-9]{64}$/.test(data.test || '')
      const fallback = check
        ? (lang === 'ru' ? 'Проверка уведомлений' : lang === 'es' ? 'Notificación de prueba' : 'Test notification')
        : lang === 'ru' ? 'Новое сообщение' : lang === 'es' ? 'Mensaje nuevo' : 'New message'
      const body = check ? fallback : (await previewBody(data) || fallback)
      await self.registration.showNotification(lang === 'ru' ? 'ТЧК' : 'DOT', {
        tag:data.tag, data:{id:data.id,push:true}, body, icon:'/chat/icon-192.png',
      })
      if (check) {
        // Retire only this temporary browser subscription, never a replacement.
        const sub = await self.registration.pushManager.getSubscription()
        if (!sub) return
        const bytes = new TextEncoder().encode(sub.endpoint)
        const digest = await crypto.subtle.digest('SHA-256', bytes)
        const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,'0')).join('')
        if (hash === data.test) await sub.unsubscribe()
      }
    }
    if (self.navigator.locks) await self.navigator.locks.request('alert-' + data.tag,deliver)
    else await deliver()
  })())
}
