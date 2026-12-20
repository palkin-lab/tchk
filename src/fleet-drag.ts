import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'

export const paneMotion = { duration: 500, easing: 'cubic-bezier(0.2,0,0,1)' }
type Grab = PointerEvent<HTMLButtonElement>
export function useFleetDrag(keys: string[], choose: (keys: string[]) => void) {
  const grid = useRef<HTMLDivElement>(null)
  const [dragging, drag] = useState('')
  const pointer = useRef<number | undefined>(undefined)
  const until = useRef(0)
  const previous = useRef<Map<HTMLElement, DOMRect>>(new Map())
  function move(key: string, over: string) {
    const from = keys.indexOf(key),
      to = keys.indexOf(over)
    if (from < 0 || to < 0 || from === to) return
    const next = [...keys]
    next.splice(from, 1)
    next.splice(to, 0, key)
    const elements = grid.current!.querySelectorAll<HTMLElement>(
      '[data-pane]:not([hidden]):not([inert])',
    )
    previous.current = new Map(
      Array.from(elements, (el) => [el, el.getBoundingClientRect()]),
    )
    choose(next)
  }
  useLayoutEffect(() => {
    const before = previous.current
    if (!before.size) return
    previous.current = new Map()
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    until.current = performance.now() + paneMotion.duration
    for (const [el, rect] of before) {
      if (!el.isConnected || el.dataset.pane === dragging) continue
      const next = el.getBoundingClientRect()
      const dx = rect.left - next.left,
        dy = rect.top - next.top
      if (Math.abs(dx) + Math.abs(dy) < 1) continue
      el.animate(
        [
          { transform: 'translate(' + dx + 'px,' + dy + 'px)' },
          { transform: 'none' },
        ],
        { ...paneMotion, id: 'reorder-pane' },
      )
    }
  }, [keys, dragging])
  function over(e: Grab, final = false) {
    if (e.pointerId !== pointer.current || !dragging) return
    if (!final && performance.now() < until.current) return
    // Layout coordinates stay stable while neighbouring panes slide into position.
    const root = grid.current!
    const bounds = root.getBoundingClientRect()
    const x = e.clientX - bounds.left,
      y = e.clientY - bounds.top
    for (const pane of root.querySelectorAll<HTMLElement>(
      '[data-pane]:not([hidden]):not([inert])',
    )) {
      if (
        x >= pane.offsetLeft &&
        x < pane.offsetLeft + pane.offsetWidth &&
        y >= pane.offsetTop &&
        y < pane.offsetTop + pane.offsetHeight
      ) {
        move(dragging, pane.dataset.pane!)
        return
      }
    }
  }
  function end(e: Grab) {
    if (e.pointerId !== pointer.current) return
    pointer.current = undefined
    drag('')
  }
  function handle(key: string) {
    return {
      'data-dragging': dragging === key || undefined,
      onPointerDown(e: Grab) {
        if (!e.isPrimary || e.button !== 0) return
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        pointer.current = e.pointerId
        drag(key)
      },
      onPointerMove(e: Grab) {
        over(e)
      },
      onPointerUp(e: Grab) {
        over(e, true)
        end(e)
      },
      onPointerCancel: end,
      onLostPointerCapture: end,
      onKeyDown(e: React.KeyboardEvent) {
        const d = ['ArrowLeft', 'ArrowUp'].includes(e.key)
          ? -1
          : ['ArrowRight', 'ArrowDown'].includes(e.key)
            ? 1
            : 0
        if (!d) return
        e.preventDefault()
        const to = keys[keys.indexOf(key) + d]
        if (to) move(key, to)
      },
    }
  }
  return { grid, handle }
}
export type DragHandle = ReturnType<ReturnType<typeof useFleetDrag>['handle']>
