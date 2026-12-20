import { onPhone, moveHistory, mobileFlight } from './mobile-flight'
import { flyReply, type takeReply } from './reply-flight'
// Rounded phase lengths from the 450 ms preset in dialogs-speed.html.
export const sendTiming = {
  flight: 450,
  horizontal: 147,
  history: 218,
  background: 178,
  collapse: 139,
}

// A date pinned under the header belongs to the viewport while the rows rise.
// Other dates (including a new day boundary) still travel with the messages.
export function pinnedDate(list: HTMLElement, item: Element) {
  if (!item.classList.contains('date') || !list.classList.contains('scrolling')) return false
  const box = item.getBoundingClientRect()
  const start = list.getBoundingClientRect().top
  if (box.bottom <= start) return false
  const style = getComputedStyle(item)
  const offset = parseFloat(style.top) * Number(style.getPropertyValue('--scale') || 1)
  return box.top <= start + offset + 1
}

export function revealStamp(el: HTMLElement) {
  el.animate([{ opacity: 0 }, { opacity: 1 }], {
    duration: 130,
    delay: 290,
    fill: 'both',
    easing: 'cubic-bezier(.333333,0,.666667,1)',
  })
}

// Ease the first 100 ms into the existing flight as in the preview.
// Leave the delayed timestamp and the original finish handlers alone.
export function softenFlight(layer: HTMLElement) {
  if (!CSS.supports('animation-timing-function', 'linear(0, 1)')) return
  for (const animation of layer.getAnimations({ subtree: true })) {
    const effect = animation.effect
    if (!effect) continue
    const { delay, duration, easing = 'linear' } = effect.getTiming()
    if (delay || typeof duration !== 'number' || !duration) continue
    const smooth =
      easing.startsWith('cubic-bezier(0.333333') ||
      easing.startsWith('cubic-bezier(.333333')
    if (!smooth && easing !== 'linear') continue
    const points = Array.from({ length: 51 }, (_, i) => {
      const x = i / 50
      const u = Math.min(1, (x * duration) / 100)
      const at = x * u * (2 - u)
      return smooth ? at * at * (3 - 2 * at) : at
    })
    effect.updateTiming({ easing: 'linear(' + points.join(',') + ')' })
  }
}

// Positions sampled at 60 Hz from the approved no-scale preview.
const tops = [
  125, 128, 130, 130, 128, 124, 118, 112, 107, 100, 94, 89, 83, 76, 70, 64, 60,
  55, 52, 48, 46, 44, 42, 40, 39, 39, 38, 38, 38, 38, 38, 39, 39, 39, 39, 40,
]
const rise = [
  3, 11, 21, 31, 38, 45, 52, 56, 61, 64, 67, 69, 70, 72, 73, 74, 75, 76,
]
const out = (x: number) => 1 - (1 - Math.min(x, 1)) ** 3

export type SendLanding = 'soft' | 'direct' | 'settle'

// Match the last 180 ms of dialogs-settle.html. Join the sampled soft
// flight at its current position and velocity, then settle 0.7 px upward.
type FlightPoint = { offset: number; x: number; y: number }

function settleTail(path: FlightPoint[]) {
  const { flight } = sendTiming
  const start = flight - 180
  const cut = path.findIndex(({ offset }) => offset * flight >= start)
  const a = path[cut - 1].offset * flight
  const b = path[cut].offset * flight
  const speed = (path[cut].y - path[cut - 1].y) / (b - a)
  const y0 = path[cut - 1].y + speed * (start - a)
  const peak = Math.min(...path.map(({ y }) => y))
  const lift = 0.7
  const smooth = (u: number) => u * u * (3 - 2 * u)
  path.length = cut
  for (let ms = 0; ms <= 180; ms += 2) {
    let y: number
    if (ms <= 60) {
      const u = ms / 60
      y = y0 + (peak - y0) * smooth(u) + speed * 60 * u * (1 - u) ** 2
    } else if (ms <= 126) {
      y = peak + (lift - peak) * smooth((ms - 60) / 66)
    } else {
      y = lift * (1 - smooth((ms - 126) / 54))
    }
    path.push({ offset: (start + ms) / flight, x: 0, y })
  }
}

// Keep the sampled launch through frame 16 (206 ms). The horizontal
// motion is already complete. All tails start with the same slope
// as frames 15–16 and reach the destination at zero velocity.
function textPath(dx: number, dy: number, landing?: SendLanding, alignY = 0) {
  const join = 16
  const last = tops.length - 1
  // Older standalone motion studies omit the setting for their baseline.
  const count = landing ? join + 1 : tops.length
  const path = tops.slice(0, count).map((top, i) => {
    const offset = i / last
    const x =
      dx * (1 - out((offset * sendTiming.flight) / sendTiming.horizontal))
    // Blend the measured baseline correction out during the first 100 ms.
    const remaining = Math.max(0, 1 - (offset * sendTiming.flight) / 100)
    const y = ((top - 40) / 85) * dy + alignY * remaining ** 2
    return { offset, x, y }
  })
  if (landing) {
    const start = join / last
    const height = ((tops[join] - 40) / 85) * dy
    for (let i = 1; i <= 100; i++) {
      const u = i / 100
      const ratio =
        landing === 'direct'
          ? (1 - u) ** 3 * (1 - 0.8 * u + 3.4 * u * u)
          : (1 - u) ** 2 * (1 - 1.8 * u - 2.4 * u * u)
      path.push({
        offset: start + (1 - start) * u,
        x: 0,
        y: height * ratio,
      })
    }
    if (landing === 'settle') settleTail(path)
  }
  return path.map(({ offset, x, y }) => ({
    offset,
    transform: 'translate(' + x + 'px,' + y + 'px)',
  }))
}

// Switch to 'over' to restore the foreground flight with the same aligned start.
const textFlightLayer: 'under' | 'over' = 'under'

// Fade the flying copy behind the collapsed editor. A fixed clip following
// the old editor outline cuts a notch out of wide bubbles on narrow screens.
function flightViewport(root: HTMLElement, frame: DOMRect, edgeY: number) {
  const viewport = document.createElement('div')
  viewport.className = 'send-viewport'
  const edge = edgeY - frame.top - root.clientTop
  const mask = `linear-gradient(to bottom,black ${edge-5}px,rgba(0,0,0,.42) ${edge+7}px,transparent ${edge+36}px)`
  Object.assign(viewport.style, {
    position: 'absolute', inset: '0', pointerEvents: 'none', zIndex: '1',
    maskImage: mask, webkitMaskImage: mask,
  })
  return viewport
}

// A presentation-only copy can cross the native scroll viewport on iOS.
// The actual entry reserves space and never expands the scroll range in flight.
export function liftText(
  list: HTMLElement,
  bubble: HTMLElement,
  start: DOMRect,
  oldBottom: number,
  done: () => void,
  reply?: ReturnType<typeof takeReply>,
  gap = 0,
  landing?: SendLanding,
  scroll = 0,
) {
  const root = list.closest<HTMLElement>('.chat')!
  const field = root.querySelector<HTMLTextAreaElement>('textarea')!
  const frame = root.getBoundingClientRect()
  const target = bubble.getBoundingClientRect()
  const shape = getComputedStyle(bubble)
  const editor = getComputedStyle(field)
  const zoom = target.width / parseFloat(shape.width)
  const mobile = onPhone()
  if (!zoom || !Number.isFinite(zoom) || (!mobile && target.height > frame.height * 0.65))
    return
  const shrink = reply || mobile
    ? 0
    : Math.max(0, start.height - parseFloat(editor.minHeight))
  const under = !mobile && !reply && textFlightLayer === 'under'
  const inset =
    parseFloat(editor.paddingLeft) - zoom * parseFloat(shape.paddingLeft)
  const x = Math.max(
    frame.left + 4,
    Math.min(start.left + inset, frame.right - target.width - 4),
  )
  const y = Math.min(start.top + 2, start.bottom - target.height + 12)
  // Match the centre of the first line box. The recorded desktop case
  // needs +3 px. Narrow panes use different padding and line heights.
  const sourceLine =
    start.top +
    parseFloat(editor.borderTopWidth) +
    parseFloat(editor.paddingTop) +
    parseFloat(editor.lineHeight) / 2
  const copyLine =
    y + zoom * (parseFloat(shape.paddingTop) + parseFloat(shape.lineHeight) / 2)
  // A tall preview (e.g. a code block) may extend well above the draft.
  // Correct small offsets only, without accelerating it by entire lines.
  const alignY = Math.min(6, Math.round(sourceLine - copyLine))
  const dx = x - target.left,
    dy = y - target.top - shrink
  const layer = document.createElement('div')
  layer.className = 'mine send-flight'
  layer.inert = true
  layer.setAttribute('aria-hidden', 'true')
  const copy = bubble.cloneNode(true) as HTMLElement
  copy.querySelectorAll('[id]').forEach((node) => node.removeAttribute('id'))
  copy.removeAttribute('data-media-id')
  Object.assign(layer.style, {
    position: 'absolute',
    pointerEvents: 'none',
    zIndex: under ? '1' : '3',
    left: (target.left - frame.left - root.clientLeft) / zoom + 'px',
    top: (target.top + shrink - frame.top - root.clientTop) / zoom + 'px',
    width: target.width / zoom + 'px',
    zoom: String(zoom),
  })
  copy.style.maxWidth = 'none'
  copy.style.height = reply ? '100%' : target.height / zoom + 'px'
  layer.style.height = target.height / zoom + 'px'
  copy.style.overflow = 'hidden'
  const meta = copy.querySelector<HTMLElement>('.meta')!
  layer.append(copy)
  // The copy is outside the feed's CSS container queries.
  if (!reply) copy.style.padding = shape.padding
  const host = under
    ? flightViewport(root, frame, start.top + shrink)
    : layer
  if (under) host.append(layer)
  const phone = mobile ? mobileFlight(root, layer, reply?.box ?? start, target, zoom, sendTiming.flight) : undefined
  if (!phone) root.append(host)
  if (phone) {
    // Lock wrapping to the actual message, including quote and rich text.
    // The only moving text comes from this bubble. Never fade a draft copy.
    Object.assign(copy.style, {
      width: '100%', height: '100%', padding: shape.padding, borderRadius: shape.borderRadius,
      fontSize: shape.fontSize, lineHeight: shape.lineHeight,
    })
    const morph = { duration: 240, delay: 16, fill: 'backwards' as const, easing: 'cubic-bezier(.333333,0,.666667,1)' }
    copy.animate([{ borderRadius: 24 / zoom + 'px' }, { borderRadius: shape.borderRadius }], morph)
    for (const item of copy.querySelectorAll<HTMLElement>(':scope > .md,:scope > .origin')) {
      const original = bubble.querySelector<HTMLElement>(item.matches('.md') ? ':scope > .md' : ':scope > .origin')!
      const bounds = original.getBoundingClientRect()
      item.style.width = bounds.width / zoom + 'px'
      if (item.matches('.md')) item.style.maxWidth = 'none'
      else item.style.maxWidth = '100%'
      const x = item.matches('.origin') ? reply?.tag.left : start.left + parseFloat(editor.paddingLeft)
      const y = item.matches('.origin') ? reply?.tag.top : start.top + 13
      if (x == null || y == null) continue
      const dx = (x - (reply?.box ?? start).left - bounds.left + target.left) / zoom
      const dy = (y - (reply?.box ?? start).top - bounds.top + target.top) / zoom
      const crop = item.matches('.md') ? Math.min(scroll, Math.max(0, bounds.height - start.height + 26)) / zoom : 0
      item.animate([
        { transform: 'translate(' + dx + 'px,' + (dy - crop) + 'px)', clipPath: 'inset(' + crop + 'px 0 0)' },
        { transform: 'none', clipPath: 'inset(0)' },
      ], morph)
    }
  }
  if (!reply && !phone)
    copy.animate(
      [
        { backgroundColor: 'color-mix(in srgb, var(--mine) 45%, transparent)' },
        { backgroundColor: 'var(--mine)' },
      ],
      {
        duration: sendTiming.background,
        easing: 'cubic-bezier(.22,.61,.36,1)',
      },
    )
  const motion = phone ? phone.motion : reply
    ? flyReply(layer, target, zoom, reply, sendTiming.flight)
    : layer.animate(textPath(dx / zoom, dy / zoom, landing, alignY / zoom), {
        duration: sendTiming.flight,
        easing: 'linear',
        fill: 'both',
      })
  if (under) host.animate([{ opacity: 0 }, { opacity: 1 }], {
    duration: 130, easing: 'ease-in-out',
  })
  revealStamp(meta)
  if (gap && !phone) softenFlight(layer)
  bubble.setAttribute('data-in-flight', '')
  const previous = bubble.closest('.entry')!.previousElementSibling
  const delta = previous
    ? oldBottom - previous.getBoundingClientRect().bottom - shrink
    : 0
  const moving: Animation[] = []
  // The textarea collapses on the main thread. Don't predict its height in
  // compositor keyframes: on a slow frame that shifts the history twice.
  // Lay out the feed at its final inset while the editor shrinks over it.
  const releaseInset = () => {
    if (shrink) list.style.removeProperty('--dock-h')
  }
  if (shrink) {
    const inset = Math.max(0, parseFloat(getComputedStyle(list).paddingBottom) - shrink)
    list.style.setProperty('--dock-h', inset + 'px')
    list.scrollTop = list.scrollHeight
  }
  if (phone ? delta !== 0 : delta > 0 && delta < frame.height) {
    const steps = rise.map((v, i) => {
      const p = i / (rise.length - 1)
      const progress = gap ? p * p * (3 - 2 * p) : (i ? v / 76 : 0)
      return {
        transform: 'translateY(' + delta * (1 - progress) / zoom + 'px)',
      }
    })
    for (const el of list.querySelectorAll<HTMLElement>('.entry,.date')) {
      if (
        el.contains(bubble) ||
        pinnedDate(list, el) ||
        el.getBoundingClientRect().bottom < frame.top - delta - gap
      )
        continue
      moving.push(phone ? moveHistory(el, delta / zoom) : el.animate(steps, { duration: sendTiming.history }))
    }
  }
  if (shrink && moving.length) moving[0].onfinish = releaseInset
  const cleanup = () => {
    if (!host.parentElement) return
    if (moving.length) moving[0].onfinish = null
    releaseInset()
    phone?.remove()
    host.remove()
    bubble.removeAttribute('data-in-flight')
    moving.forEach((a) => a.cancel())
    motion.onfinish = null
    motion.cancel()
    done()
    for (const name of ['wheel', 'touchstart', 'pointerdown'])
      list.removeEventListener(name, cleanup)
  }
  motion.onfinish = cleanup
  for (const name of ['wheel', 'touchstart', 'pointerdown'])
    list.addEventListener(name, cleanup, { passive: true })
  return cleanup
}
