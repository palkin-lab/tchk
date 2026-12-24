import { useLayoutEffect, useState, type RefObject } from 'react'
import { flushSync } from 'react-dom'

const empty = new Map<string, number>()

// Keep a real article for each event so scroll positions, date groups and
// message IDs survive reflow. Only distant text may have its body unmounted.
// Media, focus, an active selection and the newest messages always stay live.
export function useHistoryWindow(
  pane: RefObject<HTMLElement | null>,
  enabled: boolean,
  first: string | undefined,
  last: string | undefined,
  zoom: number,
  topInset: () => number,
) {
  const [heights, setHeights] = useState(empty)
  useLayoutEffect(() => {
    const list = pane.current
    if (!list || !enabled) {
      setHeights(empty)
      return
    }
    let timer = 0
    let busy = false
    function schedule() {
      clearTimeout(timer)
      timer = window.setTimeout(() => update(true), 380)
    }
    function update(idle: boolean) {
      if (busy || !list?.clientHeight) return
      const view = list.getBoundingClientRect()
      const rows = list.querySelectorAll<HTMLElement>('article[data-id]')
      const margin = view.height * (idle ? 1.25 : 0.5)
      const selection = window.getSelection()
      const next = new Map<string, number>()
      let anchor: HTMLElement | undefined
      let y = 0
      let changed = false
      const top = view.top + topInset()
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i]
        const rect = row.getBoundingClientRect()
        const id = row.dataset.id!
        if (!anchor && rect.bottom > top) {
          anchor = row
          y = rect.top
        }
        const old = heights.get(id)
        const far = rect.bottom < view.top - margin || rect.top > view.bottom + margin
        if (far && i < rows.length - 4 && row.hasAttribute('data-window-text') &&
            (old || (idle && rect.height && !row.matches(':focus-within,.hit') &&
              !row.querySelector('.fold-text,table,pre,a') &&
              (!selection || selection.isCollapsed || !selection.containsNode(row, true))))) {
          next.set(id, old || rect.height / zoom)
          if (!old) changed = true
        } else if (old) changed = true
      }
      if (!changed && heights.size === next.size) return
      // Newly revealed text above the viewport can wrap differently since
      // the last sidebar change. Compensate before painting the new rows.
      const bottom = list.scrollHeight - list.scrollTop - list.clientHeight < 1
      busy = true
      try {
        flushSync(() => setHeights(next))
        if (bottom) list.scrollTop = list.scrollHeight
        else if (anchor?.isConnected) list.scrollTop += Math.round(anchor.getBoundingClientRect().top - y)
      } finally {
        busy = false
      }
    }
    function reveal() {
      if (heights.size) update(false)
      schedule()
    }
    schedule()
    // Revealing a row can change the observed stream height. WebKit cannot
    // deliver that change during the same resize pass. Keep scroll synchronous.
    let frame = 0
    const observer = new ResizeObserver(() => {
      if (!heights.size || frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        reveal()
      })
    })
    observer.observe(list)
    list.addEventListener('scroll', reveal, { passive: true })
    return () => {
      clearTimeout(timer)
      cancelAnimationFrame(frame)
      observer.disconnect()
      list.removeEventListener('scroll', reveal)
    }
  }, [pane, enabled, first, last, heights, zoom])
  return { heights: enabled ? heights : empty, clearWindow: () => setHeights(empty) }
}
