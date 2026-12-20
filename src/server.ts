import { tr } from './i18n.ts'
// Each transport is bound to one exact origin for its whole lifetime.
export const api = '/_matrix/client/v3'
export type Session = {
  server: string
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
export async function config(): Promise<string[]> {
  const r = await fetch('/chat/servers.json', {
    cache: 'no-store',
    redirect: 'error',
    credentials: 'omit',
    signal: AbortSignal.timeout(4000),
  })
  if (!r.ok) throw Error()
  const data = await r.json()
  if (!Array.isArray(data.servers)) throw Error()
  return [...new Set<string>(data.servers.map(origin))]
}
export function readSession(servers: string[]): Session | undefined {
  try {
    const s = JSON.parse(sessionStorage.getItem(sessionKey) || 'null')
    if (
      s &&
      s.policy === JSON.stringify(servers) &&
      origin(s.server) === s.server &&
      (!servers.length || servers.includes(s.server)) &&
      valid(s)
    )
      return s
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
  const response = await fetch(target, {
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
    access_token: result.access_token,
    policy: JSON.stringify(servers),
  }
}
export class Transport {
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
      if (!signal.aborted && (e as any).status === 401) this.expired()
      throw e
    }
  }
  async verify() {
    const r = await this.request(api + '/account/whoami')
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
