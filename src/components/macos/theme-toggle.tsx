import { tr } from '../../i18n.ts'

import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from "react"
import { Moon, Sun, SunMoon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuCheckItem, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { cn } from "@/lib/utils"

type ThemePref = "system" | "dark" | "light"

const THEME_KEY = "tchk-demo.theme"
const THEME_EVENT = "tchk-demo-theme-change"
const DARK = "(prefers-color-scheme: dark)"

const getLABELS = (): Record<ThemePref, string> => ({ system: tr('systemTheme'), dark: tr('darkTheme'), light: tr('lightTheme') })
const NEXT: Record<ThemePref, ThemePref> = { system: "dark", dark: "light", light: "system" }
const ICONS: Record<ThemePref, ReactNode> = {
  system: <SunMoon className="size-4" />,
  dark: <Moon className="size-4" />,
  light: <Sun className="size-4" />,
}

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches
const canAnchor = () => typeof CSS !== "undefined" && CSS.supports("anchor-name: --a")
const ANCHOR = "--theme-origin"

/**
 * Диск от кнопки from: растёт 400 мс, на полном покрытии apply(), гаснет
 * 180 мс. Радиус равен диагонали окна (macos-theme.css), так что окно закрыто
 * из любой точки. Без условий для диска apply() сразу.
 */
function themeDisk(from: Element | null | undefined, toDark: boolean, apply: () => void) {
  const el = from as HTMLElement | null | undefined
  const box = el?.isConnected ? el.getBoundingClientRect() : null
  const onScreen = !!box && box.width > 0 && box.bottom > 0 && box.top < innerHeight && box.right > 0 && box.left < innerWidth
  if (!el || !onScreen || reducedMotion() || !canAnchor()) {
    apply()
    return
  }
  const prevAnchor = el.style.getPropertyValue("anchor-name")
  el.style.setProperty("anchor-name", ANCHOR)
  const disk = document.createElement("div")
  disk.className = "theme-disk"
  disk.dataset.to = toDark ? "dark" : "light"
  document.body.append(disk)
  let applied = false
  const applyOnce = () => {
    if (!applied) {
      applied = true
      apply()
    }
  }
  disk
    .animate({ transform: ["scale(0)", "scale(1)"] }, { duration: 400, easing: "cubic-bezier(0.4, 0, 0.2, 1)", fill: "forwards" })
    .finished.then(() => {
      applyOnce()
      return disk.animate({ opacity: [1, 0] }, { duration: 180, easing: "ease-out", fill: "forwards" }).finished
    })
    .catch(() => {})
    .finally(() => {
      applyOnce()
      disk.remove()
      if (prevAnchor) el.style.setProperty("anchor-name", prevAnchor)
      else el.style.removeProperty("anchor-name")
    })
}

function readTheme(): ThemePref {
  try {
    const v = localStorage.getItem(THEME_KEY)
    return v === "dark" || v === "light" ? v : "system"
  } catch {
    return "system"
  }
}

function applyTheme() {
  const pref = readTheme()
  const isDark = pref === "dark" || (pref === "system" && window.matchMedia(DARK).matches)
  document.documentElement.classList.toggle("dark", isDark)
  const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
  if (icon && !document.documentElement.hasAttribute("data-portable") && location.protocol !== "file:") icon.href = isDark ? "/chat/icon-dark.svg" : "/chat/icon.svg"
}

/** Вызвать в main.tsx до createRoot. */
function initTheme() {
  applyTheme()
  window.matchMedia(DARK).addEventListener("change", applyTheme)
  window.addEventListener(THEME_EVENT, applyTheme)
  // Выбор в другой вкладке того же приложения.
  window.addEventListener("storage", (e) => e.key === THEME_KEY && applyTheme())
}

const subscribeDark = (cb: () => void) => {
  const mq = window.matchMedia(DARK)
  mq.addEventListener("change", cb)
  return () => mq.removeEventListener("change", cb)
}

/**
 * Выбранный режим, итоговая тема и смена. setTheme(next, from) — from это
 * нажатый элемент: от его центра растёт диск. Без from тема меняется сразу.
 */
function useTheme() {
  const [theme, setState] = useState<ThemePref>(readTheme)
  const systemDark = useSyncExternalStore(subscribeDark, () => window.matchMedia(DARK).matches)

  // Кнопка в сайдбаре и сегмент — разные экземпляры хука: держим их в лад.
  useEffect(() => {
    const sync = () => setState(readTheme())
    window.addEventListener(THEME_EVENT, sync)
    window.addEventListener("storage", sync)
    return () => {
      window.removeEventListener(THEME_EVENT, sync)
      window.removeEventListener("storage", sync)
    }
  }, [])

  const setTheme = (next: ThemePref, from?: Element | null) => {
    if (next === readTheme()) return
    const apply = () => {
      try {
        localStorage.setItem(THEME_KEY, next)
      } catch {
        /* приватный режим: тема продержится до перезагрузки */
      }
      setState(next)
      window.dispatchEvent(new Event(THEME_EVENT))
    }
    const toDark = next === "dark" || (next === "system" && window.matchMedia(DARK).matches)
    // Видимая тема не меняется (system → dark при тёмной ОС): диск не нужен.
    if (toDark === document.documentElement.classList.contains("dark")) {
      apply()
      return
    }
    themeDisk(from, toDark, apply)
  }

  const isDark = theme === "dark" || (theme === "system" && systemDark)
  return { theme, isDark, setTheme, cycle: (from?: Element | null) => setTheme(NEXT[theme], from) }
}

/**
 * Иконки лежат друг на друге: уходящая поворачивается и гаснет, новая
 * проявляется. Без этого смена выглядит как подмена картинки. Годится для
 * любой пары состояний («на весь экран» / «обычная ширина»).
 */
function IconSwap({ active, icons }: { active: string; icons: Record<string, ReactNode> }) {
  return (
    <span className="relative inline-flex size-4 shrink-0">
      {Object.entries(icons).map(([key, node]) => (
        <span
          key={key}
          aria-hidden
          className={cn(
            "absolute inset-0 transition-all duration-300 ease-out motion-reduce:transition-none",
            key === active ? "rotate-0 scale-100 opacity-70" : "-rotate-90 scale-50 opacity-0"
          )}
        >
          {node}
        </span>
      ))}
    </span>
  )
}

/** Кнопка внизу сайдбара: system → dark → light по кругу. Метрики — как у пунктов GlassSidebar. */
function ThemeButton({ collapsed = false, className }: { collapsed?: boolean; className?: string }) {
  const { theme, cycle } = useTheme()
  const label = `${tr('themePrefix')}${getLABELS()[theme]}`
  return (
    <button
      type="button"
      onClick={(e) => cycle(e.currentTarget)}
      title={tr('switchTheme')}
      aria-label={collapsed ? label : undefined}
      className={cn(
        "flex h-8 w-full shrink-0 items-center gap-2 rounded-md px-2.5 text-left text-[13px] text-muted-foreground outline-none transition-colors",
        "hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring",
        collapsed && "justify-center px-0",
        className
      )}
    >
      <IconSwap active={theme} icons={ICONS} />
      {!collapsed && <span className="min-w-0 flex-1 truncate">{label}</span>}
    </button>
  )
}

const getMENU = (): [ThemePref, string][] => [
  ["system", tr('systemDefault')],
  ["light", tr('light')],
  ["dark", tr('dark')],
]


function ThemeHeaderButton({ className }: { className?: string }) {
  const { theme, setTheme } = useTheme()
  const trigger = useRef<HTMLButtonElement>(null)
  const label = `${tr('themePrefix')}${getLABELS()[theme]}`
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        ref={trigger}
        render={<Button variant="outline" size="icon-sm" className={cn("max-md:size-9", className)} aria-label={label} title={label} />}
      >
        <IconSwap active={theme} icons={ICONS} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="glass min-w-44 rounded-xl">
        {getMENU().map(([v, text]) => (
          <DropdownMenuCheckItem key={v} checked={theme === v} onClick={() => setTheme(v, trigger.current)}>
            {text}
          </DropdownMenuCheckItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

const getSEGMENTS = (): [ThemePref, string][] => [
  ["system", tr('auto')],
  ["light", tr('light')],
  ["dark", tr('dark')],
]

/**
 * Сегмент «Авто / Светлая / Тёмная» для строки настроек (справа от подписи
 * «Тема»). Сегменты, а не круг по нажатию: на телефоне видны все три значения.
 * Стрелки ←/→ двигают выбор, как в радиогруппе.
 */
function ThemeSegment({ className }: { className?: string }) {
  const { theme, setTheme } = useTheme()
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0
    if (!step) return
    e.preventDefault()
    const i = (getSEGMENTS().findIndex(([v]) => v === theme) + step + getSEGMENTS().length) % getSEGMENTS().length
    const btn = e.currentTarget.children[i] as HTMLElement
    btn.focus()
    setTheme(getSEGMENTS()[i][0], btn)
  }
  return (
    <div role="radiogroup" aria-label={tr('theme')} onKeyDown={onKeyDown} className={cn("flex rounded-lg bg-secondary p-0.5", className)}>
      {getSEGMENTS().map(([v, label]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={theme === v}
          tabIndex={theme === v ? 0 : -1}
          onClick={(e) => setTheme(v, e.currentTarget)}
          className={cn(
            "touch-manipulation rounded-md px-2.5 py-1 text-[13px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
            theme === v ? "bg-background font-medium shadow-sm" : "text-muted-foreground"
          )}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

export { initTheme, useTheme, IconSwap, ThemeButton, ThemeHeaderButton, ThemeSegment, THEME_KEY, THEME_EVENT, type ThemePref }
