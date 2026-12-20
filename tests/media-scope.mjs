// Deliberately identical MXC addresses, device and account IDs on distinct servers.
import { preview } from 'vite'
import { chromium, webkit } from 'playwright'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const site = await preview({
  base: '/chat/',
  preview: { host: '127.0.0.1', port: 0 },
})
const home = 'http://127.0.0.1:' + site.httpServer.address().port + '/chat/'
const photo = readFileSync('public/icon-180.png')
const second = readFileSync('public/icon-192.png')
const a = 'https://alpha.example.invalid',
  b = 'https://beta.example.invalid'
const keys = ['photo', 'poster', 'audio']
const event = (id, type, info = {}) => ({
  type: 'm.room.message',
  sender: '@author:example.invalid',
  event_id: '$' + id,
  origin_server_ts: 1000,
  content: {
    msgtype: 'm.' + type,
    body: id,
    url: 'mxc://shared.invalid/' + id,
    info,
  },
})
const list = [
  event('photo', 'image'),
  event('audio', 'audio'),
  event('movie', 'video', {
    thumbnail_url: 'mxc://shared.invalid/poster',
    w: 240,
    h: 120,
  }),
  event('clip', 'video', { w: 240, h: 120 }),
]
try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch()
    try {
      const context = await browser.newContext({ locale: 'ru-RU',
        serviceWorkers: 'block',
        viewport: { width: 1280, height: 900 },
      })
      const errors = [],
        requests = []
      async function open(server, user, expected) {
        const page = await context.newPage()
        page.setDefaultTimeout(8500)
        page.on('pageerror', (e) => errors.push(e.message))
        // Keep the incremental sync pending like a quiet homeserver. A stream
        // of instant mock replies races WebKit's teardown during reload.
        await page.addInitScript((origin) => {
          const request = window.fetch.bind(window)
          window.fetch = (input, init) => {
            const url = new URL(
              input instanceof Request ? input.url : input,
              location.href,
            )
            if (
              url.origin === origin &&
              url.pathname === '/_matrix/client/v3/sync' &&
              url.searchParams.get('since') === 'ok'
            ) {
              return new Promise((_, reject) => {
                const signal = init?.signal
                signal?.throwIfAborted()
                signal?.addEventListener('abort', () => reject(signal.reason), {
                  once: true,
                })
              })
            }
            return request(input, init)
          }
        }, server)
        await page.route('**/*', async (route) => {
          const req = route.request(),
            url = new URL(req.url()),
            path = url.pathname
          if (url.href === home + 'servers.json')
            return route.fulfill({ json: { servers: [server] } })
          if (
            url.href.startsWith(home) ||
            (url.protocol === 'blob:' && url.origin === new URL(home).origin)
          )
            return route.continue()
          const headers = {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Headers': 'authorization,content-type',
            'Access-Control-Allow-Methods': 'GET,POST,PUT',
          }
          const json = (data) => route.fulfill({ headers, json: data })
          if (url.origin !== server) {
            errors.push('unexpected origin ' + url.origin)
            return route.abort()
          }
          if (req.method() === 'OPTIONS') return json({})
          if (path.endsWith('/login'))
            return json(
              req.method() === 'GET'
                ? { flows: [{ type: 'm.login.password' }] }
                : { access_token: 'fixture', user_id: user, device_id: 'same' },
            )
          if (path.endsWith('/account/whoami')) return json({ user_id: user })
          if (path.endsWith('/sync'))
            return json({
              next_batch: 'ok',
              rooms: {
                join: url.searchParams.has('since')
                  ? {}
                  : {
                      '!same:example.invalid': {
                        state: {
                          events: [
                            { type: 'm.room.name', content: { name: 'Стенд' } },
                          ],
                        },
                        timeline: { events: list },
                      },
                    },
              },
            })
          if (path.includes('/media/download/')) {
            const file = path.split('/').at(-1)
            requests.push([server, user, file])
            if (!keys.includes(file)) errors.push('prefetched original ' + file)
            if (file === 'audio')
              return route.fulfill({
                headers,
                contentType: 'audio/wav',
                body: Buffer.from('RIFF' + user),
              })
            return route.fulfill({
              headers,
              contentType: 'image/png',
              body: expected === 180 ? photo : second,
            })
          }
          if (path.endsWith('/logout') || path.includes('/receipt/'))
            return json({})
          errors.push(path)
          return route.abort()
        })
        await page.goto(home)
        await page.getByRole('button', { name: 'Продолжить' }).click()
        await page.locator('[name=user]').fill(user)
        await page.locator('[name=password]').fill('fixture')
        await page.getByRole('button', { name: 'Войти', exact: true }).click()
        await check(page, expected)
        return page
      }
      async function check(page, width) {
        await page.locator('.active .video-poster').last().waitFor()
        await page.waitForFunction(
          (w) => {
            const imgs = [...document.querySelectorAll('.active .feed img')]
            return imgs.length >= 2 && imgs.every((i) => i.naturalWidth === w)
          },
          width,
          { timeout: 9000 },
        )
        assert.equal(await page.locator('.active .video-poster').count(), 2)
        assert.equal(await page.locator('.active .video-poster img').count(), 1)
      }
      const first = await open(a, '@reader:example.invalid', 180)
      const other = await open(b, '@reader:example.invalid', 192)
      const third = await open(a, '@guest:example.invalid', 192)
      const counts = () => requests.map((r) => r.join('|')).sort()
      assert.equal(requests.length, 9, JSON.stringify(requests))
      assert.equal(new Set(counts()).size, 9)
      const initial = counts()
      await first.reload()
      await check(first, 180)
      assert.deepEqual(counts(), initial)
      await first.getByTitle('Настройки').first().click()
      await first.getByRole('tab', { name: 'Память' }).click()
      await first
        .getByLabel('Лимит кэша')
        .selectOption(String(256 * 1024 * 1024))
      await first.getByRole('button', { name: 'Очистить кэш' }).click()
      await first.getByRole('button', { name: 'Подтвердить' }).click()
      await first.waitForFunction(
        () =>
          document.querySelector('select[aria-label="Лимит кэша"]')?.value ===
            String(256 * 1024 * 1024) &&
          [...document.querySelectorAll('button')].some(
            (n) => n.textContent.includes('Очистить кэш') && n.disabled,
          ),
      )
      for (const page of [other, third]) {
        await page.reload()
        await check(page, 192)
      }
      assert.deepEqual(counts(), initial)
      await first.reload()
      await check(first, 180)
      assert.equal(requests.length, 12)
      await first.getByTitle('Настройки').first().click()
      const signOut = first.getByRole('button', { name: 'Выйти', exact: true })
      await signOut.waitFor()
      const nav = first.locator('[data-settings-window] [role=tablist]').locator('..')
      assert(await nav.evaluate((el) => el.scrollWidth <= el.clientWidth))
      await signOut.click()
      await first.getByText(/на устройстве будут удалены/).waitFor()
      await first.getByRole('button', { name: 'Подтвердить' }).click()
      await first.getByRole('button', { name: 'Продолжить' }).waitFor()
      const scopes = await first.evaluate(
        () =>
          new Promise((ok, fail) => {
            const op = indexedDB.open('tchk-matrix-media-v1')
            op.onsuccess = () => {
              const q = op.result
                .transaction('bytes')
                .objectStore('bytes')
                .getAllKeys()
              q.onsuccess = () => {
                op.result.close()
                ok(q.result.map((k) => JSON.parse(k[0])))
              }
              q.onerror = () => fail(q.error)
            }
            op.onerror = () => fail(op.error)
          }),
      )
      assert.equal(scopes.length, 6)
      assert(
        !scopes.some(
          ([server, user]) =>
            server === a && user === '@reader:example.invalid',
        ),
      )
      assert.deepEqual(errors, [])
      console.log(
        'PASS',
        engine.name(),
        'media isolation across origins and accounts, lazy video, reload, clear, logout',
      )
    } finally {
      await browser.close()
    }
  }
} finally {
  await site.close()
}
