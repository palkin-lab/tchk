import { tr } from './i18n.ts'
import {
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type MouseEvent,
  type PointerEvent,
} from 'react'
import { createPortal } from 'react-dom'
import type { Ev } from './matrix'
import { copyInline } from './code-copy'
import './message-menu.css'

type Anchor = {
  event: Ev
  bubble: HTMLElement
  x: number
  y: number
  touch: boolean
  photo?: string
}

// Let links, scrolling code/tables, and native media controls keep their tools.
const native =
  'a, pre, table, audio, .voice-seek, video, input, textarea, [role=slider]'
function inlineCode(target: Element) {
  if (target.closest('a, pre, button')) return null
  return target.closest<HTMLElement>('.bubble .md code:not([data-truncated])')
}
export function useMessageMenu(visible: boolean) {
  const [anchor, set] = useState<Anchor>()
  const hold = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const origin = useRef({ x: 0, y: 0 })
  const held = useRef(false)
  const snippet = useRef<{ code: HTMLElement; pointer: number } | null>(null)
  function cancel() {
    if (snippet.current) {
      delete snippet.current.code.dataset.copyReady
      snippet.current = null
    }
    clearTimeout(hold.current)
    hold.current = undefined
  }
  useLayoutEffect(() => {
    if (!visible) {
      set(undefined)
      return
    }
    window.addEventListener('blur', cancel)
    document.addEventListener('scroll', cancel, true)
    document.addEventListener('visibilitychange', cancel)
    return () => {
      cancel()
      window.removeEventListener('blur', cancel)
      document.removeEventListener('scroll', cancel, true)
      document.removeEventListener('visibilitychange', cancel)
    }
  }, [visible])
  function open(
    event: Ev,
    target: Element,
    x: number,
    y: number,
    touch: boolean,
  ) {
    cancel()
    const bubble = target
      .closest('article[data-id]')
      ?.querySelector<HTMLElement>(':scope > .bubble')
    if (!bubble?.isConnected || bubble.hasAttribute('data-in-flight')) return
    const photo = target
      .closest('.picture')
      ?.closest<HTMLElement>('[data-media-id]')?.dataset.mediaId
    set({ event, bubble, x, y, touch, photo })
  }
  function timestamp(event: Ev, el: HTMLElement) {
    const box = el.getBoundingClientRect()
    open(
      event,
      el,
      box.left,
      box.bottom,
      matchMedia('(pointer: coarse)').matches,
    )
  }
  function handlers(event: Ev) {
    return {
      onContextMenu(e: MouseEvent<HTMLElement>) {
        const target = e.target as Element
        if (inlineCode(target) && (snippet.current || held.current ||
            (e.nativeEvent as globalThis.PointerEvent).pointerType === 'touch')) {
          e.preventDefault()
          return
        }
        if (target.closest(native) || window.getSelection()?.toString()) return
        e.preventDefault()
        const touch =
          (e.nativeEvent as globalThis.PointerEvent).pointerType === 'touch' ||
          hold.current !== undefined
        if (held.current) return
        if (touch) held.current = true
        if (!e.clientX && !e.clientY) timestamp(event, target as HTMLElement)
        else open(event, target, e.clientX, e.clientY, touch)
      },
      onKeyDown(e: React.KeyboardEvent<HTMLElement>) {
        if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
          if ((e.target as Element).closest(native)) return
          e.preventDefault()
          timestamp(event, e.target as HTMLElement)
        }
      },
      onPointerDown(e: PointerEvent<HTMLElement>) {
        cancel()
        held.current = false
        const target = e.target as Element
        const code = e.pointerType === 'touch' ? inlineCode(target) : null
        if (
          e.pointerType !== 'touch' ||
          !e.isPrimary ||
          (!code && target.closest(native)) ||
          !target.closest('.bubble') ||
          window.getSelection()?.toString()
        )
          return
        const { clientX: x, clientY: y } = e
        origin.current = { x, y }
        if (code) snippet.current = {code, pointer: e.pointerId}
        hold.current = setTimeout(() => {
          if (document.hidden || window.getSelection()?.toString())
            return cancel()
          if (code) {
            if (!code.isConnected) return cancel()
            code.dataset.copyReady = ''
            return
          }
          held.current = true
          open(event, target, x, y, true)
        }, 420)
      },
      onPointerMove(e: PointerEvent<HTMLElement>) {
        if (
          hold.current !== undefined &&
          Math.hypot(
            e.clientX - origin.current.x,
            e.clientY - origin.current.y,
          ) >= 8
        )
          cancel()
      },
      onPointerUp(e: PointerEvent<HTMLElement>) {
        const pick = snippet.current
        if (pick && pick.pointer === e.pointerId && pick.code.hasAttribute('data-copy-ready') &&
            Math.hypot(e.clientX - origin.current.x, e.clientY - origin.current.y) < 8 &&
            !document.hidden && !window.getSelection()?.toString()) {
          held.current = true
          void copyInline(pick.code)
        }
        cancel()
      },
      onPointerCancel: cancel,
      onClickCapture(e: MouseEvent<HTMLElement>) {
        // iOS can also deliver a click on the photo when the finger lifts.
        if (held.current && e.detail) {
          held.current = false
          e.preventDefault()
          e.stopPropagation()
        }
      },
    }
  }
  return { anchor, handlers, timestamp, close: () => set(undefined) }
}

export function MessageMenu({
  anchor,
  close,
  reactions,
  children,
}: {
  anchor: Anchor
  close: () => void
  reactions?: ReactNode
  children: ReactNode
}) {
  const menu = useRef<HTMLDivElement>(null)
  const preview = useRef<HTMLDivElement>(null)
  const dim = useRef<HTMLDivElement>(null)
  const [closing, setClosing] = useState(false)
  const tapped = useRef(false)
  const dismiss = useRef(close)
  dismiss.current = close
  const { bubble, touch } = anchor
  const workspace = bubble.closest<HTMLElement>('.workspace')
  const desktop = !touch && !workspace?.classList.contains('narrow')
  const mine = !!bubble.closest('.mine')
  useLayoutEffect(() => {
    const node = menu.current
    const sample = preview.current
    const backdrop = dim.current
    if (!node || !backdrop) return
    const box = bubble.getBoundingClientRect()
    if (sample) {
      // Keep the scroll container interactive, but never activate copied links,
      // buttons or media. The real message remains in the feed.
      const copy = bubble.cloneNode(true) as HTMLElement
      copy.inert = true
      copy.querySelectorAll('.voice-message audio').forEach((el) => el.remove())
      copy.querySelectorAll('audio,video').forEach((el) => {
        el.replaceWith(
          document.createTextNode(
            el.tagName === 'AUDIO' ? tr('voiceMessage') : tr('video'),
          ),
        )
      })
      copy.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'))
      copy.style.translate = 'none'
      copy.style.width = box.width + 'px'
      copy.style.maxWidth = '100%'
      sample.replaceChildren(copy)
    }
    const options = node.querySelector<HTMLElement>('.message-options')!
    const strip = node.querySelector<HTMLElement>('.message-reactions')
    function place() {
      if (!node || !backdrop) return
      const v = window.visualViewport
      const safe = getComputedStyle(backdrop)
      const left = (v?.offsetLeft ?? 0) + parseFloat(safe.paddingLeft)
      const top = (v?.offsetTop ?? 0) + parseFloat(safe.paddingTop)
      const w =
        (v?.width ?? innerWidth) -
        parseFloat(safe.paddingLeft) -
        parseFloat(safe.paddingRight)
      const h =
        (v?.height ?? innerHeight) -
        parseFloat(safe.paddingTop) -
        parseFloat(safe.paddingBottom)
      node.style.maxWidth = w + 'px'
      node.style.maxHeight = h + 'px'
      if (desktop) {
        options.style.maxHeight =
          Math.max(0, h - (strip?.offsetHeight ?? 0)) + 'px'
        node.style.left =
          Math.max(left, Math.min(anchor.x + 3, left + w - node.offsetWidth)) +
          'px'
        node.style.top =
          Math.max(top, Math.min(anchor.y + 3, top + h - node.offsetHeight)) +
          'px'
        return
      }
      if (!sample) return
      // Reserve a tap target beside the list even on a 320px screen.
      options.style.maxWidth = Math.max(0, w - 44) + 'px'
      const gap = parseFloat(getComputedStyle(node).rowGap)
      const space = h - gap - (strip ? strip.offsetHeight + gap : 0)
      // Only unusually short windows or photo albums need a scrolling list.
      options.style.maxHeight = Math.max(54, space - 60) + 'px'
      const width = node.offsetWidth,
        height = node.offsetHeight
      const x = touch ? (mine ? box.right - width : box.left) : anchor.x + 3
      const y = touch ? box.top - sample.offsetTop : anchor.y + 3
      const spare = Math.max(0, 44 - (width - options.offsetWidth))
      const minX = left + (mine ? spare : 0)
      const maxX = left + w - width - (mine ? 0 : spare)
      node.style.left = Math.max(minX, Math.min(x, maxX)) + 'px'
      node.style.top = Math.max(top, Math.min(y, top + h - height)) + 'px'
    }
    place()
    if (sample && sample.scrollHeight > sample.clientHeight) {
      sample.scrollTop = Math.max(
        0,
        anchor.y - box.top - sample.clientHeight / 2,
      )
    }
    // Insets can change after the window resize event during rotation.
    // Observe the content box inside the backdrop's safe-area padding.
    const bounds = new ResizeObserver(place)
    bounds.observe(backdrop)
    node.focus({ preventScroll: true })
    const hide = () => dismiss.current()
    const outside = (event: Event) => {
      if (!node.contains(event.target as Node) && event.target !== backdrop)
        hide()
    }
    const viewport = visualViewport
    viewport?.addEventListener('resize', place)
    viewport?.addEventListener('scroll', place)
    window.addEventListener('resize', place)
    window.addEventListener('blur', hide)
    window.addEventListener('popstate', hide)
    if (!touch) document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside, true)

    return () => {
      bounds.disconnect()
      viewport?.removeEventListener('resize', place)
      viewport?.removeEventListener('scroll', place)
      window.removeEventListener('resize', place)
      window.removeEventListener('blur', hide)
      window.removeEventListener('popstate', hide)
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside, true)
    }
  }, [anchor, desktop])
  useLayoutEffect(() => {
    const node = menu.current
    const backdrop = dim.current
    if (!closing || !workspace || !node || !backdrop) return

    // Start at the current frame even if the opening animation is still running.
    const timing = {
      duration: 180,
      easing: 'ease-out',
      fill: 'forwards',
    } as const
    const fade = (el: Element, shrink: boolean) => {
      const { opacity, transform } = getComputedStyle(el)
      return el.animate(
        shrink
          ? [
              { opacity, transform },
              { opacity: 0, transform: 'scale(0.94)' },
            ]
          : [{ opacity }, { opacity: 0 }],
        timing,
      )
    }
    const animations = [
      fade(backdrop, false),
      ...Array.from(node.children, (el) => fade(el, el !== preview.current)),
    ]
    for (const pane of workspace.querySelectorAll(
      ':scope > :is(.right, aside, .tab-bar)',
    )) {
      const { filter } = getComputedStyle(pane)
      if (filter !== 'none') {
        animations.push(
          pane.animate([{ filter }, { filter: 'blur(0px)' }], timing),
        )
      }
    }
    const finish = () => dismiss.current()
    animations[0].onfinish = finish
    // A suspended WebView may cancel the finish event.
    const fallback = window.setTimeout(finish, timing.duration + 120)
    return () => {
      clearTimeout(fallback)
      for (const animation of animations) {
        animation.onfinish = null
        animation.cancel()
      }
    }
  }, [closing, workspace])
  if (!workspace) return null
  // Lifting the finger after a long press can synthesize a click on the
  // newly mounted overlay. Only accept a fresh tap or keyboard activation.
  const overlayHandlers = {
    onPointerDownCapture: () => {
      tapped.current = true
    },
    onClickCapture: (e: MouseEvent<HTMLElement>) => {
      if (closing || (touch && e.detail && !tapped.current)) {
        e.preventDefault()
        e.stopPropagation()
      }
    },
    onClick: (e: MouseEvent<HTMLElement>) => {
      // Unused space beside the list is part of the dismissal target.
      if ((e.target as Element).closest('[role="menuitem"]')) return
      if (desktop || matchMedia('(prefers-reduced-motion: reduce)').matches)
        close()
      else setClosing(true)
    },
  }
  return createPortal(
    <>
      <div
        ref={dim}
        className={desktop ? 'message-dim compact-dim' : 'message-dim'}
        aria-hidden="true"
        {...overlayHandlers}
        onContextMenu={(e) => e.preventDefault()}
      />
      <div
        ref={menu}
        inert={closing}
        role="menu"
        aria-label={tr('messageActions')}
        tabIndex={-1}
        className={
          'message-menu' +
          (desktop ? ' compact-menu' : '') +
          (touch ? ' is-touch' : '') +
          (mine ? ' is-own' : '')
        }
        onContextMenu={(e) => e.preventDefault()}
        {...overlayHandlers}
        onKeyDown={(e) => {
          if (e.key === 'PageUp' || e.key === 'PageDown') {
            e.preventDefault()
            const sample =
              preview.current ?? menu.current?.querySelector('.message-options')
            if (sample)
              sample.scrollTop +=
                (e.key === 'PageUp' ? -1 : 1) * sample.clientHeight * 0.9
            return
          }
          if (e.key === 'Escape' || e.key === 'Tab') {
            e.preventDefault()
            e.stopPropagation()
            close()
            bubble
              .querySelector<HTMLElement>('.meta > button:last-child')
              ?.focus({ preventScroll: true })
            return
          }
          if (
            ![
              'ArrowDown',
              'ArrowUp',
              'ArrowLeft',
              'ArrowRight',
              'Home',
              'End',
            ].includes(e.key)
          )
            return
          e.preventDefault()
          const items = [
            ...e.currentTarget.querySelectorAll<HTMLButtonElement>(
              '[role=menuitem]:not(:disabled)',
            ),
          ]
          const i = items.indexOf(document.activeElement as HTMLButtonElement)
          const back = e.key === 'ArrowUp' || e.key === 'ArrowLeft'
          const next =
            e.key === 'Home'
              ? 0
              : e.key === 'End'
                ? items.length - 1
                : i < 0
                  ? back
                    ? items.length - 1
                    : 0
                  : (i + (back ? -1 : 1) + items.length) % items.length
          items[next]?.focus()
        }}
      >
        {reactions && (
          <div
            className="message-reactions"
            role="group"
            aria-label={tr('reactions')}
          >
            {reactions}
          </div>
        )}
        {!desktop && (
          <div
            className={'message-sample' + (mine ? ' mine' : '')}
            ref={preview}
            aria-hidden="true"
          />
        )}
        <div className="message-options" role="group">
          {children}
        </div>
      </div>
    </>,
    workspace,
  )
}
