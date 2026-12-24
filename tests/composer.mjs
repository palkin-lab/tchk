import walk from './paths.cjs'
import { webkit, chromium } from 'playwright'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
const dir = path.resolve('dist')
const site = 'https://client.example.invalid'
const server = 'https://matrix.example.invalid'
const base = { servers: [server], matrixProxy: { site, server } }
const user = '@alice:example.invalid'
for (const engine of [chromium, webkit]) {
  const panel = process.argv[2] === 'panel'
  const mobile = !panel && engine === webkit
  const b = await engine.launch()
  const c = await b.newContext({
    locale: 'ru-RU',
    viewport: panel
      ? { width: 1920, height: 990 }
      : { width: mobile ? 390 : 968, height: 900 },
    isMobile: mobile,
    hasTouch: mobile,
    serviceWorkers: 'block',
  })
  const join = Object.fromEntries(
    Array.from({ length: 6 }, (_, i) => [
      '!e' + i + ':example.invalid',
      {
        state: {
          events: [
            { type: 'm.room.name', content: { name: 'Стенд ' + (i + 1) } },
          ],
        },
        timeline: {
          events: Array.from({ length: 50 }, (_, n) => ({
            type: 'm.room.message',
            sender: n % 3 ? '@bob:example.invalid' : user,
            event_id: '$e' + i + 'm' + n,
            origin_server_ts: Date.now() - 60000 + n * 1000,
            content: {
              msgtype: 'm.text',
              body:
                'Проверка ' +
                i +
                ' ' +
                n +
                ' ' +
                'Новости в чате и **жирный текст**. Метрики таймингов. '.repeat(
                  1 + (n % 7),
                ),
            },
          })),
        },
      },
    ]),
  )
  let sent,
    downloads = 0,
    uploads = 0
  const sizes = [3, 8, 14, 23, 37, 50]
  for (const [i, room] of Object.values(join).entries()) {
    const events = (room.timeline.events = room.timeline.events.slice(
      -sizes[i],
    ))
    events.at(-2).content = {
      msgtype: 'm.image',
      body: 'изображение ' + i,
      url: 'mxc://example.invalid/tile' + i,
      info: { mimetype: 'image/png', w: 512, h: 512 },
    }
    events.at(-1).content.body =
      'История ' + (i + 1) + ' ' + 'Текст '.repeat(5 + i * 2)
    for (let j = 0; j < events.length - 2; j++)
      events[j].origin_server_ts -=
        86400000 * Math.floor((events.length - j) / 8)
  }
  // Exercise the controls and state machine without microphone access or audio capture.
  await c.addInitScript(() => {
    const animate = Element.prototype.animate
    window.starts = []
    Element.prototype.animate = function (keyframes, options) {
      if (options?.id) window.starts.push(options.id)
      return animate.call(this, keyframes, options)
    }
    const track = { stop() {} }
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: async () => ({
          getTracks: () => [track],
          getAudioTracks: () => [track],
        }),
      },
    })
    window.AudioContext = class {
      async resume() {}
      async close() {}
      createAnalyser() {
        return {
          getByteTimeDomainData(data) {
            data.fill(128)
          },
        }
      }
      createMediaStreamSource() {
        return { connect() {} }
      }
    }
    window.MediaRecorder = class {
      state = 'inactive'
      mimeType = 'audio/webm'
      start() {
        this.state = 'recording'
        setTimeout(() => this.onstart?.(), 10)
      }
      stop() {
        this.state = 'inactive'
        queueMicrotask(() => {
          this.ondataavailable?.({
            data: new Blob(['test-only'], { type: this.mimeType }),
          })
          this.onstop?.()
        })
      }
    }
  })
  const external = [],
    errors = []
  await c.route('**/*', async (r) => {
    const q = r.request(),
      u = new URL(q.url()),
      k = u.pathname
    if (u.protocol === 'blob:') return r.continue()
    if (u.origin !== site || !k.startsWith('/chat/')) {
      external.push(u.origin)
      return r.abort()
    }

    if (k === '/chat/servers.json') return r.fulfill({ json: base })
    if (k.startsWith('/chat/_matrix/')) {
      if (k.endsWith('/login'))
        return r.fulfill({
          json:
            q.method() === 'POST'
              ? {
                  user_id: user,
                  access_token: 'only-a-fixture',
                  device_id: 'fixture',
                }
              : { flows: [{ type: 'm.login.password' }] },
        })
      if (k.endsWith('/upload'))
        return r.fulfill({
          json: { content_uri: 'mxc://example.invalid/temp' + ++uploads },
        })
      if (k.includes('/media/download/')) {
        downloads++
        return r.fulfill({ path: dir + '/icon-512.png' })
      }

      if (k.endsWith('/whoami')) return r.fulfill({ json: { user_id: user } })
      if (k.endsWith('/sync')) {
        if (u.searchParams.has('since')) return
        return r.fulfill({ json: { next_batch: 'next', rooms: { join } } })
      }
      if (k.endsWith('/state')) return r.fulfill({ json: [] })
      if (k.includes('/send/m.room.message/')) {
        sent = q.postDataJSON()
        return r.fulfill({ json: { event_id: '$out' } })
      }
      if (k.endsWith('/messages')) {
        return r.fulfill({ json: { chunk: [] } })
      }
      return r.fulfill({ json: {} })
    }
    if (k.startsWith('/chat/ext/')) return r.fulfill({ json: {} })
    const f = path.resolve(dir, k.slice(6) || 'index.html')
    if (!f.startsWith(dir + path.sep) || !fs.existsSync(f))
      return r.fulfill({ status: 404, body: '' })
    return r.fulfill({ path: f })
  })

  try {
    const p = await c.newPage()
    p.setDefaultTimeout(12000)
    p.on('pageerror', (e) => errors.push(e.message))
    await p.goto(site + '/chat/')
    const ready = () =>
      p
        .locator('aside .room:visible,.chat:visible textarea:visible')
        .first()
        .waitFor()
    await p.getByRole('button', { name: 'Продолжить' }).click()
    await p.locator('[name=user]').fill(user)
    await p.locator('[name=password]').fill('fixture-only')
    await p.getByRole('button', { name: 'Войти', exact: true }).click()
    await ready()
    if (
      !(await p.locator('.chat:visible textarea:visible').first().isVisible())
    )
      await p.locator('aside .room:visible').first().click()
    const sleep = (ms) => p.waitForTimeout(ms)
    await sleep(600)
    const chats = p.locator('.chat:visible')
    const press = (btn) => btn.evaluate((el) => el.click())

    if (panel) {
      for (let i = 3; i <= 6; i++) {
        await p.locator('.fleet-add').click()
        await p.getByRole('menuitem', { name: 'Стенд ' + i }).click()
        await sleep(engine === webkit ? 1550 : 700)
      }
      const panes = p.locator('.chat:visible')
      assert.equal(await panes.count(), 6)
      const loaded = () =>
        p.waitForFunction(() => {
          const imgs = [
            ...document.querySelectorAll(
              '.chat:not([hidden]) article .picture img',
            ),
          ]
          return imgs.length === 6 && imgs.every((i) => i.naturalWidth === 512)
        })
      await loaded()
      await sleep(engine === webkit ? 1550 : 700)
      const cold = downloads
      assert.ok(cold >= 6)
      await p.reload()
      await loaded()
      await sleep(engine === webkit ? 1550 : 700)
      console.log('cache', cold, downloads - cold)
      assert.equal(downloads, cold)
      const session = engine === chromium ? await c.newCDPSession(p) : null
      if (session) await session.send('Performance.enable')
      const sample = async () =>
        session
          ? Object.fromEntries(
              (await session.send('Performance.getMetrics')).metrics.map(
                (m) => [m.name, m.value],
              ),
            )
          : {}
      const pane = (i) => panes.nth(i)
      const input = (i) => pane(i).locator('textarea:visible').first()
      const quote = (i) => pane(i).locator('article .hover button').last()
      const close = (i) => pane(i).locator('.quote-dismiss')
      for (let i = 0; i < 6; i++) {
        await input(i).fill('Черновик ' + i)
        const before = await sample()
        await press(quote(i))
        await sleep(engine === webkit ? 1100 : 390)
        const after = await sample()
        if (session)
          console.log(
            'reply',
            i,
            after.LayoutCount - before.LayoutCount,
            Math.round(1000 * (after.TaskDuration - before.TaskDuration)),
          )
        assert.match(
          await pane(i).locator('.quote-link').innerText(),
          new RegExp('История ' + (i + 1)),
        )
        await pane(i)
          .locator('input[type=file]')
          .setInputFiles({
            name: 'photo-' + i + '.png',
            mimeType: 'image/png',
            buffer: fs.readFileSync(dir + '/icon-512.png'),
          })
        await pane(i)
          .locator('.file-tray .attachment[data-type="m.image"] img')
          .waitFor({ state: 'attached' })
        assert.equal(await input(i).inputValue(), 'Черновик ' + i)
      }
      assert.equal(await panes.locator('.quote-link').count(), 6)
      assert.equal(await panes.locator('.file-tray .attachment').count(), 6)
      console.log('photos', uploads)
      // Exercise real input events after reloading the cached histories. Keep
      // all six quotes and photos mounted while editing independent drafts.
      await sleep(engine === webkit ? 900 : 400)
      const drafts = Array.from({ length: 6 }, (_, i) => 'Черновик ' + i)
      const checkDrafts = async () => {
        const values = await panes.evaluateAll((chats) =>
          chats.map(
            (chat) => chat.querySelector('textarea:not([inert])').value,
          ),
        )
        assert.deepEqual(values, drafts)
        assert.equal(await panes.locator('.quote-link').count(), 6)
        assert.equal(await panes.locator('.file-tray .attachment').count(), 6)
      }
      await checkDrafts()
      await p.evaluate(() => {
        const times = new WeakMap()
        window.addEventListener(
          'input',
          (e) => {
            if (!window.typingRun || !(e.target instanceof HTMLTextAreaElement))
              return
            times.set(e, performance.now())
          },
          true,
        )
        window.addEventListener('input', (e) => {
          if (times.has(e))
            window.typingRun.push(performance.now() - times.get(e))
        })
      })
      const edit = async (name, i, events, action) => {
        const el = input(i)
        await el.focus()
        await el.evaluate((t) =>
          t.setSelectionRange(t.value.length, t.value.length),
        )
        await p.evaluate(() => {
          window.typingRun = []
        })
        const before = await sample()
        await action()
        // Include height and scroll work scheduled for the next paint.
        await p.evaluate(
          () =>
            new Promise((done) =>
              requestAnimationFrame(() => requestAnimationFrame(() => done())),
            ),
        )
        const after = await sample()
        const times = await el.evaluate((t) => {
          const input = window.typingRun
          window.typingRun = null
          return [
            input.length,
            Math.round(input.reduce((a, b) => a + b, 0)),
            t === document.activeElement,
            t.selectionStart,
            t.selectionEnd,
          ]
        })
        assert.deepEqual(
          [times[0], ...times.slice(2)],
          [events, true, drafts[i].length, drafts[i].length],
        )
        if (session)
          console.log(
            name,
            i,
            events,
            times[1],
            Math.round(1000 * (after.TaskDuration - before.TaskDuration)),
            after.LayoutCount - before.LayoutCount,
          )
        await checkDrafts()
      }
      for (let i = 0; i < 6; i++) {
        drafts[i] +=
          '\n' + ('Строка ' + i + ' с длинным текстом. ').repeat(90 + i)
        await input(i).fill(drafts[i])
      }
      await sleep(engine === webkit ? 900 : 400)
      for (let i = 0; i < 6; i++) {
        const suffix = 'набор ' + (i + 1) + ' текст'
        drafts[i] += suffix
        await edit('sixType', i, suffix.length, async () => {
          for (const ch of suffix) {
            await p.keyboard.insertText(ch)
            await sleep(12)
          }
        })
      }
      for (let i = 5; i >= 0; i--) {
        const count = 22
        drafts[i] = drafts[i].slice(0, -count)
        await edit('sixDelete', i, count, async () => {
          for (let k = 0; k < count; k++) {
            await p.keyboard.press('Backspace')
            await sleep(14)
          }
        })
      }
      assert.equal(downloads, cold)
      for (let i = 0; i < 6; i++) {
        drafts[i] = 'Черновик ' + i
        await input(i).fill(drafts[i])
      }
      await sleep(engine === webkit ? 900 : 400)
      await checkDrafts()
      console.log('six inputs and cache OK')
      for (let i = 0; i < 6; i++) {
        const chat = pane(i)
        assert.equal(await input(i).inputValue(), 'Черновик ' + i)
        await input(i).fill('')
        await press(chat.locator('button.voice-option'))
        await chat.locator('.voice-time').first().waitFor()
        await sleep(170)
        await press(
          chat.locator('.live-controls button:not(.voice-send)').first(),
        )
        await chat.locator('.voice-preview').first().waitFor()
        await sleep(350)
        assert.equal(await chat.locator('.quote-link').count(), 1)
        assert.equal(await chat.locator('.file-tray .attachment').count(), 1)
        assert.equal(
          await chat.locator('.file-tray .attachment').getAttribute('title'),
          'photo-' + i + '.png',
        )
        assert.match(
          await chat.locator('.quote-link').innerText(),
          new RegExp('История ' + (i + 1)),
        )
        console.log('voice', i)
      }
      assert.equal(await panes.locator('.voice-preview').count(), 6)
      for (let i = 0; i < 6; i++) {
        await press(pane(i).getByTitle('Убрать голосовое'))
        await input(i).waitFor()
        await sleep(350)
        await press(close(i))
        await pane(i).locator('.quote-link').waitFor({ state: 'detached' })
      }
      const t = Date.now()
      // Closing rows are inert already. Wait for the final rendered frame
      // instead of assuming WebKit has painted by a particular timer tick.
      await panes
        .locator('.quote,.voice-preview')
        .first()
        .waitFor({ state: 'detached', timeout: 3500 })
      console.log('cleanup ms', Date.now() - t)
      assert.equal(await panes.locator('.quote').count(), 0)
      assert.equal(await panes.locator('.voice-preview').count(), 0)
      assert.equal(await panes.locator('.file-tray .attachment').count(), 6)
    } else {
      const pane = chats.first(),
        probe = pane.locator('footer')
      const paths = walk()
      const get = async () =>
        pane.evaluate((el) => {
          const c = (s) => +!!el.querySelector(s)
          return (
            c('.file-tray .attachment[data-type="m.image"]') +
            2 * c('.file-tray .attachment[data-type="m.file"]') +
            4 * c('.quote-link') +
            8 * c('.voice-preview:not([inert])')
          )
        })
      assert.equal(
        new Set(paths.slice(1).map((to, i) => paths[i] + '-' + to)).size,
        64,
      )
      const reply = pane.locator('article .hover button').last()
      const close = pane.locator('.quote-dismiss')
      const settled = async () => {
        await pane.evaluate(async (el) => {
          // Allow React and WebKit to paint, then wait for the entire current transition.
          const frame = () =>
            new Promise((resolve) => requestAnimationFrame(resolve))
          await frame()
          const active =
            el.querySelector('footer')?.getAnimations({ subtree: true }) || []
          await Promise.allSettled(
            active
              .filter(
                (a) =>
                  a.id?.startsWith('tray-') ||
                  a.id?.startsWith('reply-') ||
                  a.id?.startsWith('voice-'),
              )
              .map((a) => a.finished),
          )
          await frame()
        })
      }
      const transient = pane.locator(
        '.tray-plate,.tray-out,.quote[inert],.voice-preview[inert]',
      )
      let n = 0
      for (const next of paths.slice(1)) {
        const diff = next ^ n
        await probe.evaluate((el) => {
          window.starts = []
          const data = (window.samples = [])
          const loop = () => {
            if (data !== window.samples) return
            const r = el.getBoundingClientRect()
            data.push([
              Math.round(performance.now()),
              r.height,
              el
                .getAnimations({ subtree: true })
                .map((a) => a.id || a.animationName || a.transitionProperty)
                .filter(Boolean),
            ])
            requestAnimationFrame(loop)
          }
          loop()
        })
        if (diff <= 2) {
          const photo = diff === 1
          if (next & diff) {
            await pane.locator('input[type=file]').setInputFiles(
              photo
                ? {
                    name: 'test.png',
                    mimeType: 'image/png',
                    buffer: fs.readFileSync(dir + '/icon-512.png'),
                  }
                : {
                    name: 'test.pdf',
                    mimeType: 'application/pdf',
                    buffer: Buffer.from('fixture'),
                  },
            )
          } else
            await press(
              pane.locator(
                '.file-tray .attachment[data-type="' +
                  (photo ? 'm.image' : 'm.file') +
                  '"] button.draft-remove',
              ),
            )
        } else if (diff === 4) {
          if (next & diff)
            await press(pane.locator('article .hover button').last())
          else await press(pane.locator('.quote-dismiss'))
        } else if (next & diff) {
          await press(pane.locator('button.primary[data-ready="false"]').last())
          await pane.locator('.live-controls .voice-time').first().waitFor()
          await sleep(155)
          await press(
            pane.locator('.live-controls button:not(.voice-send)').first(),
          )
          await pane.locator('.voice-preview').first().waitFor()
        } else await press(pane.getByTitle('Убрать голосовое'))
        await settled()
        // WebKit can dispatch the finish event one frame after the promise.
        await transient.first().waitFor({ state: 'detached', timeout: 1200 })
        const data = await probe.evaluate(() => {
          let data = window.samples
          window.samples = null
          return data
        })
        const starts = await pane.evaluate(() => window.starts)
        const actual = await get()
        console.log(
          JSON.stringify({
            n,
            next,
            actual,
            diff,
            starts,
            h: [...new Set(data.map((x) => Math.round(x[1])))],
            a: [...new Set(data.flatMap((x) => x[2]))],
          }),
        )
        assert.equal(actual, next)
        if (diff === 4)
          assert(
            starts.includes('reply-height'),
            'No reply motion at ' + n + ' to ' + next,
          )
        if (diff <= 2)
          assert(
            starts.includes('tray-surface'),
            'No tray motion at ' + n + ' to ' + next,
          )
        if (diff === 8 && n & 8) assert(starts.includes('voice-remove-preview'))
        assert.equal(
          await pane
            .locator(
              '.tray-plate,.tray-out,.quote[inert],.voice-preview[inert]',
            )
            .count(),
          0,
        )
        n = next
      }
      // A live recording and the paused preview are distinct layouts.
      await press(pane.locator('button.primary[data-ready="false"]').last())
      await pane.locator('.live-controls .voice-time').first().waitFor()
      for (const button of [reply, close]) {
        await p.evaluate(() => (window.starts = []))
        await press(button)
        await settled()
        assert(await p.evaluate(() => window.starts.includes('reply-height')))
        assert.equal(
          await pane.locator('.live-controls .voice-time').count(),
          1,
        )
      }
      await press(
        pane.locator('.live-controls button:not(.voice-send)').first(),
      )
      await pane.locator('.voice-preview').first().waitFor()
      await press(pane.getByTitle('Убрать голосовое'))
      await settled()
      assert.equal(await get(), 0)
    }
    assert.equal(sent, undefined)
    assert.deepEqual(errors, [])
    assert.deepEqual(external, [])
    console.log('PASS', engine.name(), panel ? 'six chats' : '64 transitions')
  } finally {
    await b.close()
  }
}
