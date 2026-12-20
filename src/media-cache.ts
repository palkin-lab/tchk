import { tr } from './i18n.ts'
import type { Client } from './matrix'

export const MiB = 1024 * 1024
export type Kind = 'image' | 'video' | 'poster' | 'audio'
type Item = {
  key: string
  kind: Kind
  used: number
  size: number
  type: string
}
type Settings = { limit: number; epoch: number; last: number }
const updates = 'tchk-media-change'
const notify = () => window.dispatchEvent(new Event(updates))
const tabs =
  typeof BroadcastChannel === 'function' ? new BroadcastChannel(updates) : null
if (tabs) tabs.onmessage = notify

// The same user ID and MXC address can exist on unrelated servers.
function scope(c: Client) {
  if (!c.transport) throw Error(tr('demoCache'))
  return JSON.stringify([c.transport.session.server, c.uid])
}
let opening: Promise<IDBDatabase> | undefined
function open() {
  return (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open('tchk-matrix-media-v1', 1)
    r.onupgradeneeded = () => {
      for (const name of ['settings', 'meta', 'bytes'])
        r.result.createObjectStore(name)
    }
    r.onerror = () => reject(r.error)
    r.onsuccess = () => {
      const db = r.result
      db.onversionchange = () => {
        db.close()
        opening = undefined
      }
      db.onclose = () => {
        opening = undefined
      }
      resolve(db)
    }
  }).catch((error) => {
    opening = undefined
    throw error
  }))
}
function get<T>(req: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}
async function transaction<T>(
  c: Client,
  write: boolean,
  run: (ctx: {
    meta: IDBObjectStore
    bytes: IDBObjectStore
    settings: Settings
    range: IDBKeyRange
  }) => Promise<T>,
) {
  const db = await open()
  const tx = db.transaction(
    ['settings', 'meta', 'bytes'],
    write ? 'readwrite' : 'readonly',
  )
  const done = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
  })
  const id = scope(c)
  const op = async () => {
    const store = tx.objectStore('settings')
    const settings: Settings = (await get(store.get(id))) ?? {
      limit: 1024 * MiB,
      epoch: 0,
      last: 0,
    }
    const result = await run({
      meta: tx.objectStore('meta'),
      bytes: tx.objectStore('bytes'),
      settings,
      range: IDBKeyRange.bound([id], [id, []]),
    })
    if (write) store.put(settings, id)
    return result
  }
  return (
    await Promise.all([
      op().catch((e) => {
        try {
          tx.abort()
        } catch {}
        throw e
      }),
      done,
    ])
  )[0]
}

export function mediaStats(c: Client) {
  return transaction(c, false, async ({ meta, settings, range }) => {
    const items: Item[] = await get(meta.getAll(range))
    const sizes = { video: 0, image: 0, audio: 0, poster: 0 }
    for (const i of items) sizes[i.kind] += i.size
    return {
      sizes,
      limit: settings.limit,
      total: items.reduce((n, i) => n + i.size, 0),
    }
  })
}
export function watchMedia(fn: () => void) {
  window.addEventListener(updates, fn)
  return () => window.removeEventListener(updates, fn)
}
type Change =
  | { clear: true; logout?: boolean }
  | { limit: number }
  | { item: Item; data: ArrayBuffer; epoch: number }
// Choose victims and write the new file in one transaction, even across tabs.
// Scanning metadata never materializes the other files in memory.
export async function changeCache(c: Client, change: Change) {
  const changed = await transaction(
    c,
    true,
    async ({ meta, bytes, settings, range }) => {
      if ('clear' in change) {
        meta.delete(range)
        bytes.delete(range)
        settings.epoch++
        if (change.logout) settings.limit = 1024 * MiB
        return true
      }
      if ('limit' in change) settings.limit = change.limit
      const incoming = 'item' in change ? change.item : undefined
      if (
        'item' in change &&
        (c.disposed ||
          settings.epoch !== change.epoch ||
          change.item.size > settings.limit)
      )
        return false
      const items: Item[] = await get(meta.getAll(range))
      let total = items.reduce(
        (n, i) => n + (i.key === incoming?.key ? 0 : i.size),
        incoming?.size ?? 0,
      )
      if (total > settings.limit) {
        for (const i of items.sort((a, b) => a.used - b.used)) {
          if (i.key === incoming?.key) continue
          const key = [scope(c), i.key]
          meta.delete(key)
          bytes.delete(key)
          total -= i.size
          if (total <= settings.limit) break
        }
      }
      if ('item' in change) {
        const key = [scope(c), change.item.key]
        change.item.used = ++settings.last
        bytes.put(change.data, key)
        meta.put(change.item, key)
      }
      return true
    },
  )
  if (changed) {
    notify()
    tabs?.postMessage(null)
  }
}
export async function cachedMedia(
  c: Client,
  kind: Kind,
  url: string,
  fetchBlob: () => Promise<Blob>,
  signal?: AbortSignal,
) {
  const key = kind + '|' + url
  const found = await transaction(
    c,
    true,
    async ({ settings, meta, bytes }) => {
      const id = [scope(c), key]
      const item: Item | undefined = await get(meta.get(id))
      if (item && !signal?.aborted) {
        const data = await get(bytes.get(id))
        if (data) {
          item.used = ++settings.last
          meta.put(item, id)
          return {
            blob: new Blob([data], { type: item.type }),
            epoch: settings.epoch,
          }
        }
      }
      return { epoch: settings.epoch }
    },
  ).catch(() => undefined)
  signal?.throwIfAborted()
  if (found?.blob) return { blob: found.blob, save: () => {} }
  const blob = await fetchBlob()
  let pending = true
  function save() {
    if (!pending || !found || !blob.size || c.disposed || signal?.aborted)
      return
    pending = false
    const item = {
      key,
      kind,
      size: blob.size,
      type: blob.type,
      used: 0,
    }
    void blob
      .arrayBuffer()
      .then((data) => changeCache(c, { item, data, epoch: found.epoch }))
      .catch(() => {})
  }
  if (kind !== 'video') save()
  return { blob, save }
}
