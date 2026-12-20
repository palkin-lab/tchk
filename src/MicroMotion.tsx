import { useLayoutEffect, useRef } from 'react'
import { Badge } from '@/components/ui/badge'

const still = () =>
  document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches

// Keep the actual SVG geometry current for WebKit and for clones in outgoing
// flights. Reverse interrupted transitions from their last rendered position.
export function useMorph(
  active: boolean,
  ms: number,
  paint: (svg: SVGSVGElement, p: number) => void,
  initial = active,
) {
  const icon = useRef<SVGSVGElement>(null)
  const position = useRef(Number(initial))
  useLayoutEffect(() => {
    const node = icon.current!
    const from = position.current
    const delta = Number(active) - from
    const start = performance.now()
    const duration = delta && !still() ? Math.abs(delta) * ms : 0
    let id = 0
    function step(now: number) {
      const t = duration
        ? Math.max(0, Math.min(1, (now - start) / duration))
        : 1
      position.current = from + delta * t * t * (3 - 2 * t)
      paint(node, position.current)
      if (t < 1) id = requestAnimationFrame(step)
    }
    step(start)
    return () => cancelAnimationFrame(id)
  }, [active, ms])
  return icon
}

export function ComposeIcon({
  send,
  stop,
}: {
  send?: boolean
  stop?: boolean
}) {
  const recording = stop !== undefined
  const ref = useMorph(
    !!(stop || send),
    recording ? 260 : 190,
    (el, p) => {
      const [rect, arc, stem] = el.children
      const n = (a: number, b: number) => a + (b - a) * p
      const attrs = {
        x: n(9, recording ? 5 : 11),
        y: n(2, recording ? 5 : 4),
        width: n(6, recording ? 14 : 2),
        height: n(12, recording ? 14 : 16),
        rx: n(3, recording ? 2 : 1),
        'fill-opacity': p,
        'stroke-width': 2 * (1 - p),
      }
      for (const [attr, value] of Object.entries(attrs))
        rect.setAttribute(attr, String(value))
      stem.setAttribute('opacity', String(Math.max(0, 1 - 2 * p)))
      arc.setAttribute(
        'd',
        'M5 ' +
          n(10, 11) +
          'Q' +
          n(4, 8.5) +
          ' ' +
          n(18, 7.5) +
          ' 12 ' +
          n(18, 4) +
          'Q' +
          n(20, 15.5) +
          ' ' +
          n(18, 7.5) +
          ' 19 ' +
          n(10, 11),
      )
      if (recording) arc.setAttribute('opacity', String(Math.max(0, 1 - 2 * p)))
    },
    recording ? false : send,
  )
  return (
    <svg
      ref={ref}
      className="compose-icon"
      viewBox="0 0 24 24"
      aria-hidden="true"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
    >
      <rect fill="currentColor" />
      <path fill="none" />
      <path d="M12 18V22" />
    </svg>
  )
}

export function PlaybackIcon({ playing }: { playing: boolean }) {
  const ref = useMorph(playing, 180, (el, p) => {
    const [left, right] = el.children
    left.setAttribute(
      'd',
      'M5 4L' +
        (13 - 3 * p) +
        ' ' +
        (8 - 4 * p) +
        'V' +
        (16 + 4 * p) +
        'L5 20Z',
    )
    right.setAttribute(
      'd',
      'M' +
        (12.8 + 1.2 * p) +
        ' ' +
        (7.9 - 3.9 * p) +
        'L' +
        (21 - 2 * p) +
        ' ' +
        (12 - 8 * p) +
        'V' +
        (12 + 8 * p) +
        'L' +
        (12.8 + 1.2 * p) +
        ' ' +
        (16.1 + 3.9 * p) +
        'Z',
    )
    el.style.transform = 'scale(' + (1 - 0.09 * Math.sin(Math.PI * p)) + ')'
  })
  return (
    <svg ref={ref} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path />
      <path />
    </svg>
  )
}

export function Rolling({
  text,
  count = false,
}: {
  text: string
  count?: boolean
}) {
  const old = useRef<HTMLSpanElement>(null),
    current = useRef<HTMLSpanElement>(null)
  const last = useRef(text)
  useLayoutEffect(() => {
    const before = last.current
    last.current = text
    if (before === text || still()) return
    const prev = old.current!,
      next = current.current!
    if (!next.getClientRects().length) return
    prev.dataset.value = before
    const timing = {
      duration: count ? 220 : 240,
      easing: 'cubic-bezier(.33,0,.67,1)',
    }
    const move = (y: number) => ({
      transform: 'translateY(' + y + '%)',
      opacity: y ? 0 : 1,
    })
    const animations = [
      prev.animate([move(0), move(-100)], timing),
      next.animate([move(100), move(0)], timing),
    ]
    if (count) {
      const badge = next.closest<HTMLElement>('[data-slot=badge]')!
      const diff = prev.scrollWidth - next.scrollWidth
      const end = badge.offsetWidth
      animations.push(
        badge.animate(
          [
            { width: end + diff + 'px', transform: 'scale(1)' },
            { transform: 'scale(1.085)' },
            { width: end + 'px', transform: 'scale(1)' },
          ],
          timing,
        ),
      )
    }
    animations[0].onfinish = () => {
      delete prev.dataset.value
    }
    return () => {
      animations[0].onfinish = null
      animations.forEach((a) => a.cancel())
      delete prev.dataset.value
    }
  }, [text, count])
  return (
    <span className="micro-roll">
      <span aria-hidden="true" ref={old} />
      <span ref={current}>{text}</span>
    </span>
  )
}

export function UnreadCount({ value }: { value: number }) {
  return (
    <Badge className="unread-count">
      <Rolling text={String(value)} count />
    </Badge>
  )
}
