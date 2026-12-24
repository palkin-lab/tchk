import assert from 'node:assert/strict'
import { chromium, webkit } from 'playwright'
import { expect } from 'playwright/test'
import { preview } from 'vite'
import { watchSendIndicators } from './send-indicators.mjs'

const site = await preview({
  base: '/chat/',
  preview: { host: '127.0.0.1', port: 0 },
})
const origin = 'http://127.0.0.1:' + site.httpServer.address().port
const file = (name, size) => ({
  name,
  mimeType: 'application/octet-stream',
  buffer: Buffer.alloc(size, 3),
})
const room = '!fixture:example.invalid'
const user = '@reader:example.invalid'

async function run(browser, measured) {
  const p = await browser.newPage({
    locale: 'ru-RU',
    viewport: { width: 320, height: 710 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: 'block',
  })
  const indicators = await watchSendIndicators(p)
  const errors = [],
    requests = [],
    reports = []
  let gate = Promise.withResolvers(),
    received = 250,
    wrongSize = false,
    fail = false
  p.on('pageerror', (err) => errors.push(err.message))
  p.setDefaultTimeout(15000)
  await p.route('**/*', async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      path = url.pathname
    const reply = (json, status = 200) => route.fulfill({ json, status })
    if (url.origin !== origin) {
      errors.push('external request')
      return route.abort()
    }
    if (path === '/chat/servers.json')
      return reply({
        servers: [origin],
        workspaces: measured ? { [origin]: { uploadProgress: true } } : {},
      })
    if (path.startsWith('/chat/')) return route.continue()
    if (path.endsWith('/login'))
      return reply(
        req.method() === 'GET'
          ? { flows: [{ type: 'm.login.password' }] }
          : { access_token: crypto.randomUUID(), user_id: user },
      )
    if (path.endsWith('/account/whoami')) return reply({ user_id: user })
    if (path.endsWith('/sync')) {
      if (url.searchParams.has('since')) {
        await new Promise((r) => setTimeout(r, 500))
        if (p.isClosed()) return
        return reply({ rooms: {}, next_batch: 'next' })
      }
      return reply({
        rooms: {
          join: {
            [room]: {
              state: {
                events: [
                  { type: 'm.room.name', content: { name: 'Test room' } },
                ],
              },
              timeline: { events: [] },
            },
          },
        },
        next_batch: 'next',
      })
    }
    if (path.endsWith('/state')) return reply([])
    if (path.includes('/receipt/')) return reply({})
    const id = url.searchParams.get('X-Progress-ID')
    if (path.endsWith('/upload-progress')) {
      const h = await req.allHeaders()
      if (
        !measured ||
        h.authorization ||
        h.cookie ||
        h.referer ||
        req.method() !== 'GET'
      )
        errors.push('report request')
      reports.push(id)
      if (received === null) return reply({}, 503)
      return reply({
        state: 'uploading',
        size: wrongSize ? 999 : 1000,
        received,
      })
    }
    if (path.endsWith('/upload')) {
      const name = url.searchParams.get('filename')
      requests.push({ name, id })
      if (!measured && id !== null) errors.push('unexpected progress ID')
      if (measured && !/^[0-9a-f]{32}$/.test(id))
        errors.push('missing progress ID')
      if (name !== 'first.bin') await gate.promise
      if (p.isClosed()) return
      return reply(
        fail
          ? { content_uri: 'mxc://' }
          : { content_uri: 'mxc://example.invalid/f' + requests.length },
      )
    }
    errors.push(path)
    return route.abort()
  })
  try {
    await p.goto(origin + '/chat/')
    await p.locator('button[type=submit]').click()
    await p.locator('[name=user]').fill('reader')
    await p.locator('[name=password]').fill('example')
    await p.locator('button[type=submit]').click()
    await p
      .locator('aside .room')
      .filter({ hasText: 'Test room' })
      .first()
      .click()
    const chat = p.locator('.chat:visible'),
      picker = chat.locator('input[type=file]'),
      label = chat.locator('.draft-progress')
    const text = chat.locator('textarea:not([inert])')
    await text.fill('Keep draft')
    if (measured) {
      await picker.setInputFiles(file('cancel.bin', 1000))
      await expect(label).toHaveText('25%')
      const h = (await label.boundingBox()).height
      await expect(
        chat.locator('.upload-glyph [stroke-dashoffset]'),
      ).toHaveAttribute('stroke-dashoffset', '75')
      received = 100
      await p.waitForTimeout(450)
      await expect(label).toHaveText('25%')
      await chat.locator('[data-state=loading]').click()
      gate.resolve()
      await expect(label).toHaveCount(0)
      const count = reports.length
      await p.waitForTimeout(520)
      assert.equal(reports.length, count)
      gate = Promise.withResolvers()
      received = 760
      await picker.setInputFiles(file('check.bin', 1000))
      await expect(label).toHaveText('76%')
      received = 1000
      await expect(label).toHaveText('Ждём Matrix')
      assert.equal((await label.boundingBox()).height, h)
      await expect(chat.locator('[data-state=done]')).toHaveCount(0)
      gate.resolve()
      await expect(label).toHaveText('100%')
      assert.notEqual(requests[0].id, requests[1].id)
      assert(reports.every((id) => requests.some((r) => r.id === id)))
      for (const invalid of ['size', 'offline']) {
        await chat.locator('[data-state=done]').click()
        gate = Promise.withResolvers()
        wrongSize = invalid === 'size'
        received = wrongSize ? 800 : null
        const before = reports.length
        await picker.setInputFiles(file(invalid + '.bin', 1000))
        await expect.poll(() => reports.length).toBeGreaterThan(before)
        await expect(label).toHaveText('Загрузка')
        gate.resolve()
        await expect(label).toHaveText('100%')
      }
      assert.equal(requests.length, 4)
    } else {
      await picker.setInputFiles([
        file('first.bin', 250),
        file('retry.bin', 750),
      ])
      await expect(label).toHaveText('25%')
      fail = true
      gate.resolve()
      const retry = chat.getByRole('button', { name: 'Повторить', exact: true })
      await expect(retry).toBeVisible()
      await expect(chat.locator('[data-state=done]')).toHaveCount(1)
      await expect(label).toHaveCount(0)
      gate = Promise.withResolvers()
      fail = false
      await retry.click()
      await expect(label).toHaveText('25%')
      gate.resolve()
      await expect(label).toHaveText('100%')
      assert.deepEqual(
        requests.map((x) => x.name),
        ['first.bin', 'retry.bin', 'retry.bin'],
      )
      assert.equal(reports.length, 0)
    }
    await expect(text).toHaveValue('Keep draft')
    await indicators()
    assert.deepEqual(errors, [])
    console.log(
      'PASS',
      browser.browserType().name(),
      measured
        ? 'progress, cancel, confirmation, stale count, invalid and failed reports'
        : 'confirmed bytes, malformed response, manual retry only failed file',
    )
  } finally {
    gate.resolve()
    await p.close()
  }
}
try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch()
    try {
      for (const measured of [true, false]) await run(browser, measured)
    } finally {
      await browser.close()
    }
  }
} finally {
  await site.close()
}
