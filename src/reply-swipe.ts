import { useEffectEvent, useLayoutEffect, type RefObject } from 'react'

const threshold = 66
const skip =
  '.table,pre,audio,.voice-seek,video,input,textarea,select,[role=slider],[contenteditable=true]'

type Drag = {
  start: Touch
  row: HTMLElement
  bubble: HTMLElement
  cue: HTMLElement
  active: boolean
}

// One listener for the timeline. The finger moves the selected bubble directly,
// without re-rendering the history on every touchmove.
export function useReplySwipe(
  pane: RefObject<HTMLElement | null>,
  enabled: boolean,
  zoom: number,
  reply: (id: string) => void,
) {
  const answer = useEffectEvent(reply)
  const direction = document.documentElement.dir === 'rtl' ? -1 : 1
  useLayoutEffect(() => {
    const feed = pane.current
    if (!enabled || !feed) return
    const scale = zoom / 100
    let drag: Drag | undefined
    function cancel() {
      if (!drag) return
      const { bubble, cue, row } = drag
      drag = undefined
      row.removeAttribute('data-reply-drag')
      bubble.style.removeProperty('translate')
      cue.style.removeProperty('--pull')
      cue.style.removeProperty('--shift')
    }
    function begin(e: TouchEvent) {
      cancel()
      if (
        e.touches.length !== 1 ||
        !(e.target instanceof Element) ||
        e.target.closest(skip) ||
        window.getSelection()?.toString() ||
        (visualViewport?.scale ?? 1) > 1.01
      )
        return
      const row = e.target.closest<HTMLElement>('article[data-id]')
      const bubble = row?.querySelector<HTMLElement>(
        ':scope > .bubble:not([data-in-flight])',
      )
      const cue = row?.querySelector<HTMLElement>(
        ':scope > .reply-rail > .reply-cue',
      )
      if (!row || !bubble || !cue) return
      drag = { start: e.touches[0], row, bubble, cue, active: false }
    }
    function move(e: TouchEvent) {
      if (!drag) return
      const { start, row, bubble, cue } = drag
      const t = e.touches[0]
      if (
        e.touches.length !== 1 ||
        t.identifier !== start.identifier ||
        !row.isConnected
      )
        return cancel()
      const dx = direction * (start.clientX - t.clientX)
      const dy = Math.abs(start.clientY - t.clientY)
      if (!drag.active) {
        if (Math.max(Math.abs(dx), dy) < 8) return
        if (dx <= 0 || dy > dx * 0.6 || window.getSelection()?.toString())
          return cancel()
        drag.active = true
        const bounds = row.getBoundingClientRect()
        // On a long message keep the arrow next to the part being read.
        const y =
          bounds.height <= 110
            ? bounds.height / 2
            : Math.min(
                bounds.height - 22,
                Math.max(22, start.clientY - bounds.top),
              )
        cue.parentElement!.style.top = y / scale + 'px'
      }
      if (e.cancelable) e.preventDefault()
      const ready = dx >= threshold && dy < 35
      const d = Math.max(0, dx)
      // Follow the finger, then ease into a 100px limit on longer pulls.
      const distance = d <= 60 ? d : 60 + 40 * (1 - Math.exp(-(d - 60) / 40))
      const progress =
        Math.min(1, d / threshold) * Math.max(0, Math.min(1, (35 - dy) / 10))
      const shift = -direction * distance / scale + 'px'
      row.dataset.replyDrag = ready ? 'ready' : 'moving'
      bubble.style.translate = shift + ' 0'
      cue.style.setProperty('--pull', String(ready ? 1 : progress))
      cue.style.setProperty('--shift', shift)
    }
    function end(e: TouchEvent) {
      if (!drag) return
      const { start, row, active } = drag
      const id = row.dataset.id
      const t = e.changedTouches[0]
      const commit =
        !e.touches.length &&
        t &&
        t.identifier === start.identifier &&
        direction * (start.clientX - t.clientX) >= threshold &&
        Math.abs(t.clientY - start.clientY) < 35 &&
        row.isConnected &&
        !window.getSelection()?.toString() &&
        !document.querySelector('[role=dialog],[role=menu]')
      if ((active || commit) && e.cancelable) e.preventDefault()
      cancel()
      if (commit && id) answer(id)
    }
    feed.addEventListener('touchstart', begin, { passive: true })
    feed.addEventListener('touchmove', move, { passive: false })
    feed.addEventListener('touchend', end, { passive: false })
    feed.addEventListener('touchcancel', cancel)
    document.addEventListener('visibilitychange', cancel)
    return () => {
      cancel()
      feed.removeEventListener('touchstart', begin)
      feed.removeEventListener('touchmove', move)
      feed.removeEventListener('touchend', end)
      feed.removeEventListener('touchcancel', cancel)
      document.removeEventListener('visibilitychange', cancel)
    }
  }, [pane, enabled, zoom, direction])
}
