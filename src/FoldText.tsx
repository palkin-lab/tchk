import { tr } from './i18n.ts'
import { useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { ChevronDown } from 'lucide-react'

type Props = {
  id: string
  preview: string
  expanded: boolean
  expand: (value: boolean) => void
  onToggle: () => () => void
}

// Only mount this control for outgoing messages that have a shortened version.
export function FoldText({ id, preview, expanded, expand, onToggle }: Props) {
  const [closing, setClosing] = useState(false)
  const stop = useRef<(() => void) | null>(null)
  useLayoutEffect(() => {
    setClosing(false)
    return () => stop.current?.()
  }, [preview])

  function toggle(button: HTMLButtonElement) {
    const body = button.previousElementSibling as HTMLElement
    const feed = button.closest<HTMLElement>('.feed')
    if (!body || !feed) return
    const collapse = expanded && !closing
    const y = button.getBoundingClientRect().top
    const scrollStart = feed.scrollTop
    let stickToEnd = false
    const from = getComputedStyle(body).height
    const refresh = onToggle()
    stop.current?.()

    function anchor() {
      if (!button.isConnected || !feed?.clientHeight) return
      if (stickToEnd) feed.scrollTop = feed.scrollHeight
      else if (collapse)
        feed.scrollTop += Math.round(button.getBoundingClientRect().top - y)
    }
    function finish() {
      stop.current?.()
      flushSync(() => {
        expand(!collapse)
        setClosing(false)
      })
      anchor()
      refresh()
    }
    if (
      document.hidden ||
      matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      finish()
      return
    }

    // Keep the full text in the flow while closing. Measure the sanitized
    // preview at the current width, even if the panel has since been resized.
    let to: string
    if (collapse) {
      const probe = document.createElement('div')
      probe.className = 'md'
      probe.inert = true
      probe.style.cssText =
        'position:absolute;visibility:hidden;pointer-events:none'
      probe.style.width = getComputedStyle(body).width
      probe.innerHTML = preview
      body.after(probe)
      to = getComputedStyle(probe).height
      probe.remove()
      setClosing(true)
    } else {
      flushSync(() => {
        setClosing(false)
        expand(true)
      })
      to = getComputedStyle(body).height
      // The feed resumes following within 55px of the end. Apply this small
      // correction during the reveal, before ResizeObserver can snap it.
      stickToEnd = feed.scrollHeight - feed.clientHeight - scrollStart < 55
    }
    const motion = body.animate(
      { height: [from, to], overflow: ['clip', 'clip'] },
      {
        duration: 260,
        easing: 'cubic-bezier(.2,0,0,1)',
        fill: 'both',
        id: 'fold-text',
      },
    )
    feed.dataset.folding = id
    // Replacing the Markdown can briefly clamp scrollTop in WebKit.
    feed.scrollTop = scrollStart
    let frame = 0
    function follow() {
      anchor()
      frame = requestAnimationFrame(follow)
    }
    if (collapse || stickToEnd) frame = requestAnimationFrame(follow)
    stop.current = () => {
      if (feed.dataset.folding === id) delete feed.dataset.folding
      cancelAnimationFrame(frame)
      motion.onfinish = null
      motion.cancel()
      stop.current = null
    }
    motion.onfinish = finish
  }
  const open = expanded && !closing
  return (
    <button
      type="button"
      className="fold-text"
      aria-expanded={open}
      aria-controls={id}
      onClick={(e) => toggle(e.currentTarget)}
    >
      {open ? tr('collapse') : tr('readMore')}
      <ChevronDown aria-hidden="true" strokeWidth={2.5} />
    </button>
  )
}
