import { useLayoutEffect, useRef } from 'react'
import { tr } from './i18n.ts'

type Props = { id: string; count: number; index: number; preview: string }

// The three visible marks form a sliding window. At either limit the
// selection moves to the outer mark instead of scrolling beyond the list.
function activeSlot(index: number, count: number): number {
  if (count < 3) return 0
  return index === 0 ? -1 : index === count - 1 ? 1 : 0
}

// A single clipped SVG keeps the marks on a common horizontal axis.
function paintRail(
  rail: SVGSVGElement,
  count: number,
  index: number,
  remaining: number,
  slot: number,
  scroll: number,
) {
  const phase = scroll - Math.round(scroll)
  for (let i = 0; i < rail.children.length; i++) {
    const tick = rail.children[i]
    let y: number, height: number, opacity: number
    if (count <= 2) {
      height = count === 1 ? 28 : 16
      y = count === 1 ? 3.5 : 1 + 17 * i
      const blend = Math.min(1, remaining)
      opacity =
        count === 1 ? 0.6 : 0.23 + 0.77 * (index === i ? 1 - blend : blend)
    } else {
      const d = i - 2 + phase
      const dist = Math.abs(d - slot)
      const lit = dist < 1 ? (1 + Math.cos(Math.PI * dist)) / 2 : 0
      height = 8 + 2 * lit
      y = 17.5 + 12 * d - height / 2
      opacity =
        (0.23 + 0.77 * lit) * Math.min(1, Math.max(0, 2 * (1.65 - Math.abs(d))))
    }
    tick.setAttribute('y', String(y))
    tick.setAttribute('height', String(height))
    tick.setAttribute('opacity', String(opacity))
  }
}

function place(row: HTMLElement, distance: number) {
  row.style.transform = 'translateY(' + distance * 100 + '%)'
  row.style.opacity = String(Math.max(0, 1 - distance * distance))
}

export function PinDrum({ id, count, index, preview }: Props) {
  const title =
    count === 1
      ? tr('pinned')
      : [tr('pinned'), index + 1, tr('of'), count].join(' ')
  const rail = useRef<SVGSVGElement>(null)
  const current = useRef<HTMLSpanElement>(null)
  const trail = useRef<HTMLSpanElement>(null)
  const slot = activeSlot(index, count)
  const selection = useRef(slot)
  const offset = useRef(0)
  const last = useRef({ id, title, preview, slot })
  const remaining = useRef(0)
  useLayoutEffect(() => {
    const row = current.current!,
      old = trail.current!,
      marks = rail.current!
    const before = last.current
    last.current = { id, title, preview, slot }
    const finish = () => {
      old.replaceChildren()
      remaining.current = 0
      row.style.removeProperty('transform')
      row.style.removeProperty('opacity')
      selection.current = slot
      offset.current = 0
      paintRail(marks, count, index, 0, slot, 0)
    }
    if (
      (before.id === id && before.title === title) ||
      document.hidden ||
      matchMedia('(prefers-reduced-motion: reduce)').matches ||
      !row.getClientRects().length
    ) {
      finish()
      return
    }

    // Keep both visible rows at their current offsets on an interrupted turn.
    // If the incoming row is still outside the mask, replace it in place.
    let distance = remaining.current
    if (distance < 1) {
      const previous = row.cloneNode(true) as HTMLElement
      previous.children[0].textContent = before.title
      previous.children[1].textContent = before.preview
      old.prepend(previous)
      while (old.childElementCount > 2) old.lastElementChild!.remove()
      distance += 1
    }
    // Resume from the visible positions if another tap interrupts a turn.
    const from = selection.current
    let scroll = offset.current
    if (scroll < 1 && before.slot === 0 && slot === 0) scroll += 1
    const start = performance.now()
    const duration = 310 + (distance - 1) * 55
    let frame = 0
    function draw(now: number) {
      const t = Math.max(0, (now - start) / duration)
      if (t >= 1) return finish()
      const progress = t * t * (3 - 2 * t)
      const left = distance * (1 - progress)
      remaining.current = left
      selection.current = from + (slot - from) * progress
      offset.current = scroll * (1 - progress)
      paintRail(marks, count, index, left, selection.current, offset.current)
      place(row, left)
      for (let i = 0; i < old.children.length; i++)
        place(old.children[i] as HTMLElement, left - i - 1)
      frame = requestAnimationFrame(draw)
    }
    draw(start)
    return () => cancelAnimationFrame(frame)
  }, [id, title, preview, count, index, slot])
  return (
    <span>
      <svg
        className="pin-index"
        ref={rail}
        aria-hidden="true"
        viewBox="0 0 10 35"
      >
        {Array.from({ length: count <= 2 ? count : 5 }, (_, i) => (
          <rect key={i} x="3" width="4" rx="2" />
        ))}
      </svg>
      <span className="pin-window">
        <span ref={current} className="pin-row">
          <b>{title}</b>
          <small>{preview}</small>
        </span>
        <span ref={trail} className="pin-trail" aria-hidden="true" />
      </span>
    </span>
  )
}
