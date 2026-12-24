import { tr } from './i18n'
import { body, type Client, type Room } from './matrix'
import { profileHash } from './room-profile'

export async function allowAlerts() {
  // Permission requests must stay on the user's click, before any other await.
  try {
    if (!window.Notification || !navigator.serviceWorker ||
        (Notification.permission !== 'granted' &&
          await Notification.requestPermission() !== 'granted')) return false
    const worker = await navigator.serviceWorker.getRegistration('/chat/')
    return !!worker?.active && typeof worker.showNotification === 'function'
  } catch {
    return false
  }
}

// App-open alerts only. No push subscription, server registration or persisted
// message history. The tag is scoped to the Matrix account and room.
export function listenForAlerts(c: Client, preview: boolean, sound: boolean) {
  const seen = new Map<string, string>()
  let active = true
  const tag = (r: Room) => profileHash(c.prefix, r.key)
  const registration = () => navigator.serviceWorker.getRegistration('/chat/')
  async function clear(r: Room) {
    const worker = await registration()
    if (!worker) return
    for (const n of await worker.getNotifications({ tag: await tag(r) })) {
      if (!active || !r.unread || c.disposed) n.close()
    }
  }
  c.dismiss = r => {
    seen.delete(r.key)
    void clear(r).catch(() => {})
  }
  c.notify = (r, event) => {
    const eligible = () => active && !c.disposed && document.hidden &&
      r.unread > 0 && !r.locked && c.rooms.includes(r) &&
      r.list().items.at(-1)?.event_id === event.event_id &&
      Notification.permission === 'granted'
    if (!eligible() || seen.get(r.key) === event.event_id) return
    seen.set(r.key, event.event_id)
    async function show() {
      const worker = await registration()
      if (!worker?.active) return
      const key = await tag(r)
      const id = await profileHash(key, event.event_id)
      const deliver = async () => {
        const existing = await worker.getNotifications({ tag: key })
        if (!eligible() || existing.some(n => n.data?.id === id)) return
        await worker.showNotification(r.name, {
          body: preview ? body(event).slice(0, 110) : tr('newMessage'),
          tag: key, data: { id }, silent: !sound,
        })
        if (!active || !r.unread || c.disposed) await clear(r)
      }
      if (navigator.locks) await navigator.locks.request('alert-' + key, deliver)
      else await deliver()
    }
    void show().catch(() => {})
  }
  return () => {
    active = false
    c.notify = c.dismiss = undefined
    for (const r of c.rooms) if (seen.has(r.key)) void clear(r).catch(() => {})
  }
}
