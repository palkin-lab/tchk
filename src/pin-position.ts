// A pin must never take space from the name, quota or action buttons.
// Read the live flex layout, including back/resize buttons and the user's zoom.
export function positionPin(head: HTMLElement) {
  const row = head.querySelector<HTMLElement>('.island-head')!
  const pin = head.querySelector<HTMLElement>(':scope > .pinned')
  const who = row.querySelector<HTMLElement>('.who')!
  const tools = row.querySelector<HTMLElement>('.chat-tools')!
  const quota = row.querySelector<HTMLElement>('.quota-block')
  if (!pin) return
  const label = pin.querySelector('b')!
  const layout = () => {
    const side = quota?.offsetWidth ? quota : tools
    const gap = Math.max(6, parseFloat(getComputedStyle(row).columnGap) || 0)
    const x = who.offsetLeft + who.offsetWidth + gap
    const width = side.offsetLeft - gap - x
    const height = who.offsetHeight
    // Reserve icon, separator, padding and the full translated counter.
    const min = Math.max(195, label.scrollWidth + 86)
    if (width < min || height < 40 || !who.offsetWidth) {
      pin.removeAttribute('data-inline')
      return
    }
    const px = (key: string, n: number) => {
      const v = n + 'px'
      if (pin.style.getPropertyValue(key) !== v) pin.style.setProperty(key, v)
    }
    px('--pin-left', x + row.offsetLeft)
    px('--pin-top', who.offsetTop + row.offsetTop)
    px('--pin-width', width)
    px('--pin-height', height)
    if (!pin.hasAttribute('data-inline')) pin.setAttribute('data-inline', '')
  }
  layout()
  // Changing rows also changes the observed feed inset. Commit after the
  // observer cycle, coalescing divider moves into a single layout per frame.
  let frame = 0
  const observer = new ResizeObserver(() => {
    if (frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      layout()
    })
  })
  for (const item of [row, who, tools, quota, label])
    if (item) observer.observe(item)
  return () => {
    observer.disconnect()
    cancelAnimationFrame(frame)
  }
}
