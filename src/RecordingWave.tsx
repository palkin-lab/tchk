import { useLayoutEffect, useRef, type RefObject } from 'react'

export const sampleMs = 90
export type Signal = { bars: number[]; onSample?: () => void }

const pitch = 5
const runway = 32

// Paint only when audio arrives. The compositor can advance the existing
// strip even when WebKit is busy scrolling the conversation.
export function RecordingWave({
  signal, paused,
}: { signal: RefObject<Signal>; paused: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const motion = useRef<Animation | null>(null)
  useLayoutEffect(() => {
    const el = canvas.current!
    const box = el.parentElement!
    const ctx = el.getContext('2d')
    if (!ctx) return
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    const source = signal.current
    let width = 0, height = 0, start = 0
    function paint() {
      if (!width || !height) return
      const bars = source.bars
      const count = bars.length
      const moved = Number(motion.current?.currentTime ?? 0) / sampleMs
      // Keep the backing store bounded. Rebase before reaching its edge,
      // or after a stalled sampler, so a long recording never drifts away.
      if (!reduced.matches && (!motion.current || moved >= runway - 4 ||
          Math.abs(moved - (count - start)) > 1)) {
        motion.current?.cancel()
        start = count
        motion.current = el.animate(
          [{ transform: 'translate3d(0,0,0)' },
           { transform: `translate3d(-${runway * pitch}px,0,0)` }],
          { duration: runway * sampleMs, easing: 'linear', fill: 'forwards' },
        )
        if (document.timeline.currentTime != null)
          motion.current.startTime = document.timeline.currentTime
        if (paused) motion.current.pause()
      }
      const offset = reduced.matches ? 0 : count - start
      ctx!.clearRect(0, 0, width + runway * pitch, height)
      ctx!.beginPath()
      // The two leading dots never enter the audio or the saved waveform.
      for (let i = count - 1; i >= -2; --i) {
        const age = count - 1 - i
        const x = width - 3 + pitch * (offset - age)
        if (age * pitch > width + pitch) break
        const t = reduced.matches ? 1 : Math.min(1, (age + 0.5) * sampleMs / 235)
        const h = 3 + (bars[i] ?? 0) / 40 * t * (2 - t)
        ctx!.roundRect(x, (height - h) / 2, 3, h, 1.5)
      }
      ctx!.fill()
    }
    function resize() {
      width = box.clientWidth
      height = box.clientHeight
      if (!width || !height) return
      const scale = window.devicePixelRatio || 1
      const span = width + runway * pitch
      el.style.width = span + 'px'
      el.width = Math.round(span * scale)
      el.height = Math.round(height * scale)
      ctx!.setTransform(scale, 0, 0, scale, 0, 0)
      ctx!.fillStyle = getComputedStyle(el).color
      motion.current?.cancel()
      motion.current = null
      paint()
    }
    const observer = new ResizeObserver(resize)
    observer.observe(box)
    reduced.addEventListener('change', resize)
    source.onSample = paint
    resize()
    return () => {
      delete source.onSample
      observer.disconnect()
      reduced.removeEventListener('change', resize)
      motion.current?.cancel()
      motion.current = null
    }
  }, [signal, paused])
  return <span className="wave-window" aria-hidden="true">
    <canvas className="wave" ref={canvas} />
  </span>
}
