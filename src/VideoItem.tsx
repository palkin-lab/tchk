import { tr } from './i18n.ts'
import { useState, useRef, useEffect } from 'react'
import { Check, Download, LoaderCircle, Play, X } from 'lucide-react'
import { toast } from 'sonner'
import { type Client, type Content } from './matrix'
import { Panel } from './panels'
import { Button } from '@/components/ui/button'
import { movCopy } from './mov'
import { cachedMedia } from './media-cache'

import { downloadLink, ios, shareable } from './file-download'

export function VideoItem({
  c,
  content: o,
  local,
}: {
  c: Client
  content: Content
  local?: File
}) {
  const box = useRef<HTMLDivElement>(null)
  const file = useRef(local)
  const player = useRef<HTMLVideoElement>(null)
  const [source, setSource] = useState('')
  const [poster, setPoster] = useState('')
  const [requested, play] = useState(false)
  const [error, fail] = useState<'network' | 'codec'>()
  const [fraction, progress] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [awake, wake] = useState(false)
  const [transfer, setTransfer] = useState<'idle' | 'loading' | 'done'>('idle')
  const timer = useRef<number | undefined>(undefined)
  const pending = useRef<AbortController | null>(null)
  const duration = Math.floor(Number(o.info?.duration) / 1000)
  const loading = transfer === 'loading'
  const loadingPlayer = requested && !source && !error
  function reveal() {
    if (!playing) return
    window.clearTimeout(timer.current)
    wake(true)
    timer.current = window.setTimeout(() => wake(false), 2000)
  }
  useEffect(
    () => () => {
      window.clearTimeout(timer.current)
      pending.current?.abort()
    },
    [],
  )
  useEffect(() => {
    if (transfer !== 'done') return
    const id = window.setTimeout(() => setTransfer('idle'), 1200)
    return () => window.clearTimeout(id)
  }, [transfer])
  const save = useRef<() => void>(() => {})
  const name = String(o.filename || o.body || tr('video'))
  const filename = name.replace(/[/\\]/g, '_')
  const mov =
    /[.]mov$/i.test(filename) || o.info?.mimetype === 'video/quicktime'
  const compatible = ios && !c.demo && mov
  const [mode, setMode] = useState<'remux' | 'avc' | 'original'>('remux')
  const [preparing, prepare] = useState(false)
  const [choices, setChoices] = useState<{ original: File; copy?: File }>()
  const { original: shareFile, copy } = choices ?? {}
  const input = useRef<{
    client: Client
    url: string
    blob: Blob
    copy?: Blob
  } | null>(null)
  const originalBlob =
    input.current?.client === c && input.current.url === o.url
      ? input.current.blob
      : undefined
  const playback = useRef<Blob | undefined>(undefined)
  function decoderFailed() {
    player.current?.pause()
    if (
      compatible &&
      mode !== 'original' &&
      playback.current !== input.current?.blob
    ) {
      setPlaying(false)
      setSource('')
      setMode(mode === 'remux' ? 'avc' : 'original')
    } else fail('codec')
  }
  const thumb = o.info?.thumbnail_url
  const serverPoster =
    typeof thumb === 'string' && thumb.startsWith('mxc://') && thumb !== o.url
  const frameKey = o.url + '#frame'
  const captured = useRef(false)
  function rememberFrame(video: HTMLVideoElement) {
    if (
      poster ||
      captured.current ||
      c.demo ||
      !mov ||
      !video.videoWidth ||
      !video.videoHeight
    )
      return
    captured.current = true
    // Use a frame the user has already requested. Never fetch a movie for a cover.
    void cachedMedia(
      c,
      'poster',
      frameKey,
      () =>
        new Promise<Blob>((resolve, reject) => {
          const canvas = document.createElement('canvas')
          const scale = Math.min(
            1,
            540 / Math.max(video.videoWidth, video.videoHeight),
          )
          canvas.width = Math.max(1, Math.round(scale * video.videoWidth))
          canvas.height = Math.max(1, Math.round(scale * video.videoHeight))
          const ctx = canvas.getContext('2d')
          if (!ctx || !video.isConnected) return reject()
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
          canvas.toBlob(
            (blob) => (blob ? resolve(blob) : reject()),
            'image/jpeg',
            0.8,
          )
        }),
    ).catch(() => {})
  }
  const info = o.info?.w && o.info?.h ? o.info : o.info?.thumbnail_info
  const ratio = info?.w / info?.h
  // For older clips with no dimensions keep the same viewport for every
  // state. Use object-fit: contain so the entire frame stays visible.
  const style =
    Number.isFinite(ratio) && ratio > 0
      ? {
          aspectRatio: String(ratio),
          width: 'min(520px, 58cqi, ' + 55 * ratio + 'dvh)',
        }
      : { height: 'min(55dvh, 420px, 68cqi)' }
  useEffect(() => {
    if (c.demo || (!serverPoster && !mov)) return
    captured.current = false
    const ctrl = new AbortController()
    const signal = ctrl.signal
    let link = ''
    async function load() {
      try {
        const lookup = () =>
          cachedMedia(
            c,
            'poster',
            frameKey,
            async () => {
              throw Error(tr('noThumbnail'))
            },
            signal,
          )
        const { blob } = await (serverPoster
          ? cachedMedia(
              c,
              'poster',
              thumb,
              async () => {
                const image = await c.mediaBlob(thumb, signal)
                if (!image.type.startsWith('image/'))
                  throw Error(tr('noThumbnail'))
                return image
              },
              signal,
            ).catch(lookup)
          : lookup())
        if (!signal.aborted && blob.type.startsWith('image/')) {
          link = URL.createObjectURL(blob)
          setPoster(link)
        }
      } catch {
        /* A missing cover must never trigger an automatic video download. */
      }
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.at(-1)?.isIntersecting) {
        observer.disconnect()
        void load()
      }
    })
    observer.observe(box.current!)
    return () => {
      observer.disconnect()
      ctrl.abort()
      if (link) URL.revokeObjectURL(link)
    }
  }, [c, o.url, thumb])

  useEffect(() => {
    if (!requested && (!file.current || compatible) && !c.demo) {
      input.current = null
      prepare(false)
      return
    }
    const ctrl = new AbortController()
    const signal = ctrl.signal
    let link = ''
    async function load() {
      if (c.demo) {
        if (file.current) setSource((link = URL.createObjectURL(file.current)))
        else setSource(await c.media(o.url, signal))
        return
      }
      const report = (n: number, total: number) => {
        if (!signal.aborted)
          progress(Math.min(1, n / (total || o.info?.size || Infinity)))
      }
      let blob = originalBlob
      if (!blob) {
        const result = await cachedMedia(
          c,
          'video',
          o.url,
          async () => file.current || c.mediaBlob(o.url, signal, report),
          signal,
        )
        if (signal.aborted) return
        blob = result.blob
        save.current = result.save
        if (compatible) input.current = { client: c, url: o.url, blob }
      }
      // Keep the original available even if the worker or decoder fails.
      player.current?.pause()
      if (compatible && mode !== 'original') {
        prepare(true)
        const result = await movCopy(blob, mode === 'avc', signal).catch(
          () => null,
        )
        if (signal.aborted) return
        prepare(false)
        if (result && input.current) {
          input.current.copy = result
          blob = result
        }
      }
      playback.current = blob
      link = URL.createObjectURL(blob)
      setSource(link)
    }
    void load().catch(() => {
      if (!signal.aborted) {
        fail('network')
        play(false)
      }
    })
    return () => {
      ctrl.abort()
      playback.current = undefined
      if (link) URL.revokeObjectURL(link)
    }
  }, [c, o.url, requested, compatible, mode])
  useEffect(() => {
    const video = player.current
    if (!video || !source) return
    // Loaded metadata alone does not mean the decoder has produced a frame.
    // Stop recovery once playback advances, or the user takes over the player.
    let stopped = false
    const stop = () => {
      stopped = true
    }
    const onTime = () => {
      if (video.currentTime > 0.05) stop()
    }
    const start = () => {
      if (!requested) return
      void video.play().catch((error) => {
        // Leave native controls available when iOS needs another tap.
        if (error.name === 'NotAllowedError') stop()
      })
    }
    const resume = () => {
      if (compatible && !stopped && video.paused && !video.currentTime) start()
    }
    video.addEventListener('canplay', resume, { once: true })
    video.addEventListener('timeupdate', onTime)
    video.addEventListener('pointerdown', stop)
    video.addEventListener('keydown', stop)
    start()
    const timers = [3000, 6500, 13000].map((ms, i) =>
      window.setTimeout(() => {
        if (
          stopped ||
          !video.isConnected ||
          video.ended ||
          video.currentTime > 0.05
        )
          return
        if (video.readyState && (!compatible || video.paused)) return
        if (i === 2) return decoderFailed()
        video.load()
        start()
      }, ms),
    )
    return () => {
      timers.forEach((t) => window.clearTimeout(t))
      video.removeEventListener('canplay', resume)
      video.removeEventListener('timeupdate', onTime)
      video.removeEventListener('pointerdown', stop)
      video.removeEventListener('keydown', stop)
    }
  }, [source, requested])

  async function share(file: File) {
    try {
      // iOS requires a fresh user gesture after an asynchronous download.
      await navigator.share({ files: [file] })
      setChoices(undefined)
      setTransfer('done')
    } catch (e) {
      if ((e as Error).name !== 'AbortError') toast.error(tr('saveMenuFailed'))
    }
  }
  function saveFile(file: File) {
    const link = URL.createObjectURL(file)
    downloadLink(link, file.name)
    window.setTimeout(() => URL.revokeObjectURL(link), 30000)
    setChoices(undefined)
    setTransfer('done')
  }
  async function download() {
    if (pending.current || loadingPlayer) return
    const ctrl = new AbortController()
    pending.current = ctrl
    setTransfer('loading')
    try {
      if ((source && !ios) || c.demo) {
        const link = source || (await c.media(o.url, ctrl.signal))
        ctrl.signal.throwIfAborted()
        downloadLink(link, filename)
        setTransfer('done')
        return
      }
      const original =
        file.current ||
        originalBlob ||
        (!compatible && playback.current) ||
        (
          await cachedMedia(
            c,
            'video',
            o.url,
            () => c.mediaBlob(o.url, ctrl.signal),
            ctrl.signal,
          )
        ).blob
      ctrl.signal.throwIfAborted()
      const fileToSave = new File([original], filename, {
        type: mov ? 'video/quicktime' : original.type,
      })
      const mp4 = compatible && originalBlob && input.current?.copy
      const converted = mp4
        ? new File([mp4], filename.replace(/[.]mov$/i, '') + '.mp4', {
            type: 'video/mp4',
          })
        : undefined
      if (converted || (ios && typeof navigator.share === 'function')) {
        setChoices({ original: fileToSave, copy: converted })
        setTransfer('idle')
      } else saveFile(fileToSave)
    } catch {
      if (!ctrl.signal.aborted) {
        setTransfer('idle')
        toast.error(tr('downloadFailed'))
      }
    } finally {
      pending.current = null
    }
  }
  return (
    <div className="video-item" ref={box}>
      <div
        className="video-frame"
        style={style}
        data-playing={(playing && !awake && !error) || undefined}
        onPointerMove={reveal}
        onPointerDown={reveal}
      >
        {error === 'codec' ? (
          <small className="video-loading">
            {tr('playbackFailed')}
            {name}».
          </small>
        ) : source ? (
          <video
            ref={player}
            controls
            playsInline
            preload="auto"
            aria-label={name}
            src={source}
            poster={poster || undefined}
            onPlaying={(event) => {
              if (compatible && !event.currentTarget.videoWidth)
                return decoderFailed()
              save.current()
              rememberFrame(event.currentTarget)
              wake(false)
              setPlaying(true)
            }}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
            onError={decoderFailed}
          />
        ) : (
          <button
            className="video-poster"
            disabled={loading}
            aria-label={
              (requested
                ? tr('cancelDownload')
                : error
                  ? tr('retryDownload')
                  : tr('play')) + name
            }
            onClick={() => {
              fail(undefined)
              progress(0)
              setMode('remux')
              play(!requested)
            }}
          >
            {poster && (
              <img src={poster} alt="" onError={() => setPoster('')} />
            )}
            {requested ? (
              <span
                className="video-ring"
                style={{
                  background:
                    'conic-gradient(white ' +
                    fraction * 360 +
                    'deg, #ffffff55 0deg)',
                }}
              >
                <X />
              </span>
            ) : (
              <Play />
            )}
            {preparing && requested && (
              <span className="absolute bottom-3 rounded-full bg-black/70 px-3 py-1 text-xs text-white">
                {tr('transcoding')}
              </span>
            )}
            {error && (
              <span className="absolute bottom-3 rounded-full bg-black/70 px-3 py-1 text-xs text-white">
                {tr('retryLoad')}
              </span>
            )}
          </button>
        )}
        {Number.isFinite(duration) && duration > 0 && !source && !error && (
          <span className="video-duration">
            {Math.floor(duration / 60)}:{String(duration % 60).padStart(2, '0')}
          </span>
        )}
        <button
          type="button"
          className="video-download"
          title={tr('downloadVideo')}
          aria-label={tr('downloadVideo')}
          aria-busy={loading}
          disabled={loading || loadingPlayer}
          onClick={(event) => {
            event.stopPropagation()
            void download()
          }}
        >
          {loading ? (
            <LoaderCircle className="animate-spin" />
          ) : transfer === 'done' ? (
            <Check className="video-check" />
          ) : (
            <Download />
          )}
        </button>
      </div>
      {shareFile && (
        <Panel
          title={tr('saveVideo')}
          close={() => {
            pending.current?.abort()
            setChoices(undefined)
            setTransfer('idle')
          }}
        >
          <p className="text-sm break-all">{filename}</p>
          {shareable(shareFile) && (
            <p className="text-sm text-muted-foreground">{tr('iosFiles')}</p>
          )}
          {copy && (
            <Button
              onClick={() =>
                shareable(copy) ? void share(copy) : saveFile(copy)
              }
            >
              {tr('saveMp4')}
            </Button>
          )}
          <Button
            variant={copy ? 'outline' : 'default'}
            onClick={() =>
              shareable(shareFile) ? void share(shareFile) : saveFile(shareFile)
            }
          >
            {shareable(shareFile) ? tr('saveOriginal') : tr('openOriginal')}
          </Button>
        </Panel>
      )}
    </div>
  )
}
