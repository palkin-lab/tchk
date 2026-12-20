import { sendTiming } from './send-motion'

// Measure at the same fractional width as the input, with no scrollbar.
// Never reset the focused textarea to one row or use its animated height
// to decide how many lines the user has typed.
export function editorHeight(editor: HTMLTextAreaElement) {
  const probe = editor.cloneNode(false) as HTMLTextAreaElement
  probe.removeAttribute('id')
  probe.removeAttribute('name')
  probe.removeAttribute('placeholder')
  probe.inert = true
  probe.style.cssText =
    'position:absolute;visibility:hidden;left:0;top:0;height:0;overflow:hidden;pointer-events:none'
  let width = 0,
    target = 0,
    frame = 0,
    fits = true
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
    width = rect.width
    probe.value = editor.value
    editor.parentElement!.append(probe)
    const full = probe.scrollHeight + probe.offsetHeight - probe.clientHeight
    const next = Math.min(full, parseFloat(getComputedStyle(probe).maxHeight))
    probe.remove()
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
    editor.style.overflowY = 'hidden'
    editor.addEventListener('scroll', pinTop)
    function step(now: number) {
      const t = Math.max(0, Math.min(1, (now - start) / duration))
      editor.style.height = next + (from - next) * (1 - t) ** 3 + 'px'
      if (t < 1) frame = requestAnimationFrame(step)
      else stop()
      caret()
    }
    step(start)
  }
  let resize = 0
  const observer = new ResizeObserver(() => {
    // Defer width-driven reflow until WebKit has finished measuring the dock.
    const nextWidth = editor.getBoundingClientRect().width
    if (resize || width === nextWidth) return
    // An empty composer cannot wrap. Avoid inserting and measuring a clone
    // for every frame of a panel resize.
    if (!editor.value && target && width && nextWidth) {
      width = nextWidth
      return
    }
    resize = requestAnimationFrame(() => {
      resize = 0
      if (width !== editor.getBoundingClientRect().width) fit(false)
    })
  })
  observer.observe(editor)
  return {
    fit: (sending: boolean, immediate = false) => fit(!immediate, sending),
    dispose() {
      cancelAnimationFrame(resize)
      observer.disconnect()
      stop()
    },
  }
}
