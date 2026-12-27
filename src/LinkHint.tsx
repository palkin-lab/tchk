import { useLayoutEffect, useRef, type RefObject } from 'react'
import { Link2 } from 'lucide-react'

// Keep the destination visible even when the Markdown label is unrelated.
function fitURL(url: URL, node: HTMLElement, width: number) {
  const text = url.href
  const ctx = document.createElement('canvas').getContext('2d')
  if (!ctx) return text
  const css = getComputedStyle(node)
  ctx.font = css.fontWeight + ' ' + css.fontSize + ' ' + css.fontFamily
  const fits = (s: string) => ctx.measureText(s).width <= width - 2
  if (text.length <= 1024 && fits(text)) return text
  let lo = 1,
    hi = Math.min(1024, text.length - 1),
    best = '…'
  while (lo <= hi) {
    const keep = Math.floor((lo + hi) / 2)
    const left = Math.max(
      Math.ceil(keep * 0.53),
      Math.min(url.origin.length, keep - 5),
    )
    const shortened =
      text.slice(0, left) + '…' + text.slice(text.length - keep + left)
    if (fits(shortened)) {
      best = shortened
      lo = keep + 1
    } else hi = keep - 1
  }
  return best
}

export function LinkHint({ pane }: { pane: RefObject<HTMLDivElement | null> }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const feed = pane.current,
      box = ref.current
    if (!feed || !box) return
    const label = box.querySelector('span')!
    let current: HTMLAnchorElement | null = null
    const hide = () => {
      if (!current) return
      current = null
      box.classList.remove('shown')
    }
    const show = (event: PointerEvent | FocusEvent) => {
      const link =
        event.target instanceof Element &&
        event.target.closest<HTMLAnchorElement>('.md a[href]')
      if (
        !link ||
        link === current ||
        !/^https?:\/\//i.test(link.getAttribute('href') || '')
      )
        return
      if (
        'pointerType' in event
          ? event.pointerType === 'touch'
          : !link.matches(':focus-visible')
      )
        return
      let url: URL
      try {
        url = new URL(link.href)
      } catch {
        hide()
        return
      }
      url.username = url.password = ''
      current = link
      const area = box.parentElement!
      const style = getComputedStyle(box)
      const padding =
        parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)
      const width = area.clientWidth - 64 - padding - 24
      label.textContent = fitURL(url, label, width)
      const bottom = area.getBoundingClientRect().top
      const rect = link.getBoundingClientRect()
      const overlap =
        rect.bottom > bottom - box.offsetHeight && rect.top < bottom + 10
      box.style.bottom = overlap ? Math.ceil(bottom - rect.top + 9) + 'px' : ''
      box.classList.add('shown')
    }
    const leave = (event: PointerEvent | FocusEvent) => {
      if (
        current &&
        !(
          event.relatedTarget instanceof Node &&
          current.contains(event.relatedTarget)
        )
      )
        hide()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') hide()
    }
    const events = new AbortController()
    const options = { signal: events.signal }
    feed.addEventListener('pointerover', show, options)
    feed.addEventListener('pointerout', leave, options)
    feed.addEventListener('focusin', show, options)
    feed.addEventListener('focusout', leave, options)
    feed.addEventListener('scroll', hide, options)
    feed.addEventListener('pointerdown', hide, options)
    window.addEventListener('keydown', escape, options)
    window.addEventListener('resize', hide, options)
    window.addEventListener('blur', hide, options)
    return () => events.abort()
  }, [pane])
  return (
    <div ref={ref} aria-hidden="true" className="link-hint" dir="ltr">
      <Link2 size={16} />
      <span />
    </div>
  )
}
