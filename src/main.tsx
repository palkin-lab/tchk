import { trackChatViewport } from './chat-viewport'
import { tr, ui } from './i18n.ts'
import { useTranslation } from 'react-i18next'
import { useClock } from './clock-format.ts'
import { ClockSelect, LanguageSelect } from './LanguageSelect'
import { ConnectionCheck } from './ConnectionCheck'
import { Access } from './Access'
import { WebPush, usePushPreview } from './WebPush'
import { allowAlerts, listenForAlerts } from './notifications'
import { profileHash } from './room-profile'
import { StorageSettings } from './StorageSettings'
import { EditChats } from './EditChats'
import { useWorkspaceMotion } from './workspace-motion'
import { useFleetDrag } from './fleet-drag'
import { usePhoneNavigation } from './phone-navigation'
import { SettingsLayout, type SectionId } from './SettingsLayout'
import { Brand } from './Brand'
import { usePreventFileNavigation } from './file-drop'
import { useDayLabels } from './days'
import { QrMethods, QrApproval } from './PairUI'
import { deviceName, isQrDevice } from './device-labels'
import { FleetControls, commonLimits } from './Fleet'
import { Contacts } from './Contacts'
import { Button } from '@/components/ui/button'
import { toast } from 'sonner'
import { ask } from './panels'
import { useState, useEffect, useCallback, useContext, type ReactNode } from 'react'
import { SidebarVisible, SetSidebar } from './sidebar'
import { createRoot } from 'react-dom/client'
import { Minus, Plus, PanelLeft, RefreshCw, LogOut } from 'lucide-react'
import { Client, Room } from './matrix'
import { Chat } from './Chat'
import { blockers, err } from './content'
import './index.css'
import { Feedback } from './panels'
import { ThemeSegment, initTheme } from '@/components/macos/theme-toggle'
import { TabBar } from '@/components/macos/tab-bar'
import { GroupedSection } from '@/components/macos/grouped-section'
import { SettingsRow, SwitchRow } from '@/components/macos/settings-row'
import { MessagesSquare, Settings } from 'lucide-react'
initTheme()

const portable =
  document.documentElement.hasAttribute('data-portable') ||
  location.protocol === 'file:'
declare const VERSION: string
const version = typeof VERSION === 'string' ? VERSION : 'dev'
function usePref<T>(c: Client, key: string, init: T): [T, (x: T) => void] {
  const storage = c.storage
  const [value, set] = useState<T>(() => {
    try {
      const stored = JSON.parse(storage.getItem(key) || 'null')
      if (
        stored === null ||
        typeof stored !== typeof init ||
        Array.isArray(stored) !== Array.isArray(init)
      )
        return init
      return stored
    } catch {
      return init
    }
  })
  useEffect(() => {
    const memory = c.memory
    if (!memory || key !== c.prefix + 'alertText') return
    const sync = (event: StorageEvent) => {
      if (event.key === null || event.key === memory.alertTextKey)
        set((memory.getItem(key) === 'true') as T)
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [c, key])
  const save = useCallback((x: T) => {
    storage.setItem(key, JSON.stringify(x))
    set(x)
  }, [key, storage])
  return [value, save]
}
function SidebarState({ c, children }: { c: Client; children: ReactNode }) {
  const [visible, setVisible] = usePref(c, c.prefix + 'sidebarVisible', true)
  return (
    <SetSidebar.Provider value={setVisible}>
      <SidebarVisible.Provider value={visible}>{children}</SidebarVisible.Provider>
    </SetSidebar.Provider>
  )
}

function App() {
  useTranslation(undefined, { i18n: ui })
  return (
    <Access portable={portable}>
      {(c, onAccount) => (
        <SidebarState key={c.prefix} c={c}>
          <Workspace c={c} onAccount={onAccount} />
        </SidebarState>
      )}
    </Access>
  )
}
function Workspace({ c, onAccount }: { c: Client; onAccount?: () => void }) {
  useClock()
  usePreventFileNavigation()
  const dayLabels = useDayLabels()
  const p = c.prefix
  const ordinary = c.rooms.filter((r) => r !== c.saved && !r.readOnly)
  // Matrix does not guarantee the order of joined rooms.
  const primary = ordinary.find((r) => r.profile.primary)
  const initial = primary ? [primary, ...ordinary.filter((r) => r !== primary)] : ordinary
  const defaults = (initial.length ? initial : c.rooms)
    .slice(0, 2)
    .map((r) => r.key)
  const [current, activate] = usePref(c, p + 'active', defaults[0])
  const [selection, choose] = usePref(c, p + 'keys', defaults)
  const valid = [
    ...new Set(
      selection.filter((key) => c.rooms.some((room) => room.key === key)),
    ),
  ].slice(0, 6)
  const keys = valid.length ? valid : defaults
  const [width, measure] = useState(innerWidth)
  const narrow = width < 768
  const panelKey = p + 'panelVisible'
  const panelStorage = c.storage
  // Only an explicit choice overrides the layout default, including after resize.
  const [panelChoice, choosePanel] = useState(() => {
    const value = panelStorage.getItem(panelKey)
    return value === 'true' ? true : value === 'false' ? false : undefined
  })
  const panelVisible = panelChoice ?? !narrow
  function setPanelVisible(visible: boolean) {
    panelStorage.setItem(panelKey, JSON.stringify(visible))
    choosePanel(visible)
  }
  const [panelOpen, split] = usePref(c, p + 'multi', !primary)
  const multi = panelOpen && (!narrow || panelVisible)
  const active = (
    multi ? keys.includes(current) : c.rooms.some((r) => r.key === current)
  )
    ? current
    : keys[0]
  const fleet = useFleetDrag(keys, choose)
  const [storedLayout, arrange] = usePref(c, p + 'layout', 'grid')
  const layout = ['rows', 'columns', 'grid'].includes(storedLayout)
    ? storedLayout
    : 'grid'
  const [enlarged, enlarge] = usePref(c, p + 'fleetFocus', '')
  const setSidebar = useContext(SetSidebar)
  const [alertingVisible, setAlertingVisible] = usePref(
      c,
      p + 'alertingVisible',
      true,
    ),
    [newsVisible, setNewsVisible] = usePref(c, p + 'newsVisible', true),
    [mobile, list] = useState(!c.storage.getItem(p + 'opened'))
  const [jump, go] = useState<{ key: string; id: string }>()
  const [section, preferences] = useState<false | 'settings' | SectionId>(false)
  const [alerts, enableAlerts] = usePref(c, p + 'alerts', false)
  const [previewText, setPreviewText] = usePref(c, p + 'alertText', false)
  usePushPreview(c, previewText)
  const [sound, setSound] = usePref(c, p + 'alertSound', true)
  useEffect(() => {
    if (!alerts || c.demo || !window.Notification || Notification.permission !== 'granted'
        || !navigator.serviceWorker) return
    return listenForAlerts(c, previewText, sound)
  }, [c, alerts, previewText, sound])
  const settings = !!section
  const [, refresh] = useState(0)
  const [applying, setApplying] = useState(false)
  const [available, update] = useState(''),
    [checking, check] = useState('')
  const [scale, setScale] = usePref(c, p + 'messageScale', 100)
  const zoom =
    Number.isInteger(scale) && scale >= 80 && scale <= 150 ? scale : 100
  const [edit, editing] = useState(false)
  const [storedCols, setFleetCols] = usePref(c, p + 'fleetCols', 2)
  const fleetCols =
    Number.isInteger(storedCols) && storedCols > 0 && storedCols <= 6
      ? storedCols
      : 2
  const lastPanel = p + 'fleetActive'
  useEffect(() => {
    if (multi && keys.includes(active)) c.storage.setItem(lastPanel, active)
  }, [multi, active])
  const single = !multi || narrow
  const phonePage = section || (mobile ? 'list' : 'chat')
  const hideChat = narrow && phonePage !== 'chat'
  const { root, back, backToList, preview } = usePhoneNavigation(
    narrow,
    phonePage,
    (page) => {
      preferences(page === 'chat' || page === 'list' ? false : page)
      list(page !== 'chat')
      if (page === 'chat') c.storage.setItem(p + 'opened', '1')
      else c.storage.removeItem(p + 'opened')
    },
  )
  useEffect(() => {
    if (narrow && !hideChat && root.current) return trackChatViewport(root.current)
  }, [narrow, hideChat, root])
  const { slideSidebar, resizeFleet, arrangeFleet, departures, changeFleet } =
    useWorkspaceMotion(
      root,
      !narrow,
      setSidebar,
      fleet.grid,
      enlarge,
      single,
    )
  const previewList = preview && (!section || section === 'settings')
  const shown = single ? [active] : keys
  const shared = single || narrow ? undefined : commonLimits(c.rooms, shown)
  const cols =
    single || layout === 'rows'
      ? 1
      : layout === 'columns'
        ? shown.length
        : Math.min(fleetCols, shown.length)
  const rows = Math.ceil(shown.length / cols)
  const selected = single || keys.length === 1 ? -1 : keys.indexOf(enlarged)
  const spansTail =
    layout === 'grid' &&
    selected === shown.length - 1 &&
    shown.length % cols !== 0
  function tracks(n: number, focusIndex: number, min: number) {
    if (n === 1) return 'minmax(0,1fr)'
    return Array.from(
      { length: n },
      (_, i) => 'minmax(' + min + 'px,' + (i === focusIndex ? 3 : 1) + 'fr)',
    ).join(' ')
  }
  const blocked = () => !!(blockers.size || c.pending)
  function open(r: Room, id?: string) {
    if (narrow) preferences(false)
    editing(false)
    split(false)
    activate(r.key)
    list(false)
    c.storage.setItem(p + 'opened', '1')
    if (id) go({ key: r.key, id })
  }
  function switchChat(k: string) {
    const removing = keys.includes(k)
    if (removing ? keys.length === 1 : keys.length >= 6) return
    if (removing && blockers.has(k))
      return toast.error(tr('finishInChat'))
    const next = removing ? keys.filter((v) => v !== k) : [...keys, k]
    function commit() {
      if (removing) {
        if (k === active) activate(next[0])
        if (enlarged === k || next.length < 2) enlarge('')
      } else if (narrow) activate(k)
      choose(next)
    }
    if (single) commit()
    else changeFleet(k, commit)
  }
  function showPanel() {
    const saved = c.storage.getItem(lastPanel) || ''
    if (!multi) activate(keys.includes(saved) ? saved : keys[0])
    c.storage.setItem(p + 'opened', '1')
    editing(false)
    list(false)
    split(true)
  }
  async function leave() {
    if (blocked())
      return toast.error(tr('finishFirst'))
    if (!c.demo) {
      if (
        await ask(
          tr('logoutMatrix'),
        )
      )
        onAccount?.()
      return
    }
    if (
      !(await ask(
        tr('restartDemo'),
      ))
    )
      return
    Object.keys(c.storage)
      .filter((k) => k.startsWith(p))
      .forEach((k) => c.storage.removeItem(k))
    location.reload()
  }
  if (c.demo) c.change = () => refresh((n) => n + 1)
  async function probe(manual = false) {
    if (portable) return
    try {
      const res = await fetch('/chat/version.json', {
        cache: 'no-store', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(8000),
      })
      if (!res.ok) throw Error()
      const v = await res.json()
      if (typeof v?.version !== 'string' || !v.version) throw Error()
      if (v.version !== version) {
        await (
          await navigator.serviceWorker?.getRegistration('/chat/')
        )?.update()
        update(v.version)
      } else if (manual) check(tr('latest'))
    } catch {
      if (manual) check(tr('checkNetwork'))
    }
  }
  function failUpdate(message: string) {
    setApplying(false)
    toast.error(message)
  }
  useEffect(() => {
    if (!applying) return
    const timer = window.setTimeout(
      () =>
        failUpdate(
          tr('noBrowserResponse'),
        ),
      15000,
    )
    return () => window.clearTimeout(timer)
  }, [applying])
  async function apply() {
    if (applying) return
    const busyMessage =
      tr('updateBlocked')
    if (blocked()) return failUpdate(busyMessage)
    setApplying(true)
    try {
      const reg = await navigator.serviceWorker?.getRegistration('/chat/')
      for (let i = 0; reg?.installing && !reg.waiting && i < 60; i++) {
        await new Promise((res) => setTimeout(res, 150))
      }
      if (blocked()) return failUpdate(busyMessage)
      if (reg?.waiting) {
        reg.waiting.postMessage('apply')
        return
      }
      if (reg?.installing)
        return failUpdate(tr('updateDownloading'))
      // Another tab may already have activated the worker. Only reload
      // this tab after confirming that a newer build is still available.
      const res = await fetch('/chat/version.json', {
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(4000),
      })
      if (!res.ok) throw Error()
      const current = (await res.json()).version
      if (!current || current === version) {
        update('')
        setApplying(false)
        return
      }
      if (blocked()) return failUpdate(busyMessage)
      if (reg?.waiting) reg.waiting.postMessage('apply')
      else location.reload()
    } catch {
      failUpdate(tr('updateNetwork'))
    }
  }
  useEffect(() => {
    const size = () => {
      measure(innerWidth)
      if (innerWidth >= 768) editing(false)
    }
    const guard = (e: BeforeUnloadEvent) => {
      if (blocked()) {
        e.preventDefault()
        e.returnValue = true
      }
    }
    const message = (e: MessageEvent) => {
      if (e.data === 'ready?') e.ports[0].postMessage(!blocked())
      if (e.data === 'blocked')
        failUpdate(
          tr('updateOtherTab'),
        )
      if ((e.data?.alertTag || e.data?.openAlert) && !c.demo && !c.disposed) {
        const rooms = [...c.rooms]
        void Promise.all(rooms.map(r => profileHash(c.prefix, r.key))).then(tags => {
          const room = rooms[tags.indexOf(e.data.alertTag || e.data.openAlert)]
          const match = !!room && !c.disposed && c.rooms.includes(room)
          if (e.data.alertTag) e.ports[0]?.postMessage(match)
          else if (match) open(room)
        })
      }
      if (e.data?.open) {
        const r = c.rooms.find((r) => r.key === e.data.open)
        if (r) open(r)
      }
    }
    const alert = /^#alert=([a-f0-9]{64})$/.exec(location.hash)
    if (alert && !c.demo) {
      history.replaceState(history.state, '', location.pathname + location.search)
      const rooms = c.rooms.filter(r => r.joined && !r.locked)
      void Promise.all(rooms.map(r => profileHash(c.prefix,r.key))).then(tags => {
        const room = rooms[tags.indexOf(alert[1])]
        if (room && !c.disposed && c.rooms.includes(room)) open(room)
      })
    }
    if (location.hash.startsWith('#room=')) {
      const room = c.rooms.find((r) => r.key === location.hash.slice(6))
      history.replaceState(
        history.state,
        '',
        location.pathname + location.search,
      )
      if (room) open(room)
    }
    const sw = portable ? undefined : navigator.serviceWorker
    // The initial claim can arrive after the chat has mounted. Remember it
    // so that a subsequent activation refreshes this tab as well.
    let controller = sw?.controller
    const reload = () => {
      const previous = controller
      controller = sw?.controller
      if (!controller || !previous || previous === controller) return
      if (blocked()) {
        failUpdate(
          tr('updateReady'),
        )
        return
      }
      location.reload()
    }
    sw?.addEventListener('message', message)
    sw?.addEventListener('controllerchange', reload)
    window.addEventListener('resize', size)
    window.addEventListener('beforeunload', guard)
    // Discover releases without interrupting drafts, recordings or uploads.
    let checkingVersion = false
    const discover = () => {
      if (portable || document.hidden || checkingVersion) return
      checkingVersion = true
      void probe().finally(() => { checkingVersion = false })
    }
    discover()
    const pollVersion = window.setInterval(discover, 900000)
    document.addEventListener('visibilitychange', discover)
    window.addEventListener('online', discover)
    return () => {
      clearInterval(pollVersion)
      document.removeEventListener('visibilitychange', discover)
      window.removeEventListener('online', discover)
      window.removeEventListener('resize', size)
      window.removeEventListener('beforeunload', guard)
      sw?.removeEventListener('message', message)
      sw?.removeEventListener('controllerchange', reload)
    }
  }, [])
  type Device = { device_id: string; display_name?: string }
  const devicesOpen = section === 'devices' && c.pairing
  const [link, connect] = useState<Device | 'invite' | null>()
  const [devices, display] = useState<Device[] | null>()
  useEffect(() => { if (!devicesOpen) connect(undefined) }, [devicesOpen])
  useEffect(() => {
    if (!devicesOpen || c.demo || link !== undefined) return
    let cancelled = false
    display(undefined)
    void c.transport!.request('/_matrix/client/v3/devices')
      .then((data) => {
        if (!cancelled) display(Array.isArray(data.devices) ? data.devices : null)
      })
      .catch(() => { if (!cancelled) display(null) })
    return () => { cancelled = true }
  }, [devicesOpen, c, link])
  const selectedSection = section === 'settings' ? 'view' : section
  const settingsBody = devicesOpen ? (
    <>
      <GroupedSection title={tr('linkDevice')}>
        <QrMethods
          choose={(method) => connect(method === 'display' ? 'invite' : null)}
        />
      </GroupedSection>
      <GroupedSection title={tr('activeSessions')}>
        {devices?.length ? (
          devices.map((d) => {
            const current = d.device_id === c.transport!.session.device_id
            const name = deviceName(d.display_name)
            const canRevoke = !!c.transport!.session.device_id && !current && isQrDevice(d.display_name)
            return (
              <SettingsRow
                key={d.device_id}
                className="wrap-anywhere"
                label={name || d.device_id}
                hint={
                  current
                    ? tr('thisDevice')
                    : canRevoke
                      ? tr('endSession')
                      : undefined
                }
                onClick={canRevoke ? () => connect(d) : undefined}
                chevron={canRevoke}
              />
            )
          })
        ) : (
          <SettingsRow
            label={
              devices === undefined
                ? tr('loading')
                : devices === null
                  ? tr('sessionsFailed')
                  : tr('noData')
            }
          />
        )}
      </GroupedSection>
    </>
  ) :
    selectedSection === 'view' ? (
      <>
        <GroupedSection>
          <SettingsRow label={tr('language')}>
            <LanguageSelect />
          </SettingsRow>
          <SettingsRow label={tr('timeFormat')}>
            <ClockSelect />
          </SettingsRow>
          <SettingsRow label={tr('theme')}>
            <ThemeSegment />
          </SettingsRow>
          <SettingsRow
            label={tr('chatScale')}
            hint={tr('messagesOnly')}
            className="gap-2"
          >
            <div className="flex items-center rounded-lg bg-muted p-0.5">
              <Button
                variant="ghost"
                size="icon"
                title={tr('smaller')}
                aria-label={tr('smaller')}
                disabled={zoom <= 80}
                onClick={() => setScale(Math.max(80, zoom - 10))}
              >
                <Minus />
              </Button>
              <Button
                variant="ghost"
                className="w-14 px-0 tabular-nums"
                title={tr('resetZoom')}
                aria-label={tr('resetScale')}
                onClick={() => setScale(100)}
              >
                <span aria-live="polite">{zoom} %</span>
              </Button>
              <Button
                variant="ghost"
                size="icon"
                title={tr('larger')}
                aria-label={tr('larger')}
                disabled={zoom >= 150}
                onClick={() => setScale(Math.min(150, zoom + 10))}
              >
                <Plus />
              </Button>
            </div>
          </SettingsRow>
        </GroupedSection>
        <GroupedSection title={tr('chatList')}>
          <SwitchRow
            label={tr('showPanel')}
            checked={panelVisible}
            onCheckedChange={setPanelVisible}
          />
          {c.alerting && (
            <SwitchRow
              label={tr('showMonitoring')}
              checked={alertingVisible}
              onCheckedChange={setAlertingVisible}
            />
          )}
          {c.news && (
            <SwitchRow
              label={tr('showNews')}
              checked={newsVisible}
              onCheckedChange={setNewsVisible}
            />
          )}
        </GroupedSection>
      </>
    ) : selectedSection === 'storage' && !c.demo ? (
      <StorageSettings c={c} />
    ) : selectedSection === 'connection' && c.transport ? (
      <GroupedSection>
        <SettingsRow label="Matrix" value={c.online ? tr('connected') : tr('reconnecting')} />
        <ConnectionCheck transport={c.transport} />
      </GroupedSection>
    ) : selectedSection === 'notifications' && !c.demo ? (
      <GroupedSection>
        <SwitchRow label={tr('appOpen')} hint={tr('alertsHint')} checked={alerts}
          onCheckedChange={async on => {
            if (!on) enableAlerts(false)
            else if (await allowAlerts()) {
              if (!c.disposed) enableAlerts(true)
            } else toast.error(tr('notificationUnavailable'))
          }} />
        <WebPush c={c} />
        {(alerts || (c.webPush && !c.webPush.probeOnly)) && (
          <SwitchRow label={tr('showText')} hint={tr('showTextHint')}
            checked={previewText} onCheckedChange={setPreviewText} />
        )}
        {alerts && <SwitchRow label={tr('alertSound')} checked={sound} onCheckedChange={setSound} />}
      </GroupedSection>
    ) : selectedSection === 'about' ? (
      <GroupedSection
        title={
          <span className="mb-2 flex items-center gap-3 normal-case">
            <Brand width={115} />
            <span className="text-muted-foreground">{version}</span>
          </span>
        }
        footer={checking}
      >
        {c.demo ? (
          <SettingsRow
            label={tr('standaloneDemo')}
            hint={tr('demoHint')}
          />
        ) : (
          <SettingsRow label={c.uid} hint={c.transport?.session.server} />
        )}
        <SettingsRow label={tr('whatsNew')} hint={tr('releaseNotes')} />
        {!portable && (
          <SettingsRow
            label={tr('checkUpdates')}
            onClick={() => void probe(true)}
          >
            <RefreshCw className="size-4" />
          </SettingsRow>
        )}
      </GroupedSection>
    ) : null
  const logout = (
    <div className="flex flex-col gap-2 break-all">
      {onAccount &&
        (c.demo ? (
          <Button
            className="h-10"
            onClick={async () => {
              if (blocked())
                return toast.error(
                  tr('finishFirst'),
                )
              if (
                await ask(
                  tr('selectServer'),
                )
              )
                onAccount()
            }}
          >
            {tr('connectMatrix')}
          </Button>
        ) : narrow ? (
          <span className="px-2 text-xs text-muted-foreground">
            {c.uid}
            <br />
            {c.transport?.session.server}
          </span>
        ) : null)}
      <Button
        variant="ghost"
        className="h-10 text-destructive hover:text-destructive"
        onClick={() => void leave().catch(err)}
      >
        <LogOut />
        {c.demo ? tr('resetDemo') : tr('signOutDevice')}
      </Button>
    </div>
  )
  return (
    <main
      ref={root}
      className={
        'workspace ' + (multi ? 'multi ' : '') + (narrow ? 'narrow' : '')
      }
    >
      <SidebarVisible.Consumer>
        {(sidebar) => {
          const side = narrow ? phonePage === 'list' : sidebar
          return (
            <aside
              hidden={narrow && !side && !previewList}
              className={!side && (!narrow || previewList) ? 'tucked' : undefined}
              inert={!side}
              aria-hidden={!side}
            >
              <div className="sidebar-content">
                <div className="title">
                  <h1 className="surface">
                    {tr('chats')}
                    {c.demo && (!multi || narrow) && (
                      <small className="ml-2 font-normal">{tr('demo')}</small>
                    )}
                  </h1>
                  {narrow ? (
                    <EditChats edit={edit} toggle={() => editing(!edit)} />
                  ) : (
                    <div className="surface sidebar-actions">
                      <Button
                        variant="ghost"
                        size="icon"
                        title={tr('settings')}
                        aria-label={tr('settings')}
                        onClick={() => preferences('settings')}
                      >
                        <Settings />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        title={tr('hideChats')}
                        aria-label={tr('hideChats')}
                        onClick={() => slideSidebar(false)}
                      >
                        <PanelLeft />
                      </Button>
                    </div>
                  )}
                </div>
                <Contacts
                  visible={side}
                  c={c}
                  active={active}
                  multi={multi}
                  narrow={narrow}
                  edit={edit}
                  keys={keys}
                  storage={p + 'pinnedRooms'}
                  open={open}
                  panelVisible={panelVisible}
                  alertingVisible={alertingVisible}
                  newsVisible={newsVisible}
                  showPanel={showPanel}
                />
              </div>
            </aside>
          )
        }}
      </SidebarVisible.Consumer>
      {
        <div className="right" hidden={hideChat}>
          {multi && (
            <FleetControls
              shared={shared}
              rooms={c.rooms}
              keys={keys}
              active={active}
              activate={activate}
              layout={layout}
              cols={fleetCols}
              toggle={switchChat}
              arrange={(next, count = fleetCols) => {
                if (layout === next && count === fleetCols) return
                arrangeFleet(() => {
                  if (count !== fleetCols) setFleetCols(count)
                  if (layout !== next) arrange(next)
                })
              }}
              narrow={narrow}
              showList={() => slideSidebar(true)}
              status={c.demo ? tr('demo') : c.online ? undefined : tr('connecting')}
            />
          )}
          <div className="gridScroll">
            <div
              ref={fleet.grid}
              className="chat-grid"
              style={{
                gridTemplateColumns: tracks(
                  cols,
                  spansTail ? -1 : selected % cols,
                  245,
                ),
                gridTemplateRows: tracks(
                  rows,
                  Math.floor(selected / cols),
                  190,
                ),
                minWidth: cols > 1 ? cols * 255 : 0,
                minHeight: rows > 1 ? rows * 202 : 0,
              }}
            >
              {c.rooms.map((r) => (
                <Chat
                  hideQuota={!!shared}
                  dayLabels={dayLabels}
                  zoom={zoom}
                  key={r.key}
                  r={r}
                  c={c}
                  active={active === r.key}
                  visible={shown.includes(r.key) && !hideChat}
                  exiting={single ? undefined : departures.get(r.key)}
                  back={back}
                  focus={() => {
                    if (active !== r.key) activate(r.key)
                  }}
                  fleetGeometry={[selected, cols, rows].join('/')}
                  sidebarButton={
                    !multi && !narrow
                      ? () => slideSidebar(true)
                      : undefined
                  }
                  multi={multi && !narrow}
                  remove={
                    multi &&
                    !narrow &&
                    (keys.length > 1 || departures.has(r.key))
                      ? () => switchChat(r.key)
                      : undefined
                  }
                  enlarged={enlarged === r.key}
                  toggleSize={
                    !single && (keys.length > 1 || departures.has(r.key))
                      ? () => resizeFleet(enlarged === r.key ? '' : r.key)
                      : undefined
                  }
                  open={open}
                  grip={
                    !single && (keys.length > 1 || departures.has(r.key))
                      ? fleet.handle(r.key)
                      : undefined
                  }
                  jump={jump?.key === r.key ? jump.id : undefined}
                  clear={() => go(undefined)}
                />
              ))}
              <style>
                {shown
                  .map(
                    (k, i) =>
                      '.chat-grid > section:nth-of-type(' +
                      (c.rooms.findIndex((r) => r.key === k) + 1) +
                      '){order:' +
                      i +
                      (layout === 'grid' &&
                      !single &&
                      i === shown.length - 1 &&
                      shown.length % cols
                        ? ';grid-column:span ' + (cols - (i % cols))
                        : '') +
                      '}',
                  )
                  .join('')}
              </style>
            </div>
          </div>
        </div>
      }
      {available && (
        <div className="update">
          <span role="status">
            {applying ? tr('updating') : tr('updateAvailable')}
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => preferences('about')}
          >
            {tr('whatsNew')}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={applying}
            onClick={() => update('')}
          >
            {tr('later')}
          </Button>
          <Button size="sm" disabled={applying} onClick={() => void apply()}>
            {tr('update')}
          </Button>
        </div>
      )}
      {narrow && preview && section && section !== 'settings' && (
        <div className="settings-parent" inert>
          <SettingsLayout
            showPairing={c.pairing} matrixSession={!c.demo}
            narrow
            selected="settings"
            select={preferences}
            back={back}
            close={back}
            logout={logout}
            parent
          >
            {null}
          </SettingsLayout>
        </div>
      )}
      {section && (
        <SettingsLayout
          showPairing={c.pairing} matrixSession={!c.demo}
          narrow={narrow}

          selected={section}
          select={preferences}
          back={back}
          close={() => preferences(false)}
          logout={logout}
        >
          {settingsBody}
        </SettingsLayout>
      )}
      {devicesOpen && link !== undefined && <QrApproval c={c} invite={link === 'invite'}
        device={link === 'invite' ? null : link} back={() => connect(undefined)} />}
      {(hideChat || preview) && (
        <TabBar
          className="tab-capsule"
          items={[
            {
              id: 'list',
              label: tr('chats'),
              icon: MessagesSquare,
              href: '#list',
              active: !settings,
            },
            {
              id: 'settings',
              label: tr('settings'),
              icon: Settings,
              href: '#settings',
              active: settings,
            },
          ]}
          onSelect={(item, e) => {
            e.preventDefault()
            if (item.id === 'settings') {
              if (section && section !== 'settings') back()
              else if (settings)
                document.querySelector('.settings-scroll')?.scrollTo({ top: 0 })
              else {
                editing(false)
                preferences('settings')
              }
            } else if (settings) backToList()
            else document.querySelector('.contacts')?.scrollTo({ top: 0 })
          }}
        />
      )}
    </main>
  )
}
if (!portable && 'serviceWorker' in navigator && import.meta.env.PROD)
  void navigator.serviceWorker
    .register('/chat/sw.js', { scope: '/chat/', updateViaCache: 'none' })
    .catch(() => {})
createRoot(document.getElementById('root')!).render(
  <>
    <App />
    <Feedback />
  </>,
)
