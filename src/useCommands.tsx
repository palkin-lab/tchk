import { tr } from './i18n.ts'
import {
  useId,
  useState,
  useLayoutEffect,
  useRef,
  type RefObject,
  type KeyboardEvent,
} from 'react'

const commands = () => [
  ['/handoff', tr('handoff')],
  ['/new', tr('newChat')],
  ['/ateam', tr('delegate')],
  ['/stop', tr('stopTask')],
  ['/usage', tr('viewLimits')],
  ['/compact', tr('compact')],
  ['/model', tr('chooseModel')],
  ['/clear', tr('resetContext')],
  ['/prompt', tr('queue')],
]

export function useCommands(
  box: RefObject<HTMLTextAreaElement | null>,
  text: string,
  enabled: boolean,
  change: (s: string) => void,
) {
  const id = useId()
  const list = useRef<HTMLDivElement>(null)
  const [shown, show] = useState(false)
  const [index, select] = useState(-1)
  const matches =
    shown && enabled && /^\/[a-z]*$/i.test(text)
      ? commands().filter(([cmd]) => cmd.startsWith(text.toLowerCase()))
      : []
  const active = matches.length > 0
  const selected = index >= 0 && index < matches.length
  useLayoutEffect(() => {
    if (!active || !selected) return
    const ul = list.current!,
      el = ul.children[index] as HTMLElement
    if (el.offsetTop < ul.scrollTop) ul.scrollTop = el.offsetTop
    else if (el.offsetTop + el.offsetHeight > ul.scrollTop + ul.clientHeight)
      ul.scrollTop = el.offsetTop + el.offsetHeight - ul.clientHeight
  }, [index, active, selected])
  function pick(i: number) {
    const cmd = matches[i][0]
    show(false)
    change(cmd + (['/ateam', '/model', '/prompt'].includes(cmd) ? ' ' : ''))
    box.current?.focus({ preventScroll: true })
  }
  function suggest() {
    select(-1)
    show(true)
  }
  function keys(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (
      !active ||
      e.nativeEvent.isComposing ||
      e.shiftKey ||
      e.altKey ||
      e.metaKey ||
      e.ctrlKey
    )
      return false
    if (e.key === 'Escape') show(false)
    else if (e.key === 'ArrowDown') select((index + 1) % matches.length)
    else if (e.key === 'ArrowUp')
      select(
        (selected ? index - 1 + matches.length : matches.length - 1) %
          matches.length,
      )
    else if (
      (e.key === 'Enter' && (selected || text !== matches[0][0])) ||
      e.key === 'Tab'
    )
      pick(selected ? index : 0)
    else return false
    e.preventDefault()
    e.stopPropagation()
    return true
  }
  return {
    keys,
    suggest,
    props: enabled
      ? {
          onFocus: suggest,
          onBlur: () => show(false),
          'aria-autocomplete': 'list' as const,
          'aria-controls': active ? id : undefined,
          'aria-activedescendant': selected ? id + '-' + index : undefined,
        }
      : {},
    menu: active && (
      <div
        className="command-menu surface"
        id={id}
        role="listbox"
        aria-label={tr('commands')}
        ref={list}
        onMouseDown={(e) => e.preventDefault()}
      >
        {matches.map(([cmd, hint], i) => (
          <button
            key={cmd}
            role="option"
            id={id + '-' + i}
            aria-selected={i === index}
            type="button"
            tabIndex={-1}
            onClick={() => pick(i)}
          >
            <strong>{cmd}</strong>
            <span>{hint}</span>
          </button>
        ))}
      </div>
    ),
  }
}
