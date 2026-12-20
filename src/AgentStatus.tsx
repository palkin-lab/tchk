import { useLayoutEffect, useRef } from 'react'

const tone = (value: string, active?: boolean) =>
  (active ?? value.endsWith('…')) ? 'accent' : ''

// The two lines travel around the same horizontal axis. Sample both from
// one phase so their edges do not overlap halfway through the rotation.
function roll(incoming: boolean) {
  return Array.from({ length: 17 }, (_, i) => {
    const x = i / 16
    const phase = x * x * (3 - 2 * x) - Number(incoming)
    const y = -73 * Math.sin((phase * Math.PI) / 2)
    return {
      transform:
        'translateY(' +
        y +
        '%) perspective(440px) rotateX(' +
        phase * 86 +
        'deg)',
      opacity: 1 - phase * phase,
    }
  })
}
const enter = roll(true),
  exit = roll(false)
export function AgentStatus({
  value,
  visible,
  active,
  event,
}: {
  value: string
  visible: boolean
  // Edits to drafts and messages keep the same event and stay still.
  event?: string
  active?: boolean
}) {
  const last = useRef({ value, active, event })
  const old = useRef<HTMLSpanElement>(null)
  const current = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const before = last.current
    last.current = { value, active, event }
    if (
      (before.value === value && before.active === active) ||
      (active === false && !before.active && (!event || !before.event || event === before.event)) ||
      !visible ||
      document.hidden ||
      matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return
    const prior = old.current!
    prior.dataset.previous = before.value
    prior.className = tone(before.value, before.active)
    const a = prior.animate(exit, 260)
    const b = current.current!.animate(enter, 260)
    a.onfinish = () => {
      delete prior.dataset.previous
    }
    return () => {
      a.onfinish = null
      delete prior.dataset.previous
      a.cancel()
      b.cancel()
    }
  }, [value, visible, active, event])
  return (
    <small className="status-drum" title={active ? value : undefined}>
      <span aria-hidden="true" ref={old} />
      <span className={tone(value, active)} ref={current}>
        {value}
      </span>
    </small>
  )
}
