import { chromium, webkit } from 'playwright'
import { preview } from 'vite'
import assert from 'node:assert/strict'

const server = await preview({
  base: '/chat/',
  preview: { host: '127.0.0.1', port: 0 },
})
try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch()
    try {
      for (const mobile of [false, true]) {
        const page = await browser.newPage({
          locale: 'ru-RU',
          hasTouch: mobile,
          isMobile: mobile,
          viewport: { width: mobile ? 393 : 1200, height: 800 },
          serviceWorkers: 'block',
          colorScheme: 'light',
        })
        page.setDefaultTimeout(12000)
        const errors = []
        page.on('pageerror', (e) => errors.push(e.message))
        await page.goto('http://127.0.0.1:' + server.httpServer.address().port + '/chat/')
        await page.getByRole('button', { name: 'Открыть демо', exact: true }).click()
        await page.locator('.workspace').waitFor()
        if (mobile)
          await page
            .locator('.room:not(.panel-link)')
            .filter({ hasText: 'Редактор' })
            .first()
            .tap()
        const root = page.locator('.chat[data-pane=editor]')
        const editor = root.locator('textarea:not([inert])')
        await editor.waitFor()
        await page.waitForTimeout(450)
        const triggers = [root.locator('.chat-tools button:has(.lucide-ellipsis)')]
        if (!mobile) triggers.push(root.locator('.clip-island'))
        const glass = (el) => {
          const css = getComputedStyle(el)
          return [css.backgroundColor, css.backdropFilter || css.webkitBackdropFilter, css.boxShadow]
        }
        for (const trigger of triggers) {
          const menu = page.locator('.chat-popup')
          await trigger.click()
          await menu.waitFor()
          await menu.evaluate((el) =>
            Promise.all(el.getAnimations().map((a) => a.finished.catch(() => {}))),
          )
          assert.deepEqual(
            await menu.evaluate(glass),
            await root.locator('.chat-tools').evaluate(glass),
          )
          await page.keyboard.press('Escape')
          await menu.waitFor({ state: 'detached' })
        }
        const track = root.locator('.draft-track')
        await editor.fill('Дорога по берегу реки. '.repeat(190))
        await track.waitFor()
        await editor.evaluate((e) => {
          window.probes = 0
          const observer = new MutationObserver((list) => {
            for (const m of list)
              for (const node of m.addedNodes)
                if (node.tagName === 'TEXTAREA') window.probes++
          })
          observer.observe(e.parentElement, { childList: true })
        })
        for (const letter of 'проверка') await page.keyboard.insertText(letter)
        assert.equal(await page.evaluate(() => window.probes), 0)
        assert.equal(await editor.evaluate((e) => e.offsetHeight), 136)
        const thumb = await track.locator('div').boundingBox()
        const button = await root.locator('.primary').last().boundingBox()
        assert(thumb.x + thumb.width < button.x)
        if (mobile) {
          assert.equal(
            await track.evaluate((t) => getComputedStyle(t).pointerEvents),
            'none',
          )
          await page.waitForFunction(
            () =>
              getComputedStyle(
                document.querySelector('.chat[data-pane=editor] .draft-track'),
              ).opacity === '0',
          )
        } else {
          await page.mouse.move(
            thumb.x + thumb.width / 2,
            thumb.y + thumb.height / 2,
          )
          await page.mouse.down()
          await page.mouse.move(
            thumb.x + thumb.width / 2,
            (await track.boundingBox()).y,
            { steps: 6 },
          )
          await page.mouse.up()
          assert(
            await editor.evaluate(
              (e) => document.activeElement === e && !e.scrollTop,
            ),
          )
        }
        await editor.fill('Одна строка')
        await track.waitFor({ state: 'hidden' })
        await page.waitForFunction(
          () =>
            document.querySelector('.chat[data-pane=editor] textarea:not([inert])').offsetHeight === 48,
        )
        console.log(engine.name(), mobile, 'draft OK')
        if (!mobile) {
          await editor.fill(
            'Дорога уходит вверх, а к реке спускается старый каменный переулок. '
              .repeat(15)
              .slice(0, 665),
          )
          await editor.press('Enter')
          const toggle = root.locator('.fold-text').last()
          await toggle.waitFor()
          await page.waitForTimeout(650)
          for (const opening of [true, false]) {
            const gaps = await toggle.evaluate(async (el) => {
              const feed = el.closest('.feed')
              const gap = () =>
                feed.scrollHeight - feed.clientHeight - feed.scrollTop
              const values = [gap()]
              el.click()
              const begin = performance.now()
              do {
                await new Promise(requestAnimationFrame)
                values.push(gap())
              } while (performance.now() - begin < 420)
              return values
            })
            assert(
              gaps.every((g) => Math.abs(g) <= 2),
              JSON.stringify(gaps),
            )
            assert.equal(
              await toggle.getAttribute('aria-expanded'),
              String(opening),
            )
          }
        }
        const fade = await root.evaluate(async (chat) => {
          const feed = chat.querySelector('.feed')
          const stream = chat.querySelector('.stream')
          stream.style.minHeight = '3000px'
          const paint = () => new Promise(requestAnimationFrame)
          await paint()
          await paint()
          feed.scrollTop = feed.scrollHeight - feed.clientHeight - 300
          const start = performance.now()
          let arrow
          do {
            await paint()
            arrow = chat.querySelector('.jump-action')
          } while (!arrow && performance.now() - start < 2000)
          if (!arrow) return null
          const fading = () =>
            arrow
              .getAnimations()
              .some((a) => a.transitionProperty === 'opacity')
          const entering = fading()
          await Promise.all(
            arrow.getAnimations().map((a) => a.finished.catch(() => {})),
          )
          arrow.click()
          await paint()
          const leaving = fading()
          const inactive =
            arrow.inert && getComputedStyle(arrow).pointerEvents === 'none'
          return { entering, leaving, inactive }
        })
        assert.deepEqual(fade, {
          entering: true,
          leaving: true,
          inactive: true,
        })
        await page.waitForTimeout(450)
        const change = (value) =>
          page.evaluate((value) => {
            localStorage.setItem('tchk-demo.theme', value)
            dispatchEvent(new Event('tchk-demo-theme-change'))
          }, value)
        const isDark = (dark) =>
          page.waitForFunction(
            (expected) =>
              document.documentElement.classList.contains('dark') === expected,
            dark,
          )
        await change('dark')
        await isDark(true)
        await change('light')
        await isDark(false)
        await change('system')
        await page.emulateMedia({ colorScheme: 'dark' })
        await isDark(true)
        await page.emulateMedia({ reducedMotion: 'reduce' })
        await change('light')
        assert(
          await page.evaluate(
            () => !document.documentElement.classList.contains('dark'),
          ),
        )
        assert.deepEqual(errors, [])
        console.log('PASS', engine.name(), mobile)
        await page.close()
      }
    } finally {
      await browser.close()
    }
  }
} finally {
  await server.close()
}
