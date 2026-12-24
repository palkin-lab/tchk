import { chromium, webkit } from 'playwright'
import { expect } from 'playwright/test'
import { preview } from 'vite'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'

const server = 'https://matrix.example.invalid'
const user = '@reader:example.invalid'
const savedEvent = 'org.example.saved'
const digest = (id) =>
  createHash('sha256')
    .update(JSON.stringify([server, user, id]))
    .digest('hex')
const agent = '@agent:example.invalid'
const agentHash = createHash('sha256')
  .update(JSON.stringify([server, user, '!primary', agent]))
  .digest('hex')
const entries = {
  '!primary': {
    agentHash,
    customLabel: true,
    primary: true,
    commands: true,
    icon: 'bot',
  },
  '!other': { icon: 'code' },
  '!news': { role: 'news' },
  '!alerts': { role: 'alerting' },
}
const rooms = Object.fromEntries(
  Object.entries(entries).map(([id, value]) => [
    digest(id).slice(0, 32),
    value,
  ]),
)
const app = await preview({
  base: '/chat/',
  preview: { host: '127.0.0.1', port: 0 },
})
const home = 'http://127.0.0.1:' + app.httpServer.address().port + '/chat/'
try {
  for (const engine of [chromium, webkit]) {
    const b = await engine.launch()
    try {
      const p = await b.newPage({
        serviceWorkers: 'block',
        locale: 'ru-RU',
        viewport: { width: 1450, height: 850 },
      })
      p.setDefaultTimeout(6000)
      let longHistory = false
      let extraMember = false
      const sends = []
      const writes = [],
        errors = []
      let failMatrix = false,
        failSite = false
      let rejectStatus = false,
        issued = 0
      let saved = '!personal',
        account = user
      p.on('pageerror', (e) => errors.push(e.message))
      await p.route('**/*', async (r) => {
        const request = r.request(),
          url = new URL(request.url()),
          method = request.method()
        const json = (body, status = 200) =>
          r.fulfill({
            json: body,
            status,
            headers: {
              'Access-Control-Allow-Origin': '*',
              'Access-Control-Allow-Headers': 'authorization,content-type',
              'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
            },
          })
        if (url.href === home + 'servers.json')
          return json({
            servers: [],
            workspaces: {
              [server]: {
                rooms,
                agentStatus: true,
                savedEvent,
                legacyBatch: 'org.example.files',
                legacySource: 'org.example.origin',
              },
            },
          })
        if (url.href === home + 'labels/' + digest('!primary') + '.json')
          return json({ label: 'Автор' })
        if (url.href === home + 'ext/v1/status') {
          assert.equal(method, 'POST')
          assert.equal(request.headers().authorization, undefined)
          assert.deepEqual(request.postDataJSON(), { proof: 'fixture-openid' })
          assert.equal(account, user)
          if (rejectStatus) return json({}, 403)
          return json({
            server,
            rooms: {
              [digest('!primary').slice(0, 32)]: {
                alive: true,
                effort: 'high',
                model: 'Model-1',
                stage: 'Пишет ответ…',
                limits: [{ minutes: 300, used: 32 }],
                quotaGroup: 'q0',
              },
              [digest('!other').slice(0, 32)]: { model: 'unexpected' },
            },
          })
        }
        if (url.href.startsWith(home + 'version.json?probe=')) {
          assert.equal(request.headers().authorization, undefined)
          return failSite ? json({}, 502) : json({ version: 'test' })
        }
        if (url.href.startsWith(home)) return r.continue()
        if (url.origin !== server) return r.abort()
        const path = decodeURIComponent(url.pathname)
        if (method === 'OPTIONS') return json({})
        if (path.endsWith('/openid/request_token')) {
          assert.equal(
            path,
            '/_matrix/client/v3/user/' + user + '/openid/request_token',
          )
          assert.equal(request.headers().authorization, 'Bearer test')
          issued++
          return json({ access_token: 'fixture-openid', expires_in: 3600 })
        }
        if (path.endsWith('/account/whoami')) {
          assert.equal(request.headers().authorization, 'Bearer test')
          return failMatrix
            ? json({ error: 'private-error-content' }, 503)
            : json({ user_id: account })
        }
        if (path.endsWith('/sync')) {
          if (url.searchParams.has('since')) return
          const join = {}
          for (const [id, name] of Object.entries({
            '!other': 'Новости',
            '!primary': 'Автор 💬',
            '!alerts': 'Лента',
            '!news': 'Лента',
            ...(saved ? { [saved]: 'Личные записи' } : {}),
          })) {
            join[id] = {
              state: { events: [{ type: 'm.room.name', content: { name } }] },
              timeline: { events: [] },
            }
          }
          const message = (n, content) => ({
            sender: user,
            origin_server_ts: 1730000000000 + n,
            event_id: '$event' + n,
            type: 'm.room.message',
            content,
          })
          join['!primary'].timeline.events = [0, 1].map((i) =>
            message(i, {
              msgtype: 'm.file',
              body: 'notes' + i + '.txt',
              url: 'mxc://example.invalid/sample' + i,
              'org.example.files': { id: 'sample', index: i, size: 2 },
            }),
          )
          join['!primary'].summary = { 'm.joined_member_count': saved ? 2 : 3 }
          join['!primary'].timeline.events.push(
            {
              ...message(2, { msgtype: 'm.text', body: 'От агента' }),
              sender: agent,
            },
            {
              ...message(2.5, { msgtype: 'm.text', body: 'Другой автор' }),
              sender: '@agent:elsewhere.invalid',
            },
          )
          if (longHistory)
            join['!primary'].timeline.events.push(...Array.from({ length: 90 }, (_, i) => ({
              ...message(10 + i, {
                msgtype: 'm.text',
                body: 'Строка №' + (100 + i) + ' ' + 'Текст для прокрутки. '.repeat(9),
              }),
              sender: agent,
            })))
          if (saved)
            join[saved].timeline.events = [
              message(3, {
                msgtype: 'm.text',
                body: 'Перейти к файлу',
                'org.example.origin': {
                  room: '!primary',
                  event: '$event0',
                  sender: user,
                },
              }),
            ]
          for (const id of ['!alerts', '!news']) {
            const r = join[id]
            r.timeline.events = [
              message(4, { msgtype: 'm.text', body: 'Запись' }),
            ]
            r.unread_notifications = { notification_count: 3 }
            r.ephemeral = {
              events: [
                {
                  type: 'm.receipt',
                  content: {
                    $event4: {
                      'm.read.private': {
                        [user]: {
                          thread_id: id === '!news' ? 'thread' : 'main',
                        },
                      },
                    },
                  },
                },
              ],
            }
          }
          return json({
            next_batch: 'ok',
            account_data: {
              events: saved
                ? [{ type: savedEvent, content: { id: saved } }]
                : [],
            },
            rooms: { join },
          })
        }
        if (method !== 'GET') writes.push(method + ' ' + path)
        if (path.endsWith('/account_data/' + savedEvent)) {
          if (method === 'GET') return json({ errcode: 'M_NOT_FOUND' }, 404)
          saved = request.postDataJSON().id
          return json({})
        }
        if (path.endsWith('/rooms/!created/state')) {
          return json([user, ...(extraMember ? [agent] : [])].map(state_key => ({
            type: 'm.room.member', state_key, content: { membership: 'join' },
          })))
        }
        if (path.includes('/rooms/!created/send/m.room.message/')) {
          sends.push(request.postDataJSON())
          return json({ event_id: '$saved-' + sends.length })
        }
        if (path.endsWith('/createRoom')) return json({ room_id: '!created' })
        return json({})
      })
      const start = async () => {
        await p.goto(home + 'version.json')
        await p.evaluate(
          ({ server, account }) => {
            sessionStorage.clear()
            // Each start models a clean profile. Reload scenarios retain device state.
            for (const key of Object.keys(localStorage))
              if (key.startsWith("tchk:device:v1:")) localStorage.removeItem(key)
            sessionStorage.setItem(
              'tchk:matrix-session:v1',
              JSON.stringify({
                server,
                user_id: account,
                access_token: 'test',
                policy: '[]',
              }),
            )
            sessionStorage.setItem(
              'tchk:matrix:' +
                encodeURIComponent(server) +
                ':' +
                encodeURIComponent(account) +
                ':fleetFull',
              'true',
            )
          },
          { server, account },
        )
        await p.goto(home)
        await p.locator('.contacts .room').first().waitFor()
      }
      await start()
      const rows = p.locator('.contacts .room strong')
      const names = [
        'Избранное',
        'Панель',
        'Мониторинг',
        'Новости',
        'Автор',
        'Новости',
      ]
      await expect(rows).toHaveText(names)
      await expect(
        p.locator('.contacts .room').nth(2).locator('.unread-count'),
      ).toHaveCount(0)
      await expect(
        p.locator('.contacts .room').nth(3).locator('.unread-count'),
      ).toHaveCount(1)
      await expect(
        p.locator('.chat:visible .album[data-count="2"]'),
      ).toHaveCount(1)
      await expect(p.locator('.workspace.multi')).toHaveCount(0)
      await expect(p.locator('.chat:visible')).toHaveCount(1)
      await expect(p.locator('.chat:visible .identity')).toContainText('Автор')
      const editor = p.locator('.chat:visible textarea:not([inert])').first()
      const commands = p.locator('.command-menu:visible [role=option]')
      const card = p.locator('.chat:visible').first()
      await expect(
        card.locator('.bubble').filter({ hasText: 'От агента' }),
      ).toHaveCount(1)
      await expect(
        card.locator('.bubble').filter({ hasText: 'От агента' }),
      ).not.toContainText(agent)
      await expect(
        card.locator('.bubble').filter({ hasText: 'Другой автор' }),
      ).toContainText('@agent:elsewhere.invalid')
      await card.locator('.identity').click()
      await expect(p.getByRole('dialog')).toContainText(agent)
      await p.keyboard.press('Escape')
      await expect(p.getByRole('dialog')).toHaveCount(0)
      await expect(card.locator('.model-tag')).toContainText('Model-1')
      await expect(card.locator('.effort')).toContainText('high')
      await expect(card.locator('.status-drum')).toContainText('Пишет ответ…')
      await expect(card.locator('.quota-block')).toContainText('32%')
      await expect(p.locator('.model-tag')).toHaveCount(1)
      await editor.fill('черновик')
      rejectStatus = true
      await p.evaluate(() =>
        document.dispatchEvent(new Event('visibilitychange')),
      )
      await expect(p.locator('.model-tag')).toHaveCount(0)
      await expect(card.locator('.quota-block')).toHaveCount(0)
      await expect(editor).toHaveValue('черновик')
      assert.equal(issued, 1)
      await editor.fill('/')
      await expect(commands).toHaveCount(9)
      await editor.fill('/mo')
      await expect(commands).toHaveCount(1)
      await editor.press('Enter')
      await expect(editor).toHaveValue('/model ')
      await editor.fill('/stop')
      await editor.press('Enter')
      await expect(p.getByRole('dialog')).toContainText('прервать работу')
      await p.getByRole('button', { name: 'Отмена', exact: true }).click()
      await expect(p.getByRole('dialog')).toHaveCount(0)
      await expect(editor).toHaveValue('/stop')
      await editor.fill('')
      await p.locator('.panel-link').click()
      await expect(p.locator('.chat:visible')).toHaveCount(2)
      const regular = p.locator('.chat:visible[data-pane="!other"] textarea:not([inert])')
      await regular.fill('/')
      await expect(commands).toHaveCount(0)
      await regular.fill('')
      assert.deepEqual(writes, [])
      await rows.first().click()
      await expect(p.locator('.chat:visible .origin')).toContainText('Автор')
      await p.locator('.chat:visible .origin').click()
      await expect(p.locator('.chat:visible .identity')).toContainText('Автор')
      await p.locator('.panel-link').click()
      const bar = p.locator('.fleet-bar')
      await expect(bar.locator('h2')).toHaveText('Панель')
      await expect(bar).not.toContainText('Matrix')
      await expect(
        bar.locator(
          '.lucide-maximize-2,.lucide-minimize-2,[title="Чаты на весь экран"]',
        ),
      ).toHaveCount(0)
      await expect(
        bar.getByRole('button', { name: 'Добавить чат' }),
      ).toBeVisible()
      await expect(p.locator('.contacts')).toHaveCSS('border-radius', '24px')
      await expect(p.locator('.chat:visible').first()).toHaveCSS(
        'border-radius',
        '24px',
      )
      await p.locator('.chat:visible [title="Увеличить чат"]').first().click()
      await p
        .locator('.chat:visible [title="Вернуть обычный размер"]')
        .first()
        .click()
      await p.locator('aside [title="Скрыть список чатов"]').click()
      await bar.locator('[title="Показать список чатов"]').click()
      await p.locator('aside [title="Настройки"]').click()
      const opts = p.getByRole('switch', { name: /Показывать/ })
      await expect(opts).toHaveCount(3)
      for (const item of await opts.all()) await item.click()
      await p.getByText('Подключение', { exact: true }).first().click()
      const probe = p.getByText('Проверить связь', { exact: true })
      const dialog = p.getByRole('dialog')
      failMatrix = true
      await probe.click()
      await expect(dialog).toContainText(/Сайт · \d+ мс \/ Matrix · HTTP 503/)
      await expect(dialog).toContainText('Последние сбои за сеанс')
      await expect(dialog).not.toContainText('private-error-content')
      failSite = true
      failMatrix = false
      await probe.click()
      await expect(dialog).toContainText(/Сайт · HTTP 502 \/ Matrix · \d+ мс/)
      failSite = false
      await probe.click()
      await expect(dialog).toContainText(/Сайт · \d+ мс \/ Matrix · \d+ мс/)
      await p.keyboard.press('Escape')
      await p.reload()
      await expect(rows).toHaveText(['Избранное', 'Автор', 'Новости'])
      await expect(p.locator('.workspace.multi')).toHaveCount(1)
      await rows.last().click()
      await p.reload()
      await expect(p.locator('.chat:visible .identity')).toHaveText(/Новости/)
      await expect(p.locator('.workspace.multi')).toHaveCount(0)
      saved = ''
      await start()
      await expect(
        card.locator('.bubble').filter({ hasText: 'От агента' }),
      ).toContainText(agent)
      await expect(rows).toHaveText(names)
      await rows.first().click()
      await p.keyboard.press('Escape')
      await expect(p.getByRole('dialog')).toHaveCount(0)
      assert.deepEqual(writes, [])
      await rows.first().click()
      await p.getByRole('button', { name: 'Подтвердить', exact: true }).click()
      await expect(p.locator('.chat:visible .identity').first()).toContainText(
        'Избранное',
      )
      assert.equal(saved, '!created')
      assert.equal(writes.length, 2)
      saved = ''
      writes.length = 0
      await start()
      const saveMessage = async () => {
        await card.locator('.bubble').filter({ hasText: 'От агента' })
          .locator('.meta > button').click()
        await p.getByRole('menuitem', { name: 'В Избранное', exact: true }).click()
      }
      await saveMessage()
      await expect(p.getByRole('dialog')).toContainText('сохранить')
      await p.keyboard.press('Escape')
      await expect(p.getByRole('dialog')).toHaveCount(0)
      assert.deepEqual(writes, [])
      await saveMessage()
      await p.getByRole('button', { name: 'Подтвердить', exact: true }).click()
      await expect.poll(() => sends.length).toBe(1)
      assert.equal(sends[0].body, 'От агента')
      assert.equal(saved, '!created')
      extraMember = true
      const checked = p.waitForResponse(r => decodeURIComponent(r.url()).endsWith('/rooms/!created/state'))
      await saveMessage()
      await checked
      await p.waitForTimeout(200)
      assert.equal(sends.length, 1)
      assert.equal(writes.filter(w => w.endsWith('/createRoom')).length, 1)
      longHistory = true
      await start()
      await p.locator('.panel-link').click()
      const pane = p.locator('.chat:visible[data-pane="!primary"]')
      const feed = pane.locator('.feed')
      const rowsInChat = feed.locator('article[data-id]')
      await expect(rowsInChat).toHaveCount(12)
      await pane.locator('textarea:not([inert])').fill('Не потерять')
      await feed.evaluate(el => { el.scrollTop = Math.floor(el.scrollHeight * 0.4) })
      await expect(feed.locator('[data-placeholder]').first()).toBeAttached()
      const order = () => rowsInChat.evaluateAll(rows => rows.map(r => r.dataset.id))
      const before = await order()
      assert.equal(before.at(-1), '$event99')
      await expect(feed.locator('article[data-id="$event15"]')).toHaveAttribute('data-placeholder', '')
      await pane.locator('textarea:not([inert])').focus()
      await p.keyboard.press('Control+f')
      await pane.locator('input[type=search]').fill('Строка №105')
      await expect(feed.locator('article.hit .bubble')).toContainText('Строка №105')
      await expect(feed.locator('article.hit')).toBeInViewport()
      await p.keyboard.press('Escape')
      assert.deepEqual(await order(), before)
      await feed.evaluate(el => { el.scrollTop = 0 })
      await expect(feed.locator('.album')).toBeInViewport()
      await pane.locator('.jump-latest').click()
      await expect(rowsInChat.last()).toBeInViewport()
      await expect(pane.locator('textarea:not([inert])')).toHaveValue('Не потерять')
      longHistory = false
      const issuedBeforeSwitch = issued
      account = '@other:example.invalid'
      saved = ''
      await start()
      await expect(rows).toHaveText([
        'Панель',
        'Лента',
        'Лента',
        'Автор 💬',
        'Новости',
      ])
      assert.equal(issued, issuedBeforeSwitch)
      await expect(p.locator('.model-tag')).toHaveCount(0)
      assert.deepEqual(errors, [])
      console.log(
        'PASS',
        engine.name(),
        'primary chat, restored panel, connection, 24px, sidebar, direct and group sender labels, commands, legacy files, receipts, saved messages, account isolation',
      )
    } finally {
      await b.close()
    }
  }
} finally {
  await app.close()
}
