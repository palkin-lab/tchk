// npm run test:mov (requires ffmpeg with libx264/libx265 and ffprobe).
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, webkit } from 'playwright'
import { preview } from 'vite'

const tmp = mkdtempSync(join(tmpdir(), 'tchk-mov-'))
const site = await preview({
  base: '/chat/',
  preview: { host: '127.0.0.1', port: 0 },
})
const home = 'http://127.0.0.1:' + site.httpServer.address().port + '/chat/'
const server = new URL(home).origin
function ff(...args) {
  execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', ...args])
}
function sample(codec) {
  const raw = join(tmp, 'base.mov'),
    rotated = join(tmp, 'phone.mov')
  ff(
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=192x112:rate=24',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=660',
    '-t',
    '1',
    '-c:v',
    codec,
    '-threads',
    '1',
    '-preset',
    'ultrafast',
    ...(codec === 'libx265'
      ? ['-x265-params', 'pools=none:frame-threads=1:log-level=error']
      : []),
    '-c:a',
    'aac',
    raw,
  )
  ff('-display_rotation:v:0', '90', '-i', raw, '-c', 'copy', rotated)
  const bytes = readFileSync(rotated)
  verify(bytes, codec === 'libx264' ? 'h264' : 'hevc')
  return bytes
}
function verify(bytes, codec) {
  const file = join(tmp, 'play.mp4')
  writeFileSync(file, bytes)
  const { streams } = JSON.parse(
    execFileSync('ffprobe', [
      '-v',
      'error',
      '-show_streams',
      '-of',
      'json',
      file,
    ]),
  )
  const video = streams.find((t) => t.codec_type === 'video')
  assert.equal(video.codec_name, codec)
  assert.equal(streams.find((t) => t.codec_type === 'audio')?.codec_name, 'aac')
  assert.ok(video.duration > 0.9 && video.duration < 1.1)
  assert.ok(
    video.width < video.height ||
      video.side_data_list?.some((t) => Math.abs(t.rotation) === 90),
    'portrait',
  )
  ff('-xerror', '-threads', '1', '-i', file, '-f', 'null', '-')
}
async function check(browser, data, codec, mode) {
  const p = await browser.newPage({
    locale: 'ru-RU',
    serviceWorkers: 'block',
    viewport: { width: 393, height: 840 },
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1',
  })
  p.setDefaultTimeout(20000)
  let n = 0
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  try {
    await p.addInitScript((mode) => {
      window.shares = []
      navigator.canShare = () => true
      navigator.share = async ({ files: [file] }) => {
        const bytes = Array.from(new Uint8Array(await file.arrayBuffer()))
        window.shares.push({ name: file.name, type: file.type, bytes })
      }
      const RealWorker = window.Worker
      window.workers = 0
      window.terminated = 0
      window.Worker = class extends RealWorker {
        constructor(url, opts) {
          super(url, opts)
          window.workers++
          this.addEventListener('message', async (e) => {
            if (e.data instanceof Blob)
              window.generated = Array.from(
                new Uint8Array(await e.data.arrayBuffer()),
              )
          })
        }
        postMessage(...args) {
          if (mode === 'blocked') throw Error('blocked')
          if (mode !== 'cancel') super.postMessage(...args)
        }
        terminate() {
          window.terminated++
          super.terminate()
        }
      }
    }, mode)
    await p.route(/^https?:/, async (route) => {
      const req = route.request(),
        url = new URL(req.url()),
        path = url.pathname
      if (url.href === home + 'servers.json')
        return route.fulfill({ json: { servers: [server] } })
      if (url.href.startsWith(home)) return route.continue()
      const headers = {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'authorization,content-type',
        'Access-Control-Allow-Methods': 'GET,POST,PUT',
      }
      const reply = (json) => route.fulfill({ headers, json })
      if (url.origin !== server) {
        errors.push('unexpected ' + url.origin)
        return route.abort()
      }
      if (req.method() === 'OPTIONS') return reply({})
      if (path.endsWith('/login'))
        return reply(
          req.method() === 'GET'
            ? { flows: [{ type: 'm.login.password' }] }
            : { user_id: '@a:example.invalid', access_token: 'test' },
        )
      if (path.endsWith('/account/whoami'))
        return reply({ user_id: '@a:example.invalid' })
      if (path.endsWith('/sync')) {
        if (url.searchParams.has('since')) {
          await new Promise((r) => setTimeout(r, 600))
          if (p.isClosed()) return
          return reply({ next_batch: '1', rooms: {} })
        }
        return reply({
          next_batch: '1',
          rooms: {
            join: {
              '!a:example.invalid': {
                state: {
                  events: [{ type: 'm.room.name', content: { name: 'Phone' } }],
                },
                timeline: {
                  events: [
                    {
                      type: 'm.room.message',
                      event_id: '$mov',
                      sender: '@b:example.invalid',
                      origin_server_ts: 1000,
                      content: {
                        body: 'Phone.MOV',
                        msgtype: 'm.video',
                        url: 'mxc://example.invalid/file',
                        info: { mimetype: 'video/quicktime', w: 112, h: 192 },
                      },
                    },
                  ],
                },
              },
            },
          },
        })
      }
      if (path.endsWith('/download/example.invalid/file')) {
        n++
        return route.fulfill({
          headers,
          contentType: 'video/quicktime',
          body: data,
        })
      }
      if (path.includes('/receipt/') || path.endsWith('/state'))
        return reply({})
      errors.push(path)
      return route.abort()
    })
    await p.goto(home)
    await p.locator('button[type=submit]').click()
    await p.locator('[name=user]').fill('sample')
    await p.locator('[name=password]').fill('fixture')
    await p.locator('button[type=submit]').click()
    await p.locator('aside .room').filter({ hasText: 'Phone' }).first().click()
    const poster = p.locator('.video-poster')
    await poster.waitFor()
    assert.equal(n, 0)
    await poster.click()
    if (mode === 'cancel') {
      await p.waitForFunction(() => window.workers === 1)
      await poster.click()
      await p.waitForFunction(() => window.terminated === 1)
      await poster.locator('.video-ring').waitFor({ state: 'detached' })
    } else {
      if (mode === 'normal') {
        await p.waitForFunction(() => window.generated)
        const generated = await p.evaluate(() => window.generated)
        verify(Buffer.from(generated), codec)
        console.log(
          'PASS',
          browser.browserType().name(),
          codec,
          'MP4, portrait, audio, decoded',
        )
      }
      if (mode === 'normal') {
        await p.waitForFunction(
          () =>
            document.querySelector('video')?.videoWidth ||
            document.querySelector('.video-loading'),
        )
        if (codec === 'h264' || browser.browserType().name() === 'webkit')
          await p.waitForFunction(
            () => document.querySelector('video')?.videoWidth === 112,
          )
      }
      await p.locator('.video-download:enabled').waitFor()
      console.log(
        'player',
        mode,
        await p.evaluate(() => [
          document.querySelector('video')?.videoWidth,
          window.workers,
          document.querySelector('.video-loading')?.textContent,
        ]),
      )
      await p.locator('.video-download').click()
      const saveCopy = p.getByText('Сохранить MP4', { exact: true })
      if (mode === 'normal') {
        await saveCopy.click()
        await p.waitForFunction(() => window.shares.length === 1)
        const copy = await p.evaluate(() => window.shares[0])
        assert.equal(copy.name, 'Phone.mp4')
        assert.equal(copy.type, 'video/mp4')
        verify(Buffer.from(copy.bytes), codec)
        await p.locator('.video-download').click()
      } else assert.equal(await saveCopy.count(), 0)
      await p.getByText('Сохранить оригинал', { exact: true }).click()
      await p.waitForFunction(() => window.shares.at(-1)?.name === 'Phone.MOV')
      const orig = await p.evaluate(() => window.shares.at(-1))
      assert.equal(orig.type, 'video/quicktime')
      assert.ok(Buffer.from(orig.bytes).equals(data))
    }
    if (mode === 'normal' && codec === 'h264') {
      // Reopen the same account without requesting the clip or its cover again.
      await p.waitForFunction(
        () => document.querySelector('video')?.currentTime > 0,
      )
      await p.reload()
      const row = p.locator('aside .room').filter({ hasText: 'Phone' }).first()
      await row.or(poster).first().waitFor({ state: 'attached' })
      if (await row.isVisible()) await row.click()
      await p.waitForFunction(
        () => document.querySelector('.video-poster img')?.naturalWidth > 0,
      )
      await poster.click()
      await p.waitForFunction(
        () => document.querySelector('video')?.videoWidth === 112,
      )
      console.log(
        'PASS',
        browser.browserType().name(),
        'local cover and replay',
      )
    }
    assert.equal(n, 1)
    assert.deepEqual(errors, [])
    console.log('PASS', browser.browserType().name(), codec, mode)
  } finally {
    await p.close()
  }
}
try {
  const h = sample('libx264'),
    hevc = sample('libx265')
  for (const engine of [webkit, chromium]) {
    const browser = await engine.launch()
    try {
      await check(browser, h, 'h264', 'normal')
      await check(browser, h, 'h264', 'blocked')
      await check(browser, h, 'h264', 'cancel')
      await check(browser, hevc, 'hevc', 'normal')
    } finally {
      await browser.close()
    }
  }
} finally {
  await site.close()
  rmSync(tmp, { recursive: true, force: true })
}
