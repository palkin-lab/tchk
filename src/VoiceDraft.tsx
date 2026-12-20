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
  fail,
}: {
  audio: React.RefObject<HTMLAudioElement | null>
  info?: VoiceInfo
  src?: string
  fail: (error: boolean) => void
}) {
  const [playing, play] = useState(false)
  const [position, seek] = useState(0)
  const [length, duration] = useState(
    Math.max(0.1, (info?.duration || 0) / 1000),
  )
  const bars: number[] = Array.isArray(info?.waveform) ? info.waveform : []
  const track = useRef<HTMLDivElement>(null)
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
        preload="metadata"
        onPlay={() => play(true)}
        onPause={() => play(false)}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration
          if (Number.isFinite(d) && d > 0) duration(d)
        }}
        onTimeUpdate={(e) => seek(e.currentTarget.currentTime)}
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
          if (a.readyState) {
            a.currentTime = value
            seek(value)
          }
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

export function VoiceMessage({ src, info }: { src: string; info?: VoiceInfo }) {
  const audio = useRef<HTMLAudioElement>(null)
  const [failed, fail] = useState(false)
  if (
    failed ||
    !Array.isArray(info?.waveform) ||
    !Number.isFinite(info.duration) ||
    !info.duration ||
    info.duration < 0
  )
    return <audio controls preload="metadata" src={src || undefined} />
  return (
    <div className="voice-message">
      <Playback audio={audio} info={info} src={src} fail={fail} />
    </div>
  )
}
