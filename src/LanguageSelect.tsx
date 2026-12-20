import { chooseClock, clockOptions, useClock } from './clock-format.ts'
import { useTranslation } from 'react-i18next'
import { ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { chooseLanguage, languageChoice, locales, tr, ui } from './i18n.ts'

export function LanguageSelect() {
  useTranslation(undefined, { i18n: ui })
  const current = languageChoice()
  const label = current === 'system' ? tr('system') : locales[current].name
  const options = [
    { id: 'system', name: tr('system'), dir: undefined },
    ...Object.entries(locales).map(([id, { name, dir }]) => ({ id, name, dir })),
  ]
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="secondary" />}
        className="language-picker"
        aria-label={tr('language') + ', ' + label}
        data-language={current}
      >
        <bdi className="truncate" lang={current === 'system' ? undefined : current}>
          {label}
        </bdi>
        <ChevronDown aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="language-options" aria-label={tr('language')}>
        {options.map(({ id, name, dir }) => (
          <DropdownMenuCheckItem
            key={id}
            role="menuitemradio"
            data-language={id}
            checked={current === id}
            aria-checked={current === id}
            onClick={() => chooseLanguage(id)}
          >
            <bdi lang={id === 'system' ? undefined : id} dir={dir}>{name}</bdi>
          </DropdownMenuCheckItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function ClockSelect() {
  const current = useClock()
  const name = tr(clockOptions[current])
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="secondary" />}
        className="language-picker clock-picker"
        aria-label={tr('timeFormat') + ', ' + name}
        data-clock={current}
      >
        <bdi className="truncate">{name}</bdi>
        <ChevronDown aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="language-options clock-options" aria-label={tr('timeFormat')}>
        {(Object.keys(clockOptions) as (keyof typeof clockOptions)[]).map(id => (
          <DropdownMenuCheckItem
            key={id}
            role="menuitemradio"
            data-clock={id}
            checked={current === id}
            aria-checked={current === id}
            onClick={() => chooseClock(id)}
          >
            <bdi>{tr(clockOptions[id])}</bdi>
          </DropdownMenuCheckItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
