import { editorScroll } from './editor-scroll'
import { sendTiming } from './send-motion'

// Measure at the same fractional width as the input, with no scrollbar.
// Never reset the focused textarea to one row or use its animated height
// to decide how many lines the user has typed.
export function editorHeight(editor: HTMLTextAreaElement, track: HTMLElement) {
  const scrollbar = editorScroll(editor, track)
  const probe = editor.cloneNode(false) as HTMLTextAreaElement
  probe.removeAttribute('id')
  probe.removeAttribute('name')
  probe.removeAttribute('placeholder')
  probe.inert = true
  probe.setAttribute('aria-hidden', 'true')
  probe.tabIndex = -1
  probe.style.cssText =
    'position:absolute;visibility:hidden;left:0;top:0;height:0;overflow:hidden;pointer-events:none;contain:strict'
  let width = 0,
    target = 0,
    frame = 0,
    fits = true,
    previous = '',
    minimum = 0,
    maximum = 0
  function caret() {
    if (fits) editor.scrollTop = 0
    else if (editor.selectionStart === editor.value.length)
      editor.scrollTop = editor.scrollHeight
  }
  function stop() {
    cancelAnimationFrame(frame)
    editor.removeEventListener('scroll', pinTop)
    editor.style.overflowY = ''
  }
  function pinTop() {
    if (fits && editor.scrollTop) editor.scrollTop = 0
  }
  function fit(typing: boolean, sending = false) {
    const rect = editor.getBoundingClientRect()
    if (!rect.width) return
    const animate =
      typing &&
      width === rect.width &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches &&
      !document.hidden
    scrollbar.sync()
    const value = editor.value
    const stable = typing && !sending && rect.width === width && target > 0
    const overflow = stable && editor.scrollHeight > editor.clientHeight + 1
    // Appending cannot shrink an already fitting draft. Deletions and
    // replacements on a single line cannot make the field any shorter.
    if (stable && Math.abs(rect.height - target) < 1 &&
        (overflow ? target === maximum : target === minimum ||
          (fits && previous.length > 0 && value.length > previous.length && value.startsWith(previous)))) {
      fits = !overflow
      previous = fits ? value : ''
      caret()
      return
    }
    let full: number
    if (overflow) {
      // The real textarea exposes the complete line height when overflowing.
      full = editor.scrollHeight + editor.offsetHeight - editor.clientHeight
    } else {
      // A taller box masks contraction. Only probe ambiguous edits, initial
      // layout, width changes and programmatic resets.
      // Reuse the same inert node. Reattaching it for every Backspace
      // can invalidate styles across all the open conversations.
      if (!probe.parentNode) editor.parentElement!.append(probe)
      probe.value = value
      const css = getComputedStyle(probe)
      minimum = parseFloat(css.minHeight)
      maximum = parseFloat(css.maxHeight)
      full = probe.scrollHeight + probe.offsetHeight - probe.clientHeight
      probe.value = ''
    }
    width = rect.width
    const next = Math.min(full, maximum)
    previous = full <= next ? value : ''
    fits = full <= next
    if (animate && target === next) {
      caret()
      return
    }
    stop()
    target = next
    const from = rect.height
    if (!animate || Math.abs(from - next) < 1) {
      editor.style.height = next + 'px'
      caret()
      return
    }
    const duration = sending && !editor.value ? sendTiming.collapse : 180
    const start = performance.now()
    // Keep the first height write out of the input event. The existing
    // scroll listener pins a short draft while the editor catches up.
    if (fits && editor.scrollTop) editor.scrollTop = 0
    editor.style.overflowY = 'hidden'
    editor.addEventListener('scroll', pinTop)
    function step(now: number) {
      const t = Math.max(0, Math.min(1, (now - start) / duration))
      editor.style.height = next + (from - next) * (1 - t) ** 3 + 'px'
      if (t < 1) frame = requestAnimationFrame(step)
      else { stop(); scrollbar.sync() }
      if (!fits || t === 1) caret()
    }
    frame = requestAnimationFrame(step)
  }
  const pane = editor.closest<HTMLElement>('.chat')
  // The grid has its final width immediately before its visual transition.
  // Fit a non-empty draft here so a slow frame cannot leave the old line
  // count on screen until after the 500 ms pane animation.
  const fitGrid = () => {
    if (editor.value && width !== editor.getBoundingClientRect().width) fit(false)
  }
  pane?.addEventListener('tchk:editor-width', fitGrid)
  let resize = 0
  let waiting: Animation | undefined
  let disposed = false
  function queueResize() {
    if (disposed || resize || waiting) return
    resize = requestAnimationFrame(() => {
      resize = 0
      // A moving divider changes width on every frame. Fit the unchanged
      // draft once at the settled width. New input still calls fit directly.
      const move = pane?.getAnimations().find((a) =>
        (a.id === 'fleet-layout' || a.id === 'fleet-size' || a.id === 'sidebar-slide') &&
        (a.playState === 'running' || a.pending))
      if (move) {
        waiting = move
        const resume = () => {
          waiting = undefined
          queueResize()
        }
        void move.finished.then(resume, resume)
        return
      }
      if (width !== editor.getBoundingClientRect().width) fit(false)
    })
  }
  const observer = new ResizeObserver(() => {
    // Defer width-driven reflow until WebKit has finished measuring the dock.
    const nextWidth = editor.getBoundingClientRect().width
    if (resize) return
    if (width === nextWidth) {
      // A shorter pane may change the caption cap without changing its width.
      if (editor.value && editor.style.overflowY !== 'hidden') scrollbar.sync()
      return
    }
    // An empty composer cannot wrap. Avoid inserting and measuring a clone
    // for every frame of a panel resize.
    if (!editor.value && target && width && nextWidth) {
      width = nextWidth
      return
    }
    queueResize()
  })
  observer.observe(editor)
  return {
    fit: (sending: boolean, immediate = false) => fit(!immediate, sending),
    dispose() {
      disposed = true
      pane?.removeEventListener('tchk:editor-width', fitGrid)
      cancelAnimationFrame(resize)
      observer.disconnect()
      probe.remove()
      scrollbar.dispose()
      stop()
    },
  }
}
