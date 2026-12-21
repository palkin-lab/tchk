import assert from 'node:assert/strict'
import { chromium, webkit } from 'playwright'
import { createServer } from 'vite'

// Six seconds of alternating loud and quiet tones, including a silent intro.
function fixture() {
  const n = 8000 * 6
  const b = Buffer.alloc(44 + n * 2)
  b.write('RIFF')
  b.writeUInt32LE(b.length - 8, 4)
  b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(1, 22)
  b.writeUInt32LE(8000, 24)
  b.writeUInt32LE(16000, 28)
  b.writeUInt16LE(2, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36)
  b.writeUInt32LE(n * 2, 40)
  for (let i = 8000; i < n; i++)
    b.writeInt16LE(Math.sin(i * .25) * (i % 16000 < 8000 ? 2000 : 9000), 44 + 2 * i)
  return b
}

const server = await createServer({
  base: '/chat/',
  server: { host: '127.0.0.1', port: 0 },
  plugins: [{
    name: 'voice-fixture',
    resolveId(id) { if (id === '/voice-test.jsx') return id },
    load(id) {
      if (id !== '/voice-test.jsx') return
      return `
        import React from 'react'
        import { createRoot } from 'react-dom/client'
        import { Media } from '/src/content.tsx'
        import '/src/index.css'
        const client = {
          uid: 'test', session: {device_id:'test'}, transport: {session:{server:'https://test.invalid'}},
          mediaBlob: url => fetch('/fixture/' + url).then(r => r.blob())
        }
        const marker = { 'org.matrix.msc3245.voice': {} }
        function msg(url, fields, duration = 6000) {
          return <div id={url}><Media c={client} content={{
            url, msgtype:'m.audio', body:'voice.ogg', info:{ duration }, ...fields
          }}/></div>
        }
        createRoot(document.getElementById('root')).render(<>
          {msg('incoming', {...marker, 'org.matrix.msc1767.audio':{duration:6000}})}
          {msg('sent', {...marker, 'org.matrix.msc1767.audio':{duration:6000,waveform:[0,420,840]}})}
          {msg('empty', {...marker, 'org.matrix.msc1767.audio':{waveform:[]}}, 0)}
          {msg('music', {})}
        </>)
      `
    },
  }],
})
await server.listen()
const url = 'http://127.0.0.1:' + server.httpServer.address().port + '/chat/'
const wav = fixture()
try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch()
    try {
      for (const mobile of [true, false]) {
        const p = await browser.newPage({
          locale: 'ru-RU', hasTouch: mobile, isMobile: mobile,
          viewport: { width: mobile ? 393 : 1200, height: 800 },
        })
        p.setDefaultTimeout(9500)
        p.on('pageerror', e => console.error(e))
        const calls = []
        await p.route('**/fixture/*', r => {
          calls.push(r.request().url().split('/').pop())
          return r.fulfill({ contentType: 'audio/wav', body: wav })
        })
        await p.route(url+'test.html', r => r.fulfill({
          contentType: 'text/html',
          body: '<meta name="viewport" content="width=device-width"><div id="root" class="workspace" style="display:block;container-type:inline-size"></div><script type="module" src="/chat/voice-test.jsx"></script>',
        }))
        await p.goto(url+'test.html')
        await p.waitForSelector('#sent .voice-message audio[src]', {state:'attached'})
        assert.equal(await p.locator('#incoming .voice-message').count(), 1, 'duration-only voice')
        for (const id of ['incoming', 'sent', 'empty']) {
          const player = p.locator('#'+id+' .voice-message')
          await player.getByText('0:06').waitFor()
          await p.waitForFunction(id => new Set(Array.from(
            document.querySelectorAll('#'+id+' .voice-bars i'), el => el.style.height,
          )).size >= 3, id)
          assert.equal(await player.locator('audio[controls]').count(), 0)
          const bars = player.locator('.voice-bars')
          const width = (await bars.boundingBox()).width
          assert.equal(await bars.locator('i:visible').count(), Math.floor((width + 2) / 5))
          const [a,b] = await bars.locator('i').evaluateAll(nodes =>
            nodes.slice(0,2).map(n => n.getBoundingClientRect().toJSON()))
          assert.equal(a.width, 3)
          assert.equal(b.x - a.x, 5)
          assert.equal(await bars.locator('i').first().evaluate(el=>getComputedStyle(el).opacity),'0.46')
        }
        assert.equal(await p.locator('#sent i').first().evaluate(el=>el.style.height), '3px')
        assert.equal(await p.locator('#sent i').last().evaluate(el=>el.style.height), '28.6px')
        await p.evaluate(() => document.documentElement.classList.add('dark'))
        assert.equal(await p.locator('#sent i').first().evaluate(el=>getComputedStyle(el).opacity),'0.54')
        assert.equal(await p.locator('#music audio[controls]').count(), 1)
        const voice = p.locator('#incoming .voice-message')
        const area = voice.locator('.voice-seek-area')
        const audio = voice.locator('audio')
        await p.waitForFunction(() => document.querySelector('#incoming audio').duration > 0)
        // Simulate the iOS gap between drawing the waveform and metadata.
        if (mobile) await audio.evaluate(a => {
          Object.defineProperty(a, 'duration', { configurable: true, value: 0 })
        })
        if (mobile) await area.tap()
        else await area.click()
        if (mobile) await audio.evaluate(a => {
          delete a.duration
          a.dispatchEvent(new Event('durationchange'))
        })
        assert(Math.abs(await voice.locator('audio').evaluate(a=>a.currentTime)-3)<.2)
        await voice.locator('button:not(.voice-duration)').click()
        await p.waitForFunction(()=>document.querySelector('#incoming audio').currentTime>3.1)
        await voice.locator('button:not(.voice-duration)').click()
        assert(await voice.locator('audio').evaluate(a=>a.paused))
        await voice.evaluate(el=>{el.style.width='225px'})
        await p.waitForFunction(()=>{
          const track = document.querySelector('#incoming .voice-bars')
          return track.querySelectorAll('i').length === Math.floor((track.getBoundingClientRect().width+2)/5)
        })
        const opacity = await voice.locator('i').evaluateAll(nodes => nodes.map(n=>getComputedStyle(n).opacity))
        assert.equal(opacity[0], '1')
        assert.equal(opacity.at(-1), '0.54')
        assert(await audio.evaluate(el=>el.currentTime > 3))
        await voice.locator('button:not(.voice-duration)').click()
        await p.locator('#sent .voice-message button:not(.voice-duration)').click()
        await p.waitForFunction(()=>document.querySelector('#incoming audio').paused && !document.querySelector('#sent audio').paused)
        const stop = p.locator('#sent .voice-duration')
        if (mobile) await stop.tap()
        else await stop.click()
        await p.waitForFunction(()=>document.querySelector('#sent audio').paused &&
          document.querySelector('#sent audio').currentTime === 0 &&
          document.querySelector('#sent .voice-duration').textContent === '0:06')
        await voice.locator('.voice-duration').click()
        assert.equal(await audio.evaluate(a=>a.currentTime),0)
        assert.deepEqual(calls.sort(), ['empty','incoming','music','sent'])
        console.log('PASS', engine.name(), mobile ? 'mobile' : 'desktop')
        await p.close()
      }
    } finally { await browser.close() }
  }
} finally { await server.close() }
