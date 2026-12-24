import { DeviceMemory } from './device-memory'
import { toast } from 'sonner'
import { monitorUpload } from './upload-progress'
import { profileHash, roomProfile, type RoomProfile, type WorkspaceConfig } from './room-profile'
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
    if (this.role === 'saved') return tr('savedRoom')
    if (this.role === 'alerting') return tr('monitoring')
    if (this.role === 'news') return tr('news')
    return this.profile.label || this.roomName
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
  agentTypingUntil = 0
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
  agentId?: string
  group = false
  // Match the actual event sender, never a room name, alias or message body.
  async identifyAgent(events: Ev[], session: Transport['session']) {
    if (!this.profile.agentHash || this.agentId || this.role) return
    const senders = new Set(events.map(e => e?.sender))
    for (const sender of senders) {
      if (typeof sender !== 'string' || sender === session.user_id) continue
      const digest = await profileHash(session.server, session.user_id, this.id, sender)
      if (digest === this.profile.agentHash) {
        this.agentId = sender
        break
      }
    }
  }
  private readonly sampleIcon?: string
  get role() { return this.profile.role }
  get readOnly() { return this.role === 'alerting' || this.role === 'news' }
  get icon() {
    if (this.role === 'saved') return 'bookmark'
    if (this.role === 'news') return 'paper'
    if (this.role === 'alerting') return 'bell'
    return this.profile.icon || this.sampleIcon
  }
  get path() {
    return api + '/rooms/' + enc(this.id)
  }
  constructor(sample: Omit<Sample, 'conversation'>, id?: string,
    readonly profile: RoomProfile = {}) {
    this.key = sample.key
    this.roomName = sample.name
    this.sampleIcon = sample.icon
    this.id = id || 'demo-' + sample.key
    this.joined = true
    if (!id && (sample.key === 'saved' || sample.key === 'alerting' || sample.key === 'news'))
      profile.role = sample.key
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
  pairing = false
  rooms: Room[] = []
  get saved() {
    return this.rooms.find((r) => r.role === 'saved')
  }
  get alerting() {
    return this.rooms.find((r) => r.role === 'alerting')
  }
  get news() {
    return this.rooms.find((r) => r.role === 'news')
  }
  get webPush() { return this.workspace?.webPush }
  get legacyBatch() { return this.workspace?.legacyBatch }
  get legacySource() { return this.workspace?.legacySource }
  get demo() {
    return !this.transport
  }
  get uid() {
    return this.transport?.session.user_id ?? 'visitor'
  }
  readonly memory?: DeviceMemory
  get storage() {
    return this.memory ?? localStorage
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
  onAgentActivity?: () => void
  private typingTimer = 0
  // An empty sync or an unchanged status response will not redraw the app.
  // Keep a single deadline for the whole client, including a six-chat panel.
  private scheduleTypingExpiry() {
    clearTimeout(this.typingTimer)
    if (this.transport?.abort.signal.aborted) return
    const now = Date.now()
    let next = Infinity
    for (const room of this.rooms) {
      if (room.typing && room.typing <= now) {
        room.typing = room.agentTypingUntil = 0
      } else if (room.typing) next = Math.min(next, room.typing)
    }
    if (Number.isFinite(next)) this.typingTimer = window.setTimeout(() => {
      this.scheduleTypingExpiry()
      this.change()
    }, next - now)
  }
  notify?: (room: Room, event: Ev) => void
  dismiss?: (room: Room) => void
  private savedId = ''
  private pendingSavedId = ''
  private get savedEvent() {
    const event = this.workspace?.savedEvent
    return typeof event === 'string' && /^[a-z0-9_.-]{1,128}$/i.test(event) ? event : ''
  }
  get canCreateSaved() {
    return !!this.savedEvent && !this.savedId && this.rooms.some(r => r.profile.primary)
  }
  // Only called after explicit confirmation. Recheck account
  // data under a lock so another tab cannot create a duplicate.
  async createSaved() {
    if (this.saved) return this.saved
    if (!this.canCreateSaved) throw Error(tr('unavailableRoom'))
    return navigator.locks.request('saved:' + this.prefix, async () => {
      if (this.saved) return this.saved
      const path = api + '/user/' + enc(this.uid) + '/account_data/' + this.savedEvent
      const data = await this.request(path).catch(e => {
        if (e.status !== 404 || e.code !== 'M_NOT_FOUND') throw e
        return null
      })
      if (data) throw Error(tr('unavailableRoom'))
      if (!this.pendingSavedId) {
        const created = await this.request(api + '/createRoom', 'POST', {
          name: tr('savedRoom'), preset: 'private_chat', visibility: 'private',
          creation_content: { 'm.federate': false },
          initial_state: [{ type: 'm.room.history_visibility', state_key: '',
            content: { history_visibility: 'joined' } }],
        })
        if (typeof created.room_id !== 'string' || !created.room_id.startsWith('!'))
          throw Error(tr('unknownRoom'))
        this.pendingSavedId = created.room_id
      }
      const id = this.pendingSavedId
      await this.request(path, 'PUT', { id })
      this.savedId = id
      this.pendingSavedId = ''
      let room = this.rooms.find(r => r.id === id)
      if (!room) {
        room = new Room({ key: enc(id), name: tr('savedRoom') }, id)
        this.rooms.push(room)
      }
      room.profile.role = 'saved'
      this.change()
      return room
    })
  }
  constructor(readonly transport?: Transport, private workspace?: WorkspaceConfig) {
    if (transport) {
      transport.abort.signal.addEventListener('abort', () => clearTimeout(this.typingTimer), { once: true })
      this.memory = new DeviceMemory(this.prefix, () => toast.error(tr('deviceMemoryError')))
      return
    }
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
    const savedEvent = this.savedEvent
    const params = new URLSearchParams({
      timeout: this.since ? '25000' : '0',
      filter: JSON.stringify({
        presence: { types: [] },
        account_data: { types: savedEvent ? [savedEvent] : [] },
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
          ephemeral: { types: ['m.typing', 'm.receipt'] },
          account_data: { types: [] },
        },
      }),
    })
    if (this.since) params.set('since', this.since)
    const res = await this.request(api + '/sync?' + params)
    if (!res.next_batch) throw Error(tr('roomListFailed'))
    const personal = savedEvent && res.account_data?.events?.find((e: Ev) => e.type === savedEvent)
    if (personal) {
      const id = personal.content?.id
      this.savedId = typeof id === 'string' && id.startsWith('!') ? id : ''
    }
    const left = new Set(Object.keys(res.rooms?.leave || {}))
    if (left.size) this.rooms = this.rooms.filter((r) => !left.has(r.id))
    const joined = Object.entries<Content>(res.rooms?.join || {})
    const known = new Set(this.rooms.map(r => r.id))
    const profiles = new Map(await Promise.all(
      joined.filter(([id]) => id.startsWith('!') && !known.has(id)).map(async ([id]) =>
        [id, await roomProfile(this.workspace, this.transport!.session.server, this.uid, id)] as const),
    ))
    for (const [id, j] of joined) {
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
        room = new Room({ key: enc(id), name: heroes.join(', ') || id }, id, profiles.get(id))
        this.rooms.push(room)
      }
      const r = room
      const joinedCount = j.summary?.['m.joined_member_count']
      if (Number.isInteger(joinedCount)) r.group = joinedCount > 2
      if (r.profile.agentHash && !r.agentId)
        await r.identifyAgent(events, this.transport!.session)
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
      const incoming = this.notify && !fresh && !t.limited
        ? events.findLast(e => e.type === msg && e.sender !== this.uid &&
            !r.events.has(e.event_id) && e.content?.['m.relates_to']?.rel_type !== 'm.replace')
        : undefined
      const unreadBefore = r.unread
      r.ingest(j.state?.events || [])
      r.ingest(events, !fresh && !t.limited ? 'live' : 'initial')
      r.ingest(j.state_after?.events || [])
      for (const e of j.ephemeral?.events || []) {
        if (e.type === 'm.typing' && Array.isArray(e.content?.user_ids)) {
          const senders: string[] = e.content.user_ids.filter(
            (id: unknown) => typeof id === 'string' && id !== this.uid,
          )
          const now = Date.now()
          const wasActive = r.agentTypingUntil > now
          r.typing = senders.length ? now + 35000 : 0
          // The bridge sends m.typing while a request is pending. Verify
          // its sender separately, without granting message permissions.
          let active = false
          if (r.profile.statusKey && r.profile.agentHash && !r.role && !r.locked) {
            if (r.agentId) active = senders.includes(r.agentId)
            else for (const id of senders.slice(0, 8)) {
              if (await profileHash(this.transport!.session.server, this.uid, r.id, id) === r.profile.agentHash) {
                active = true
                break
              }
            }
          }
          r.agentTypingUntil = active ? r.typing : 0
          if (wasActive !== active) this.onAgentActivity?.()
        }
      }
      const count = j.unread_notifications?.notification_count
      if (typeof count === 'number')
        r.unread =
          r.readThrough && r.list().items.at(-1)?.event_id === r.readThrough
            ? 0
            : count
      // A different device may have read the latest message while sync was in flight.
      if (r.unread) {
        const latest = r.list().items.at(-1)?.event_id
        for (const e of j.ephemeral?.events || []) {
          if (!latest || e.type !== 'm.receipt') continue
          const data = e.content?.[latest]
          for (const kind of ['m.read', 'm.read.private']) {
            const receipt = data?.[kind]?.[this.uid]
            if (receipt && (receipt.thread_id == null || receipt.thread_id === 'main')) {
              r.readThrough = latest
              r.unread = 0
            }
          }
        }
      }
      if (unreadBefore && !r.unread) this.dismiss?.(r)
      if (incoming && r.unread && !r.locked) this.notify?.(r, incoming)
    }
    if (savedEvent) {
      for (const r of this.rooms) {
        if (r.role === 'saved' && r.id !== this.savedId) r.profile.role = undefined
        if (r.id === this.savedId && !r.readOnly) r.profile.role = 'saved'
      }
    }
    const refresh =
      !!personal ||
      !this.online ||
      !this.since ||
      left.size ||
      Object.keys(res.rooms?.join || {}).length
    this.since = res.next_batch
    this.online = true
    if (refresh) {
      this.scheduleTypingExpiry()
      this.change()
    }
  }
  // Only wake a pending backoff. Never start a second poll or replay a send.
  private wake?: () => void
  private retryAfter(ms: number, signal: AbortSignal) {
    return new Promise<void>((resolve) => {
      const foreground = () => { if (!document.hidden) finish() }
      const finish = () => {
        clearTimeout(timer)
        signal.removeEventListener('abort', finish)
        window.removeEventListener('online', finish)
        window.removeEventListener('pageshow', foreground)
        document.removeEventListener('visibilitychange', foreground)
        this.wake = undefined
        resolve()
      }
      const timer = setTimeout(finish, ms)
      this.wake = finish
      signal.addEventListener('abort', finish)
      window.addEventListener('online', finish)
      window.addEventListener('pageshow', foreground)
      document.addEventListener('visibilitychange', foreground)
      if (signal.aborted) finish()
    })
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
        await this.retryAfter(retry, signal)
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
    if (r === this.saved) {
      const members = state.filter((e: Ev) => e.type === 'm.room.member' &&
        ['join', 'invite'].includes(e.content?.membership))
      if (members.length !== 1 || members[0].state_key !== this.uid ||
          members[0].content.membership !== 'join') throw Error(tr('unavailableRoom'))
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
        if (r.profile.agentHash && !r.agentId)
          await r.identifyAgent(res.chunk, this.transport!.session)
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
    this.wake?.()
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
    this.dismiss?.(r)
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
    const progressId = this.workspace?.uploadProgress === true && file.size > 0
      ? crypto.randomUUID().replaceAll('-', '') : ''
    const stop = progressId && this.transport
      ? monitorUpload(this.transport.session.server, progressId, file.size, cancel, progress)
      : undefined
    try {
      const result = await this.request(
        '/_matrix/media/v3/upload?filename=' + enc(file.name) +
          (progressId ? '&X-Progress-ID=' + progressId : ''),
        'POST',
        file,
        false,
        cancel,
      )
      cancel.throwIfAborted()
      if (
        typeof result.content_uri !== 'string' ||
        !/^mxc:\/\/[^/\s]+\/[^/\s?#]+$/.test(result.content_uri)
      )
        throw Error(tr('uploadUnconfirmed'))
      return result.content_uri as string
    } finally {
      stop?.()
    }
  }
}
