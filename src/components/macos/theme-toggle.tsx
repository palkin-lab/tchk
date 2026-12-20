import { tr } from '../../i18n.ts'
// theme.js sets the initial colors before first paint. All later switches
// (manual, OS and other tabs) share the same whole-page transition.
import { useEffect, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from "react"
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

let blend: ViewTransition | undefined

function readTheme(): ThemePref {
  try {
    const v = localStorage.getItem(THEME_KEY)
    return v === "dark" || v === "light" ? v : "system"
  } catch {
    return "system"
  }
}

function applyTheme(animate = true) {
  const root = document.documentElement
  const pref = readTheme()
  const dark = pref === "dark" || (pref === "system" && matchMedia(DARK).matches)
  const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
  if (icon && !root.hasAttribute("data-portable") && location.protocol !== "file:") icon.href = dark ? "/chat/icon-dark.svg" : "/chat/icon.svg"

  // A skipped transition still invokes its update callback. Only the newest
  // request may commit colors, even if the user changes their mind mid-capture.
  blend?.skipTransition()
  blend = undefined
  if (root.classList.contains("dark") === dark) return
  const commit = () => root.classList.toggle("dark", dark)
  if (!animate || document.hidden || !document.startViewTransition ||
      matchMedia("(prefers-reduced-motion: reduce)").matches) {
    commit()
    return
  }
  const transition = document.startViewTransition(() => {
    if (blend === transition) commit()
  })
  blend = transition
  // Switching tabs, resizing and rapid clicks can all cancel a capture.
  transition.ready.catch(() => {})
  const finish = () => {
    if (blend !== transition) return
    blend = undefined
    commit()
  }
  transition.finished.then(finish, finish)
}

/** Вызвать в main.tsx до createRoot. */
function initTheme() {
  applyTheme(false)
  window.matchMedia(DARK).addEventListener("change", () => applyTheme())
  window.addEventListener(THEME_EVENT, () => applyTheme())
  // Выбор в другой вкладке того же приложения.
  window.addEventListener("storage", (e) => e.key === THEME_KEY && applyTheme())
}

const subscribeDark = (cb: () => void) => {
  const mq = window.matchMedia(DARK)
  mq.addEventListener("change", cb)
  return () => mq.removeEventListener("change", cb)
}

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

  const setTheme = (next: ThemePref) => {
    if (next === readTheme()) return
    try {
      localStorage.setItem(THEME_KEY, next)
    } catch {
      return
    }
    window.dispatchEvent(new Event(THEME_EVENT))
  }

  const isDark = theme === "dark" || (theme === "system" && systemDark)
  return { theme, isDark, setTheme, cycle: () => setTheme(NEXT[theme]) }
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
      onClick={cycle}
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
  const label = `${tr('themePrefix')}${getLABELS()[theme]}`
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="outline" size="icon-sm" className={cn("max-md:size-9", className)} aria-label={label} title={label} />}
      >
        <IconSwap active={theme} icons={ICONS} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="glass min-w-44 rounded-xl">
        {getMENU().map(([v, text]) => (
          <DropdownMenuCheckItem key={v} checked={theme === v} onClick={() => setTheme(v)}>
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
    setTheme(getSEGMENTS()[i][0])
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
          onClick={() => setTheme(v)}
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
