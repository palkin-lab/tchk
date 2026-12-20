// Mobile sends commit the final dock size synchronously. Only its glass
// extends over the travelling bubble, so the feed is laid out once.
export const onPhone = () => window.innerWidth < 768
const hold = 16
const ease = 'cubic-bezier(.333333,0,.666667,1)'
const smooth = (value: number) => {
  const t = Math.max(0, Math.min(1, value))
  return t * t * (3 - 2 * t)
}
export function moveHistory(item: Element, delta: number) {
  return item.animate(
    [
      { transform: 'translateY(' + delta + 'px)' },
      { transform: 'translateY(0)' },
    ],
    { delay: hold, duration: 289, easing: ease, fill: 'backwards' },
  )
}

export function mobileFlight(
  root: HTMLElement,
  layer: HTMLElement,
  source: DOMRect,
  dest: DOMRect,
  zoom: number,
  duration: number,
) {
  const field = root.querySelector<HTMLTextAreaElement>('footer textarea')
  const end = field?.getBoundingClientRect()
  const frame = root.getBoundingClientRect()
  const host = document.createElement('div')
  host.className = 'send-viewport mobile-flight'
  host.inert = true
  Object.assign(host.style, {
    position: 'absolute',
    inset: '0',
    pointerEvents: 'none',
    zIndex: '1',
    overflow: 'hidden',
  })
  layer.style.zIndex = '1'
  host.append(layer)
  root.append(host)
  const collapse = {
    delay: hold,
    duration: 162,
    easing: ease,
    fill: 'backwards' as const,
  }
  let glass: Animation | undefined
  const release = () => {
    glass?.cancel()
    field?.removeEventListener('beforeinput', release)
    field?.removeEventListener('input', release)
  }
  if (field && end && end.height) {
    const extra = source.height - end.height
    const shrink =
      !field.value && extra > 0 && field.closest('[data-reply=false]')
    if (shrink) {
      // The negative margin keeps the dock and the send button at rest.
      // Anchor the placeholder to the last line while the top edge descends.
      const border = parseFloat(getComputedStyle(field).borderTopWidth)
      const size = (d: number) => ({
        height: end.height + d + 'px',
        maxHeight: end.height + d + 'px',
        marginTop: -d + 'px',
        borderTopWidth: border + d + 'px',
      })
      glass = field.animate([size(extra), size(0)], collapse)
      field.addEventListener('beforeinput', release)
      field.addEventListener('input', release)
    }
    // Follow the moving edge even on WebKit without a backdrop blur.
    const mask =
      'linear-gradient(black calc(50% - 3px),rgba(0,0,0,.36) calc(50% + 3px),rgba(0,0,0,.12) calc(50% + 12px))'
    const position = (y: number) =>
      '0px ' + (y - frame.top - root.clientTop - host.clientHeight) + 'px'
    Object.assign(host.style, {
      webkitMaskImage: mask,
      maskImage: mask,
      maskSize: '100% 200%',
      maskRepeat: 'no-repeat',
      maskPosition: position(end.top),
    })
    if (shrink)
      host.animate(
        [
          { maskPosition: position(source.top) },
          { maskPosition: position(end.top) },
        ],
        collapse,
      )
  }
  const times = [0, hold]
  for (let ms = hold + 10; ms < duration; ms += 10) times.push(ms)
  times.push(duration)
  const path = times.map((ms) => {
    const t = ms - hold
    const up = 0.96 * smooth(t / 284) + 0.04 * smooth(t / (duration - hold))
    const x = smooth((ms - 42) / 250)
    // A tall album must not grow faster than its bottom edge rises.
    const h = dest.height > source.height ? up : smooth(t / 240)
    const dx = ((source.left - dest.left) * (1 - x)) / zoom
    const dy = ((source.top - dest.top) * (1 - up)) / zoom
    return {
      offset: ms / duration,
      transform: 'translate(' + dx + 'px,' + dy + 'px)',
      width: (source.width + (dest.width - source.width) * x) / zoom + 'px',
      height: (source.height + (dest.height - source.height) * h) / zoom + 'px',
    }
  })
  const motion = layer.animate(path, { duration, fill: 'both' })
  return {
    motion,
    remove() {
      release()
      host.remove()
    },
  }
}
