// Exercise worker event handling without registering a device or contacting
// any provider. The browser integration suite handles the worker lifecycle.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { MessageChannel } from 'node:worker_threads'

const scope = 'https://client.example.invalid/chat/'
const tag = 'a'.repeat(64)
const id = 'b'.repeat(64)
const displayed = []
const opened = []
let tabs = []
const self = {
  navigator: { language: 'es' },
  registration: {
    scope,
    getNotifications: async ({ tag }) => displayed.filter(n => n.tag === tag),
    showNotification: async (title, options) => displayed.push({ title, ...options }),
  },
}
const clients = {
  matchAll: async () => tabs,
  openWindow: async url => opened.push(url),
}
const sandbox = {
  self, clients, MessageChannel, AbortController, URL, setTimeout, clearTimeout, TextEncoder, crypto: globalThis.crypto,
}
runInNewContext(readFileSync(new URL('../dist/sw.js', import.meta.url), 'utf8'), sandbox)
async function dispatch(handler, fields) {
  let complete
  handler({ ...fields, waitUntil: task => { complete = task } })
  await complete
}
const deliver = value => dispatch(self.onpush, { data: { json: () => value } })
await deliver({ tag: 'external', id })
await deliver({ tag, id: null })
assert.equal(displayed.length, 0)
await deliver({ tag, id, body: 'private', room: 'private' })
await deliver({ tag, id })
assert.equal(displayed.length, 1)
assert.equal(displayed[0].body, 'Mensaje nuevo')
assert(!JSON.stringify(displayed).includes('private'))
const click = n => dispatch(self.onnotificationclick, { notification: { ...n, close() {} } })
await click(displayed[0])
assert.deepEqual(opened, [scope + '#alert=' + tag])
await click({ tag: 'https://other.invalid/', data: { push: true } })
await click({ tag, data: { id } })
assert.equal(opened.length, 1)
const messages = []
function tab(match) {
  return {
    url: scope,
    focus: async () => { assert(match) },
    postMessage(data, ports) {
      if (ports) {
        assert.equal(data.alertTag, tag)
        ports[0].postMessage(match)
      } else messages.push(data.openAlert)
    },
  }
}
tabs = [tab(false), tab(true)]
await click(displayed[0])
assert.deepEqual(messages, [tag])
assert.equal(opened.length, 1)
console.log('PASS generic push, duplicate, invalid destination, closed app and matching tab')

const endpoint = 'https://example.invalid/test-only'
const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint))
const test = Buffer.from(digest).toString('hex')
let removed = 0
self.registration.pushManager = {
  getSubscription: async () => ({ endpoint, unsubscribe: async () => { removed++ } }),
}
await deliver({tag, id:'c'.repeat(64), test: '0'.repeat(64)})
assert.equal(removed, 0)
await deliver({tag, id:'d'.repeat(64), test})
assert.equal(removed, 1)
assert.equal(displayed.at(-1).body, 'Notificación de prueba')
assert(!JSON.stringify(displayed.at(-1)).includes(test))
console.log('PASS test subscription removed only on exact endpoint match')

const server = 'https://matrix.example.invalid'
const user = '@a:example.invalid'
const room = '!one:example.invalid'
const login = { server, user_id: user, access_token: 'fixture', policy: '[]' }
const prefix = 'tchk:matrix:' + encodeURIComponent(server) + ':' + encodeURIComponent(user) + ':'
const roomTag = await sandbox.hashPair(prefix, encodeURIComponent(room))
const data = { tag: roomTag, id: await sandbox.hashPair(roomTag, '$one') }
const preview = { app: 'fixture', tags: [roomTag] }
const original = { login, preview }
let state = original
let afterFetch = original
let requests = 0
let app = preview.app
const event = {
  event_id: '$one', type: 'm.room.message', sender: '@other:example.invalid',
  content: { msgtype: 'm.text', body: '> quoted\n\nExample\ntext', 'm.relates_to': { 'm.in_reply_to': {} } },
}
let item = { room_id: room, event }
sandbox.readPreview = async () => state
sandbox.fetch = async (url, options) => {
  if (url === '/chat/servers.json') {
    return { ok: true, json: async () => ({ servers: [], workspaces: { [server]: { webPush: { app } } } }) }
  }
  requests++
  assert([1, 12].some(n => url === server + '/_matrix/client/v3/notifications?limit=' + n))
  assert.equal(options.headers.Authorization, 'Bearer fixture')
  assert.equal(options.redirect, 'error')
  assert.equal(options.cache, 'no-store')
  state = afterFetch
  return { ok: true, json: async () => ({ notifications: [item] }) }
}
state = { login }
assert.equal(await sandbox.previewBody(data), undefined)
state = original
app = 'different'
assert.equal(await sandbox.previewBody(data), undefined)
app = preview.app
assert.equal(requests, 0)
assert.equal(await sandbox.previewBody(data), 'Example text')
assert.equal(requests, 1)
const regular = sandbox.fetch
const newer = { ...event, event_id: '$two', content: { msgtype: 'm.text', body: 'Other' } }
const limits = []
sandbox.fetch = async (url, opts) => {
  if (url === '/chat/servers.json') return regular(url, opts)
  const first = url.endsWith('limit=1')
  limits.push(first ? 1 : 12)
  const result = await regular(url, opts)
  result.json = async () => ({notifications: [{ room_id: room, event: newer }, ...(first ? [] : [item])]})
  return result
}
assert.equal(await sandbox.previewBody(data), 'Example text')
assert.deepEqual(limits, [1, 12])
afterFetch = { login }
assert.equal(await sandbox.previewBody(data), undefined)
assert.deepEqual(limits, [1, 12, 1])
sandbox.fetch = regular
console.log('PASS one event first, out-of-order delivery and consent checked before retry')
for (const change of [{}, { login }, { ...original, login: { ...login, user_id: '@changed' } }]) {
  state = original
  afterFetch = change
  assert.equal(await sandbox.previewBody(data), undefined)
}
afterFetch = state = original
item = { room_id: '!another:example.invalid', event }
assert.equal(await sandbox.previewBody(data), undefined)
for (const override of [{ event_id: '$two' }, { type: 'm.room.encrypted' }, { sender: user },
  { unsigned: { redacted_because: {} } }, { content: { msgtype: 'm.file', body: 'filename' } }]) {
  item = { room_id: room, event: { ...event, ...override } }
  assert.equal(await sandbox.previewBody(data), undefined)
}
sandbox.fetch = async () => { throw Error('offline') }
await deliver(data)
assert.equal(displayed.at(-1).body, 'Mensaje nuevo')
console.log('PASS optional preview, policy, account, consent, exact room and event, excluded types, offline fallback')

// With an explicit proxy, previews must use the exact same route as login.
const site = new URL(scope).origin
let profile = {servers:[server], matrixProxy:{site,server}, workspaces:{[server]:{webPush:{app:preview.app}}}}
const proxied = {...original, login:{...login,policy:JSON.stringify([server])}}
state = proxied
let proxiedRequests = 0
sandbox.fetch = async (url, opts) => {
  if (url === '/chat/servers.json') return {ok:true,json:async()=>profile}
  proxiedRequests++
  assert.equal(url, '/chat/_matrix/client/v3/notifications?limit=1')
  assert.equal(opts.headers['X-Tchk-Matrix'], '1')
  assert.equal(opts.headers.Authorization,'Bearer fixture')
  assert.equal(opts.mode,'same-origin')
  assert.equal(opts.redirect,'error')
  return {ok:true,json:async()=>({notifications:[{room_id:room,event}]})}
}
assert.equal(await sandbox.previewBody(data),'Example text')
assert.equal(proxiedRequests,1)
profile = {...profile, matrixProxy:{site:server,server}}
assert.equal(await sandbox.previewBody(data),undefined)
assert.equal(proxiedRequests,1)
console.log('PASS preview routing and mismatched site')
