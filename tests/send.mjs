import { watchSendIndicators } from './send-indicators.mjs'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { chromium, webkit } from 'playwright'
import { expect } from 'playwright/test'
import { preview } from 'vite'

const photos = Array.from({ length: 10 }, (_, i) => ({
  name: 'photo-' + i + '.png',
  mimeType: 'image/png',
  buffer: readFileSync('public/icon-180.png'),
}))
const doc = (name) => ({
  name,
  mimeType: 'text/plain',
  buffer: Buffer.from(name),
})
const mixed = [
  photos[0],
  doc('notes.txt'),
  {
    name: 'movie.mov',
    mimeType: 'video/quicktime',
    buffer: Buffer.from('movie'),
  },
]
const room = '!drawings:example.invalid'
const user = '@reader:example.invalid'

async function fakeMic(p) {
  // Half a second of decodable mono PCM for each pause, even without a codec.
  const wav = Buffer.alloc(44 + 8000)
  wav.write('RIFF')
  wav.writeUInt32LE(wav.length - 8, 4)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(8000, 24)
  wav.writeUInt32LE(16000, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(wav.length - 44, 40)
  await p.addInitScript((sample) => {
    const data = Uint8Array.from(atob(sample), c => c.charCodeAt(0))
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: async () => {
          const ctx = new AudioContext()
          const stream = ctx.createMediaStreamDestination().stream
          window.closeTestAudio = () => ctx.close()
          return stream
        },
      },
    })
    window.MediaRecorder = class {
      state = 'inactive'
      mimeType = 'audio/wav'
      start() {
        this.state = 'recording'
        queueMicrotask(() => this.onstart?.())
      }
      stop() {
        this.state = 'inactive'
        queueMicrotask(() => {
          this.ondataavailable?.({
            data: new Blob([data], { type: this.mimeType }),
          })
          this.onstop?.()
        })
      }
    }
  }, wav.toString('base64'))
}

// Intercept Matrix on the local preview origin. Fail closed on other hosts.
async function matrix(p, origin, errors) {
  const state = { uploads: [], sent: [], attempts: [] }
  await p.route('**/*', async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      path = url.pathname
    const reply = (json, status = 200) => route.fulfill({ json, status })
    if (url.origin === origin) {
      if (url.protocol === 'blob:') return route.continue()
      if (path === '/chat/servers.json') return reply({ servers: [origin] })
      if (path.startsWith('/chat/') && req.method() === 'GET')
        return route.continue()
      if (path.endsWith('/login'))
        return reply(
          req.method() === 'GET'
            ? { flows: [{ type: 'm.login.password' }] }
            : { access_token: crypto.randomUUID(), user_id: user },
        )
      if (path.endsWith('/account/whoami')) return reply({ user_id: user })
      if (path.endsWith('/sync')) {
        if (url.searchParams.has('since')) {
          await new Promise((resolve) => setTimeout(resolve, 500))
          if (p.isClosed()) return
          return reply({ rooms: {}, next_batch: 's' })
        }
        return reply({
          next_batch: 's',
          rooms: {
            join: {
              [room]: {
                state: {
                  events: [
                    { type: 'm.room.name', content: { name: 'Эскизы' } },
                  ],
                },
                timeline: { events: [] },
              },
            },
          },
        })
      }
      if (path.endsWith('/state')) return reply([])
      if (path.includes('/receipt/')) return reply({})
      if (path.endsWith('/upload')) {
        const n = state.uploads.push(url.searchParams.get('filename'))
        await state.uploadGate?.promise
        if (!p.isClosed())
          return reply({ content_uri: 'mxc://example.invalid/file' + n })
        return
      }
      if (path.includes('/send/')) {
        const id = path.split('/').at(-1),
          body = req.postDataJSON()
        state.attempts.push({ id, body })
        await state.sendGate?.promise
        if (p.isClosed()) return
        if (body.filename === 'retry.txt' && !state.interrupted) {
          state.interrupted = true
          return route.abort()
        }
        if (body.filename === 'limit.txt' && !state.limited) {
          state.limited = true
          return reply(
            { errcode: 'M_LIMIT_EXCEEDED', retry_after_ms: 1000 },
            429,
          )
        }
        state.sent.push(body)
        return reply({ event_id: '$' + id })
      }
      if (path.includes('/download/'))
        return route.fulfill({
          path: 'public/icon-180.png',
          contentType: 'image/png',
        })
    }
    errors.push('Unexpected request ' + path)
    return route.abort()
  })
  return state
}

async function run(browser, width, origin) {
  const mobile = width < 500
  const p = await browser.newPage({
    locale: 'ru-RU',
    viewport: { width, height: 850 },
    hasTouch: mobile,
    isMobile: mobile,
    serviceWorkers: 'block',
  })
  p.setDefaultTimeout(12000)
  const press = (button) => (mobile ? button.tap() : button.click())
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  const checkIndicators = await watchSendIndicators(p)
  await fakeMic(p)
  const state = await matrix(p, origin, errors)
  const pass = async (name) => {
    await checkIndicators()
    assert.deepEqual(errors, [])
    console.log('PASS', browser.browserType().name(), width, name)
  }
  try {
    await p.goto(origin + '/chat/')
    await press(p.getByRole('button', { name: 'Продолжить', exact: true }))
    await p.locator('[name=user]').fill('reader')
    await p.locator('[type=password]').fill('fixture')
    await press(p.getByRole('button', { name: 'Войти', exact: true }))
    if (mobile)
      await press(
        p.locator('aside .room').filter({ hasText: 'Эскизы' }).first(),
      )
    const root = p.locator('.chat:visible')
    const box = root.locator('textarea:not([inert])')
    const send = root.locator('.compose-field > .primary[data-ready=true]')
    const picker = root.locator('input[type=file]')
    const tray = root.locator('.file-tray')
    const done = root.locator('.upload-badge[data-state=done]')
    const loading = root.locator('.upload-badge[data-state=loading]')
    async function recordVoice(resume = false) {
      const clip = root.locator('.clip-island')
      const before = await clip.boundingBox()
      const title = resume ? 'Продолжить запись' : 'Записать голосовое'
      await press(root.getByTitle(title, { exact: true }))
      const wave = root.locator('canvas.wave')
      await wave.waitFor()
      assert.ok(await clip.isDisabled())
      assert.ok(await clip.isVisible())
      assert.ok(Number(await clip.evaluate(e => getComputedStyle(e).opacity)) > 0)
      assert.ok(Math.abs((await clip.boundingBox()).x - before.x) < 1)
      await p.waitForTimeout(450)
      // Resizing after resume can replace the current animation at time zero.
      await expect.poll(() => wave.evaluate(el => {
        const animations = el.getAnimations()
        if (matchMedia('(prefers-reduced-motion: reduce)').matches)
          return animations.length === 0
        return animations.some(a => a.playState === 'running' && a.currentTime > 0)
      })).toBe(true)
      await press(root.getByTitle('Пауза', { exact: true }))
      const preview = root.locator('.voice-preview')
      await preview.waitFor()
      assert.ok(await clip.isEnabled())
      const actions = preview.locator('.row.attachment button')
      assert.deepEqual(await actions.evaluateAll(btns => btns.map(b => b.title)),
        ['Убрать голосовое', 'Прослушать', 'Продолжить запись', 'Отправить'])
      const colors = await preview.locator('.voice-bars i:visible').evaluateAll(
        bars => bars.map(bar => getComputedStyle(bar).backgroundColor),
      )
      assert.equal(new Set(colors).size, 1)
      await p.evaluate(() => window.closeTestAudio())
    }
    await box.waitFor()
    // Playwright WebKit on Windows may ship without Web Audio. Keep testing
    // attachments and the actual fallback there. Fail on other regressions.
    const withoutAudio = process.platform === 'win32' && browser.browserType() === webkit &&
      await p.evaluate(() => typeof AudioContext === 'undefined')
    if (withoutAudio) {
      await press(root.getByTitle('Записать голосовое', { exact: true }))
      await root.getByText(/Микрофон недоступен/).waitFor()
      assert.equal(await root.locator('canvas.wave').count(), 0)
      await pass('recording unavailable without Web Audio')
      console.warn('SKIP voice, voice+files and discard voice: Windows WebKit lacks AudioContext')
    }
    for (const kind of [
      'uploading',
      'ready',
      'caption',
      'voice',
      'voice+files',
    ]) {
      const voice = kind.startsWith('voice')
      if (voice && withoutAudio) continue
      const files =
        kind === 'voice'
          ? []
          : kind === 'uploading' || kind === 'ready'
            ? photos
            : mixed
      const start = state.sent.length
      const count = files.length + Number(voice)
      if (kind !== 'ready') state.uploadGate = Promise.withResolvers()
      state.sendGate = Promise.withResolvers()
      if (files.length) {
        await picker.setInputFiles(files)
        if (state.uploadGate)
          await loading
            .locator('.upload-glyph g circle[stroke-dashoffset]')
            .waitFor()
        else await done.nth(files.length - 1).waitFor()
      }
      if (voice) await recordVoice()
      if (kind === 'voice+files') await recordVoice(true)
      if (kind === 'caption') await box.fill('Эскизы для проверки')
      const button = voice ? root.locator('.voice-send') : send
      const arrow = button.locator('.send-plane')
      const first = p.waitForRequest(
        (r) => r.method() === 'PUT' && r.url().includes('/send/'),
      )
      await press(button)
      await root.locator('footer button[aria-busy=true]:disabled').waitFor()
      assert(await button.isDisabled())
      assert(await arrow.isVisible())
      const pending = root.locator('.pending-caption')
      const checkText = async () => {
        await expect(pending).toHaveText('Эскизы для проверки')
        await expect(pending).toHaveCSS('opacity', '1')
        await expect(pending).toBeInViewport()
      }
      if (kind === 'caption') {
        await p.waitForTimeout(320)
        await checkText()
      } else assert.equal(await pending.count(), 0)
      if (state.uploadGate) {
        assert.equal(state.attempts.length, start)
        if (files.length) assert(await loading.isEnabled())
        state.uploadGate.resolve()
        state.uploadGate = null
      }
      await first
      if (files.length) await done.nth(files.length - 1).waitFor()
      // Pointer transitions can be replaced while the send button is disabled.
      // Check the visible result without depending on a specific animation instance.
      await expect(button).toHaveCSS('opacity', '0.34')
      assert.equal(state.uploads.length, start + count)
      assert(await button.isDisabled())
      assert(await arrow.isVisible())
      const status = root.locator('footer [role=status].sr-only')
      assert(
        await status.evaluate(
          (el) => el.offsetWidth <= 1 && el.offsetHeight <= 1,
        ),
      )
      await button.evaluate((el) => el.click())
      if (!mobile && !voice) await box.press('Enter')
      if (kind === 'caption') {
        await checkText()
        await press(pending)
        await box.fill('Следующее сообщение')
        await checkText()
        assert((await pending.boundingBox()).y < (await box.boundingBox()).y)
      }
      state.sendGate.resolve()
      state.sendGate = null
      await root
        .locator('.voice-preview, .file-tray')
        .first()
        .waitFor({ state: 'detached' })
      await box.waitFor()
      assert.equal(state.attempts.length, start + count)
      const sent = state.sent.slice(start)
      assert.equal(sent.length, count)
      if (voice) assert(sent[0]['org.matrix.msc3245.voice'])
      if (kind === 'voice+files') {
        assert.equal(sent[0].info.mimetype, 'audio/wav')
        assert(Math.abs(sent[0].info.duration - 1000) < 2)
      }
      if (kind === 'caption') {
        assert.equal(sent[0].body, 'Эскизы для проверки')
        assert.equal(await pending.count(), 0)
        assert.equal(await box.inputValue(), 'Следующее сообщение')
        await box.fill('')
      }
      assert.deepEqual(
        sent.slice(Number(voice)).map((x) => x.filename),
        files.map((f) => f.name),
      )
      await pass(kind)
    }
    // Exercise a reply in the same way on touch and desktop.
    // Keep the same icon pair through a delayed Matrix acknowledgement.
    const icon = root.locator('.primary .compose-icon')
    const mic = icon.locator('.lucide-mic')
    const plane = icon.locator('.send-plane')
    await expect(mic).toHaveCSS('opacity', '1')
    await box.fill('А')
    await expect(plane).toHaveCSS('opacity', '1')
    await box.fill('')
    await expect(mic).toHaveCSS('opacity', '1')
    await box.fill('Черновик эскиза')
    await expect(plane).toHaveCSS('opacity', '1')
    await icon.evaluate((el) => {
      el.dataset.transitions = ''
      el.addEventListener('transitionend', (event) => {
        if (event.propertyName === 'opacity' && event.target.matches('.lucide-mic'))
          el.dataset.transitions += 'mic'
      })
    })
    state.sendGate = Promise.withResolvers()
    await press(send)
    await expect(send).toBeDisabled()
    await expect(icon).toHaveCSS('opacity', '0')
    assert.equal(await send.evaluate((el) => getComputedStyle(el, '::after').opacity), '1')
    state.sendGate.resolve()
    state.sendGate = null
    await expect(icon).toHaveCSS('opacity', '1')
    await expect(mic).toHaveCSS('opacity', '1')
    await expect(plane).toHaveCSS('opacity', '0')
    await expect(icon).toHaveAttribute('data-transitions', 'mic')
    await pass('microphone to plane and back after delete and delayed send')
    const bubble = root
      .locator('article.mine > .bubble')
      .filter({ hasText: 'Черновик эскиза' })
      .last()
    await press(bubble.locator('.meta > button'))
    await press(p.getByRole('menuitem', { name: 'Ответить', exact: true }))
    await root.locator('footer .quote').waitFor()
    const original = state.attempts.at(-1).id
    const batch = Array.from({ length: 23 }, (_, i) =>
      i < 10 ? photos[i] : doc('batch-' + i + '.txt'),
    )
    const before = state.sent.length
    await picker.setInputFiles(batch)
    await box.fill('К обсуждению')
    await press(send)
    await tray.waitFor({ state: 'detached', timeout: 30000 })
    const sent = state.sent.slice(before)
    assert.deepEqual(
      sent.map((o) => o.filename),
      batch.map((f) => f.name),
    )
    assert.equal(sent[0].body, 'К обсуждению')
    assert.equal(
      sent[0]['m.relates_to']['m.in_reply_to'].event_id,
      '$' + original,
    )
    const groups = sent.map((o) => o['app.tchk.batch'])
    assert.equal(new Set(groups.map((g) => g.id)).size, 3)
    groups.forEach((g, i) => {
      assert.equal(g.index, i % 10)
      assert.equal(g.id, groups[i - (i % 10)].id)
      assert.equal(g.size, i < 20 ? 10 : 3)
    })
    await pass('quoted album 10+10+3')

    const attempts = state.attempts.length
    const uploaded = state.uploads.length
    const names = ['first.txt', 'retry.txt', 'limit.txt']
    await picker.setInputFiles(names.map(doc))
    await box.fill('Только один раз')
    await press(send)
    await root.locator('footer .error').waitFor()
    assert.equal(await tray.locator('.attachment').count(), 2)
    assert.equal(await box.inputValue(), '')
    await press(send)
    await root
      .locator('.upload-notice')
      .filter({ hasText: 'Лимит Matrix' })
      .waitFor()
    assert(await send.isDisabled())
    await tray.waitFor({ state: 'detached' })
    const log = state.attempts.slice(attempts)
    assert.deepEqual(
      log.map((item) => item.body.filename),
      [names[0], names[1], names[1], names[2], names[2]],
    )
    assert.equal(log[1].id, log[2].id)
    assert.equal(log[3].id, log[4].id)
    assert.deepEqual(state.uploads.slice(uploaded), names)
    assert.deepEqual(
      state.sent.slice(-3).map((o) => o.body),
      ['Только один раз', ...names.slice(1)],
    )
    await pass('disconnect, retry, HTTP 429')

    if (withoutAudio) return
    // Discard only the recording. Do not drop the quoted message or image.
    const noSend = state.attempts.length
    await press(root.locator('article.mine .meta > button').last())
    await press(p.getByRole('menuitem', { name: 'Ответить', exact: true }))
    await picker.setInputFiles([photos[0]])
    await done.waitFor()
    await recordVoice()
    await recordVoice(true)
    await root.locator('.voice-preview .quote').waitFor()
    await press(root.getByTitle('Убрать голосовое', { exact: true }))
    assert.equal(await p.getByRole('dialog').count(), 0)
    await box.waitFor()
    await root.locator('.voice-preview').waitFor({ state: 'detached' })
    assert(await root.locator('footer .quote').isVisible())
    assert.equal(await done.count(), 1)
    assert(await send.isEnabled())
    assert.equal(state.attempts.length, noSend)
    await pass('discard voice, keep photo and reply')
  } finally {
    state.uploadGate?.resolve()
    state.sendGate?.resolve()
    await p.close()
  }
}
const server = await preview({
  base: '/chat/',
  preview: { host: '127.0.0.1', port: 0 },
})
try {
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch()
    try {
      for (const width of [393, 1280]) await run(browser, width, origin)
    } finally {
      await browser.close()
    }
  }
} finally {
  await server.close()
}
