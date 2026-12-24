import { chromium, webkit } from 'playwright'
import { preview } from 'vite'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'

// Disposable loopback fixtures. Never point these tests at a deployed server.
const problems = []
const user = '@reader:example.invalid'
function homeserver() {
  const session = randomUUID()
  const state = { mode: 'normal', hits: 0 }
  const server = createServer(async (req, res) => {
    const path = req.url.split('?')[0]
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Headers', 'authorization,content-type')
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT')
    res.setHeader('Content-Type', 'application/json')
    if (req.method === 'OPTIONS') return res.end()
    const reply = (v, status = 200) => {
      res.statusCode = status
      res.end(JSON.stringify(v))
    }
    state.hits++
    if (path.endsWith('/login')) {
      if (req.headers.authorization)
        problems.push('Unexpected authentication header on login')
      if (state.mode === 'redirect')
        return res.writeHead(307, { Location: state.redirect }).end()
      if (req.method === 'GET')
        return reply({
          flows: [
            { type: state.mode === 'sso' ? 'm.login.sso' : 'm.login.password' },
          ],
        })
      if (state.mode === 'deny') return reply({}, 403)
      return reply({ access_token: session, user_id: user })
    }
    if (req.headers.authorization !== 'Bearer ' + session)
      problems.push('Incorrect session')
    if (path.endsWith('/account/whoami')) {
      if (state.mode === 'outage') return reply({}, 503)
      if (state.mode === 'expired') return reply({}, 401)
      return reply({ user_id: user })
    }
    if (path.endsWith('/sync')) {
      // No new events. Hold incremental requests like a real Matrix long poll.
      // Stop the timer as soon as the page unloads.
      if (new URL(req.url, 'http://localhost').searchParams.has('since')) {
        const timer = setTimeout(() => reply({ rooms: {}, next_batch: 'ok' }), 25000)
        res.once('close', () => clearTimeout(timer))
        return
      }
      const id = '!shared:example.invalid'
      const join =
        state.mode === 'empty'
          ? {}
          : {
              [id]: {
                state: {
                  events: [
                    { type: 'm.room.name', content: { name: 'Комната' } },
                  ],
                },
                timeline: { events: [] },
              },
            }
      return reply({ rooms: { join }, next_batch: 'ok' })
    }
    if (path.endsWith('/logout')) return reply({})
    problems.push('Unexpected route ' + path)
    reply({}, 404)
  })
  server.listen(0, '127.0.0.1')
  return { server, state }
}
const fixtures = [homeserver(), homeserver()]
const [a, b] = fixtures.map((f) => f.state)
const vite = await preview({
  base: '/chat/',
  preview: { host: '127.0.0.1', port: 0 },
})
try {
  const [first, second] = await Promise.all(
    fixtures.map(async ({ server }) => {
      if (!server.listening) await once(server, 'listening')
      return 'http://127.0.0.1:' + server.address().port
    }),
  )
  for (const engine of [chromium, webkit]) {
    a.mode = b.mode = 'normal'
    const browser = await engine.launch()
    try {
      const p = await browser.newPage({ locale: 'ru-RU', serviceWorkers: 'block' })
      p.setDefaultTimeout(10000)
      p.on('pageerror', (e) => {
        // WebKit also reports the deliberately blocked 307 as a page error.
        // Below we independently assert that the second server received nothing.
        if (
          engine === webkit &&
          a.mode === 'redirect' &&
          e.message.endsWith(
            '/_matrix/client/v3/login due to access control checks.',
          )
        )
          return
        problems.push(e.message)
      })
      let servers = [first]
      await p.route('**/chat/servers.json', (route) =>
        route.fulfill({ json: { servers } }),
      )
      const btn = (name) => p.getByRole('button', { name, exact: true })
      const next = btn('Продолжить')
      const password = p.locator('input[type=password]')
      const submit = async () => {
        await p.locator('input[name=user]').fill('reader')
        await password.fill('test-fixture')
        await btn('Войти').click()
      }
      await p.goto(
        'http://127.0.0.1:' + vite.httpServer.address().port + '/chat/',
      )
      await p.locator('select').waitFor()
      assert.equal(await p.locator('input[type=url]').count(), 0)
      servers = []
      await p.reload()
      await p.locator('input[type=url]').fill(first)
      await next.click()
      await password.waitFor()
      servers = [first]
      await p.reload()
      a.mode = 'sso'
      await next.click()
      await p.getByText(/не предлагает вход/).waitFor()
      assert.equal(await password.count(), 0)
      a.mode = 'redirect'
      a.redirect = second + '/_matrix/client/v3/login'
      const old = b.hits
      await next.click()
      await p.getByText(/Сервер не ответил/).waitFor()
      assert.equal(b.hits, old)
      a.mode = 'deny'
      await next.click()
      await submit()
      await p.getByText(/Неверные данные/).waitFor()
      assert.equal(await password.inputValue(), '')
      a.mode = 'normal'
      const remember = p.getByRole('checkbox', { name: /Сохранять вход/ })
      assert.equal(await remember.count(), 0)
      await submit()
      const editor = p.locator('.chat:visible textarea:not([inert])')
      await editor.fill('Черновик A')
      await p.evaluate(() => sessionStorage.clear())
      await p.reload()
      await editor.waitFor()
      assert.equal(await editor.inputValue(), 'Черновик A')
      a.mode = 'outage'
      await p.reload()
      await p.getByText('Не удалось открыть чаты').waitFor()
      a.mode = 'normal'
      await btn('Повторить').click()
      await editor.waitFor()
      assert.equal(await editor.inputValue(), 'Черновик A')
      assert.equal(
        await p.evaluate(() =>
          JSON.stringify(localStorage).includes('Черновик A'),
        ),
        true,
      )
      servers = [second]
      await p.reload()
      await next.waitFor()
      assert.equal(b.hits, old)
      assert.equal(
        await p.evaluate(() =>
          Object.keys(sessionStorage).some((k) => k.startsWith('tchk:matrix')),
        ),
        false,
      )
      await next.click()
      assert.equal(await remember.count(), 0)
      await submit()
      await editor.waitFor()
      assert.equal(await editor.inputValue(), '')
      b.mode = 'empty'
      await p.reload()
      await p.getByText('Пока нет чатов').waitFor()
      b.mode = 'expired'
      await p.reload()
      await p.getByText(/Сессия завершена/).waitFor()
      assert.equal(
        await p.evaluate(() =>
          sessionStorage.getItem('tchk:matrix-session:v1'),
        ),
        null,
      )
      await p.reload()
      await next.waitFor()
      assert.deepEqual(problems, [])
      console.log(engine.name(), 'Matrix session checks passed')
    } finally {
      await browser.close()
    }
  }
} finally {
  for (const { server } of fixtures) {
    server.close()
    server.closeAllConnections()
  }
  await vite.close()
}
