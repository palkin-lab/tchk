// The browser normally moves the dock with the viewport. Only interpolate
// a large single-step recovery of the space occupied by the keyboard.
export function keyboardMotion(feed: HTMLElement, dock: HTMLElement | null) {
  if (!dock) return { resize() {}, dispose() {} }
  const allowed = matchMedia(
    '(pointer: coarse) and (max-width: 767px) and (prefers-reduced-motion: no-preference)',
  )
  let height = feed.clientHeight,
    width = feed.clientWidth
  let baseline = height
  let focused = dock.contains(document.activeElement)
  let blurred = -Infinity
  let animations: Animation[] = []
  let frame = 0
  function cancel() {
    cancelAnimationFrame(frame)
    for (const a of animations) a.cancel()
    animations = []
  }
  function enter(event: FocusEvent) {
    if (!(event.target instanceof HTMLTextAreaElement)) return
    cancel()
    if (performance.now() - blurred > 800) baseline = height
    focused = true
  }
  function leave(event: FocusEvent) {
    if (!(event.target instanceof HTMLTextAreaElement)) return
    focused = false
    blurred = performance.now()
  }
  dock.addEventListener('focusin', enter)
  dock.addEventListener('focusout', leave)
  window.addEventListener('pointerdown', cancel, true)
  return {
    resize(following: boolean) {
      const next = feed.clientHeight
      if (next === height && feed.clientWidth === width) return
      const delta = next - height
      const wasOpen = baseline - height >= 100
      const rotated = width !== feed.clientWidth
      width = feed.clientWidth
      height = next
      if (
        rotated ||
        !allowed.matches ||
        (window.visualViewport?.scale ?? 1) !== 1 ||
        (!focused && performance.now() - blurred > 800)
      ) {
        cancel()
        baseline = next
        return
      }
      if (delta < 0) cancel()
      if (!wasOpen || delta < 100) return
      baseline = next
      cancel()
      // Reading history is anchored to the top, only the dock moves there.
      for (const el of [dock, following && feed.parentElement]) {
        if (el)
          animations.push(
            el.animate(
              [
                { transform: 'translate3d(0,' + -delta + 'px,0)' },
                { transform: 'translate3d(0,0,0)' },
              ],
              {
                duration: 210,
                easing: 'cubic-bezier(.3,.14,.28,1)',
                id: 'keyboard-close',
              },
            ),
          )
      }
      for (const a of animations) {
        a.pause()
        a.currentTime = 0
      }
      // WebKit may schedule two play() calls at different instants.
      frame = requestAnimationFrame((now) => {
        const start = document.timeline.currentTime ?? now
        for (const a of animations) a.startTime = start
      })
    },
    dispose() {
      cancel()
      dock.removeEventListener('focusin', enter)
      dock.removeEventListener('focusout', leave)
      window.removeEventListener('pointerdown', cancel, true)
    },
  }
}
