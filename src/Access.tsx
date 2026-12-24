import { toast } from 'sonner'
import { restoreLogin, saveLogin, forgetLogin } from './saved-session'
import { tr } from './i18n.ts'
import { removePush } from './WebPush'
import { changeCache } from './media-cache'
import { useState, useEffect, useRef, type ReactNode } from 'react'
import { ArrowRight, ChevronLeft, Server, LoaderCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { LanguageSelect } from './LanguageSelect'
import { Brand } from './Brand'
import { QrLogin, QrMethods, type QrMethod } from './PairUI'
import { GroupedSection } from '@/components/macos/grouped-section'
import { QrCode } from 'lucide-react'
import { checkPairing, watchStatus } from './extensions'
import { Client } from './matrix'
import {
  Transport,
  config,
  ConfigError,
  login,
  origin,
  probe,
  readSession,
  sessionKey,
  type Session,
} from './server'

function Screen({ children }: { children: ReactNode }) {
  return (
    <main className="fixed inset-0 flex flex-col overflow-y-auto bg-grouped px-4 py-10 text-sm text-foreground">
      <div className="mx-auto my-auto flex w-full max-w-[410px] shrink-0 flex-col items-center gap-6 py-4">
        <Brand width={142} />
        <section className="flex w-full flex-col gap-4 rounded-3xl bg-cell p-6 shadow-sm">
          {children}
        </section>
        <LanguageSelect />
      </div>
    </main>
  )
}

function describe(e: unknown) {
  if (
    e instanceof Error &&
    !(e instanceof TypeError) &&
    !(e instanceof DOMException)
  )
    return e.message
  return tr('serverMissing')
}
export function Access({
  portable,
  children,
}: {
  portable: boolean
  children: (c: Client, onAccount?: () => void) => ReactNode
}) {
  const [qr, pairing] = useState<QrMethod | 'choose' | null>(null)
  const [hasQR, enableQR] = useState(false)
  const [client, setClient] = useState<Client>()
  const workspaces = useRef<Awaited<ReturnType<typeof config>>['workspaces']>(undefined)
  const [servers, setServers] = useState<string[]>()
  const [address, setAddress] = useState('')
  const [confirmed, confirm] = useState('')
  const [retry, setRetry] = useState<Client>()
  const [error, fail] = useState('')
  const [busy, wait] = useState(tr('loading'))
  const [, refresh] = useState(0)
  const controller = useRef(new AbortController())
  const running = useRef<Client | undefined>(undefined)
  const reset = () => {
    controller.current.abort()
    controller.current = new AbortController()
    running.current?.transport?.abort.abort()
    running.current = undefined
    pairing(null)
    enableQR(false)
    setClient(undefined)
    setRetry(undefined)
    confirm('')
    fail('')
    wait('')
  }
  function demo() {
    reset()
    setClient(new Client())
  }
  function forget(c: Client) {
    c.memory?.clear()
    const saved = sessionStorage.getItem(sessionKey)
    if (saved) {
      try {
        if (JSON.parse(saved).access_token === c.transport?.session.access_token)
          sessionStorage.removeItem(sessionKey)
      } catch { sessionStorage.removeItem(sessionKey) }
    }
    for (const key of Object.keys(sessionStorage))
      if (key.startsWith(c.prefix)) sessionStorage.removeItem(key)
    return Promise.all([
      changeCache(c, { clear: true, logout: true }),
      c.transport && forgetLogin(c.transport.session).catch(() => {
        toast.error(tr('forgetLoginError'))
      }),
    ])
  }
  async function exit(c: Client) {
    if (!c.transport) {
      reset()
      if (!servers) fail(tr('configMissing'))
      return
    }
    wait(tr('signingOut'))
    const [cache, push] = await Promise.allSettled([forget(c), removePush(c)])
    reset()
    wait(tr('signingOut'))
    const [server] = await Promise.allSettled([c.transport.logout()])
    const warnings = []
    if (push.status === 'rejected') warnings.push(tr('pushFailed'))
    if (server.status === 'rejected')
      warnings.push(
        tr('signoutUnconfirmed'),
      )
    if (cache.status === 'rejected')
      warnings.push(tr('cacheClearFailed'))
    if (warnings.length) fail(warnings.join(' '))
    wait('')
  }
  async function connect(session: Session, signal: AbortSignal, fresh = false) {
    const transport = new Transport(session)
    const c = new Client(transport, workspaces.current?.[session.server])
    running.current = c
    transport.expired = () => {
      if (running.current !== c) return
      void forget(c).catch(() => {})
      reset()
      fail(tr('expiredSession'))
    }
    c.change = () => refresh((n) => n + 1)
    try {
      wait(tr('checkingAccount'))
      await transport.verify()
      signal.throwIfAborted()
      sessionStorage.setItem(sessionKey, JSON.stringify(session))
      try { await saveLogin(session, fresh) }
      catch { toast.error(tr('saveLoginError')) }
      signal.throwIfAborted()
      wait(tr('loadingRooms'))
      await c.syncOnce()
      signal.throwIfAborted()
      c.memory?.restore()
      setClient(c)
      pairing(null)
      const space = workspaces.current?.[session.server]
      if (space?.agentStatus === true) watchStatus(c, transport)
      if (space?.pairing === true) {
        const s = transport.abort.signal
        void checkPairing(session.server, s).then(ok => {
          if (!s.aborted && ok) { c.pairing = true; c.change() }
        })
      }
      wait('')
      void c.follow()
    } catch (e) {
      if (signal.aborted) return
      transport.abort.abort()
      confirm('')
      wait('')
      fail(describe(e))
      setRetry(c)
    }
  }
  useEffect(() => {
    const signal = controller.current.signal
    async function boot() {
      if (portable) {
        demo()
        return
      }
      try {
        const { servers: choices, workspaces: profiles } = await config(signal)
        if (signal.aborted) return
        workspaces.current = profiles
        setServers(choices)
        const tab = readSession(choices)
        const saved = await restoreLogin(choices).catch(() => undefined)
        if (signal.aborted) return
        const session = tab ?? saved
        setAddress(session?.server || choices[0] || '')
        if (session) await connect(session, signal)
        else wait('')
      } catch (e) {
        if (!signal.aborted) {
          setServers(undefined)
          wait('')
          fail(e instanceof ConfigError ? tr('configMissing') + ' ' + tr('site') + e.message : tr('configMissing'))
        }
      }
    }
    void boot()
    return () => {
      controller.current.abort()
      running.current?.transport?.abort.abort()
    }
  }, [portable])

  async function submit(form: HTMLFormElement) {
    const signal = controller.current.signal
    if (busy) return
    fail('')
    try {
      if (!confirmed) {
        const server = origin(address)
        if (!servers || (servers.length && !servers.includes(server)))
          throw Error(tr('chooseServer'))
        wait(tr('checkingServer'))
        const supported = await probe(server, signal)
        if (supported && workspaces.current?.[server]?.pairing === true) {
          void checkPairing(server, signal, true).then(ok => {
            if (!signal.aborted) enableQR(ok)
          })
        }
        if (!signal.aborted) {
          setAddress(server)
          confirm(server)
          wait('')
        }
        return
      }
      const data = new FormData(form)
      const field = form.elements.namedItem('password') as HTMLInputElement
      field.value = ''
      wait(tr('signingIn'))
      const session = await login(
        confirmed,
        String(data.get('user')),
        String(data.get('password')),
        signal,
        servers!,
      )
      if (!signal.aborted) await connect(session, signal, true)
    } catch (e) {
      if (signal.aborted) return
      wait('')
      fail(describe(e))
    }
  }
  if (qr && confirmed && !busy && !retry && !client)
    return (
      <Screen>
        <p className="text-center break-all text-sm text-muted-foreground">{confirmed}</p>
        {qr === 'choose' ? <>
          <h2 className="text-center text-xl font-semibold">{tr('qrSignIn')}</h2>
          <GroupedSection bodyClassName="bg-muted/60"><QrMethods login choose={pairing} /></GroupedSection>
          <Button variant="ghost" onClick={() => pairing(null)}><ChevronLeft />{tr('signInPassword')}</Button>
        </> : <QrLogin base={confirmed} policy={JSON.stringify(servers)} scan={qr === 'scan'}
          close={() => pairing('choose')} enter={session => connect(session, controller.current.signal, true)} />}
      </Screen>
    )
  if (retry)
    return (
      <Screen>
        <h1 className="text-xl font-semibold">{tr('openChatsFailed')}</h1>
        <p className="break-all">
          {retry.uid}
          <br />
          {retry.transport?.session.server}
        </p>
        <p role="alert">{error}</p>
        <Button
          onClick={() => {
            setRetry(undefined)
            fail('')
            void connect(retry.transport!.session, controller.current.signal)
          }}
        >
          {tr('retry')}
        </Button>
        <Button variant="ghost" onClick={() => void exit(retry)}>
          {tr('signOutMatrix')}
        </Button>
      </Screen>
    )
  if (client) {
    if (!client.rooms.length)
      return (
        <Screen>
          <h1 className="text-xl font-semibold">{tr('noChats')}</h1>
          <div className="break-all">
            {client.uid}
            <br />
            {client.transport?.session.server}
          </div>
          <p>
            {tr('joinRoom')}
          </p>
          <Button onClick={() => void exit(client)}>{tr('signOutMatrix')}</Button>
        </Screen>
      )
    return children(client, !portable ? () => void exit(client) : undefined)
  }
  return (
    <Screen>
      <h1 className="text-xl font-semibold">
        {confirmed ? tr('matrixLogin') : tr('homeserver')}
      </h1>
      {servers && (
        <form
          key={confirmed || 'choose'}
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            void submit(e.currentTarget)
          }}
        >
          {!confirmed ? (
            <>
              <label className="flex flex-col gap-2 font-medium">
                {tr('serverAddress')}
                {servers.length ? (
                  <select
                    className="h-11 w-full rounded-xl border bg-cell px-3 text-base"
                    value={address}
                    disabled={!!busy}
                    onChange={(e) => setAddress(e.target.value)}
                  >
                    {servers.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                ) : (
                  <Input
                    className="h-11"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    type="url"
                    required
                    disabled={!!busy}
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder="https://matrix.example.org"
                  />
                )}
              </label>
              <p className="text-muted-foreground">
                {tr('serverHint')}
              </p>
            </>
          ) : (
            <>
              <div className="flex gap-2 rounded-xl bg-muted p-3">
                <Server className="mt-0.5 size-4 shrink-0" />
                <div className="min-w-0">
                  {tr('passwordServer')}
                  <br />
                  <strong className="break-all" dir="ltr">
                    {confirmed}
                  </strong>
                </div>
              </div>
              <label className="grid gap-1.5">
                {tr('username')}
                <Input
                  className="h-11"
                  name="user"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  autoComplete="username"
                  placeholder="@user:example.org"
                  readOnly={!!busy}
                />
              </label>
              <label className="grid gap-1.5">
                {tr('password')}
                <Input
                  name="password"
                  className="h-11"
                  required
                  type="password"
                  autoComplete="current-password"
                  readOnly={!!busy}
                />
              </label>
            </>
          )}
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          <Button type="submit" className="h-11 rounded-xl" disabled={!!busy}>
            {busy ? (
              <>
                <LoaderCircle className="animate-spin" />
                {busy}
              </>
            ) : (
              <>
                {confirmed ? tr('signIn') : tr('resume')}
                <ArrowRight />
              </>
            )}
          </Button>
          {confirmed && hasQR && !busy && (
            <Button variant="outline" type="button" className="h-11 rounded-xl" onClick={() => pairing('choose')}>
              <QrCode /> {tr('qrSignIn')}
            </Button>
          )}
          {confirmed && (
            <Button
              variant="outline"
              type="button"
              disabled={!!busy}
              onClick={reset}
            >
              <ChevronLeft />
              {tr('otherServer')}
            </Button>
          )}
        </form>
      )}
      {!servers && <p role="status">{error || busy}</p>}
      {!busy && !servers && (
        <Button onClick={() => location.reload()}>{tr('retry')}</Button>
      )}
      {!busy && (
        <Button variant="ghost" onClick={demo}>
          {tr('openDemo')}
        </Button>
      )}
    </Screen>
  )
}
