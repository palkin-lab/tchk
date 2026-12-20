import { useEffectEvent, useLayoutEffect, useRef, useState } from 'react'

import { isSection, type SectionId } from './SettingsLayout'
type Page = 'list' | 'chat' | 'settings' | SectionId
const marker = 'tchkDemoMobilePage'
// A previous document may have left a marked entry after a reload.
// Only pop a step that belongs to this instance of the messenger.
const documentId = performance.timeOrigin
function currentPage(state: any): Page {
  const entry = state?.[marker]
  return entry?.documentId === documentId &&
    (entry.page === 'chat' ||
      entry.page === 'settings' ||
      isSection(entry.page))
    ? entry.page
    : 'list'
}
const overlay = () =>
  document.querySelector('[role=dialog],[role=alertdialog],[role=menu]')
const excluded =
  'pre,audio,video,.picture,.file-strip,.chat-dock,.bar,.tab-bar,input,textarea,select,[contenteditable=true],[role=slider]'

export function usePhoneNavigation(
  narrow: boolean,
  page: Page,
  navigate: (page: Page) => void,
) {
  const root = useRef<HTMLElement>(null)
  const go = useEffectEvent(navigate)
  const [preview, setPreview] = useState(false)
  const pending = useRef(false)
  // iOS can finish a native edge swipe after our touchend has already popped
  // the section. Only coalesce a second traversal from that same gesture.
  const sectionSwipeUntil = useRef(0)
  function newInput() {
    sectionSwipeUntil.current = 0
  }
  const previous = useRef<Page | undefined>(undefined)
  function back() {
    if (pending.current) return
    if (narrow && currentPage(history.state) !== 'list') {
      pending.current = true
      history.back()
    } else navigate('list')
  }
  function backToList() {
    newInput()
    if (pending.current) return
    if (narrow && isSection(currentPage(history.state))) {
      pending.current = true
      history.go(-2)
    } else back()
  }
  const finish = useEffectEvent(back)
  const rtl = document.documentElement.dir === 'rtl'
  const direction = rtl ? -1 : 1

  // Each section has a parent settings step, including after a desktop-to-phone resize.
  // Safari may handle a swipe itself before the document sees touchend.
  useLayoutEffect(() => {
    const from = previous.current
    previous.current = narrow ? page : undefined
    if (!narrow) return
    const current = currentPage(history.state)
    if (page !== 'list' && current !== page) {
      const state = { ...history.state, [marker]: { documentId, page } }
      if (isSection(page)) {
        if (current !== 'settings') {
          const parent = {
            ...history.state,
            [marker]: { documentId, page: 'settings' },
          }
          if (current === 'list') history.pushState(parent, '')
          else history.replaceState(parent, '')
        }
        history.pushState(state, '')
      } else if (current !== 'list') history.replaceState(state, '')
      else history.pushState(state, '')
    }
    const el = root.current
    if (!el) return
    const heading = isSection(page)
      ? el.querySelector<HTMLElement>('.settings-title')
      : null
    const pane =
      page === 'list'
        ? null
        : el.querySelector<HTMLElement>(
            page === 'chat' ? '.right'
              : isSection(page) ? '.phone-settings .settings-body'
              : '.phone-settings',
          )
    const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches
    let start: Touch | undefined
    let locked = false
    let dragOrigin = 0
    let offset = 0
    let frame = 0
    let swipeBack: 'waiting' | 'confirmed' | undefined
    const samples: { x: number; time: number }[] = []
    function sample(x: number, time: number) {
      samples.push({ x, time })
      while (samples.length > 2 && time - samples[1].time > 65) samples.shift()
    }
    function velocity(time: number) {
      const a = samples[0]
      const b = samples.at(-1)
      if (!a || !b || time - b.time > 70 || b.time - a.time < 6) return 0
      return (b.x - a.x) / Math.max(time - a.time, b.time - a.time)
    }
    const parent = isSection(page) ? 'settings' : 'list'
    // Only the list uses these while a chat moves. Inheriting a new value
    // through every message on each frame makes long timelines stutter.
    const backdrop = page === 'chat' ? el.querySelector<HTMLElement>(':scope > aside') : el
    function paint(x: number, width: number) {
      if (!pane || !el) return
      offset = x
      pane.style.transform = 'translate3d(' + direction * x + 'px,0,0)'
      const progress = 1 - x / Math.max(1, width)
      // Keep the header independent of the sliding page, including partial swipes.
      heading?.style.setProperty('--depth', String(progress))
      backdrop?.style.setProperty('--parent-x', -32 * progress + '%')
      backdrop?.style.setProperty('--parent-dim', String(0.12 * progress))
    }
    function reset() {
      swipeBack = undefined
      cancelAnimationFrame(frame)
      frame = 0
      pane?.style.removeProperty('transform')
      heading?.style.removeProperty('--depth')
      backdrop?.style.removeProperty('--parent-x')
      backdrop?.style.removeProperty('--parent-dim')
      offset = 0
      setPreview(false)
    }
    function settle(commit: boolean, speed?: number) {
      start = undefined
      locked = false
      cancelAnimationFrame(frame)
      const done = () => {
        frame = 0
        // Motion and popstate can arrive in either order, but commit only once.
        if (!commit) reset()
        else if (swipeBack !== 'waiting') go(parent)
      }
      if (!pane || reduced() || (!offset && !commit)) return done()
      setPreview(true)
      const startX = offset
      const width = pane.clientWidth
      const target = commit ? width : 0
      if (target === startX) return done()
      const curve = speed === undefined ? null : glide(target - startX, speed)
      const duration = curve?.duration ?? Math.max(
        115,
        (350 * Math.abs(target - startX)) / Math.max(1, width),
      )
      const begin = performance.now()
      const tick = (now: number) => {
        const t = Math.min(1, Math.max(0, (now - begin) / duration))
        const fraction = curve ? curve.at(t) : commit ? 1 - ease(1 - t) : ease(t)
        paint(startX + (target - startX) * fraction, width)
        if (t === 1) done()
        else frame = requestAnimationFrame(tick)
      }
      frame = requestAnimationFrame(tick)
    }
    // The first render and a desktop-to-mobile resize are not navigations.
    // The main settings screen is a sibling tab. Only its sections slide in.
    if (pane && page !== 'settings' && from === parent && !reduced()) {
      const width = pane.clientWidth
      paint(width, width)
      settle(false)
    }
    function pop(e: PopStateEvent) {
      const next = currentPage(e.state)
      if (
        next === 'list' &&
        (page === 'settings' || isSection(page)) &&
        performance.now() < sectionSwipeUntil.current
      ) {
        // The intermediate settings entry was already observed. Restore it
        // without discarding the forward entry or restarting the animation.
        newInput()
        history.forward()
        return
      }
      if ((locked || swipeBack) && isSection(page) && next === 'settings')
        sectionSwipeUntil.current = performance.now() + 800
      pending.current = false
      if (next === page) {
        reset()
        return
      }
      if ((next === 'list' || isSection(page)) && overlay()) {
        reset()
        history.pushState(
          { ...history.state, [marker]: { documentId, page } },
          '',
        )
        return
      }
      if (swipeBack && next === parent) {
        swipeBack = 'confirmed'
        pending.current = true
        if (!frame) go(parent)
        return
      }
      // Both the edge gesture and browser Back finish through this one path.
      if (pane && next === parent && (page !== 'settings' || locked || offset > 0)) {
        pending.current = true
        settle(true, locked ? velocity(e.timeStamp) : undefined)
      } else go(next)
    }
    function cancel() {
      start = undefined
      if (locked && !pending.current) settle(false)
    }
    // iOS can start navigating a history snapshot before the first touchmove.
    // Claim only the chat's outer gutter, leaving taps and scrolling elsewhere native.
    const iosChat = page === 'chat' && (
      /iPhone|iPad|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
    )
    function begin(e: TouchEvent) {
      if (!pane || pending.current) return
      cancel()
      const t = e.touches[0]
      if (
        e.touches.length !== 1 ||
        (rtl ? innerWidth - t.clientX : t.clientX) > 32 ||
        overlay() ||
        !(e.target instanceof Element) ||
        e.target.closest(excluded) ||
        window.getSelection()?.toString() ||
        (visualViewport?.scale ?? 1) > 1.01
      )
        return
      // Touch hit testing may snap a tap in the left gutter to a nearby
      // scrollable table. Preserve horizontal scrolling inside its actual bounds.
      const table = e.target.closest('.table')
      if (table && (rtl ? t.clientX <= table.getBoundingClientRect().right : t.clientX >= table.getBoundingClientRect().left)) return
      if (iosChat && (rtl ? innerWidth - t.clientX : t.clientX) <= 20) {
        if (!e.cancelable || e.target.closest('button,a,[role=button],summary,label')) return
        e.preventDefault()
      }
      start = t
      samples.length = 0
      sample(0, e.timeStamp)
    }
    function move(e: TouchEvent) {
      if (!start || !pane || pending.current) return
      const t = e.touches[0]
      if (e.touches.length !== 1 || t.identifier !== start.identifier)
        return cancel()
      const dx = direction * (t.clientX - start.clientX)
      const dy = Math.abs(t.clientY - start.clientY)
      if (!locked && Math.max(Math.abs(dx), dy) < 9) return
      if (dx <= 0 || dy > dx * (locked ? 0.8 : 0.6)) return cancel()
      if (e.cancelable) e.preventDefault()
      if (!locked && !reduced()) {
        cancelAnimationFrame(frame)
        dragOrigin = offset
        setPreview(true)
      }
      locked = true
      sample(dx, e.timeStamp)
      if (!reduced()) {
        const width = pane.clientWidth
        paint(Math.min(dragOrigin + dx, width), width)
      }
    }
    function end(e: TouchEvent) {
      if (!start || pending.current) return
      const t = e.changedTouches[0]
      const ok =
        start &&
        locked &&
        !e.touches.length &&
        t &&
        t.identifier === start.identifier &&
        direction * (t.clientX - start.clientX) >=
          Math.min(90, Math.round(innerWidth * 0.22)) &&
        Math.abs(t.clientY - start.clientY) <
          (direction * (t.clientX - start.clientX)) * 0.7 &&
        !overlay() &&
        !window.getSelection()?.toString()
      if (ok) {
        if (e.cancelable) e.preventDefault()
        // If the browser has already traversed, let its popstate finish the gesture.
        if (currentPage(history.state) === page) {
          const speed = velocity(e.timeStamp)
          finish()
          if (pending.current && !reduced() && offset > 0) {
            swipeBack = 'waiting'
            settle(true, speed)
          }
        }
      } else cancel()
    }
    window.addEventListener('popstate', pop)
    if (!pane) return () => window.removeEventListener('popstate', pop)
    // A real second gesture or tap is always allowed, even a few ms later.
    window.addEventListener('touchstart', newInput, { capture: true, passive: true })
    window.addEventListener('pointerdown', newInput, true)
    window.addEventListener('keydown', newInput, true)
    el.addEventListener('touchstart', begin, { passive: !iosChat })
    el.addEventListener('touchmove', move, { passive: false })
    el.addEventListener('touchend', end, { passive: false })
    el.addEventListener('touchcancel', cancel)
    return () => {
      pending.current = false
      reset()
      window.removeEventListener('popstate', pop)
      window.removeEventListener('touchstart', newInput, true)
      window.removeEventListener('pointerdown', newInput, true)
      window.removeEventListener('keydown', newInput, true)
      el.removeEventListener('touchstart', begin)
      el.removeEventListener('touchmove', move)
      el.removeEventListener('touchend', end)
      el.removeEventListener('touchcancel', cancel)
    }
  }, [narrow, page, rtl, direction])
  return { root, back, backToList, preview }
}

// Same cubic-bezier(.34,0,.22,1) as the approved preview. Both panes
// follow one clock so an edge drag can take over at the current position.
function ease(x: number) {
  if (x <= 0 || x >= 1) return x
  let lo = 0,
    hi = 1
  for (let i = 0; i < 14; i++) {
    const u = (lo + hi) / 2
    const v = 3 * u * (1 - u) * ((1 - u) * 0.34 + u * 0.22) + u * u * u
    if (v < x) lo = u
    else hi = u
  }
  const u = (lo + hi) / 2
  return u * u * (3 - 2 * u)
}

// Limit the starting slope to avoid passing the destination. The same
// curve takes over at the finger's velocity and ends with zero velocity.
function glide(distance: number, speed: number) {
  const d = Math.max(1, Math.abs(distance))
  const v = Math.max(0, speed * Math.sign(distance))
  const duration = Math.max(90, Math.min(310, 2 * d / (1.06 + 0.59 * v)))
  const slope = Math.min(3, (v * duration) / d)
  return {
    duration,
    at: (t: number) => t * t * (3 - 2 * t) + slope * t * (1 - t) * (1 - t),
  }
}
