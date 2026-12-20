import { tr } from '../../i18n.ts'

import { useLayoutEffect, useRef, type ComponentType, type MouseEvent } from "react"

import { cn } from "@/lib/utils"

type TabBarItem = {
  id: string
  label: string
  icon: ComponentType<{ className?: string; strokeWidth?: number }>
  href: string
  active: boolean
}

type TabBarProps = {
  items: TabBarItem[]
  /** Переход без перезагрузки; без обработчика работает обычная ссылка. */
  onSelect?: (item: TabBarItem, e: MouseEvent<HTMLAnchorElement>) => void
  className?: string
}

function TabBar({ items, onSelect, className }: TabBarProps) {
  const nav = useRef<HTMLElement>(null)
  const selected = items.find((item) => item.active)?.id
  const previous = useRef(selected)
  useLayoutEffect(() => {
    // Opening the list or restoring a tab is not a change of selection.
    if (previous.current && selected && previous.current !== selected)
      nav.current?.setAttribute("data-switched", "")
    previous.current = selected
  }, [selected])

  return (
    <nav
      ref={nav}
      aria-label={tr('sections')}
      className={cn(
        "tab-bar glass fixed inset-x-0 bottom-0 z-40 flex shadow-[0_-0.5px_0_var(--separator)] md:hidden",
        className
      )}
    >
      {items.map((it) => (
        <a
          key={it.id}
          href={it.href}
          onClick={onSelect && ((e) => onSelect(it, e))}
          aria-current={it.active ? "page" : undefined}
          className={cn(
            "tab-bar-item flex min-w-0 flex-1 touch-manipulation flex-col items-center justify-center gap-0.5 text-[10px] leading-none font-medium transition-colors motion-reduce:transition-none",
            it.active ? "text-foreground" : "text-muted-foreground"
          )}
        >
          {/* Активная вкладка — тот же значок толще: у SF Symbols это
              заливка, у lucide заливки нет, толщина её заменяет. */}
          <it.icon className="size-6" strokeWidth={it.active ? 2.25 : 1.6} />
          <span className="max-w-full truncate">{it.label}</span>
        </a>
      ))}
    </nav>
  )
}

export { TabBar, type TabBarItem }
