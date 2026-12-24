import { WhenCollapsed } from './sidebar'
import { tr } from './i18n.ts'
import {
  ChevronDown,
  LayoutGrid,
  Columns3,
  Rows3,
  Plus,
  X,
  PanelLeft,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuCheckItem,
} from '@/components/ui/dropdown-menu'
import type { Room, Status } from './matrix'

import { LimitMeter } from '@/components/macos/activity-rings'

// Ignore personal notes and the read-only alert feed. An unknown account
// must never make two agents look as though they share the same budget.
export function commonLimits(rooms: Room[], keys: string[]) {
  const agents = rooms.filter(
    (r) => keys.includes(r.key) && r.role !== 'saved' && !r.readOnly,
  )
  const first = agents[0]?.status
  if (
    !first?.quotaGroup ||
    !first.limits?.length ||
    agents.some((r) => r.status.quotaGroup !== first.quotaGroup)
  )
    return
  return first.limits
}
function FleetLimits({ limits }: { limits: NonNullable<Status['limits']> }) {
  return (
    <div role="group"
      className="fleet-island shared-quota"
      data-count={limits.length}
      title={tr('sharedLimits')}
      aria-label={
        tr('sharedUsed') +
        limits
          .map(
            (q) =>
              q.used +
              tr('percentOver') +
              (q.minutes === 10080
                ? tr('weekPeriod')
                : q.minutes === 300
                  ? tr('fiveHourPeriod')
                  : q.minutes + tr('minutes')),
          )
          .join(', ')
      }
    >
      {limits.map((q, i) => (
        <LimitMeter
          key={i}
          label={
            q.minutes === 10080
              ? tr('week')
              : q.minutes === 300
                ? tr('session')
                : tr('limit')
          }
          pct={q.used}
          index={i}
          className="min-w-0 flex-1"
        />
      ))}
    </div>
  )
}

const FLEET_LAYOUTS = {
  grid: { get label() { return tr('grid') } },
  columns: { get label() { return tr('horizontal') } },
  rows: { get label() { return tr('vertical') } },
}
type FleetLayout = keyof typeof FLEET_LAYOUTS
function LayoutSwitch({
  layout,
  onLayout,
  cols,
}: {
  layout: FleetLayout
  onLayout: (v: FleetLayout, cols?: number) => void
  cols: number
}) {
  return (
    <div
      className="fleet-island fleet-layout"
      role="group"
      aria-label={tr('layout')}
    >
      {(Object.keys(FLEET_LAYOUTS) as FleetLayout[]).map((k) =>
        k === 'grid' ? (
          <div key={k} className="flex items-center">
            <Button
              size="icon"
              variant={layout === k ? 'default' : 'ghost'}
              className="rounded-l-full rounded-r-none"
              aria-pressed={layout === k}
              title={tr('gridTitle', { count: cols })}
              aria-label={FLEET_LAYOUTS[k].label}
              onClick={() => onLayout(k)}
            >
              <LayoutGrid />
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    size="icon"
                    variant={layout === k ? 'default' : 'ghost'}
                    className="fleet-cols rounded-l-none rounded-r-full"
                    title={tr('columnCount')}
                    aria-label={tr('columnCount')}
                  />
                }
              >
                <ChevronDown className="size-3" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                {[2, 3].map((c) => (
                  <DropdownMenuCheckItem
                    key={c}
                    checked={cols === c}
                    onClick={() => onLayout('grid', c)}
                  >
                    {tr('gridChoice', { count: c })}
                  </DropdownMenuCheckItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        ) : (
          <Button
            key={k}
            size="icon"
            variant={layout === k ? 'default' : 'ghost'}
            aria-pressed={layout === k}
            title={FLEET_LAYOUTS[k].label}
            aria-label={FLEET_LAYOUTS[k].label}
            onClick={() => onLayout(k)}
          >
            {k === 'columns' ? <Columns3 /> : <Rows3 />}
          </Button>
        ),
      )}
    </div>
  )
}

export function FleetControls({
  rooms,
  keys,
  layout,
  arrange,
  cols,
  toggle,
  narrow,
  active,
  activate,
  showList,
  shared,
  status,
}: {
  rooms: Room[]
  keys: string[]
  layout: string
  arrange: (v: FleetLayout, cols?: number) => void
  cols: number
  toggle: (k: string) => void
  narrow: boolean
  active: string
  activate: (k: string) => void
  showList?: () => void
  shared?: Status["limits"]
  status?: string
}) {
  const rest = rooms.filter((r) => !keys.includes(r.key))
  const addLabel = keys.length === 6 ? tr('maxChats') : tr('addChat')
  const addChat = (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant={narrow ? 'head' : 'ghost'}
            className={narrow ? undefined : 'fleet-add'}
            aria-label={narrow ? tr('panelChats') : addLabel}
            size={narrow ? 'icon-head' : 'default'}
            title={narrow ? tr('panelChats') : tr('addChat')}
            disabled={!narrow && keys.length >= 6}
          />
        }
      >
        <Plus />
        {!narrow && <span>{addLabel}</span>}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48">
        {rest.map((r) => (
          <DropdownMenuItem
            key={r.key}
            className="h-10"
            disabled={keys.length >= 6}
            onClick={() => toggle(r.key)}
          >
            <Plus />
            {r.name}
          </DropdownMenuItem>
        ))}
        {narrow && keys.length > 1 && (
          <DropdownMenuItem
            className="h-10 border-t"
            onClick={() => toggle(active)}
          >
            <X />
            {tr('removeThisChat')}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
  const connection = status && <small>{status}</small>
  if (narrow)
    return (
      <div className="bar">
        <div className="flex flex-1 gap-1 overflow-x-auto py-1">
          {keys.map((k) => (
            <Button
              size="sm"
              variant={k === active ? 'default' : 'ghost'}
              key={k}
              onClick={() => activate(k)}
            >
              {rooms.find((r) => r.key === k)?.name}
            </Button>
          ))}
        </div>
        {addChat}
        {connection}
      </div>
    )

  return (
    <div className="bar fleet-bar">
      {showList && (
        <WhenCollapsed>
          <div className="fleet-island">
            <Button
              variant="ghost"
              size="icon"
              title={tr('showChats')}
              aria-label={tr('showChats')}
              onClick={showList}
            >
              <PanelLeft />
            </Button>
          </div>
        </WhenCollapsed>
      )}
      <div className="fleet-island">
        <h2>{tr('panel')}</h2>
        {connection}
      </div>
      <LayoutSwitch
        layout={layout as FleetLayout}
        onLayout={arrange}
        cols={cols}
      />
      {shared && <FleetLimits limits={shared} />}
      <div className="fleet-island fleet-actions">
        {addChat}
      </div>
    </div>
  )
}
