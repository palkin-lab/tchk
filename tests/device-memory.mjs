// Deliberately identical MXC addresses, device and account IDs on distinct servers.
import { preview } from 'vite'
import { chromium, webkit } from 'playwright'
import assert from 'node:assert/strict'

const site = await preview({
  base: '/chat/',
  preview: { host: '127.0.0.1', port: 0 },
})
const home = 'http://127.0.0.1:' + site.httpServer.address().port + '/chat/'
const a = 'https://alpha.example.invalid',
  b = 'https://beta.example.invalid'
try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch()
    try {
      const context = await browser.newContext({ locale: 'ru-RU',
        serviceWorkers: 'block',
        viewport: { width: 1280, height: 900 },
      })
      const errors = []
      async function open(server, user, restored = false) {
        const page = await context.newPage()
        page.setDefaultTimeout(8500)
        page.on('pageerror', (e) => errors.push(e.message))
        // Keep the incremental sync pending like a quiet homeserver. A stream
        // of instant mock replies races WebKit's teardown during reload.
        await page.addInitScript(() => {
          Object.defineProperty(window, 'Notification', {value: {
            permission: 'granted', requestPermission: async () => 'granted',
          }})
          Object.defineProperty(navigator, 'serviceWorker', {value: {
            getRegistration: async () => ({active: {}, showNotification() {}, getNotifications: async () => []}),
            addEventListener() {}, removeEventListener() {}, register: async () => ({}),
          }})
        })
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
                : { access_token: 'secret-fixture-token', user_id: user, device_id: 'same' },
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
                        timeline: { events: [] },
                      },
                    },
              },
            })
          if (path.endsWith('/logout') || path.includes('/receipt/'))
            return json({})
          errors.push(path)
          return route.abort()
        })
        await page.goto(home)
        if (restored) {
          await field(page).waitFor()
          return page
        }
        await page.getByRole('button', { name: 'Продолжить' }).click()
        assert.equal(await page.getByRole('checkbox', { name: /Сохранять вход/ }).count(), 0)
        await page.locator('[name=user]').fill(user)
        await page.locator('[name=password]').fill('fixture')
        await page.getByRole('button', { name: 'Войти', exact: true }).click()
        await field(page).waitFor()
        return page
      }
      const field = page => page.locator('.chat:visible textarea:not([inert])').first()
      const snapshot = page => page.evaluate(() => JSON.stringify(localStorage))
      const alice = '@alice:example.invalid'
      const first = await open(a, alice)
      await field(first).fill('Первая версия')
      assert.match(await snapshot(first), /Первая версия/)
      await first.close()
      const page = await open(a, alice, true)
      assert.equal(await field(page).inputValue(), 'Первая версия')
      // Simulate a pre-upgrade tab with no durable device preferences.
      await page.evaluate(() => {
        for (const key of Object.keys(localStorage))
          if (key.startsWith('tchk:device:')) localStorage.removeItem(key)
      })
      const prefix = await page.evaluate(() => {
        const key = Object.keys(sessionStorage).find(k => k.endsWith(':draft'))
        const prefix = key.slice(0, key.lastIndexOf('!'))
        sessionStorage.setItem(key + ':txn', 'private-transaction')
        sessionStorage.setItem(prefix + 'messageScale', '115')
        sessionStorage.setItem(prefix + 'pinnedRooms', JSON.stringify(['!same%3Aexample.invalid']))
        sessionStorage.setItem(prefix + 'alerts', 'true')
        sessionStorage.setItem(prefix + 'alertSound', 'false')
        sessionStorage.setItem(prefix + 'alertText', 'true')
        sessionStorage.setItem(prefix + 'layout', '"columns"')
        return prefix
      })
      await page.reload()
      await field(page).waitFor()
      assert.match(await snapshot(page), /Первая версия/)
      await field(page).fill('Дописано')
      const data = await snapshot(page)
      assert.match(data, /Дописано/)
      assert.doesNotMatch(data, /secret-fixture-token|private-transaction|Первая версия/)
      await page.close()
      const checkAlerts = async (p, enabled) => {
        await p.getByTitle('Настройки').first().click()
        await p.getByRole('tab', {name:'Уведомления'}).click()
        const control = name => p.getByRole('switch', { name })
        const master = control(/При свёрнутом приложении/)
        assert.equal(await master.getAttribute('aria-checked'), String(enabled))
        if (enabled) {
          const preview = control(/Показывать текст сообщения/)
          const sound = control(/Системный звук/)
          assert.equal(await preview.getAttribute('aria-checked'), 'true')
          assert.equal(await sound.getAttribute('aria-checked'), 'false')
          await master.click()
          assert.equal(await master.getAttribute('aria-checked'), 'false')
          await master.click()
          await preview.waitFor()
        }
        await p.getByRole('button', {name:'Готово', exact:true}).click()
      }
      const restart = await open(a, alice, true)
      await checkAlerts(restart, true)
      await restart.close()
      for (const [origin, user] of [[b, alice], [a, '@bob:example.invalid']]) {
        const other = await open(origin, user)
        assert.equal(await field(other).inputValue(), '')
        assert.ok(!(await other.evaluate(() => JSON.stringify(sessionStorage))).includes('Дописано'))
        await checkAlerts(other, false)
        await other.close()
      }
      // Changing the configured server forces a fresh sign-in for Alice.
      const away = await open(b, alice)
      await away.close()
      const reopened = await open(a, alice)
      assert.equal(await field(reopened).inputValue(), 'Дописано')
      assert.deepEqual(await reopened.evaluate(p => ['messageScale','layout','pinnedRooms']
        .map(k => JSON.parse(sessionStorage.getItem(p+k))), prefix),
        [115,'columns',['!same%3Aexample.invalid']])
      await checkAlerts(reopened, true)
      await field(reopened).fill('')
      assert.doesNotMatch(await snapshot(reopened), /Дописано/)
      await field(reopened).fill('Остаётся в чате')
      await reopened.close()
      const last = await open(a, alice, true)
      assert.equal(await field(last).inputValue(), 'Остаётся в чате')
      await field(last).fill('Удалить при выходе')
      assert.match(await snapshot(last), /Удалить при выходе/)
      await last.getByTitle('Настройки').first().click()
      const dialog = last.locator('[data-settings-window]')
      const sidebar = dialog.getByRole('tablist').locator('..')
      const signOut = sidebar.getByRole('button', { name: 'Выйти', exact: true })
      await signOut.waitFor()
      for (const value of [alice, a]) assert(!(await sidebar.innerText()).includes(value))
      await dialog.getByRole('tab', { name: 'Память' }).click()
      await dialog.getByText('Лимит кэша', { exact: true }).first().waitFor()
      assert.equal(await dialog.getByText(/Сохранять вход|Сохранять черновики/).count(), 0)
      await dialog.getByRole('tab', { name: 'О приложении' }).click()
      for (const value of [alice, a]) await dialog.getByText(value, { exact: true }).waitFor()
      assert(await signOut.isVisible())
      await last.getByRole('button', { name: 'Выйти', exact: true }).click()
      await last.getByRole('button', { name: 'Подтвердить' }).click()
      await last.getByRole('button', { name: 'Продолжить' }).waitFor()
      await last.reload()
      await last.getByRole('button', { name: 'Продолжить' }).waitFor()
      assert.ok(!await last.evaluate(p => Object.keys(localStorage)
        .some(k => k.startsWith('tchk:device:v1:' + p)), prefix))
      assert.ok(!(await last.evaluate(() => JSON.stringify(sessionStorage))).includes('Удалить при выходе'))
      assert.deepEqual(errors, [])
      console.log('PASS',engine.name(),'drafts, layout, pins, scale, tab close, account + server isolation, notification preferences, automatic login & logout')
    } finally { await browser.close() }
  }
} finally { await site.close() }
