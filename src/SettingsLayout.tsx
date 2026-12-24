import { tr } from './i18n.ts'
import { BackChevron } from './BackChevron'
import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { Tabs } from '@base-ui/react/tabs'
import { Bell, Smartphone, Network, HardDrive, Info, Palette } from 'lucide-react'
import { GroupedSection } from '@/components/macos/grouped-section'
import { SettingsRow } from '@/components/macos/settings-row'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { ScrollArea } from '@/components/ui/scroll-area'

const sections = [
  { id: 'view', get label() { return tr('appearance') }, icon: Palette },
  { id: 'notifications', get label() { return tr('notifications') }, icon: Bell },
  { id: 'devices', get label() { return tr('devices') }, icon: Smartphone },
  { id: 'storage', get label() { return tr('storage') }, icon: HardDrive },
  { id: 'connection', get label() { return tr('connection') }, icon: Network },
  { id: 'about', get label() { return tr('about') }, icon: Info },
] as const
export type SectionId = (typeof sections)[number]['id']
export function isSection(value: unknown): value is SectionId {
  return sections.some((item) => item.id === value)
}

function PhoneHeading({ label, back }: { label?: string; back: () => void }) {
  const title = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    const el = title.current!
    // Measure just the two labels, including any change when the font loads.
    const [root, section] = el.children
    const measure = () => {
      el.style.setProperty(
        '--root-width',
        root.getBoundingClientRect().width + 'px',
      )
      el.style.setProperty(
        '--section-width',
        section.getBoundingClientRect().width + 'px',
      )
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(root)
    observer.observe(section)
    return () => observer.disconnect()
  }, [label])
  return (
    <div className="title settings-title" data-section={label ? '' : undefined}>
      {label && (
        <Button
          variant="ghost"
          className="surface settings-back"
          aria-label={tr('backSettings')}
          onClick={back}
        >
          <BackChevron />
        </Button>
      )}
      <h1
        id="settings-heading"
        ref={title}
        className="surface"
        aria-label={label ?? tr('settings')}
      >
        <span aria-hidden="true">{tr('settings')}</span>
        <span aria-hidden="true">{label}</span>
      </h1>
    </div>
  )
}

type Props = {
  showPairing?: boolean
  matrixSession: boolean
  parent?: boolean
  narrow: boolean
  selected: SectionId | 'settings'
  select: (id: SectionId) => void
  back: () => void
  close: () => void
  logout: ReactNode
  children: ReactNode
}
export function SettingsLayout({
  narrow,
  showPairing,
  matrixSession,
  parent,
  selected,
  select,
  back,
  close,
  logout,
  children,
}: Props) {
  // The desktop dialog lives in a portal. Mark its background directly
  // so mutating a chat never needs a document-wide :has() check.
  useLayoutEffect(() => {
    if (narrow) return
    const root = document.getElementById('root')
    root?.setAttribute('data-settings-open', '')
    return () => root?.removeAttribute('data-settings-open')
  }, [narrow])
  const items = sections.filter(
    (s) => (showPairing || s.id !== 'devices') &&
      (matrixSession || (s.id !== 'notifications' && s.id !== 'storage' && s.id !== 'connection')),
  )
  const active = items.find((item) => item.id === selected)
  if (narrow)
    return (
      <section
        className={parent ? 'phone-settings-preview' : 'phone-settings'}
        aria-labelledby={parent ? undefined : 'settings-heading'}
      >
        {!parent && <PhoneHeading label={active?.label} back={back} />}
        <div className="settings-body">
          <ScrollArea
            key={selected}
            className={
              parent
                ? 'min-h-0 flex-1 overflow-hidden'
                : 'settings-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain'
            }
            contentClassName="settings-content flex flex-col gap-5 px-4 pt-2 pb-5 [&>*]:shrink-0"
          >
            {active ? (
              children
            ) : (
              <>
                <GroupedSection>
                  {items.map(({ id, label, icon: Icon }) => (
                    <SettingsRow
                      key={id}
                      label={
                        <span className="flex items-center gap-3">
                          <Icon className="size-5" />
                          {label}
                        </span>
                      }
                      chevron
                      onClick={() => select(id)}
                    />
                  ))}
                </GroupedSection>
                {logout}
              </>
            )}
          </ScrollArea>
        </div>
      </section>
    )
  const current = active ?? items[0]
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <DialogContent
        data-settings-window=""
        className="h-[min(470px,88dvh)] gap-0 overflow-hidden rounded-2xl bg-grouped p-0 sm:max-w-[714px]"
      >
        <Tabs.Root
          orientation="vertical"
          value={current.id}
          onValueChange={(id) => {
            if (isSection(id)) select(id)
          }}
          className="grid min-h-0 grid-cols-[212px_minmax(0,1fr)]"
        >
          <div className="flex min-h-0 flex-col gap-3 overflow-y-auto border-r border-separator bg-cell px-3 py-4">
            <DialogTitle className="px-2 text-lg font-semibold tracking-tight">
              {tr('settings')}
            </DialogTitle>
            <Tabs.List aria-label={tr('settingsSections')} className="grid gap-1">
              {items.map(({ id, label, icon: Icon }) => (
                <Tabs.Tab
                  key={id}
                  value={id}
                  className="flex min-h-10 items-center gap-2.5 rounded-lg px-3 text-left hover:bg-muted/60 focus-visible:outline-offset-[-2px] data-active:bg-muted data-active:font-semibold"
                >
                  <Icon className="size-[17px]" />
                  {label}
                </Tabs.Tab>
              ))}
            </Tabs.List>
            <div className="mt-auto [&>button]:w-full [&>button]:text-[13px]">
              {logout}
            </div>
          </div>
          {items.map(({ id, label }) => (
            <Tabs.Panel
              key={id}
              value={id}
              className="flex min-h-0 min-w-0 flex-col"
            >
              <h2 className="px-5 pt-4 pb-3 text-lg font-semibold tracking-tight">
                {label}
              </h2>
              <ScrollArea
                className="settings-scroll min-h-0 overflow-y-auto overscroll-contain"
                contentClassName="flex flex-col gap-4 px-5 pb-4 [&>*]:shrink-0"
              >
                {id === current.id && children}
              </ScrollArea>
              <div className="mt-auto flex justify-end px-5 pt-2 pb-4">
                <Button className="min-w-24" onClick={close}>
                  {tr('done')}
                </Button>
              </div>
            </Tabs.Panel>
          ))}
        </Tabs.Root>
      </DialogContent>
    </Dialog>
  )
}
