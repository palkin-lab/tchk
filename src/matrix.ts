import { tr } from './i18n.ts'
import { api, Transport } from './server'
const enc = encodeURIComponent
import { samples, type Sample } from './demo'
export const poll = 'org.matrix.msc3381.poll.',
  msg = 'm.room.message',
  start = poll + 'start',
  plain = 'org.matrix.msc1767.text',
  source = 'app.tchk.origin'
export type Content = Record<string, any>
export type Ev = {
  event_id: string
  type: string
  content: Content
  origin_server_ts: number
  sender: string
  unsigned?: Content
  redacts?: string
  state_key?: string
}
export type Status = {
  alive?: boolean
  busy?: boolean
  stage?: string
  model?: string
  effort?: string
  context?: number
  quotaGroup?: string
  limits?: { minutes: number; used: number; resetsAt?: number }[]
}
export function body(e?: Ev): string {
  const c = e?.content
  if (!c) return ''
  const b = String(c.body || c[plain] || c[start]?.question?.[plain] || '')
  return c['m.relates_to']?.['m.in_reply_to']
    ? b.replace(/^(?:>[^\n]*\n)+\n/, '')
    : b
}
export class Room {
  key: string
  private roomName: string
  get name() {
    // Only built-in demo labels follow the interface language.
    if (this.id === 'demo-saved') return tr('savedRoom')
    if (this.id === 'demo-alerting') return tr('monitoring')
    if (this.id === 'demo-news') return tr('news')
    return this.roomName
  }
  set name(value: string) {
    this.roomName = value
  }
  id: string
  gaps: string[] = []
  joined = false
  locked = false
  pins: string[] = []
  typing = 0
  unread = 0
  readThrough?: string
  notificationThrough?: string
  token?: string
  loading?: Promise<void>
  cache?: { rel: Map<string, Ev[]>; items: Ev[] }
  events = new Map<string, Ev>()
  arrivals = new Map<string, 'local' | 'remote'>()
  sending = new Set<string>()
  deleted = new Set<string>()
  status: Status = {}
  icon?: string
  readonly readOnly: boolean
  get path() {
    return api + '/rooms/' + enc(this.id)
  }
  constructor(sample: Omit<Sample, 'conversation'>, id?: string) {
    this.key = sample.key
    this.roomName = sample.name
    this.icon = sample.icon
    this.id = id || 'demo-' + sample.key
    this.joined = true
    this.readOnly = sample.kind === 'feed'
  }
  ingest(batch: Ev[], mode: 'initial' | 'history' | 'live' = 'initial') {
    if (batch.length) this.cache = undefined
    for (const e of batch) {
      if (!e?.content || typeof e.content !== 'object') continue
      const c = e.content
      if (e.type === 'm.room.encryption' || e.type === 'm.room.encrypted')
        this.locked = true
      if (e.type === 'm.room.pinned_events' && mode !== 'history')
        this.pins = Array.isArray(c.pinned)
          ? c.pinned.filter((id: unknown) => typeof id === 'string')
          : []
      if (e.type === 'm.room.redaction')
        this.deleted.add(e.redacts || c.redacts)
      if (e.unsigned?.redacted_because) this.deleted.add(e.event_id)
      if (
        [
          msg,
          'm.reaction',
          start,
          poll + 'response',
          poll + 'end',
          'm.sticker',
        ].includes(e.type) &&
        e.event_id
      ) {
        if (
          mode === 'live' &&
          !this.events.has(e.event_id) &&
          [msg, start, 'm.sticker'].includes(e.type) &&
          c['m.relates_to']?.rel_type !== 'm.replace'
        )
          this.arrivals.set(
            e.event_id,
            this.sending.has(e.unsigned?.transaction_id) ? 'local' : 'remote',
          )
        this.events.set(e.event_id, e)
      }
    }
  }
  list() {
    if (this.cache) return this.cache
    const all = [...this.events.values()]
      .filter((e) => !this.deleted.has(e.event_id))
      .sort((a, b) => a.origin_server_ts - b.origin_server_ts)
    const edits = new Map<string, Ev>(),
      rel = new Map<string, Ev[]>()
    for (const e of all) {
      const r = e.content['m.relates_to']
      if (!r?.event_id) continue
      if (
        r.rel_type === 'm.replace' &&
        this.events.get(r.event_id)?.sender === e.sender &&
        e.content['m.new_content'] &&
        typeof e.content['m.new_content'] === 'object'
      )
        edits.set(r.event_id, e)
      const a = rel.get(r.event_id) || []
      a.push(e)
      rel.set(r.event_id, a)
    }
    return (this.cache = {
      rel,
      items: all
        .filter(
          (e) =>
            [msg, start, 'm.sticker'].includes(e.type) &&
            e.content['m.relates_to']?.rel_type !== 'm.replace',
        )
        .map((e) =>
          edits.has(e.event_id)
            ? { ...e, content: edits.get(e.event_id)!.content['m.new_content'] }
            : e,
        ),
    })
  }
}
export const delay = (ms: number) => new Promise((r) => setTimeout(r, ms))

export class Client {
  rooms: Room[] = []
  get saved() {
    return this.rooms.find((r) => r.key === 'saved')
  }
  get alerting() {
    return this.rooms.find((r) => r.key === 'alerting')
  }
  get news() {
    return this.rooms.find((r) => r.key === 'news')
  }
  get demo() {
    return !this.transport
  }
  get uid() {
    return this.transport?.session.user_id ?? 'visitor'
  }
  get storage() {
    return this.demo ? localStorage : sessionStorage
  }
  get prefix() {
    return this.transport
      ? 'tchk:matrix:' +
          enc(this.transport.session.server) +
          ':' +
          enc(this.uid) +
          ':'
      : 'tchk-demo:visitor:'
  }
  online = true
  pending = 0
  change = () => {}
  constructor(readonly transport?: Transport) {
    if (transport) return
    this.rooms = samples.map((sample) => new Room(sample))
    const now = Date.now()
    samples.forEach(({ conversation }, i) => {
      const room = this.rooms[i]
      room.ingest(
        conversation.map((text, j) => ({
          event_id: '$sample-' + room.key + '-' + j,
          content: { body: text, msgtype: 'm.text' },
          type: msg,
          sender: room.readOnly || j % 2 ? room.key : this.uid,
          origin_server_ts:
            now - 60000 * (conversation.length - j + (i < 2 ? 0 : i * 7)),
        })),
      )
    })
  }

  private request(
    path: string,
    method = 'GET',
    data?: any,
    binary = false,
    cancel?: AbortSignal,
    progress?: (n: number, total: number) => void,
  ) {
    return this.transport!.request(path, method, data, binary, cancel, progress)
  }
  private since = ''
  async syncOnce() {
    const params = new URLSearchParams({
      timeout: this.since ? '25000' : '0',
      filter: JSON.stringify({
        presence: { types: [] },
        account_data: { types: [] },
        room: {
          timeline: { limit: 50 },
          state: {
            types: [
              'm.room.name',
              'm.room.encryption',
              'm.room.pinned_events',
              'm.room.canonical_alias',
              'm.room.create',
            ],
          },
          ephemeral: { types: ['m.typing'] },
          account_data: { types: [] },
        },
      }),
    })
    if (this.since) params.set('since', this.since)
    const res = await this.request(api + '/sync?' + params)
    if (!res.next_batch) throw Error(tr('roomListFailed'))
    const left = new Set(Object.keys(res.rooms?.leave || {}))
    if (left.size) this.rooms = this.rooms.filter((r) => !left.has(r.id))
    for (const [id, j] of Object.entries<Content>(res.rooms?.join || {})) {
      if (!id.startsWith('!')) continue
      const t = j.timeline || {}
      const events: Ev[] = Array.isArray(t.events) ? t.events : []
      const state: Ev[] = [
        ...(j.state?.events || []),
        ...events,
        ...(j.state_after?.events || []),
      ]
      let room = this.rooms.find((r) => r.id === id)
      const fresh = !room
      if (!room) {
        const heroes = (j.summary?.['m.heroes'] || []).filter(
          (h: any) => typeof h === 'string' && h !== this.uid,
        )
        room = new Room({ key: enc(id), name: heroes.join(', ') || id }, id)
        this.rooms.push(room)
      }
      const r = room
      for (const e of state) {
        if (e.type === 'm.room.name' && typeof e.content?.name === 'string')
          r.name = e.content.name.trim() || id
        if (
          e.type === 'm.room.canonical_alias' &&
          typeof e.content?.alias === 'string' &&
          r.name === id
        )
          r.name = e.content.alias
      }
      if (t.limited && r.events.size && r.token && r.token !== t.prev_batch)
        r.gaps.push(r.token)
      if (fresh || t.limited) r.token = t.prev_batch
      r.ingest(j.state?.events || [])
      r.ingest(events, !fresh && !t.limited ? 'live' : 'initial')
      r.ingest(j.state_after?.events || [])
      for (const e of j.ephemeral?.events || []) {
        if (e.type === 'm.typing')
          r.typing = e.content?.user_ids?.some((u: string) => u !== this.uid)
            ? Date.now() + 35000
            : 0
      }
      const count = j.unread_notifications?.notification_count
      if (typeof count === 'number')
        r.unread =
          r.readThrough && r.list().items.at(-1)?.event_id === r.readThrough
            ? 0
            : count
    }
    const refresh =
      !this.online ||
      !this.since ||
      left.size ||
      Object.keys(res.rooms?.join || {}).length
    this.since = res.next_batch
    this.online = true
    if (refresh) this.change()
  }
  async follow() {
    const signal = this.transport!.abort.signal
    let retry = 1000
    while (!signal.aborted) {
      try {
        await this.syncOnce()
        retry = 1000
        await delay(100)
      } catch {
        if (signal.aborted) return
        this.online = false
        this.change()
        await delay(retry)
        retry = Math.min(retry * 2, 15000)
      }
    }
  }
  async check(r: Room) {
    if (r.readOnly) throw Error(tr('channelReadOnly'))
    if (this.demo) return
    if (!this.rooms.includes(r) || !r.joined || r.locked)
      throw Error(tr('unavailableRoom'))
    const state = await this.request(r.path + '/state')
    if (!Array.isArray(state)) throw Error(tr('unknownRoom'))
    if (state.some((e: Ev) => e.type === 'm.room.encryption')) {
      r.locked = true
      this.change()
      throw Error(tr('encryptedRoom'))
    }
  }
  async older(r: Room, beforeInsert?: () => void) {
    if (!r.token || this.demo) return
    if (!r.loading)
      r.loading = (async () => {
        const t = r.token
        const res = await this.request(
          r.path + '/messages?dir=b&limit=80&from=' + enc(t!),
        )
        const overlap =
          r.gaps.length && res.chunk.some((e: Ev) => r.events.has(e.event_id))
        if (res.chunk.length) beforeInsert?.()
        r.ingest(res.chunk, 'history')
        if (t === r.token)
          r.token = overlap ? r.gaps.pop() : res.end === t ? undefined : res.end
      })().finally(() => {
        r.loading = undefined
        this.change()
      })
    return r.loading
  }
  async send(r: Room, c: Content, type = msg, txn = crypto.randomUUID()) {
    // A failed background poll does not imply that the room is unreachable.
    // check() always verifies live room state before the PUT.
    this.pending++
    r.sending.add(txn)
    try {
      await this.check(r)
      const id = this.demo
        ? '$' + txn
        : (
            await this.request(
              r.path + '/send/' + enc(type) + '/' + enc(txn),
              'PUT',
              c,
            )
          ).event_id
      if (!id) throw Error(tr('notDelivered'))
      if (!r.events.has(id))
        r.ingest(
          [
            {
              event_id: id,
              unsigned: { transaction_id: txn },
              content: c,
              type,
              origin_server_ts: Date.now(),
              sender: this.uid,
            },
          ],
          'live',
        )
    } finally {
      r.sending.delete(txn)
      this.pending--
      this.change()
    }
  }
  async pin(r: Room, id: string) {
    await this.check(r)
    const old = this.demo
      ? r.pins
      : (
          await this.request(r.path + '/state/m.room.pinned_events/').catch(
            (e) => {
              if (e.status !== 404) throw e
            },
          )
        )?.pinned || []
    const pinned = old.includes(id)
      ? old.filter((x: string) => x !== id)
      : [...old, id]
    if (!this.demo)
      await this.request(r.path + '/state/m.room.pinned_events/', 'PUT', {
        pinned,
      })
    r.pins = pinned
    this.change()
  }
  async react(r: Room, id: string, key: string, prev?: Ev) {
    if (!prev)
      return this.send(
        r,
        { 'm.relates_to': { rel_type: 'm.annotation', event_id: id, key } },
        'm.reaction',
      )
    await this.check(r)
    if (!this.demo)
      await this.request(
        r.path + '/redact/' + enc(prev.event_id) + '/' + crypto.randomUUID(),
        'PUT',
        {},
      )
    r.deleted.add(prev.event_id)
    r.cache = undefined
    this.change()
  }
  async read(r: Room, id: string) {
    if (!r.unread || this.disposed || r.list().items.at(-1)?.event_id !== id)
      return
    // Clear only what the user has seen. A late POST must never clear newer mail.
    r.readThrough = id
    r.unread = 0
    this.change()
    if (this.demo) return
    for (let attempt = 0; !this.disposed && r.readThrough === id; attempt++) {
      try {
        await this.request(r.path + '/receipt/m.read/' + enc(id), 'POST', {})
        return
      } catch (error) {
        const { status, retry } = error as { status?: number; retry?: number }
        if (this.disposed || r.readThrough !== id) return
        if (attempt >= 2 || (status && status < 500 && status !== 429)) {
          // Allow a later sync to reconcile a receipt the server never accepted.
          r.readThrough = undefined
          return
        }
        await delay(Math.max(retry || 0, 1000 * 2 ** attempt))
      }
    }
  }
  async media(url: string, cancel?: AbortSignal) {
    if (this.demo && url.startsWith('blob:')) return url
    return URL.createObjectURL(await this.mediaBlob(url, cancel))
  }
  async mediaBlob(
    url: string,
    cancel?: AbortSignal,
    progress?: (n: number, total: number) => void,
  ): Promise<Blob> {
    if (this.demo) throw Error(tr('attachmentUnavailable'))
    const m = /^mxc:\/\/([^/]+)\/([a-zA-Z0-9_-]+)$/.exec(url)
    if (!m) throw Error(tr('invalidAttachment'))
    const file: Blob = await this.request(
      '/_matrix/client/v1/media/download/' + enc(m[1]) + '/' + enc(m[2]),
      'GET',
      undefined,
      true,
      cancel,
      progress,
    )
    const safe =
      /^(image\/(png|jpeg|gif|avif|webp)|audio\/[a-z0-9.+-]+|video\/[a-z0-9.+-]+)$/i
    return safe.test(file.type)
      ? file
      : new Blob([file], { type: 'application/octet-stream' })
  }

  get disposed() {
    return !!this.transport?.abort.signal.aborted
  }
  async upload(
    file: File,
    cancel: AbortSignal,
    progress: (bytes: number) => void,
  ) {
    cancel.throwIfAborted()
    if (this.demo) {
      progress(file.size)
      return URL.createObjectURL(file)
    }
    const result = await this.request(
      '/_matrix/media/v3/upload?filename=' + enc(file.name),
      'POST',
      file,
      false,
      cancel,
    )
    if (
      typeof result.content_uri !== 'string' ||
      !result.content_uri.startsWith('mxc://')
    )
      throw Error(tr('uploadUnconfirmed'))
    progress(file.size)
    return result.content_uri as string
  }
}
