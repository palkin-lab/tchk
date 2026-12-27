import { Mic, Send } from 'lucide-react'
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

export function SendPlane() {
  return <Send className="send-plane" aria-hidden="true" />
}

export function ComposeIcon({ send }: { send: boolean }) {
  return (
    <span className="compose-icon" data-send={send} aria-hidden="true">
      <Mic />
      <SendPlane />
    </span>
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
  jump = false,
}: {
  text: string
  count?: boolean
  jump?: boolean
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
      duration: count || jump ? 220 : 240,
      easing: 'cubic-bezier(.33,0,.67,1)',
    }
    const move = (y: number) => ({
      transform: 'translateY(' + y + '%)',
      opacity: y ? 0 : 1,
    })
    const offset = jump && parseInt(text) + Number(text.endsWith('+')) <
      parseInt(before) + Number(before.endsWith('+')) ? -100 : 100
    const animations = [
      prev.animate([move(0), move(-offset)], timing),
      next.animate([move(offset), move(0)], timing),
    ]
    if (jump) {
      const badge = next.closest<HTMLElement>('.jump-count')!
      const end = badge.offsetWidth
      const start = Math.max(21, prev.scrollWidth + 10)
      if (start !== end)
        animations.push(badge.animate([{ width: start + 'px' }, { width: end + 'px' }], timing))
    }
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
  }, [text, count, jump])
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
