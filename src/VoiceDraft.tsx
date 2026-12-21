import { playableWave } from './voice-parts'
import { readWaveform } from './voice-waveform'
import { tr } from './i18n.ts'
import { useEffect, useRef, useState } from 'react'
import { Slider } from '@base-ui/react/slider'
import { PlaybackIcon } from './MicroMotion'
import { Trash2, ArrowUp, Mic, RefreshCw, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Attachment } from './attachments'

function clock(sec: number) {
  return (
    Math.floor(sec / 60) + ':' + String(Math.floor(sec) % 60).padStart(2, '0')
  )
}

export function VoiceDraft({
  children,
  fieldRef,
  item,
  send,
  remove,
  resume,
  cancelRequest,
  liveControls,
  busy,
  retry,
  removing,
}: {
  children: React.ReactNode
  fieldRef: React.Ref<HTMLDivElement>
  item: Attachment
  send: () => void
  remove: () => void
  resume: () => void
  cancelRequest?: () => void
  liveControls: React.ReactNode
  busy: boolean
  retry: boolean
  removing: boolean
}) {
  const active = !!liveControls
  const waiting = !!cancelRequest
  const audio = useRef<HTMLAudioElement>(null)
  const [failed, fail] = useState(false)
  useEffect(() => {
    const el = audio.current!
    const url = URL.createObjectURL(item.file)
    el.src = url
    return () => {
      el.pause()
      URL.revokeObjectURL(url)
    }
  }, [item.file])
  return (
    <div
      className={'recorder voice-draft compose-field' + (active || waiting ? '' : ' voice-preview')}
      data-resume={active ? 'live' : waiting ? 'ask' : undefined}
      inert={removing}
      data-reply={removing ? undefined : true}
      ref={removing ? undefined : fieldRef}
      role="group"
      aria-label={active ? tr('recording') : waiting ? tr('accessingMic') : tr('previewVoice')}
    >
      {children}
      <div
        className="row attachment"
        inert={active || waiting}
        data-draft-id={removing || active || waiting ? undefined : item.txn}
      >
        <Button
          variant="ghost"
          disabled={busy}
          title={tr('removeVoice')}
          aria-label={tr('removeVoice')}
          onClick={() => {
            audio.current?.pause()
            remove()
          }}
        >
          <Trash2 />
        </Button>
        <Playback audio={audio} info={item.info} fail={fail} />
        <Button
          className="voice-resume"
          variant="ghost"
          title={tr('resumeRecording')}
          aria-label={tr('resumeRecording')}
          disabled={busy}
          onClick={() => {
            audio.current?.pause()
            resume()
          }}
        >
          <Mic />
        </Button>
        <Button
          className="voice-send"
          title={retry ? tr('retry') : tr('send')}
          aria-label={retry ? tr('retry') : tr('send')}
          aria-busy={busy || undefined}
          disabled={busy || waiting || active}
          onClick={() => {
            audio.current?.pause()
            send()
          }}
        >
          {retry ? <RefreshCw /> : <ArrowUp />}
        </Button>
      </div>
      {/* Keep the player in place while the device reconnects. The browser
          may grant access immediately, after a prompt, or not at all. */}
      <div
        className={waiting ? 'mic-request resume-request' : 'resume-request'}
        inert={!waiting}
        aria-hidden={!waiting}
      >
        <Button variant="ghost" aria-label={tr('cancelRecording')} onClick={cancelRequest}>
          <X />
        </Button>
        <span role="status">{tr('accessingMic')}</span>
      </div>
      {liveControls}
      {failed && !removing && (
        <div role="alert" className="error">
          {tr('audioFailed')}
        </div>
      )}
    </div>
  )
}

type VoiceInfo = { duration?: number; waveform?: number[] }

function Playback({
  audio,
  info,
  src,
  preload = 'metadata',
  fail,
}: {
  audio: React.RefObject<HTMLAudioElement | null>
  info?: VoiceInfo
  src?: string
  preload?: 'auto' | 'metadata'
  fail: (error: boolean) => void
}) {
  const [playing, play] = useState(false)
  const [position, seek] = useState(0)
  const pendingSeek = useRef<number | null>(null)
  const reported = (info?.duration ?? 0) / 1000
  const [length, duration] = useState(
    Number.isFinite(reported) && reported > 0 ? reported : 0.1,
  )
  const bars: number[] = Array.isArray(info?.waveform) ? info.waveform : []
  const track = useRef<HTMLDivElement>(null)
  function syncDuration(el: HTMLAudioElement) {
    const d = el.duration
    if (!Number.isFinite(d) || d <= 0) return
    // WebKit may round an Opus stream just below a whole second.
    duration(reported > 0 && Math.abs(d - reported) < .5 ? reported : d)
    if (el.readyState && pendingSeek.current !== null) {
      el.currentTime = Math.min(d, pendingSeek.current)
      pendingSeek.current = null
    }
  }
  // The audio timeupdate event is too infrequent for short messages.
  // Paint only the active track between events, without rerendering the chat.
  useEffect(() => {
    if (!playing) return
    const el = audio.current!
    const node = track.current!
    let frame: number
    function paint() {
      if (el.paused) return
      node.style.setProperty('--played', String(60 * el.currentTime / length))
      frame = requestAnimationFrame(paint)
    }
    paint()
    return () => cancelAnimationFrame(frame)
  }, [playing, length, audio])
  return (
    <>
      <audio
        ref={audio}
        src={src || undefined}
        hidden
        preload={preload}
        onPlay={() => play(true)}
        onPause={() => play(false)}
        onLoadedMetadata={e => syncDuration(e.currentTarget)}
        onDurationChange={e => syncDuration(e.currentTarget)}
        onTimeUpdate={e => {
          if (pendingSeek.current === null) seek(e.currentTarget.currentTime)
        }}
        onEnded={() => {
          play(false)
          seek(0)
        }}
      />
      <Button
        variant={src ? 'default' : 'secondary'}
        disabled={src === ''}
        title={playing ? tr('pausePreview') : tr('listen')}
        aria-label={playing ? tr('pausePreview') : tr('listen')}
        onClick={() => {
          const a = audio.current!
          if (!a.paused) {
            a.pause()
            return
          }
          fail(false)
          if (a.ended) a.currentTime = 0
          void a.play().catch(() => fail(true))
        }}
      >
        <PlaybackIcon playing={playing} />
      </Button>
      <Slider.Root
        className="voice-seek"
        value={Math.min(position, length)}
        min={0}
        max={length}
        step={0.05}
        onValueChange={(value) => {
          const a = audio.current!
          // On iOS the waveform can be ready before the media timeline.
          if (a.readyState && a.duration > 0) {
            pendingSeek.current = null
            a.currentTime = value
          } else if (src) {
            pendingSeek.current = value
          } else return
          seek(value)
        }}
      >
        <Slider.Control
          className="voice-seek-area"
          onPointerDownCapture={e => { e.currentTarget.dataset.pointer = '' }}
          onKeyDownCapture={e => { delete e.currentTarget.dataset.pointer }}
          onBlurCapture={e => { delete e.currentTarget.dataset.pointer }}
        >
          <Slider.Track
            ref={track}
            className="voice-bars"
            style={{ '--played': 60 * position / length } as React.CSSProperties}
          >
            {Array.from({ length: 60 }, (_, i) => (
              <i
                key={i}
                style={{
                  height:
                    4 +
                    Math.min(
                      1024,
                      Math.max(
                        0,
                        Number(bars[Math.floor((i * bars.length) / 60)]) || 0,
                      ),
                    ) /
                      42,
                  '--sample': i,
                } as React.CSSProperties}
              />
            ))}
            <Slider.Thumb
              className="voice-cursor"
              aria-label={tr('recordingPosition')}
              aria-valuetext={clock(position)}
            />
          </Slider.Track>
        </Slider.Control>
      </Slider.Root>
      <div className="voice-duration">
        {clock(position > 0 || playing ? position : length)}
      </div>
    </>
  )
}

export function VoiceMessage({ src, info, blob }: { src: string; info?: VoiceInfo; blob?: Blob }) {
  const audio = useRef<HTMLAudioElement>(null)
  const [failed, fail] = useState(false)
  const [converted, setConverted] = useState('')
  const [samples, setSamples] = useState<number[]>()
  const supplied = Array.isArray(info?.waveform) && info.waveform.length > 0
  const duration = info?.duration
  // WebKit can report a zero-length, unseekable Ogg stream with metadata
  // preload. Read the already downloaded local clip, never a remote URL.
  const localClip = blob && blob.size <= 16 * 1024 * 1024 && src.startsWith('blob:')
  useEffect(() => {
    const el = audio.current
    if (!el || !localClip || !blob || !blob.type.includes('ogg') || (duration || 0) > 900000) return
    let gone = false, started = false, url = ''
    // Some WebKit builds can decode Opus with Web Audio but cannot
    // seek the original container. Convert only a failed local clip.
    const check = () => {
      if (started || (!el.error && !(el.readyState && el.duration === 0))) return
      started = true
      void playableWave(blob).then(wav => {
        if (gone) return
        url = URL.createObjectURL(wav)
        setConverted(url)
        fail(false)
      }).catch(() => { /* Keep the original source available for playback. */ })
    }
    el.addEventListener('error', check)
    el.addEventListener('loadedmetadata', check)
    check()
    return () => {
      gone = true
      el.removeEventListener('error', check)
      el.removeEventListener('loadedmetadata', check)
      if (url) URL.revokeObjectURL(url)
    }
  }, [localClip, blob, duration])
  useEffect(() => {
    const player = audio.current?.parentElement
    if (!player || failed || supplied || !blob || !localClip ||
        typeof IntersectionObserver === 'undefined') return
    const ctrl = new AbortController()
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return
      observer.disconnect()
      // Avoid decoding long recordings into memory just to draw the preview.
      const seconds = audio.current?.duration || (duration || 0) / 1000
      if (seconds > 15 * 60) return
      readWaveform(blob, ctrl.signal, setSamples)
    })
    observer.observe(player)
    return () => {
      ctrl.abort()
      observer.disconnect()
    }
  }, [blob, supplied, failed, duration, localClip])
  if (failed) return <audio controls preload="metadata" src={src || undefined} />
  return (
    <div className="voice-message">
      <Playback
        audio={audio}
        info={supplied ? info : { duration, waveform: samples }}
        src={converted || src}
        preload={localClip && !supplied ? 'auto' : 'metadata'}
        fail={fail}
      />
    </div>
  )
}
