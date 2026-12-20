import { useLayoutEffect, useRef, type RefObject } from 'react'

// The list is already sorted by React. Move only rows whose rank changed.
export function useRecentMotion(
  list: RefObject<HTMLElement | null>,
  keys: string[],
  enabled: boolean,
) {
  const order = JSON.stringify(keys)
  const previous = useRef<string[]>([])
  const running = useRef(new Map<HTMLElement, Animation>())
  useLayoutEffect(() => {
    const before = previous.current
    previous.current = enabled ? JSON.parse(order) : []
    const rows = Array.from(
      list.current?.querySelectorAll<HTMLElement>('[data-recent]') ?? [],
    )
    const motion = running.current
    const valid =
      enabled &&
      !document.hidden &&
      before.length === rows.length &&
      rows.every((el) => before.includes(el.dataset.recent!)) &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches
    // Keep fractional CSS pixels. On interruption the previous translation
    // is still applied to the new DOM order, so subtract it from each slot.
    const residuals = valid
      ? rows.map((el) => {
          if (!motion.has(el)) return 0
          const transform = getComputedStyle(el).transform
          return transform === 'none' ? 0 : new DOMMatrixReadOnly(transform).m42
        })
      : []
    const slots = valid
      ? rows.map((el, i) => el.getBoundingClientRect().top - residuals[i])
      : []
    const moves = valid
      ? rows.map((el, i) => {
          const old = before.indexOf(el.dataset.recent!)
          return {
            el,
            delta: slots[old] - slots[i] + residuals[i],
            distance: old - i,
          }
        })
      : []
    for (const a of motion.values()) a.cancel()
    motion.clear()
    const distance = Math.max(0, ...moves.map((m) => m.distance))
    if (!distance) return
    for (const { el, delta } of moves) {
      if (Math.abs(delta) < 0.5) continue
      const a = el.animate(
        {
          transform: ['translateY(' + delta + 'px)', 'translateY(0px)'],
          zIndex: delta > 0 ? ['1', '1'] : ['0', '0'],
          ...(delta > 0 && !el.classList.contains('selected')
            ? { backgroundColor: ['var(--row-cover)', 'var(--row-cover)'] }
            : {}),
        },
        {
          duration: Math.min(460, 260 + 40 * distance),
          easing: 'cubic-bezier(.333333,1,.666667,1)',
        },
      )
      motion.set(el, a)
      a.onfinish = () => {
        if (motion.get(el) === a) motion.delete(el)
      }
    }
  }, [order, enabled, list])
  useLayoutEffect(
    () => () => {
      for (const a of running.current.values()) a.cancel()
      running.current.clear()
    },
    [],
  )
}
