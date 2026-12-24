import type { Client, Status } from './matrix'
import { api, probe, localMatrix, matrixFetch, type Transport } from './server'

const local = { credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store' } as const
export async function checkPairing(server: string, signal: AbortSignal, checked = false) {
  try {
    const time = AbortSignal.any([signal, AbortSignal.timeout(4500)])
    if (!checked && !(await probe(server, time))) return false
    const response = await fetch('/chat/ext/v1/capabilities', { ...local, signal: time })
    if (!response.ok) return false
    const info = await response.json()
    return info.pairing === true && info.server === server
  } catch {
    return false
  }
}

// Only Matrix gets the session credential. A separate short-lived OpenID
// assertion lives in memory until expiry, logout, or an authorization failure.
export function watchStatus(client: Client, transport: Transport) {
  const signal = transport.abort.signal
  const {server, user_id, access_token} = transport.session
  let proof = '', expires = 0, running = false, timer = 0
  let failures = 0, lastPoll = 0
  let current: AbortController | undefined
  let activityPending = false
  function link(name: NonNullable<Transport['agentLink']>, code?: number) {
    if (signal.aborted || (transport.agentLink === name && transport.agentCode === code)) return
    transport.agentLink = name
    transport.agentCode = code
    client.change()
  }
  function apply(data: Record<string,Status>) {
    let changed = false
    for (const room of client.rooms) {
      const key = room.profile.statusKey
      if (!key) continue
      const next = !room.locked && room.joined && !room.role && data[key] || {}
      if (JSON.stringify(room.status) === JSON.stringify(next)) continue
      room.status = next
      changed = true
    }
    if (changed) client.change()
  }
  async function refresh() {
    if (signal.aborted || running || document.hidden) return
    running = true
    const request = new AbortController()
    current = request
    const scope = AbortSignal.any([signal, request.signal])
    activityPending = false
    lastPoll = Date.now()
    let delay = 4500
    let auth = false, backup = false
    let code: number | undefined
    try {
      if (!client.rooms.some(r => r.profile.statusKey && !r.role && !r.locked && r.joined)) return
      const timeout = AbortSignal.any([scope, AbortSignal.timeout(6000)])
      if (!proof || Date.now() >= expires) {
        auth = true
        const res = await matrixFetch(server + api + '/user/' + encodeURIComponent(user_id) + '/openid/request_token', {
          ...local, method: 'POST', signal: timeout, body: '{}',
          headers: {Authorization: 'Bearer ' + access_token,'Content-Type':'application/json'},
        })
        if (!res.ok) { code = res.status; throw Error() }
        const fields = await res.json()
        if (typeof fields.access_token !== 'string' || !fields.access_token || fields.access_token === access_token || !(fields.expires_in > 0)) throw Error()
        proof = fields.access_token
        expires = Date.now() + Math.min(3600, fields.expires_in) * 950
      }
      auth = false
      const getStatus = (base: string, deadline: AbortSignal) =>
        fetch(base + '/chat/ext/v1/status', { ...local, signal: deadline, method: 'POST',
          headers: {'Content-Type':'application/json'}, body: JSON.stringify({proof}) })
      let res: Response
      try {
        res = await getStatus('', localMatrix(server)
          ? AbortSignal.any([scope, AbortSignal.timeout(3000)]) : timeout)
      } catch (e) {
        // Only a transport failure can switch hosts. Never retry a rejected
        // proof. The only alternative is the exact homeserver that issued it.
        if (scope.aborted || !localMatrix(server)) throw e
        backup = true
        res = await getStatus(server, AbortSignal.any([scope, AbortSignal.timeout(3000)]))
      }
      if (!res.ok) {
        code = res.status
        if (res.status === 401 || res.status === 403) proof = ''
        throw Error()
      }
      const data = await res.json()
      if (data.server !== server || !data.rooms || typeof data.rooms !== 'object') throw Error()
      failures = 0
      if (!scope.aborted) {
        apply(data.rooms)
        const present = client.rooms.some(r => r.profile.statusKey && typeof r.status.alive === 'boolean')
        link(!present ? 'agentMissing' : backup ? 'agentReserve' : 'agentLocal')
        if (client.rooms.some(r => r.profile.statusKey && r.joined && !r.role && !r.locked &&
            (r.status.busy || r.status.stage || r.agentTypingUntil > Date.now()))) {
          // Aim for the same two-second ticks across devices. A request
          // finishing near a tick must not cause a second immediate poll.
          const now = Date.now()
          const earliest = Math.max(now + 250, lastPoll + 1000)
          delay = Math.ceil(earliest / 2000) * 2000 - now
        }
      }
    } catch {
      if (!scope.aborted) {
        apply({})
        link(auth || code === 401 || code === 403 ? 'agentAuth' : 'agentDown', code)
      }
      // Recover isolated transport errors at the usual cadence. Back off
      // when the endpoint remains unreachable or denies access repeatedly.
      delay = [4500, 4500, 9000, 18000][failures++] ?? 30000
    } finally {
      running = false
      current = undefined
      if (!signal.aborted && !document.hidden) {
        if (request.signal.aborted) delay = 0
        else if (activityPending && !failures)
          delay = Math.min(delay, Math.max(0, lastPoll + 1600 - Date.now()))
        timer = window.setTimeout(refresh, delay)
      }
    }
  }
  function resume() {
    clearTimeout(timer)
    // The previous snapshot may predate suspension. Its finally block
    // will restart a single poll if the app has returned to the foreground.
    if (current) current.abort()
    else if (!document.hidden) void refresh()
  }
  document.addEventListener('visibilitychange', resume, { signal })
  window.addEventListener('online', resume, { signal })
  window.addEventListener('pageshow', event => {
    if (event.persisted) resume()
  }, { signal })
  client.onAgentActivity = () => {
    if (signal.aborted || document.hidden || failures) return
    if (running) {
      activityPending = true
      return
    }
    clearTimeout(timer)
    // The upstream adapter reuses its snapshot for 1.5 seconds.
    timer = window.setTimeout(refresh, Math.max(0, lastPoll + 1600 - Date.now()))
  }
  signal.addEventListener('abort', () => {
    clearTimeout(timer)
    proof = ''
    client.onAgentActivity = undefined
  }, {once:true})
  void refresh()
}
