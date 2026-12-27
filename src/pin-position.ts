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
    // Compute available space independently of any previous pin reservation.
    const available = side.offsetLeft - gap - who.offsetLeft
    const height = who.offsetHeight
    const min = Math.max(206, label.scrollWidth + 86)
    const identity = who.querySelector<HTMLElement>('.identity')!
    const name = identity.querySelector<HTMLElement>('strong')!
    const chrome = who.offsetWidth - identity.offsetWidth
    const keep = Math.max(
      238,
      chrome +
        name.scrollWidth +
        (identity.querySelector('.model-tag') ? 204 : 10),
    )
    const width = Math.min(
      Math.round(row.clientWidth * 0.4),
      available - keep - gap,
    )
    if (width < min || height < 40 || !who.offsetWidth) {
      row.style.removeProperty('--pin-reserve')
      pin.removeAttribute('data-inline')
      return
    }
    const x = side.offsetLeft - gap - width
    row.style.setProperty('--pin-reserve', width + gap + 'px')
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
    row.style.removeProperty('--pin-reserve')
    observer.disconnect()
    cancelAnimationFrame(frame)
  }
}
