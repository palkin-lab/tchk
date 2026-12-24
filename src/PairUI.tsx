import { tr } from './i18n.ts'
import { deviceName, platformName } from './device-labels'
import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Check, QrCode, ScanLine, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from '@/components/ui/input-otp'
import { REGEXP_ONLY_DIGITS } from 'input-otp'
import { SettingsRow } from '@/components/macos/settings-row'
import { Panel } from './panels'
import { blockers } from './content'
import type { Client } from './matrix'
import { Transport, type Session } from './server'
import * as api from './pair'

function Countdown({ end }: { end: number }) {
  const [now, tick] = useState(Date.now)
  useEffect(() => {
    const interval = setInterval(() => tick(Date.now()), 500)
    return () => clearInterval(interval)
  }, [])
  const seconds = Math.max(0, Math.ceil((end - now) / 1000))
  return (
    <span className="tabular-nums">
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
    </span>
  )
}
const pause = () => new Promise((resolve) => setTimeout(resolve, 1100))
async function draw(canvas: HTMLCanvasElement, value: string) {
  const qr = await import('qrcode')
  await qr.toCanvas(canvas, value, {
    margin: 4,
    width: 360,
    errorCorrectionLevel: 'M',
  })
  canvas.removeAttribute('style')
}

function Camera({
  video,
}: {
  video: React.RefObject<HTMLVideoElement | null>
}) {
  return (
    <div className="relative w-full mx-auto max-w-[min(330px,42dvh)] [@media(max-height:640px)]:max-w-[34dvh] overflow-hidden rounded-2xl bg-black">
      <video
        ref={video}
        playsInline
        muted
        autoPlay
        className="w-full aspect-square object-cover"
      />
      <ScanLine className="absolute top-3 right-3 text-white size-6" />
    </div>
  )
}
export type QrMethod = 'display' | 'scan'

export function QrMethods({
  login = false,
  choose,
}: {
  login?: boolean
  choose: (method: QrMethod) => void
}) {
  // Both directions are available. Only the chosen flow mounts a camera or QR.
  const methods: QrMethod[] = matchMedia('(pointer: coarse)').matches
    ? ['scan', 'display']
    : ['display', 'scan']
  return methods.map((method) => {
    const scan = method === 'scan'
    const Icon = scan ? ScanLine : QrCode
    return (
      <SettingsRow
        key={method}
        className="min-h-14"
        label={scan ? tr('scanQr') : tr('showQr')}
        hint={
          scan
            ? login ? tr('signInPhone') : tr('linkComputer')
            : login ? tr('signInComputer') : tr('linkPhone')
        }
        onClick={() => choose(method)}
      >
        <Icon aria-hidden className="size-5" />
      </SettingsRow>
    )
  })
}

export function QrLogin({
  base, policy,
  scan,
  close,
  enter,
}: {
  base: string
  policy: string
  scan: boolean
  close: () => void
  enter: (s: Session) => Promise<void>
}) {
  const [attempt, retry] = useState(0),
    [failure, fail] = useState(''),
    [state, show] = useState(''),
    [data, display] = useState<{ code: string; end: number }>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const control = new AbortController(),
      s = control.signal
    let pair: api.Pair | undefined
    blockers.add('qr')
    const run = async () => {
      const p = scan
        ? await api.join(await readCamera(video.current!, s), s)
        : await api.start(base, s)
      pair = p
      if (s.aborted) {
        void api.cancel(p)
        return
      }
      if (p.qr) await draw(canvas.current!, p.qr)
      if (s.aborted) return
      display({ code: p.code, end: p.end })
      show(scan ? 'scanned' : 'open')
      while (!s.aborted) {
        await pause()
        if (s.aborted) return
        if (Date.now() >= p.end) throw Error(tr('qrExpired'))
        const response = await api.poll(p, s)
        if (s.aborted) return
        show(response.state)
        if (response.packet) {
          const session = await api.exchange(base, policy, p, response.packet)
          try {
            if (s.aborted) throw Error(tr('pairingCancelled'))
            await enter(session)
          } catch (e) {
            await new Transport(session).logout()
              .catch(() => {})
            throw e
          }
          void api.finish(p)
          pair = undefined
          return
        }
      }
    }
    void run().catch((e) => {
      if (pair) void api.cancel(pair)
      if (!s.aborted) fail(api.message(e))
    })
    return () => {
      blockers.delete('qr')
      control.abort()
      if (pair) void api.cancel(pair)
    }
  }, [base, policy, attempt, scan])
  return (
    <div className="grid justify-items-center gap-3 text-center">
      <h2 className="text-xl font-semibold">
        {scan ? tr('scanQr') : tr('qrSignIn')}
      </h2>
      <canvas
        ref={canvas}
        aria-label={tr('loginQr')}
        className={
          state === 'open' && !failure
            ? 'size-[min(240px,55vw,36dvh)] rounded-xl'
            : 'hidden'
        }
      />
      {failure ? (
        <>
          <p role="alert" className="text-sm">
            {failure}
          </p>
          <Button
            className="h-11 w-full"
            onClick={() => {
              fail('')
              display(undefined)
              show('')
              retry(attempt + 1)
            }}
          >
            {scan ? tr('scanAgain') : tr('newQr')}
          </Button>
        </>
      ) : !data ? (
        scan ? (
          <>
            <p className="text-sm">
              {tr('computerSteps')}
            </p>
            <Camera video={video} />
            <p className="text-sm text-muted-foreground">
              {tr('ownScreen')}
            </p>
          </>
        ) : (
          <p role="status">{tr('creatingRequest')}</p>
        )
      ) : state === 'delivered' ? (
        <p>{tr('openingApp')}</p>
      ) : (
        <>
          {state !== 'open' && <ShieldCheck className="size-10" />}
          <p className="text-sm text-muted-foreground" role="status">
            {scan
              ? state === 'checked'
                ? tr('confirmOnComputer')
                : tr('enterOnComputer')
              : state === 'open'
                ? tr('phoneSteps')
                : state === 'scanned'
                  ? tr('enterOnPhone')
                  : tr('confirmOnPhone')}
          </p>
          <div className="rounded-2xl bg-muted py-3 px-6 w-full">
            <p className="text-xs text-muted-foreground">
              {tr('verificationCode')}
            </p>
            <strong
              className="block text-[28px] font-semibold tracking-[0.16em] tabular-nums"
              data-pair-code
            >
              {data.code.slice(0, 3)} {data.code.slice(3)}
            </strong>
          </div>
          <p className="text-xs text-muted-foreground">
            {tr('timeLeft')} <Countdown end={data.end} /> {tr('noForward')}
          </p>
        </>
      )}
      <Button
        variant="ghost"
        className="h-11 w-full"
        disabled={state === 'delivered' && !failure}
        onClick={close}
      >
        <ArrowLeft /> {tr('back')}
      </Button>
    </div>
  )
}

async function readCamera(video: HTMLVideoElement, signal: AbortSignal) {
  if (!navigator.mediaDevices?.getUserMedia)
    throw Error(tr('noCamera'))
  const stream = await navigator.mediaDevices
    .getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } },
      audio: false,
    })
    .catch(() => {
      throw Error(
        tr('cameraPermission'),
      )
    })
  const stop = () => {
    stream.getTracks().forEach((t) => t.stop())
    video.srcObject = null
  }
  signal.addEventListener('abort', stop, { once: true })
  try {
    signal.throwIfAborted()
    video.srcObject = stream
    await video.play()
    const decode = (await import('jsqr')).default
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    const deadline = Date.now() + 120000
    while (!signal.aborted && Date.now() < deadline) {
      if (video.readyState >= 2 && video.videoWidth) {
        const ratio = Math.min(
          1,
          900 / Math.max(video.videoWidth, video.videoHeight),
        )
        canvas.width = video.videoWidth * ratio
        canvas.height = video.videoHeight * ratio
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
        const image = ctx.getImageData(0, 0, canvas.width, canvas.height)
        const qr = decode(image.data, image.width, image.height, {
          inversionAttempts: 'dontInvert',
        })
        if (qr) return qr.data
      }
      await new Promise((r) => setTimeout(r, 160))
    }
    throw Error(tr('scanExpired'))
  } finally {
    signal.removeEventListener('abort', stop)
    stop()
  }
}

type Device = { device_id: string; display_name?: string }
export function QrApproval({
  invite,
  c,
  device,
  back,
}: {
  c: Client
  invite: boolean
  device: Device | null
  back: () => void
}) {
  const checkingCode = useRef(false)
  const [p, scanned] = useState<api.Scan>(),
    [stage, show] = useState(device ? 'password' : invite ? 'invite' : 'scan'),
    [end, setEnd] = useState(0),
    [failure, fail] = useState(''),
    [busy, wait] = useState(false)
  const video = useRef<HTMLVideoElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [controller] = useState(() => new AbortController())
  const { signal } = controller
  useEffect(() => {
    blockers.add('qr')
    let captured: api.Pair | undefined
    if (!device)
      void (async () => {
        // Wait for the portal to mount before requesting the camera or drawing.
        while (!(invite ? canvas.current : video.current)) {
          signal.throwIfAborted()
          await new Promise((resolve) => requestAnimationFrame(resolve))
        }
        let item: api.Scan
        if (invite) {
          const host = await api.invite(c.transport!.session.server, signal)
          captured = host
          if (signal.aborted) {
            void api.cancel(host)
            return
          }
          await draw(canvas.current!, host.qr)
          setEnd(host.end)
          while (true) {
            await pause()
            signal.throwIfAborted()
            if (Date.now() >= host.end)
              throw Error(
                tr('reopenPairing'),
              )
            const info = await api.poll(host, signal)
            if (info.offer) {
              item = await api.readOffer(host, info.offer)
              break
            }
          }
        } else {
          const qr = await readCamera(video.current!, signal)
          signal.throwIfAborted()
          item = await api.claim(qr)
          captured = item
        }
        if (signal.aborted) {
          void api.cancel(item)
          return
        }
        scanned(item)
        show('code')
      })().catch((e) => {
        if (captured) void api.cancel(captured)
        if (!signal.aborted) fail(api.message(e))
      })
    return () => {
      controller.abort()
      blockers.delete('qr')
      if (captured) void api.cancel(captured)
    }
  }, [])
  useEffect(() => {
    if (!p || stage === 'sent' || failure) return
    const timer = setTimeout(
      () => {
        void api.cancel(p)
        fail(tr('expiredComputer'))
      },
      Math.max(0, p.end - Date.now()),
    )
    return () => clearTimeout(timer)
  }, [p, stage, failure])
  async function checkCode(value: string) {
    if (
      !p || stage !== 'code' || signal.aborted || checkingCode.current ||
      !/^[0-9]{6}$/.test(value)
    ) return
    // One attempt per QR request, even if autofill fires multiple input events.
    checkingCode.current = true
    wait(true)
    try {
      await api.check(p, value)
      if (!signal.aborted) show('password')
    } catch (e) {
      void api.cancel(p)
      if (!signal.aborted) fail(api.message(e))
    } finally {
      if (!signal.aborted) wait(false)
    }
  }
  const close = () => {
    if (!busy) back()
  }
  return (
    <Panel
      title={
        device
          ? tr('disconnectDevice')
          : invite
            ? tr('linkPhone')
            : tr('linkComputer')
      }
      close={close}
    >
      {failure ? (
        <p role="alert" className="text-sm">
          {failure}
        </p>
      ) : stage === 'invite' ? (
        <div className="grid gap-3 justify-items-center text-center">
          <p className="text-sm">
            {tr('phoneBrowser')} <strong>{tr('scanLabel')}</strong>{' '}
            {tr('cameraHint')}
          </p>
          <canvas
            ref={canvas}
            aria-label={tr('phoneQr')}
            className={
              end ? 'size-[min(260px,45dvh,60vw)] rounded-xl' : 'hidden'
            }
          />
          {end ? (
            <p className="text-sm text-muted-foreground">
              {tr('timeLeft')} <Countdown end={end} /> {tr('noShare')}
            </p>
          ) : (
            <p role="status">{tr('creatingRequest')}</p>
          )}
        </div>
      ) : stage === 'scan' ? (
        <>
          <p className="text-sm">
            {tr('computerQr')}
          </p>
          <Camera video={video} />
          <p className="text-sm text-muted-foreground">
            {tr('trustedQr')}
          </p>
        </>
      ) : stage === 'sent' ? (
        <p role="status">
          {invite
            ? tr('waitingPhone')
            : tr('waitingComputer')}
        </p>
      ) : (
        <form
          key={stage}
          autoComplete={stage === 'code' ? 'off' : undefined}
          className="grid min-w-0 grid-cols-1 gap-4"
          onSubmit={async (e) => {
            e.preventDefault()
            if (busy || stage !== 'password') return
            const form = e.currentTarget
            const value = String(new FormData(form).get('challenge') || '')
            form.reset()
            wait(true)
            try {
              if (device) {
                await api.revoke(c, value, device.device_id)
                toast.success(tr('signedOut'))
                back()
              } else if (p) {
                await api.approve(c, p, value, signal)
                show('sent')
                const deadline = Date.now() + 70000
                while (!signal.aborted) {
                  await pause()
                  if (Date.now() > deadline)
                    throw Error(
                      tr('checkDevices'),
                    )
                  const info = await api.poll(p, signal)
                  if (info.state === 'done') {
                    toast.success(
                      invite
                        ? tr('phoneConnected')
                        : tr('computerConnected'),
                    )
                    back()
                    return
                  }
                }
              }
            } catch (e) {
              if (p) void api.cancel(p)
              if (!signal.aborted) fail(api.message(e))
            } finally {
              wait(false)
            }
          }}
        >
          <div className="flex gap-3 items-center">
            <ShieldCheck className="size-6 shrink-0" />
            <div className="min-w-0">
              <b className="break-all">{deviceName(device?.display_name) || platformName(p?.platform)}</b>
              <p className="text-xs break-all text-muted-foreground">{c.uid}</p>
            </div>
          </div>
          {device ? (
            <p className="text-sm">
              {tr('revokeHint')}
            </p>
          ) : (
            <p className="text-sm">
              {invite
                ? tr('phoneWarning')
                : tr('computerWarning')}
            </p>
          )}
          {stage === 'code' ? (
            <div className="grid min-w-0 gap-2 text-sm">
              <label htmlFor="pair-otp">
                {invite
                  ? tr('digitsPhone')
                  : tr('digitsComputer')}
              </label>
              <InputOTP
                id="pair-otp"
                name="otp"
                type="text"
                inputMode="numeric"
                pattern={REGEXP_ONLY_DIGITS}
                maxLength={6}
                minLength={6}
                required
                autoFocus
                enterKeyHint="done"
                autoComplete="one-time-code"
                autoCorrect="off"
                autoCapitalize="none"
                data-1p-ignore="true"
                data-lpignore="true"
                data-bwignore="true"
                data-form-type="other"
                pushPasswordManagerStrategy="none"
                containerClassName="w-full min-w-0"
                disabled={busy}
                onChange={checkCode}
                pasteTransformer={(text) => {
                  const digits = text.replace(/[\s-]/g, '')
                  return /^[0-9]{1,6}$/.test(digits) ? digits : ''
                }}
              >
                <InputOTPGroup aria-hidden="true">
                  {Array.from({ length: 6 }, (_, index) => (
                    <InputOTPSlot key={index} index={index} />
                  ))}
                </InputOTPGroup>
              </InputOTP>
            </div>
          ) : (
            <label className="grid min-w-0 grid-cols-1 gap-2 text-sm">
              {tr('matrixPassword')}
              <Input
                className="h-11 text-base"
                type="password"
                name="challenge"
                required
                autoComplete="current-password"
              />
              <span className="text-xs text-muted-foreground">
                {tr('passwordDestination')}
              </span>
            </label>
          )}
          {p && (
            <p className="text-xs text-muted-foreground">
              {stage === 'code' && busy ? (
                <span role="status">{tr('checkingCode')}</span>
              ) : (
                <>{tr('requestExpires')} <Countdown end={p.end} /></>
              )}
            </p>
          )}
          {stage === 'password' && (
            <Button type="submit" className="h-11" disabled={busy}>
              <Check />
              {busy ? tr('checking') : device ? tr('endSession') : tr('confirmLogin')}
            </Button>
          )}
        </form>
      )}
      <Button variant="ghost" className="h-11" disabled={busy} onClick={close}>
        {failure ? tr('toDevices') : device || !p ? tr('cancel') : tr('decline')}
      </Button>
    </Panel>
  )
}
