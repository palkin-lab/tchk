import type { WorkspaceConfig } from './room-profile'
import { tr } from './i18n.ts'
import { proxyServer } from './matrix-route.js'
// Each transport is bound to one exact origin for its whole lifetime.
export const api = '/_matrix/client/v3'
export type Session = {
  server: string
  device_id?: string
  user_id: string
  access_token: string
  policy: string
}
export const sessionKey = 'tchk:matrix-session:v1'
export function origin(input: string) {
  const raw = input.trim()
  if (!/^https?:\/\/[^/?#@\\\s]+\/?$/i.test(raw))
    throw Error(tr('serverFormat'))
  if (!URL.canParse(raw)) throw Error(tr('invalidServer'))
  const url = new URL(raw)
  if (
    url.protocol !== 'https:' &&
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  )
    throw Error(tr('httpsRequired'))
  return url.origin
}
export class ConfigError extends Error {}

async function fetchSettings(signal: AbortSignal, retry: boolean): Promise<unknown> {
  signal.throwIfAborted()
  const controller = new AbortController()
  const abort = () => controller.abort()
  signal.addEventListener('abort', abort, { once: true })
  const timer = setTimeout(abort, retry ? 8000 : 4000)
  try {
    const r = await fetch('/chat/servers.json', {
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      redirect: 'error',
      credentials: 'omit',
      signal: controller.signal,
    })
    if (!r.ok) {
      if (!retry && [502, 503, 504].includes(r.status)) throw new TypeError()
      throw new ConfigError('HTTP ' + r.status)
    }
    return await r.json()
  } catch (e) {
    signal.throwIfAborted()
    if (e instanceof ConfigError) throw e
    if (!controller.signal.aborted && !(e instanceof TypeError))
      throw new ConfigError(tr('invalidResponse'))
    if (retry)
      throw new ConfigError(tr(controller.signal.aborted ? 'timeout' : 'disconnected'))
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', abort)
  }
  await new Promise(resolve => setTimeout(resolve, 450))
  return fetchSettings(signal, true)
}

export async function config(signal = new AbortController().signal) {
  const data = await fetchSettings(signal, false)
  if (!data || typeof data !== 'object' || !('servers' in data) || !Array.isArray(data.servers))
    throw new ConfigError(tr('invalidResponse'))
  const servers = [...new Set<string>(data.servers.map(origin))]
  const proxy = proxyServer(data, globalThis.location?.origin + '/chat/')
  signal.throwIfAborted()
  proxyOrigin = proxy
  return {
    servers,
    workspaces: ('workspaces' in data ? data.workspaces : undefined) as Record<string, WorkspaceConfig> | undefined,
  }
}
export function allowedSession(s: Session | undefined, servers: string[]): s is Session {
  try {
    return !!s && valid(s) && s.policy === JSON.stringify(servers) &&
      origin(s.server) === s.server && (!servers.length || servers.includes(s.server))
  } catch { return false }
}

export function readSession(servers: string[]): Session | undefined {
  try {
    const s = JSON.parse(sessionStorage.getItem(sessionKey) || 'null')
    if (allowedSession(s, servers)) return s
  } catch {}
  sessionStorage.removeItem(sessionKey)
  for (const k of Object.keys(sessionStorage))
    if (k.startsWith('tchk:matrix:')) sessionStorage.removeItem(k)
}
function valid(s: any) {
  return (
    typeof s?.user_id === 'string' &&
    /^@[^:\s]+:\S+$/.test(s.user_id) &&
    typeof s.access_token === 'string' &&
    !!s.access_token
  )
}
// Only a validated site configuration can opt in to the fixed proxy.
let proxyOrigin = ''
export const localMatrix = (server: string) => !!proxyOrigin && server === proxyOrigin

export function matrixFetch(input: URL | string, options: RequestInit) {
  const target = new URL(input)
  if (!localMatrix(target.origin)) return fetch(target, options)
  if (!target.pathname.startsWith('/_matrix/') || target.username || target.password)
    throw Error(tr('invalidRequest'))
  const headers = new Headers(options.headers)
  headers.set('X-Tchk-Matrix', '1')
  return fetch('/chat' + target.pathname + target.search, {
    ...options, headers, credentials: 'omit', cache: 'no-store',
    mode: 'same-origin', redirect: 'error', referrerPolicy: 'same-origin',
  })
}

async function request(
  server: string,
  path: string,
  method: string,
  data: any,
  signal: AbortSignal,
  token?: string,
  binary = false,
  progress?:(n:number,total:number)=>void,
) {
  const target = new URL(path, server)
  if (target.origin !== server || !target.pathname.startsWith('/_matrix/'))
    throw Error(tr('invalidRequest'))
  const blob = data instanceof Blob
  const headers = new Headers()
  if (token) headers.set('Authorization', 'Bearer ' + token)
  if (data !== undefined)
    headers.set(
      'Content-Type',
      blob ? data.type || 'application/octet-stream' : 'application/json',
    )
  const response = await matrixFetch(target, {
    method,
    headers,
    body: blob ? data : JSON.stringify(data),
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.any([
      signal,
      AbortSignal.timeout(
        blob ? 300000 : path.startsWith(api + '/sync?') ? 45000 : 20000,
      ),
    ]),
  })
  if (binary && response.ok) {
    if (!progress || !response.body) return response.blob()
    const reader = response.body.getReader()
    const chunks: BlobPart[] = []
    let received = 0
    const total = Number(response.headers.get('Content-Length'))
    while (true) {
      const part = await reader.read()
      if (part.done) break
      chunks.push(part.value)
      received += part.value.byteLength
      progress(received, total)
    }
    return new Blob(chunks, { type: response.headers.get('Content-Type')?.split(';')[0] || '' })
  }
  const result = await response.json().catch(() => null)
  if (!response.ok) {
    const status = response.status
    throw Object.assign(
      Error(
        status === 429
          ? tr('requestLimit')
          : status === 403
            ? tr('denied')
            : status === 401
              ? tr('expiredSession')
              : tr('matrixError') + status,
      ),
      {
        status,
        code: result?.errcode,
        retry:
          Number(result?.retry_after_ms) ||
          Number(response.headers.get('Retry-After')) * 1000,
      },
    )
  }
  if (!result || typeof result !== 'object')
    throw Error(tr('incompleteResponse'))
  return result
}
export async function probe(server: string, signal: AbortSignal) {
  const data = await request(server, api + '/login', 'GET', undefined, signal)
  if (!data.flows?.some((f: any) => f.type === 'm.login.password'))
    throw Error(tr('noPasswordLogin'))
  return data.flows.some((f: any) => f.type === 'm.login.token' && f.get_login_token === true)
}
export async function login(
  server: string,
  name: string,
  password: string,
  signal: AbortSignal,
  servers: string[],
): Promise<Session> {
  const user = name.trim()
  if (!user || !password) throw Error(tr('bothFields'))
  const result = await request(
    server,
    api + '/login',
    'POST',
    {
      type: 'm.login.password',
      identifier: { type: 'm.id.user', user },
      password,
      initial_device_display_name: 'ТЧК · Matrix',
    },
    signal,
  )
  if (!valid(result) || (user.startsWith('@') && user !== result.user_id))
    throw Error(tr('unverifiedAccount'))
  return {
    server,
    user_id: result.user_id,
    device_id: result.device_id,
    access_token: result.access_token,
    policy: JSON.stringify(servers),
  }
}
type Failure = {
  at: number
  stage: 'sync' | 'file' | 'sendStage' | 'connection'
  reason: number | 'noResponse' | 'timedOut' | 'incomplete'
}
export class Transport {
  // Session-local only. Never retain request paths, bodies or error strings.
  readonly failures: Failure[] = []
  agentLink?: 'agentLocal' | 'agentReserve' | 'agentAuth' | 'agentDown' | 'agentMissing'
  agentCode?: number
  abort = new AbortController()
  expired = () => {}
  constructor(readonly session: Session) {}
  async request(
    path: string,
    method = 'GET',
    data?: any,
    binary = false,
    cancel?: AbortSignal,
    progress?:(n:number,total:number)=>void,
  ) {
    const { server, access_token } = this.session
    const signal = cancel
      ? AbortSignal.any([cancel, this.abort.signal])
      : this.abort.signal
    signal.throwIfAborted()
    try {
      const value = await request(
        server,
        path,
        method,
        data,
        signal,
        access_token,
        binary, progress,
      )
      signal.throwIfAborted()
      return value
    } catch (e) {
      if (!signal.aborted) {
        const status = (e as { status?: number })?.status
        if (status === 401) this.expired()
        const stage = path.startsWith(api + '/sync?') ? 'sync'
          : path.startsWith(api + '/rooms/') && path.includes('/send/') ? 'sendStage'
          : path.startsWith('/_matrix/media/') || path.startsWith('/_matrix/client/v1/media/') ? 'file'
          : path === api + '/account/whoami' ? 'connection' : null
        if (stage) {
          const reason: Failure['reason'] = typeof status === 'number' && Number.isInteger(status) && status >= 100 && status <= 599
            ? status : e instanceof Error && e.name === 'TimeoutError' ? 'timedOut'
            : e instanceof TypeError ? 'noResponse' : 'incomplete'
          if (this.failures[0]?.stage === stage && this.failures[0].reason === reason)
            this.failures.shift()
          this.failures.unshift({ at: Date.now(), stage, reason })
          this.failures.splice(4)
        }
      }
      throw e
    }
  }
  async verify() {
    const r = await this.request(api + '/account/whoami')
    if (typeof r.device_id === 'string') this.session.device_id = r.device_id
    if (r.user_id !== this.session.user_id) {
      this.expired()
      throw Error(tr('accountChanged'))
    }
  }
  async logout() {
    this.abort.abort()
    const { server, access_token } = this.session
    await request(
      server,
      api + '/logout',
      'POST',
      {},
      AbortSignal.timeout(5000),
      access_token,
    )
  }
}
