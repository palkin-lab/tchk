import assert from 'node:assert/strict'
import { resolve, sep } from 'node:path'
import { chromium, webkit } from 'playwright'
import { proxyServer } from '../src/matrix-route.js'

const site = 'https://client.example.invalid'
const server = 'https://matrix.example.invalid'
const scope = site + '/chat/'
const matrixProxy = { site, server }
const settings = { servers: [server], matrixProxy }
const root = resolve('dist')
assert.equal(proxyServer({ servers: [] }, scope), '')
assert.equal(proxyServer({ servers: [server] }, scope), '')
assert.equal(proxyServer(settings, scope), server)
for (const invalid of [
  { ...settings, servers: [] },
  { ...settings, servers: [server, site] },
  { ...settings, servers: [site] },
  { ...settings, matrixProxy: null },
  { ...settings, matrixProxy: { ...matrixProxy, site: site + '/path' } },
  ...[
    'http://example.invalid',
    server + '/',
    server + '/path',
    'https://user@example.invalid',
  ].map((value) => ({
    servers: [value],
    matrixProxy: { site, server: value },
  })),
])
  assert.throws(() => proxyServer(invalid, scope))
assert.throws(() => proxyServer(settings, server + '/chat/'))

// Serve only the distribution and local fixtures. No real connections.
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch()
  try {
    const page = await browser.newPage({
      locale: 'ru-RU',
      serviceWorkers: 'block',
    })
    page.setDefaultTimeout(10000)
    const calls = [],
      errors = []
    let profile = settings
    page.on('pageerror', (error) => errors.push(error.message))
    await page.route('**/*', async (route) => {
      const req = route.request(),
        url = new URL(req.url())
      if (!url.href.startsWith(scope)) {
        errors.push('unexpected origin or path: ' + url.origin + url.pathname)
        return route.abort()
      }
      const path = url.pathname.slice('/chat/'.length)
      const hdr = req.headers()
      if (path.startsWith('_matrix/')) {
        calls.push(path)
        assert.equal(hdr['x-tchk-matrix'], '1')
        assert.equal(hdr.cookie, undefined)
        if (path.endsWith('/login')) {
          assert.equal(hdr.authorization, undefined)
          return route.fulfill({
            json:
              req.method() === 'POST'
                ? {
                    user_id: '@reader:example.invalid',
                    access_token: 'test-only',
                    device_id: 'fixture',
                  }
                : { flows: [{ type: 'm.login.password' }] },
          })
        }
        assert.equal(hdr.authorization, 'Bearer test-only')
        if (path.endsWith('/account/whoami'))
          return route.fulfill({ json: { user_id: '@reader:example.invalid' } })
        if (path.endsWith('/sync')) {
          if (url.searchParams.has('since')) return
          return route.fulfill({
            json: { next_batch: 'sync1', rooms: { join: {} } },
          })
        }
        return route.fulfill({ json: {} })
      }
      assert.equal(hdr.authorization, undefined)
      assert.equal(hdr['x-tchk-matrix'], undefined)
      if (path === 'servers.json') return route.fulfill({ json: profile })
      const file = resolve(root, path || 'index.html')
      assert(file.startsWith(root + sep))
      return route.fulfill({ path: file })
    })
    await page
      .context()
      .addCookies([{ url: site, name: 'unrelated', value: 'fixture' }])
    await page.goto(scope)
    await page.getByRole('button', { name: 'Продолжить' }).click()
    await page.locator('[name=user]').fill('reader')
    await page.locator('[name=password]').fill('fixture-only')
    await page.getByRole('button', { name: 'Войти', exact: true }).click()
    await page.getByText('Пока нет чатов').waitFor()
    for (const name of ['login', 'account/whoami', 'sync'])
      assert(calls.includes('_matrix/client/v3/' + name))
    const count = calls.length
    profile = { ...settings, matrixProxy: { site: server, server } }
    await page.reload()
    await page.getByText(/Настройки сервера недоступны/).waitFor()
    assert.equal(calls.length, count)
    assert.deepEqual(errors, [])
    console.log(
      'PASS',
      engine.name(),
      'proxy login, sync, isolated credentials, mismatched configuration',
    )
  } finally {
    await browser.close()
  }
}
