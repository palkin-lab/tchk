import { tr } from './i18n.ts'
import { base64url, CompactEncrypt, compactDecrypt } from 'jose'
import type { Client } from './matrix'
import { matrixFetch, type Session } from './server'
import { qrPrefix } from './device-labels'

export type Pair = { id: string; secret: string; end: number }
export type Scan = Pair & {
  platform: string
  pub: string
  key: CryptoKey
  proof?: string
}
const enc = new TextEncoder()
const hash = async (str: string) =>
  base64url.encode(
    new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(str))),
  )
const expired = () => tr('requestExpired')
export function message(e: unknown) {
  return e instanceof Error && e.name === 'Error'
    ? e.message
    : tr('serverError')
}
async function relay(
  action: string,
  fields: Record<string, string>,
  signal?: AbortSignal,
) {
  const res = await fetch('/chat/ext/v1/pair', {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, ...fields }),
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.any([
      AbortSignal.timeout(8000),
      ...(signal ? [signal] : []),
    ]),
  })
  if (res.status === 422)
    throw Error(tr('wrongCode'))
  if (res.status === 410 || res.status === 409) throw Error(expired())
  if (!res.ok) throw Error(tr('pairingUnavailable'))
  return res.json()
}
const ref = ({ id, secret }: Pair) => ({ id, secret })
export const cancel = (p: Pair) => relay('cancel', ref(p)).catch(() => {})
export const poll = (p: Pair, s?: AbortSignal) => relay('poll', ref(p), s)
export const finish = (p: Pair) => relay('finish', ref(p)).catch(() => {})
async function supported(base: string, s: AbortSignal) {
  const client = await matrixFetch(base + '/_matrix/client/v3/login', {
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.any([s, AbortSignal.timeout(8000)]),
  })
  if (
    !client.ok ||
    !(await client.json()).flows?.some(
      (f: any) => f.type === 'm.login.token' && f.get_login_token === true,
    )
  )
    throw Error(
      tr('noQrSupport'),
    )
}
async function ephemeral() {
  const keys = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveBits'],
  )
  const pub = base64url.encode(
    new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey)),
  )
  return { pub, privateKey: keys.privateKey }
}
function codeForReceiver() {
  const n = new Uint32Array(1)
  do {
    crypto.getRandomValues(n)
  } while (n[0] >= 4294000000)
  const code = String(n[0] % 1000000).padStart(6, '0')
  return code
}
type Receiver = Pair & {
  platform: string
  code: string
  privateKey: CryptoKey
  qr?: string
}
async function seal(key: CryptoKey, fields: Record<string, string>) {
  return new CompactEncrypt(enc.encode(JSON.stringify(fields)))
    .setProtectedHeader({ alg: 'ECDH-ES', enc: 'A256GCM' })
    .encrypt(key)
}
async function openEnvelope(key: CryptoKey, packet: string, id: string) {
  const { plaintext } = await compactDecrypt(packet, key, {
    keyManagementAlgorithms: ['ECDH-ES'],
    contentEncryptionAlgorithms: ['A256GCM'],
  })
  const data = JSON.parse(new TextDecoder().decode(plaintext))
  if (data.id !== id) throw Error(expired())
  return data
}
async function publicKey(pub: string) {
  if (typeof pub !== 'string' || !/^[\w-]{87}$/.test(pub))
    throw Error(tr('invalidDeviceKey'))
  return crypto.subtle.importKey(
    'raw',
    new Uint8Array(base64url.decode(pub)),
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    [],
  )
}
export async function start(base: string, s: AbortSignal): Promise<Receiver> {
  await supported(base, s)
  const { pub, privateKey } = await ephemeral()
  const code = codeForReceiver()
  const ua = navigator.userAgent
  const platform = /Windows/.test(ua)
    ? 'Windows'
    : /Macintosh/.test(ua)
      ? 'Mac'
      : /Linux/.test(ua)
        ? 'Linux'
        : 'Браузер'
  const { id, secret, ttl } = await relay(
    'create',
    { binding: await hash(pub), proof: await hash(pub + '.' + code), platform },
    s,
  )
  return {
    id,
    secret,
    end: Date.now() + ttl,
    code,
    platform,
    privateKey,
    qr: 'DIALOGS1.' + id + '.' + pub,
  }
}
export async function claim(qr: string) {
  const m = /^DIALOGS1\.([\w-]{43})\.([\w-]{87})$/.exec(qr)
  if (!m) throw Error(tr('invalidQr'))
  const [, id, pub] = m
  const key = await publicKey(pub)
  const { secret, ttl, platform } = await relay('claim', {
    id,
    binding: await hash(pub),
  })
  return { id, secret, pub, key, platform, end: Date.now() + ttl } as Scan
}

// DIALOGS2 starts at an authenticated browser. The phone supplies its own
// public key and code commitment in an envelope only that browser can read.
export async function invite(base: string, signal: AbortSignal) {
  await supported(base, signal)
  const { pub, privateKey } = await ephemeral()
  const { id, secret, ttl } = await relay(
    'invite',
    { binding: await hash(pub) },
    signal,
  )
  return {
    id,
    secret,
    end: Date.now() + ttl,
    privateKey,
    qr: 'DIALOGS2.' + id + '.' + pub,
  }
}
const devices = ['iPhone', 'iPad', 'Android', 'Телефон']
export async function join(qr: string, signal: AbortSignal): Promise<Receiver> {
  const parts = /^DIALOGS2\.([\w-]{43})\.([\w-]{87})$/.exec(qr)
  if (!parts)
    throw Error(
      tr('scanDesktop'),
    )
  const [, id, host] = parts
  const key = await publicKey(host)
  const { pub, privateKey } = await ephemeral()
  const code = codeForReceiver()
  const platform =
    devices.find((name) => navigator.userAgent.includes(name)) || 'Телефон'
  const proof = await hash(pub + '.' + code)
  const packet = await seal(key, { id, pub, proof, platform })
  const { secret, ttl } = await relay(
    'join',
    { id, binding: await hash(host), proof, packet },
    signal,
  )
  return { id, secret, end: Date.now() + ttl, privateKey, code, platform }
}
export async function readOffer(
  p: Awaited<ReturnType<typeof invite>>,
  packet: string,
): Promise<Scan> {
  const { pub, proof, platform } = await openEnvelope(
    p.privateKey,
    packet,
    p.id,
  )
  if (
    !devices.includes(platform) ||
    typeof proof !== 'string' ||
    !/^[\w-]{43}$/.test(proof)
  )
    throw Error(expired())
  return {
    id: p.id,
    secret: p.secret,
    end: p.end,
    pub,
    proof,
    platform,
    key: await publicKey(pub),
  }
}
export async function check(p: Scan, code: string) {
  const proof = await hash(p.pub + '.' + code)
  if (p.proof && proof !== p.proof) {
    await cancel(p)
    throw Error(tr('wrongCode'))
  }
  return relay('check', { ...ref(p), proof })
}
const loginToken = '/_matrix/client/v1/login/get_token'
const devicePath = '/_matrix/client/v3/devices/'
// Interactive authentication goes directly to the pinned homeserver, never to the relay.
async function authenticated(
  c: Client,
  password: string,
  path: string,
  method: string,
) {
  const request = async (auth?: object) => {
    const res = await matrixFetch(c.transport!.session.server + path, {
      method,
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      headers: {
        Authorization: 'Bearer ' + c.transport!.session.access_token,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.any([c.transport!.abort.signal, AbortSignal.timeout(15000)]),
      body: JSON.stringify({ auth }),
    })
    const data = await res.json().catch(() => ({}))
    if (res.ok) return { data, challenge: false }
    if (
      res.status === 401 &&
      !auth &&
      typeof data.session === 'string' &&
      data.flows?.some(
        (f: any) =>
          f.stages?.length === 1 && f.stages[0] === 'm.login.password',
      )
    )
      return { data, challenge: true }
    throw Error(
      res.status === 429
        ? tr('tooManyAttempts')
        : tr('matrixRejected'),
    )
  }
  const first = await request()
  if (!first.challenge) {
    if (path === loginToken)
      throw Error(tr('missingChallenge'))
    return
  }
  return (
    await request({
      type: 'm.login.password',
      identifier: { type: 'm.id.user', user: c.uid },
      session: first.data.session,
      password,
    })
  ).data
}
export async function revoke(c: Client, password: string, id: string) {
  if (!id || c.transport!.session.device_id === id)
    throw Error(tr('disconnectBlocked'))
  await authenticated(
    c,
    password,
    devicePath + encodeURIComponent(id),
    'DELETE',
  )
}
export async function approve(
  c: Client,
  p: Scan,
  password: string,
  signal: AbortSignal,
) {
  if ((await poll(p, signal)).state !== 'checked') throw Error(expired())
  const t = await authenticated(c, password, loginToken, 'POST')
  if (!t?.login_token || p.end <= Date.now()) throw Error(expired())
  const packet = await seal(p.key, { id: p.id, token: t.login_token, server: c.transport!.session.server, uid: c.uid })
  await relay('approve', { ...ref(p), packet }, signal)
}
export async function exchange(
  base: string, policy: string,
  p: Awaited<ReturnType<typeof start>>,
  packet: string,
) {
  const data = await openEnvelope(p.privateKey, packet, p.id)
  if (data.id !== p.id || data.server !== base || typeof data.uid !== 'string' || !data.uid.startsWith('@') || !data.token || p.end <= Date.now())
    throw Error(expired())
  const res = await matrixFetch(base + '/_matrix/client/v3/login', {
    method: 'POST',
    cache: 'no-store',
    redirect: 'error',
    credentials: 'omit',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(15000),
    body: JSON.stringify({
      type: 'm.login.token',
      token: data.token,
      initial_device_display_name:
        qrPrefix + p.platform + ' · ' + p.code.slice(-3),
    }),
  })
  if (!res.ok) throw Error(tr('qrRejected'))
  const info: Session = await res.json()
  if (!info.access_token || !info.device_id || info.user_id !== data.uid)
    throw Error(tr('accountRejected'))
  return {server: base, policy, user_id: info.user_id, device_id: info.device_id, access_token: info.access_token}
}
