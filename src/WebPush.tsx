import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { SettingsRow, SwitchRow } from '@/components/macos/settings-row'
import { tr } from './i18n'
import { type Client } from './matrix'
import { profileHash } from './room-profile'
import { api } from './server'
import { storePreview } from './saved-session'

// One browser subscription per worker. Never persist a session token or the
// subscription endpoint. A different account cannot take over this slot.
const slot = 'tchk:push:v1'
const validKey = (key: unknown): key is string =>
  typeof key === 'string' && /^[\w-]{43}$/.test(key)
type Binding = { owner: string; key: string; app: string }
function binding(): Binding | undefined {
  const v = JSON.parse(localStorage.getItem(slot) || 'null')
  if (
    v &&
    validKey(v.key) &&
    typeof v.app === 'string' &&
    typeof v.owner === 'string'
  )
    return v
}
const supported = () =>
  !!(window.PushManager && window.Notification && navigator.serviceWorker)
const ownerOf = (c: Client) => profileHash(c.prefix, 'push')
const scope = () => navigator.serviceWorker.getRegistration('/chat/')

const bindingChanged = 'tchk-push-changed'

export function usePushPreview(c: Client, enabled: boolean) {
  const rooms = enabled && c.webPush ? c.rooms.filter(r => !r.locked).map(r => r.key).join(' ') : ''
  useEffect(() => {
    if (!c.transport || !c.webPush) return
    const session = c.transport.session
    const app = c.webPush.app
    let generation = 0
    const refresh = async () => {
      const current = ++generation
      const save = async () => {
        const b = binding()
        if (!rooms || !b || b.app !== app || b.owner !== await ownerOf(c)) return
        return Promise.all(rooms.split(' ').map(key => profileHash(c.prefix, key)))
      }
      const tags = await save().catch(() => undefined)
      if (generation === current && !c.disposed) {
        const allowed = c.memory?.getItem(c.prefix + 'alertText') === 'true'
        await storePreview(session, app, allowed ? tags : undefined).catch(() => toast.error(tr('deviceMemoryError')))
      }
    }
    const changed = (event: StorageEvent) => {
      if (event.key === slot || event.key === null) void refresh()
    }
    void refresh()
    window.addEventListener(bindingChanged, refresh)
    window.addEventListener('storage', changed)
    return () => {
      generation++
      window.removeEventListener(bindingChanged, refresh)
      window.removeEventListener('storage', changed)
    }
  }, [c, rooms])
}

async function proof(c: Client) {
  const t = c.transport!
  const result = await t.request(
    api + '/user/' + encodeURIComponent(c.uid) + '/openid/request_token',
    'POST',
    {},
    false,
    AbortSignal.timeout(5000),
  )
  const token = result.access_token
  if (
    typeof token !== 'string' ||
    !token ||
    token === t.session.access_token ||
    !(result.expires_in > 0)
  )
    throw Error()
  return token
}
async function manage(c: Client, data: object) {
  const r = await fetch('/chat/ext/v1/push', {
    method: 'POST',
    credentials: 'omit',
    redirect: 'error',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
    signal: AbortSignal.any([
      c.transport!.abort.signal,
      AbortSignal.timeout(5000),
    ]),
  })
  if (!r.ok) throw Error()
  return r.json()
}
const pusher = (c: Client, data: object) =>
  c.transport!.request(
    api + '/pushers/set',
    'POST',
    data,
    false,
    AbortSignal.timeout(5000),
  )

class SubscriptionConflict extends Error {}
async function register(c: Client) {
  const cfg = c.webPush!
  // Match only explicit installation IDs. Never remove other clients or
  // assume two push endpoints belong to the same physical device.
  if (cfg.exclusiveApps?.length) {
    const { pushers } = await c.transport!.request(
      api + '/pushers',
      'GET',
      undefined,
      false,
      AbortSignal.timeout(5000),
    )
    if (!Array.isArray(pushers)) throw Error()
    if (
      pushers.some(
        (d) => d.kind === 'http' && cfg.exclusiveApps!.includes(d.app_id),
      )
    )
      throw new SubscriptionConflict()
  }
  const worker = await scope()
  const owner = await ownerOf(c)
  if (
    !worker?.active ||
    c.disposed ||
    binding() ||
    (await worker.pushManager.getSubscription())
  )
    throw Error()
  const subscription = await worker.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: cfg.key,
  })
  let pending: Binding | undefined
  let identity = ''
  try {
    identity = await proof(c)
    const device = await manage(c, {
      action: 'prepare',
      proof: identity,
      subscription: subscription.toJSON(),
    })
    const key = device?.pushkey
    if (!validKey(key)) throw Error()
    pending = { owner, key, app: cfg.app }
    const url = location.origin + '/_matrix/push/v1/notify'
    if (
      device.kind !== 'http' ||
      device.app_id !== cfg.app ||
      device.data?.url !== url ||
      device.data.format !== 'event_id_only' ||
      c.disposed ||
      binding()
    )
      throw Error()
    await pusher(c, {
      kind: 'http',
      app_id: cfg.app,
      pushkey: key,
      append: true,
      lang: document.documentElement.lang || 'en',
      app_display_name: document.title,
      device_display_name: 'Web Push',
      data: { url, format: 'event_id_only' },
    })
    await manage(c, { action: 'confirm', proof: identity, pushkey: key })
    if (c.disposed) throw Error()
    localStorage.setItem(slot, JSON.stringify(pending))
  } catch (error) {
    await Promise.allSettled([
      subscription.unsubscribe(),
      ...(pending
        ? [
            manage(c, {
              action: 'disable',
              proof: identity,
              pushkey: pending.key,
            }),
            pusher(c, {
              kind: null,
              app_id: pending.app,
              pushkey: pending.key,
            }),
          ]
        : []),
    ])
    throw error
  }
}

async function revoke(c: Client) {
  const b = binding()
  if (!b || b.owner !== (await ownerOf(c))) return
  const sub = await (await scope())?.pushManager.getSubscription()
  const results = await Promise.allSettled([
    sub?.unsubscribe(),
    proof(c).then((token) =>
      manage(c, { action: 'disable', proof: token, pushkey: b.key }),
    ),
    pusher(c, { kind: null, app_id: b.app, pushkey: b.key }),
  ])
  if (
    results.some((r) => r.status === 'rejected') ||
    (sub && (await (await scope())?.pushManager.getSubscription()))
  )
    throw Error()
  if (binding()?.key === b.key) localStorage.removeItem(slot)
}

function exclusive(task: () => Promise<void>) {
  return navigator.locks ? navigator.locks.request(slot, task) : task()
}
export async function removePush(c: Client) {
  if (supported() && (c.webPush || binding())) await exclusive(() => revoke(c))
}
// The preview can request one test without modifying any Matrix pushers.
async function testDelivery(c: Client) {
  const worker = await scope()
  const room = c.rooms.find(r => r.profile.primary)
  if (!worker?.active || !room || c.disposed || binding()) throw Error()
  const identity = await proof(c)
  const tag = await profileHash(c.prefix, room.key)
  const manager = worker.pushManager
  const key = c.webPush!.key
  const current = await manager.getSubscription()
  if (current) {
    const bytes = current.options.applicationServerKey
    if (!bytes || btoa(String.fromCharCode(...new Uint8Array(bytes)))
      .replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '') !== key)
      throw Error()
  }
  if (binding() || c.disposed) throw Error()
  const sub = current || await manager.subscribe({
    userVisibleOnly: true, applicationServerKey: key,
  })
  try {
    const result = await manage(c, {
      action: 'test', proof: identity, subscription: sub.toJSON(), tag,
    })
    if (result?.scheduled !== true) throw Error()
  } catch (e) {
    if (!current) await sub.unsubscribe().catch(() => {})
    throw e
  }
}

export function WebPush({ c }: { c: Client }) {
  const [on, setOn] = useState(false)
  const [busy, setBusy] = useState(true)
  const cfg = c.webPush
  useEffect(() => {
    if (!cfg || !supported()) return
    let active = true
    const read = () =>
      void ownerOf(c)
        .then((owner) => {
          if (!active) return
          const b = binding()
          setOn(b?.owner === owner)
          setBusy(!!b && b.owner !== owner)
        })
        .catch(() => {})
    read()
    window.addEventListener('storage', read)
    return () => {
      active = false
      window.removeEventListener('storage', read)
    }
  }, [c, cfg])
  if (
    !cfg ||
    !supported() ||
    !/^[\w-]{87}$/.test(cfg.key) ||
    !/^[a-z0-9._-]{1,64}$/.test(cfg.app)
  )
    return null
  const test = (cfg.probeOnly || cfg.previewPush) && !binding() ? (
    <SettingsRow label={tr('probePush')} hint={tr('probeHint')}
      chevron={!busy} onClick={busy ? undefined : async () => {
        setBusy(true)
        try {
          if (await Notification.requestPermission() !== 'granted') {
            toast.error(tr('notificationUnavailable'))
            return
          }
          await exclusive(() => testDelivery(c))
          toast.success(tr('probeSent'))
        } catch {
          toast.error(tr('probeError'))
        } finally {
          setBusy(false)
        }
      }} />
  ) : null
  if (cfg.probeOnly) return test
  return <>
    <SwitchRow
      label={tr('closedPush')}
      hint={tr(cfg.previewPush ? 'previewPushHint' : 'closedPushHint')}
      checked={on}
      disabled={busy}
      onCheckedChange={async (checked) => {
        setBusy(true)
        try {
          // Start the browser permission prompt in the original click handler.
          if (checked && (await Notification.requestPermission()) !== 'granted')
            throw Error()
          await exclusive(() => (checked ? register(c) : revoke(c)))
          window.dispatchEvent(new Event(bindingChanged))
          setOn(checked)
        } catch (error) {
          toast.error(
            tr(
              error instanceof SubscriptionConflict
                ? 'pushConflict'
                : 'pushFailed',
            ),
          )
        } finally {
          setBusy(false)
        }
      }}
    />
    {test}
  </>
}
