/**
 * MacSwitch — тумблер в пропорциях iOS/macOS: 51×31 на телефоне, 38×23 с 768px или с мышью.
 * Размеры — замер, Apple их не публикует; берутся из --switch-w / --switch-h /
 * --thumb в macos-theme.css.
 *
 * Когда использовать: вкл/выкл, которое применяется сразу, без кнопки
 * «Сохранить», в строке настроек (SettingsRow) или в шапке. Для выбора из
 * нескольких вариантов — не тумблер, а SettingsRow со значением и шевроном или Select.
 *
 * Цвет включённого — монохромный primary (чёрный / белый), не зелёный iOS.
 * Бегунок всегда контрастный к дорожке и с тенью, как у Apple.
 * Подпись: если тумблер не внутри <label>, передайте aria-label.
 */
import { Switch as SwitchPrimitive } from "@base-ui/react/switch"

import { cn } from "@/lib/utils"

function MacSwitch({ className, ...props }: SwitchPrimitive.Root.Props) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        "relative inline-flex h-(--switch-h) w-(--switch-w) shrink-0 cursor-pointer items-center rounded-full bg-fill p-[2px] transition-colors duration-200 outline-none",
        "focus-visible:ring-3 focus-visible:ring-ring data-checked:bg-primary",
        "data-disabled:cursor-not-allowed data-disabled:opacity-50 motion-reduce:transition-none",
        className
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className={cn(
          "pointer-events-none block size-(--thumb) rounded-full bg-white dark:data-checked:bg-primary-foreground",
          "shadow-[0_3px_8px_rgb(0_0_0/0.15),0_3px_1px_rgb(0_0_0/0.06),0_0_0_0.5px_rgb(0_0_0/0.04)]",
          "transition-transform duration-200 ease-out motion-reduce:transition-none",
          "data-checked:translate-x-[calc(var(--switch-w)-var(--thumb)-4px)]"
        )}
      />
    </SwitchPrimitive.Root>
  )
}

export { MacSwitch }
