import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { paneMotion } from './fleet-drag'

// With x1=1/3, x2=2/3 the Bézier parameter is time (smoothstep).
const fade = {
  easing: 'cubic-bezier(.333333,0,.666667,1)',
  fill: 'both',
} as const
export type ExitBox = {
  left: number
  top: number
  width: number
  height: number
}
const layout = { ...paneMotion, id: 'fleet-layout' }

// The list is revealed by the moving chat on open. Both directions accelerate gently after the layout pass.
const reveal = {
  duration: 290,
  easing: 'cubic-bezier(.30,.18,.28,1)',
  id: 'sidebar-slide',
  fill: 'backwards' as const,
}
const slide = {
  duration: 260,
  easing: 'cubic-bezier(.30,.18,.28,1)',
  id: 'sidebar-slide',
  fill: 'backwards' as const,
}

const resize = {
  duration: 300,
  easing: 'cubic-bezier(.4,0,.2,1)',
  id: 'fleet-size',
}

function snapshotFeeds(root: HTMLElement) {
  for (const feed of root.querySelectorAll('.chat:not([hidden]) .feed'))
    feed.dispatchEvent(new Event('tchk-demo:before-resize'))
}

function bounds(root: HTMLElement) {
  const rects = new Map<HTMLElement, DOMRect>()
  for (const el of root.querySelectorAll<HTMLElement>(
    ':scope > aside, .fleet-bar > .fleet-island, .gridScroll',
  ))
    rects.set(el, el.getBoundingClientRect())
  return rects
}

type Geometry = Map<
  HTMLElement,
  {
    rect: DOMRect
    feedBox: DOMRect | undefined
    edges: Map<HTMLElement, number>
  }
>

// Keep the outer edge of each visible message anchored, including reversals.
// The incoming edge is on the left, the author's own edge on the right.
function messageEdges(pane: HTMLElement, frame: DOMRect) {
  const edges = new Map<HTMLElement, number>()
  // Entries are stacked in timeline order. Find the first visible message
  // without measuring every bubble above the viewport on each toggle.
  const bubbles = pane.querySelectorAll<HTMLElement>('.entry > article > .bubble')
  let lo = 0, hi = bubbles.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (bubbles[mid].getBoundingClientRect().bottom < frame.top) lo = mid + 1
    else hi = mid
  }
  for (let i = lo; i < bubbles.length; i++) {
    const bubble = bubbles[i]
    const rect = bubble.getBoundingClientRect()
    if (rect.top > frame.bottom) break
    const article = bubble.parentElement!
    edges.set(
      article,
      article.classList.contains('mine') ? rect.right : rect.left,
    )
  }
  return edges
}

function panes(root: HTMLElement): Geometry {
  const result: Geometry = new Map()
  for (const pane of root.querySelectorAll<HTMLElement>(
    '.chat:not([hidden])',
  )) {
    const rect = pane.getBoundingClientRect()
    const feedBox = pane.querySelector('.feed')?.getBoundingClientRect()
    result.set(pane, { rect, feedBox, edges: messageEdges(pane, rect) })
  }
  return result
}

// Interpolate the frames, never the pixels inside a chat. The expensive part
// (wrapping the history) has its final dimensions throughout the animation.
function movePanes(
  before: Geometry,
  running: Set<Animation>,
  timing: KeyframeAnimationOptions,
  parentShift = 0,
) {
  // Resolve draft wrapping before taking the destination measurements.
  for (const [pane, { rect }] of before) {
    if (!pane.inert && pane.getBoundingClientRect().width !== rect.width)
      pane.dispatchEvent(new Event('tchk:editor-width'))
  }
  const effects: [HTMLElement, Keyframe[]][] = []
  const scrollPositions = new Map<HTMLElement, number>()
  let travel = 0
  for (const [pane, { rect: from, feedBox, edges }] of before) {
    if (pane.inert) continue
    const to = pane.getBoundingClientRect()
    if (!to.width || !to.height || !from.width || !from.height) continue
    const dx = from.left - to.left - parentShift
    const dy = from.top - to.top
    const dw = from.width - to.width
    const dh = from.height - to.height
    if (!dx && !dy && !dw && !dh) continue
    travel = Math.max(
      travel,
      Math.abs(dx),
      Math.abs(dx + dw),
      Math.abs(dy),
      Math.abs(dy + dh),
    )
    // A pane crossing rows should travel above its neighbours, regardless of DOM order.
    const layer =
      timing === layout ? { zIndex: Math.round(Math.hypot(dx, dy)) + 1 } : {}
    effects.push([
      pane,
      [
        {
          ...layer,
          width: from.width + 'px',
          height: from.height + 'px',
          left: dx + 'px',
          top: dy + 'px',
        },
        {
          ...layer,
          width: to.width + 'px',
          height: to.height + 'px',
          left: '0px',
          top: '0px',
        },
      ],
    ])
    const viewport = pane.querySelector<HTMLElement>(
      ':scope > [data-slot="scroll-area"]',
    )
    const list = viewport?.querySelector<HTMLElement>('.feed')
    if (!viewport || !list || (!dw && !dh)) continue
    const box = viewport.getBoundingClientRect()
    const size = { width: box.width + 'px', height: box.height + 'px' }
    // A scrollbar at the final width would float in the middle of the pane.
    const scrollbar = viewport.querySelector<HTMLElement>(
      '[data-slot="scroll-area-scrollbar"]',
    )
    if (scrollbar)
      effects.push([
        scrollbar,
        [{ opacity: 0 }, { opacity: 0, offset: 0.85 }, { opacity: 1 }],
      ])
    const extra = feedBox ? Math.max(0, feedBox.width - box.width) : 0
    const bottom = list.scrollHeight - list.scrollTop - list.clientHeight < 55
    // Width/height and all offsets must be sampled by the same layout pass.
    // Composited transforms could outrun the divider when a paint was late.
    effects.push([
      viewport,
      [
        {
          ...size,
          left: (dw - extra) / 2 + 'px',
          top: (bottom ? dh : 0) + 'px',
        },
        { ...size, left: '0px', top: '0px' },
      ],
    ])
    const stream = list.querySelector<HTMLElement>('.stream')
    if (!stream || !dw) continue
    const scale = Number(stream.style.zoom) || 1
    if (feedBox && extra > 0) {
      if (timing === reveal || timing === slide) scrollPositions.set(list, list.scrollTop)
      // Preserve enough room for both edges of a shrinking list. Only the
      // viewport changes size when the animation ends, never the text column.
      const column = { width: getComputedStyle(stream).width }
      // Commit both axes together for a tile that changes rows and columns.
      const previous = {
        width: feedBox.width + 'px',
        height: feedBox.height + 'px',
        top: (bottom ? box.height - feedBox.height : 0) + 'px',
      }
      effects.push(
        [stream, [column, column]],
        [
          list,
          [
            { ...previous, left: '0px' },
            { ...previous, left: -extra / 2 + 'px' },
          ],
        ],
      )
    }
    const centreShift = from.left - to.left + dw / 2
    for (const [article, end] of messageEdges(pane, to)) {
      const start = edges.get(article)
      if (start == null) continue
      const shift = (start - end - centreShift) / scale
      if (Math.abs(shift) > 0.1)
        effects.push([article, [{ left: shift + 'px' }, { left: '0px' }]])
    }
  }
  // A direct switch between enlarged panes moves the divider twice as far.
  // Give all panes the same clock so their edges stay together.
  const motion =
    timing === resize && travel > 600
      ? { ...resize, duration: 380, easing: 'cubic-bezier(.3,.08,.4,1)' }
      : timing
  for (const [el, frames] of effects)
    running.add(el.animate(frames, { ...motion, fill: 'backwards' }))
  // WebKit sometimes clamps scrollTop to the shorter history while applying
  // the temporary wider frame. Restore the final anchor before the first paint.
  for (const [list, top] of scrollPositions)
    if (list.scrollTop !== top) list.scrollTop = top
}

export function useWorkspaceMotion(
  root: RefObject<HTMLElement | null>,
  enabled: boolean,
  setVisible: (visible: boolean) => void,
  grid: RefObject<HTMLElement | null>,
  setFocus: (key: string) => void,
  single: boolean,
) {
  const animations = useRef(new Set<Animation>())
  const fades = useRef(new Map<HTMLElement, Animation>())
  const [departures, setDepartures] = useState(new Map<string, ExitBox>())
  function clearMotion() {
    cancel()
    for (const a of fades.current.values()) a.cancel()
    fades.current.clear()
    setDepartures((prev) => (prev.size ? new Map() : prev))
  }
  function cancel() {
    for (const a of animations.current) a.cancel()
    animations.current.clear()
  }
  useLayoutEffect(() => {
    const preference = matchMedia('(prefers-reduced-motion: reduce)')
    preference.addEventListener('change', clearMotion)
    window.addEventListener('resize', clearMotion)
    return () => {
      preference.removeEventListener('change', clearMotion)
      window.removeEventListener('resize', clearMotion)
      clearMotion()
    }
  }, [enabled, single])

  function track(running: Set<Animation>) {
    for (const a of running) a.oncancel = a.onfinish = () => running.delete(a)
  }

  function changeGrid(
    commit: () => void,
    timing: KeyframeAnimationOptions,
    key?: string,
  ) {
    const host = grid.current
    if (!host) return commit()
    const before = panes(host)
    const target = key
      ? Array.from(host.querySelectorAll<HTMLElement>('[data-pane]')).find(
          (el) => el.dataset.pane === key,
        )
      : undefined
    const exiting = target && !target.hidden && !target.inert
    const opacity =
      target && !target.hidden ? Number(getComputedStyle(target).opacity) : 0
    const frame = target && before.get(target)?.rect
    const origin = host.getBoundingClientRect()
    for (const pane of before.keys())
      for (const effect of pane.getAnimations())
        if (effect.id === 'reorder-pane') effect.cancel()
    // Cancel the previous transforms before measuring scroll anchors in layout pixels.
    cancel()
    snapshotFeeds(host)
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return commit()
    const running = animations.current
    // Commit the final grid once, before the next paint. Measure before starting any animation.
    host.dataset.sizing = ''
    try {
      if (target) {
        fades.current.get(target)?.cancel()
        fades.current.delete(target)
      }
      flushSync(() => {
        if (target && key)
          setDepartures((prev) => {
            const next = new Map(prev)
            if (frame && exiting)
              next.set(key, {
                left: frame.left - origin.left,
                top: frame.top - origin.top,
                width: frame.width,
                height: frame.height,
              })
            else next.delete(key)
            return next
          })
        commit()
      })
      movePanes(before, running, timing)
      if (target && key) {
        const animation = target.animate(
          [{ opacity }, { opacity: exiting ? 0 : 1 }],
          {
            ...fade,
            duration: exiting ? 220 : 360,
            id: exiting ? 'fleet-exit' : 'fleet-enter',
          },
        )
        fades.current.set(target, animation)
        animation.onfinish = () => {
          if (fades.current.get(target) !== animation) return
          fades.current.delete(target)
          if (exiting)
            flushSync(() =>
              setDepartures((prev) => {
                const next = new Map(prev)
                next.delete(key)
                return next
              }),
            )
          animation.cancel()
        }
      }
      track(running)
    } finally {
      delete host.dataset.sizing
    }
  }

  function slideSidebar(visible: boolean) {
    const host = root.current

    if (
      !enabled ||
      !host ||
      matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      cancel()
      if (enabled && host) snapshotFeeds(host)
      setVisible(visible)
      return
    }
    // On reversal start from the current visual position, not the previous endpoint.
    const before = bounds(host)
    const cards = panes(host)
    const sidebar = host.querySelector<HTMLElement>(':scope > aside')
    const previous = sidebar && getComputedStyle(sidebar)
    const clip = previous?.clipPath
    const opacity = previous?.opacity
    const timing = visible ? reveal : slide
    cancel()
    snapshotFeeds(host)
    flushSync(() => setVisible(visible))
    const after = bounds(host)
    const running = animations.current
    for (const [el, rect] of after) {
      const from = before.get(el)
      if (!from?.width || !rect.width) continue
      if (el === sidebar) {
        const opening = visible && from.right <= 0.1
        const distance = opening ? -45 : from.left - rect.left
        const start: Keyframe = {
          transform: `translateX(${distance}px)`,
          visibility: 'visible',
        }
        const end: Keyframe = {
          transform: 'translateX(0px)',
          visibility: 'visible',
        }
        // Match the clip edge to the chat even on an interrupted reveal.
        // Leave room for the glass shadow at the sides and along the top.
        if (opening || (clip && clip !== 'none')) {
          start.clipPath = opening
            ? `inset(-20px ${rect.right + distance}px -20px -20px)`
            : clip
          start.opacity = opening ? 0.7 : opacity
          end.clipPath = `inset(-20px ${visible ? -7 : 0}px -20px -20px)`
          end.opacity = 1
        }
        running.add(el.animate([start, end], timing))
        continue
      }
      const dx = from.left - rect.left
      const stream = el.matches('.gridScroll')
      // Let the trailing pane follow the right edge as the list opens.
      // Preserve actual scroll containers when the panel has overflow.
      const overflow =
        stream &&
        el.scrollWidth <= el.clientWidth &&
        el.scrollHeight <= el.clientHeight
          ? { overflow: 'visible' }
          : {}
      if (stream) movePanes(cards, running, timing, dx)
      if (!dx) continue
      running.add(
        el.animate(
          stream
            ? [
                { ...overflow, left: dx + 'px' },
                { ...overflow, left: '0px' },
              ]
            : [
                { transform: 'translateX(' + dx + 'px)' },
                { transform: 'translateX(0px)' },
              ],
          timing,
        ),
      )
    }
    track(running)
  }
  return {
    slideSidebar,
    departures,
    changeFleet: (key: string, commit: () => void) =>
      changeGrid(commit, layout, key),
    resizeFleet: (key: string) => changeGrid(() => setFocus(key), resize),
    arrangeFleet: (commit: () => void) => changeGrid(commit, layout),
  }
}
