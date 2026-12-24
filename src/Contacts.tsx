import { tr } from './i18n.ts'
import { useRecentMotion } from './recent-motion'
import { AgentStatus } from './AgentStatus'
import { useRef, useState } from 'react'
import { ask } from './panels'
import { err } from './content'
import { Bookmark, GripVertical, Pin, PinOff, PanelsTopLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { UnreadCount } from './MicroMotion'
import { Separator } from '@/components/ui/separator'
import { Avatar, clock, activity } from './Chat'
import { Client, Room, body } from './matrix'

type Props = {
  c: Client
  active: string
  multi: boolean
  narrow: boolean
  visible: boolean
  keys: string[]
  storage: string
  open: (r: Room) => void
  panelVisible: boolean
  alertingVisible: boolean
  newsVisible: boolean
  showPanel: () => void
  edit: boolean
}
export function Contacts({
  c,
  active,
  multi,
  narrow,
  visible,
  keys,
  storage,
  open,
  panelVisible,
  alertingVisible,
  newsVisible,
  showPanel,
  edit,
}: Props) {
  const [creating, setCreating] = useState(false)
  async function createSaved() {
    if (creating || !(await ask(tr('createSaved')))) return
    setCreating(true)
    try {
      open(await c.createSaved())
    } catch (e) {
      err(e)
    } finally {
      setCreating(false)
    }
  }
  const agents = c.rooms.filter((r) => r !== c.saved && !r.readOnly)
  const [pins, setPins] = useState<string[]>(() => {
    try {
      const saved: unknown = JSON.parse(c.storage.getItem(storage) || '[]')
      return Array.isArray(saved)
        ? [...new Set(saved.filter((k) => agents.some((r) => r.key === k)))]
        : []
    } catch {
      return []
    }
  })
  const [drag, dragging] = useState('')
  const target = useRef('')
  const [over, hover] = useState('')
  const [announcement, speak] = useState('')
  const list = useRef<HTMLElement>(null)
  const pinned = pins
    .map((k) => agents.find((r) => r.key === k))
    .filter((r): r is Room => !!r)
  const recent = agents
    .filter((r) => !pins.includes(r.key))
    .sort(
      (a, b) =>
        (b.list().items.at(-1)?.origin_server_ts || 0) -
        (a.list().items.at(-1)?.origin_server_ts || 0),
    )
  useRecentMotion(list, recent.map(r => r.key), visible && c.online && !drag && !edit)
  function persist(order: string[]) {
    c.storage.setItem(storage, JSON.stringify(order))
    setPins(order)
  }
  function togglePin(r: Room) {
    const yes = pins.includes(r.key)
    persist(yes ? pins.filter((k) => k !== r.key) : [...pins, r.key])
    speak(tr(yes ? 'pinRemoved' : 'pinAdded', { name: r.name }))
  }
  function reorder(from: string, to: string) {
    const i = pins.indexOf(from),
      j = pins.indexOf(to)
    if (i < 0 || j < 0 || i === j) return
    const next = [...pins]
    next.splice(i, 1)
    next.splice(j, 0, from)
    persist(next)
    speak(tr('roomPosition', { name: agents.find((r) => r.key === from)?.name ?? '', number: j + 1 }))
  }
  function stop() {
    target.current = ''
    dragging('')
    hover('')
  }
  function mark(key: string) {
    target.current = key
    hover(key)
  }
  function row(r: Room) {
    const last = r.list().items.at(-1),
      draft = c.storage.getItem(c.prefix + r.key + ':draft')
    const saved = r === c.saved,
      special = saved || r.readOnly,
      fixed = pins.includes(r.key),
      selected = !edit && !multi && active === r.key && !narrow
    const action = activity(r, c)
    const preview =
      action ||
      (r.locked
        ? tr('unsupportedEncryption')
        : draft
          ? tr('draft') + draft
          : last
            ? (last.sender === c.uid ? tr('youPrefix') : '') +
              body(last).replace(/[*#~]/g, '')
            : r.readOnly
              ? r === c.news
                ? tr('newsDigests')
                : tr('monitoring')
              : saved
                ? tr('privateNotes')
                : !c.online
                  ? tr('connecting')
                  : tr('noMessages'))
    const canDrag = fixed && pins.length > 1
    const title = (fixed ? tr('unpinPrefix') : tr('pinPrefix')) + r.name
    return (
      <div
        key={r.key}
        data-recent={special || fixed ? undefined : r.key}
        data-pin={fixed ? r.key : undefined}
        className={
          'contact group ' +
          (selected ? 'selected ' : '') +
          (drag === r.key ? 'drag-source ' : '') +
          (over === r.key && drag !== over
            ? pins.indexOf(drag) < pins.indexOf(over)
              ? 'drop-after'
              : 'drop-before'
            : '')
        }
        draggable={canDrag && !narrow && !edit}
        onDragStart={(e) => {
          if (!canDrag || narrow || edit) {
            e.preventDefault()
            return
          }
          dragging(r.key)
          e.dataTransfer.effectAllowed = 'move'
          e.dataTransfer.setData('application/x-dialog-room', r.key)
        }}
        onDragOver={(e) => {
          if (fixed && drag) {
            e.preventDefault()
            mark(r.key)
          }
        }}
        onDrop={(e) => {
          e.preventDefault()
          reorder(e.dataTransfer.getData('application/x-dialog-room'), r.key)
          stop()
        }}
        onDragEnd={stop}
      >
        <Button
          variant="ghost"
          className="room"
          aria-current={selected ? 'true' : undefined}
          onClick={() => {
            if (edit && !special) togglePin(r)
            else open(r)
          }}
        >
          <Avatar r={r} />
          <span className="grow">
            <span className="name">
              <strong dir="auto">{r.name}</strong>
              {last && !r.locked && !edit && (
                <time>{clock(last.origin_server_ts)}</time>
              )}
            </span>
            <span className="name">
              {special ? (
                <small>{preview}</small>
              ) : (
                <AgentStatus
                  value={preview}
                  active={!!action}
                  event={draft ? undefined : last?.event_id}
                  visible={visible}
                />
              )}
              {!!r.unread && <UnreadCount value={r.unread} />}
            </span>
          </span>
        </Button>
        {!special && (!narrow || edit) && (
          <Button
            title={title}
            aria-label={title}
            variant="ghost"
            size="icon"
            className={
              'pin-toggle ' +
              (!fixed && !edit
                ? 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
                : '')
            }
            onClick={() => togglePin(r)}
          >
            {fixed && edit ? (
              <PinOff />
            ) : (
              <Pin className={fixed ? 'fill-current' : ''} />
            )}
          </Button>
        )}
        {edit && canDrag && (
          <Button
            title={tr('move') + r.name}
            aria-label={tr('move') + r.name}
            size="icon-lg"
            className="touch-none select-none cursor-grab"
            variant="ghost"
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault()
                reorder(
                  r.key,
                  pins[pins.indexOf(r.key) + (e.key === 'ArrowUp' ? -1 : 1)],
                )
              }
            }}
            onPointerDown={(e) => {
              e.preventDefault()
              e.currentTarget.setPointerCapture(e.pointerId)
              dragging(r.key)
              mark(r.key)
            }}
            onPointerMove={(e) => {
              if (
                !e.currentTarget.hasPointerCapture(e.pointerId) ||
                !list.current
              )
                return
              const rect = list.current.getBoundingClientRect()
              if (e.clientY < rect.top + 36) list.current.scrollTop -= 12
              if (e.clientY > rect.bottom - 36) list.current.scrollTop += 12
              const el = document
                .elementFromPoint(e.clientX, e.clientY)
                ?.closest<HTMLElement>('[data-pin]')
              if (el?.dataset.pin) mark(el.dataset.pin)
            }}
            onPointerUp={() => {
              reorder(r.key, target.current)
              stop()
            }}
            onPointerCancel={stop}
          >
            <GripVertical />
          </Button>
        )}
      </div>
    )
  }
  return (
    <nav ref={list} className="contacts" aria-label={tr('chats')}>
      {c.saved && row(c.saved)}
      {c.canCreateSaved && (
        <div className="contact">
          <Button variant="ghost" className="room" disabled={creating} onClick={createSaved}>
            <div className="avatar avatar-saved" aria-hidden="true"><Bookmark /></div>
            <span className="grow">
              <span className="name"><strong>{tr('savedRoom')}</strong></span>
              <span className="name"><small>{tr('privateNotes')}</small></span>
            </span>
          </Button>
        </div>
      )}
      {panelVisible && (
        <div className={'contact ' + (multi && !narrow ? 'selected' : '')}>
          <Button
            variant="ghost"
            className="room panel-link"
            title={tr('multipleChats')}
            aria-current={multi ? 'page' : undefined}
            onClick={showPanel}
          >
            <div className="avatar avatar-panel">
              <PanelsTopLeft />
            </div>
            <span className="grow">
              <span className="name">
                <strong>{tr('panel')}</strong>
              </span>
              <span className="name">
                <small>
                  {keys
                    .map((k) => c.rooms.find((r) => r.key === k)?.name)
                    .join(', ')}
                </small>
              </span>
            </span>
          </Button>
        </div>
      )}
      {alertingVisible && c.alerting && row(c.alerting)}
      {newsVisible && c.news && row(c.news)}
      <Separator className="my-2" />
      {pins.length > 0 && (
        <>
          <div className="section-label">{tr('pinnedChats')}</div>
          {pinned.map(row)}
        </>
      )}
      {!!recent.length && (
        <>
          {(pins.length > 0 || edit) && (
            <div className="section-label">{tr('otherChats')}</div>
          )}
          {recent.map(row)}
        </>
      )}
      <span aria-live="polite" className="sr-only">
        {announcement}
      </span>
    </nav>
  )
}
