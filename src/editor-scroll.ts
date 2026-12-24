// The textarea owns scrolling and selection. This track only mirrors it, and
// accepts pointer drags on desktop without shifting focus or moving the caret.
export function editorScroll(editor: HTMLTextAreaElement, track: HTMLElement) {
  const thumb = track.firstElementChild as HTMLElement
  const coarse = matchMedia('(pointer: coarse)')
  let timer = 0, frame = 0, grab = 0
  function draw() {
    frame = 0
    // Avoid forcing layout for a hidden scrollbar on every animated line.
    if (editor.style.overflowY === 'hidden') {
      if (!track.hidden) track.hidden = true
      return
    }
    const height = editor.clientHeight
    const full = editor.scrollHeight
    const range = full - height
    const hidden = range < 2 || !height
    if (track.hidden !== hidden) track.hidden = hidden
    if (track.hidden) return
    const size = Math.min(height, Math.max(24, height * height / full))
    const position = Math.min(1, Math.max(0, editor.scrollTop / range))
    track.style.height = height + 'px'
    thumb.style.height = size + 'px'
    thumb.style.transform = 'translateY(' + position * (height - size) + 'px)'
    if (coarse.matches) {
      track.dataset.active = ''
      clearTimeout(timer)
      timer = window.setTimeout(() => delete track.dataset.active, 900)
    }
  }
  function sync() {
    if (!frame) frame = requestAnimationFrame(draw)
  }
  function move(event: PointerEvent) {
    if (!track.hasPointerCapture(event.pointerId)) return
    const box = track.getBoundingClientRect()
    const span = box.height - thumb.getBoundingClientRect().height
    if (span > 0)
      editor.scrollTop = (event.clientY - box.top - grab) / span * (editor.scrollHeight - editor.clientHeight)
  }
  function down(event: PointerEvent) {
    if (event.button !== 0 || coarse.matches) return
    event.preventDefault()
    const box = thumb.getBoundingClientRect()
    grab = event.clientY >= box.top && event.clientY <= box.bottom
      ? event.clientY - box.top : box.height / 2
    track.setPointerCapture(event.pointerId)
    move(event)
  }
  function wheel(event: WheelEvent) {
    if (!event.deltaY || event.ctrlKey) return
    event.preventDefault()
    editor.scrollTop += event.deltaY * (event.deltaMode === 1 ? 22 : event.deltaMode === 2 ? editor.clientHeight : 1)
  }
  editor.addEventListener('scroll', sync)
  track.addEventListener('pointerdown', down)
  track.addEventListener('pointermove', move)
  track.addEventListener('wheel', wheel, { passive: false })
  return {
    sync,
    dispose() {
      clearTimeout(timer)
      cancelAnimationFrame(frame)
      editor.removeEventListener('scroll', sync)
      track.removeEventListener('pointerdown', down)
      track.removeEventListener('pointermove', move)
      track.removeEventListener('wheel', wheel)
    },
  }
}
