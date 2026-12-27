// iOS can resize and pan the visible area without changing 100dvh.
// One listener for the whole workspace, regardless of the number of chats.
export function trackChatViewport(root: HTMLElement) {
  const viewport = window.visualViewport
  if (!viewport) return
  let frame = 0
  function reset() {
    root.style.removeProperty('--keyboard-top')
    root.style.removeProperty('--keyboard-height')
    root.removeAttribute('data-keyboard')
  }
  function update() {
    frame = 0
    if (!viewport || document.hidden || viewport.height <= 0) return
    // Leave pinch zoom to the browser. Retain the pre-zoom geometry.
    if (Math.abs(viewport.scale - 1) > 0.01) return
    if (window.innerHeight - viewport.height < 100) {
      if (root.hasAttribute('data-keyboard')) reset()
      return
    }
    root.style.setProperty(
      '--keyboard-top',
      Math.max(0, viewport.offsetTop) + 'px',
    )
    root.style.setProperty('--keyboard-height', viewport.height + 'px')
    root.setAttribute('data-keyboard', '')
  }
  function queue() {
    if (!frame) frame = requestAnimationFrame(update)
  }
  update()
  viewport.addEventListener('resize', queue)
  viewport.addEventListener('scroll', queue)
  window.addEventListener('resize', queue)
  window.addEventListener('pageshow', queue)
  document.addEventListener('visibilitychange', queue)
  return () => {
    cancelAnimationFrame(frame)
    viewport.removeEventListener('resize', queue)
    viewport.removeEventListener('scroll', queue)
    window.removeEventListener('resize', queue)
    window.removeEventListener('pageshow', queue)
    document.removeEventListener('visibilitychange', queue)
    reset()
  }
}
