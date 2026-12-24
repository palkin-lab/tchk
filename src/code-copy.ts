import { tr } from './i18n.ts'
import { toast } from 'sonner'
import hl from 'highlight.js/lib/common'

// Add controls only to full messages, after Markdown sanitization and search.
export function prepareCodeBlocks(root: HTMLElement) {
  for (const code of root.querySelectorAll('pre > code')) {
    const bar = document.createElement('span')
    bar.className = 'code-bar'
    bar.innerHTML = `<span></span><output aria-live="polite"></output>
      <button type="button" class="code-copy">
        <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="8" y="8" width="13" height="13" rx="2.5"/><path d="M15.5 5V4.5A2.5 2.5 0 0 0 13 2H4.5A2.5 2.5 0 0 0 2 4.5V13A2.5 2.5 0 0 0 4.5 15.5H5"/></svg>
        <svg aria-hidden="true" viewBox="0 0 24 24" class="code-tick"><path d="m4 12 5 5L20 6"/></svg>
      </button>`
    bar.querySelector('button')!.setAttribute('aria-label', tr('copyCode'))
    const lang = code.className.match(/(?:^|\s)language-(\S+)/)?.[1]
    if (lang) {
      const label = /^(sh|shell)$/i.test(lang)
        ? 'Shell'
        : (hl.getLanguage(lang)?.name ?? lang)
      bar.firstElementChild!.textContent = label
      bar
        .querySelector('button')!
        .setAttribute('aria-label', tr('copyCodeLang') + label)
    }
    code.before(bar)
  }
}

async function writeCode(code: Element) {
  try {
    await navigator.clipboard.writeText(code.textContent ?? '')
    return true
  } catch {
    // Keep the code selected for manual copying if the browser blocks both APIs.
    const selection = window.getSelection()
    if (!selection || !code.isConnected) return false
    selection.selectAllChildren(code)
    try {
      if (document.execCommand('copy')) {
        selection.removeAllRanges()
        return true
      }
    } catch {}
    return false
  }
}

const attempts = new WeakMap<HTMLButtonElement, symbol>()
export async function copyCode(button: HTMLButtonElement) {
  const bar = button.parentElement!
  const code = bar.nextElementSibling
  if (!code?.matches('code')) return
  const attempt = Symbol()
  attempts.set(button, attempt)
  const copied = await writeCode(code)
  if (!button.isConnected || attempts.get(button) !== attempt) return
  const output = bar.querySelector('output')!
  output.textContent = copied ? tr('copied') : tr('copyManually')
  bar.dataset.copy = copied ? 'ok' : 'manual'
  setTimeout(
    () => {
      if (attempts.get(button) !== attempt) return
      delete bar.dataset.copy
      output.textContent = ''
      attempts.delete(button)
    },
    copied ? 1400 : 3400,
  )
}


// Called synchronously on touch release, while WebKit still has user activation.
export async function copyInline(code: HTMLElement) {
  if (!code.isConnected || !code.textContent) return
  if (await writeCode(code)) toast.success(tr('copied'), { duration: 1300 })
  else toast.error(tr('copyManually'))
}
