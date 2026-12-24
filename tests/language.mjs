import { chromium, webkit } from 'playwright'
import { preview } from 'vite'
import assert from 'node:assert/strict'
const server = await preview({
  base: '/chat/',
  preview: { host: '127.0.0.1', port: 0 },
})
const url = 'http://127.0.0.1:' + server.httpServer.address().port + '/chat/'
const testWidths = process.env.QUICK ? [393, 1280] : [320, 393, 1280]
try {
  for (const engine of [chromium, webkit]) {
    const b = await engine.launch()
    try {
      for (const width of testWidths) {
        const small = width < 768
        const p = await b.newPage({
          locale: 'en-GB',
          viewport: { width, height: 800 },
          isMobile: small,
          hasTouch: small,
          colorScheme: engine === webkit ? 'dark' : 'light',
          serviceWorkers: 'block',
        })
        const checkInstallName = async (lang, name) => {
          assert.equal(await p.title(), name)
          for (const key of ['application-name', 'apple-mobile-web-app-title'])
            assert.equal(await p.locator('meta[name="' + key + '"]').getAttribute('content'), name)
          const manifest = await p.locator('link[rel="manifest"]').evaluate(async (link) =>
            (await fetch(link.href)).json(),
          )
          assert.equal(manifest.lang, lang)
          assert.equal(manifest.name, name)
          assert.equal(manifest.short_name, name)
          for (const key of ['id', 'scope', 'start_url']) assert.equal(manifest[key], '/chat/')
        }
        const errors = []
        p.on('pageerror', (e) => {
          console.log(e.message.slice(0, 130))
          errors.push(e.message)
        })
        p.setDefaultTimeout(5200)
        const click = async (el) => {
          await el.click()
          if (small) await p.waitForTimeout(370)
        }
        const button = (name) => p.getByRole('button', { name, exact: true })
        const pane = p
          .locator('.phone-settings:visible,[role="dialog"]:visible')
          .first()
        const pick = pane.locator('.language-picker[data-language]:visible').first()
        const selectLanguage = async (trigger, id) => {
          await click(trigger)
          const menu = p.locator('.language-options:visible')
          await menu.waitFor()
          assert.equal(await menu.locator('[aria-checked=true]').count(), 1)
          const rect = await menu.boundingBox()
          assert(rect.x >= 0 && rect.x + rect.width <= width + 1)
          if (process.env.SHOTS && id === 'en')
            await p.screenshot({path:process.env.SHOTS + '/' + engine.name()+width+'menu.png'})
          await click(menu.locator('[data-language=' + id + ']'))
          await menu.waitFor({state:'hidden'})
        }
        const tab = (label) =>
          p.locator('.tab-bar a:visible').filter({ hasText: label })
        const chat = 'editor'
        const row = p
          .locator('aside .room:not(.panel-link)')
          .filter({ hasText: 'Редактор' })
          .first()
        try {
          await p.goto(url)
          await p.getByRole('button', { name: 'Open demo', exact: true }).click()
          await p.locator('.workspace').waitFor()
          await checkInstallName('en', 'DOT')
          await click(row)
          const active = p.locator('[data-pane="' + chat + '"]')
          const input = active.locator('textarea:not([inert])')
          await input.fill('Draft · Черновик')
          const text = await active.locator('article .md').first().innerText()
          if (small) await click(button('All chats'))
          if (small) {
            await click(tab('Settings'))
            await click(button('Appearance'))
          } else await click(p.locator('aside [title=Settings]'))
          await pick.waitFor()
          if (process.env.SHOTS)
            await p.screenshot({
              path: process.env.SHOTS + '/' + engine.name() + width + 'en.png',
            })
          assert.equal(await pick.getAttribute('data-language'), 'system')
          const clock = pane.locator('.clock-picker:visible').first()
          assert.equal(await clock.getAttribute('data-clock'), 'h23')
          for (const option of ['system', 'h23', 'h12']) {
            await click(clock)
            const menu = p.locator('.clock-options:visible')
            await menu.waitFor()
            const rect = await menu.boundingBox()
            assert(rect.x >= 0 && rect.x + rect.width <= width + 1)
            await click(menu.locator('[data-clock=' + option + ']'))
            await menu.waitFor({state:'hidden'})
            assert.equal(await clock.getAttribute('data-clock'), option)
          }
          await selectLanguage(pick, 'es')
          await p.waitForFunction(() => document.documentElement.lang === 'es')
          await pane.getByText('Idioma', { exact: true }).first().waitFor()
          assert.equal(await pick.getAttribute('data-language'), 'es')
          assert.equal(await clock.innerText(), '12 horas')
          assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
          await checkInstallName('es', 'DOT')
          if (!small) {
            const list = p.locator('aside .room strong')
            for (const label of ['Mensajes guardados', 'Supervisión', 'Noticias'])
              assert((await list.allTextContents()).includes(label), label)
          }
          if (process.env.SHOTS)
            await p.screenshot({ path: process.env.SHOTS + '/' + engine.name() + width + 'es.png' })
          await selectLanguage(pick, 'ru')
          await p.waitForFunction(() => document.documentElement.lang === 'ru')
          await pane.getByText('Язык', { exact: true }).first().waitFor()
          assert.equal(await clock.innerText(), '12 часов')
          assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
          await checkInstallName('ru', 'ТЧК')
          if (process.env.SHOTS)
            await p.screenshot({
              path: process.env.SHOTS + '/' + engine.name() + width + 'ru.png',
            })
          await selectLanguage(pick, 'en')
          await checkInstallName('en', 'DOT')
          await pane.getByText('Language', { exact: true }).first().waitFor()
          assert.equal(
            await p.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
            true,
          )
          await selectLanguage(pick, 'ru')
          if (small) {
            await click(button('Назад в настройки'))
            await click(tab('Чаты'))
            await click(row)
          } else await p.keyboard.press('Escape')
          await input.waitFor()
          assert.equal(await input.inputValue(), 'Draft · Черновик')
          assert.equal(
            await active.locator('article .md').first().innerText(),
            text,
          )
          assert.equal(
            await active.locator('.date').last().textContent(),
            'Сегодня',
          )
          await p.reload()
          await p.getByRole('button', { name: 'Открыть демо', exact: true }).click()
          await input.waitFor()
          assert.equal(await input.inputValue(), 'Draft · Черновик')
          await checkInstallName('ru', 'ТЧК')
          assert.equal(await p.evaluate(() => localStorage.getItem('tchk.interface.timeFormat')), 'h12')
          const stamps = await active.locator('article .meta > button').allTextContents()
          assert(stamps.some(t => /[ap]\.?\s*m/i.test(t)), JSON.stringify(stamps))
          assert.deepEqual(errors, [])
          console.log('PASS language', engine.name(), width)
        } catch (e) {
          console.log(
            (await p.locator('body').innerText()).slice(0, 450),
            await p.title(),
          )
          throw e
        } finally {
          await p.close()
        }
      }
    } finally {
      await b.close()
    }
  }
} finally {
  server.httpServer.close()
}
