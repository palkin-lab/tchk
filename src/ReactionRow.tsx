import { tr } from './i18n.ts'
import { Component, createRef, type ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu'

type Props = {
  reactions: Map<string, { sender: string }[]>
  uid: string
  readOnly?: boolean
  onReact: (key: string) => void
  children: ReactNode
}
const limit = 3
const timing = {
  duration: 210,
  easing: 'cubic-bezier(.22,.72,.24,1)',
  id: 'reaction-size',
}

// Measure only the changed row, immediately before React updates the buttons.
// Reading the current animated size also allows a reversal partway through.
export class ReactionRow extends Component<Props> {
  private row = createRef<HTMLDivElement>()
  private motions: Animation[] = []

  getSnapshotBeforeUpdate(prev: Props) {
    const { reactions } = this.props
    const row = this.row.current
    if (
      !row ||
      (prev.reactions.size === reactions.size &&
        [...reactions].every(
          ([key, list]) => prev.reactions.get(key)?.length === list.length,
        ))
    )
      return null
    if (
      document.hidden ||
      matchMedia('(prefers-reduced-motion: reduce)').matches ||
      !row.offsetHeight ||
      row.parentElement!.hasAttribute('data-in-flight')
    )
      return null
    const feed = row.closest<HTMLElement>('.feed')
    return {
      pinned:
        feed && feed.scrollHeight - feed.clientHeight - feed.scrollTop <= 1
          ? feed
          : null,
      height: getComputedStyle(row).height,
      width: getComputedStyle(row.parentElement!).width,
    }
  }

  componentDidUpdate(
    prev: Props,
    _: unknown,
    before: ReturnType<ReactionRow['getSnapshotBeforeUpdate']>,
  ) {
    if (!before) return
    this.stop()
    const row = this.row.current!
    const bubble = row.parentElement!
    const height = getComputedStyle(row).height
    const width = getComputedStyle(bubble).width
    // Let normal layout and the feed's bottom anchor follow each frame.
    const strip = row.querySelector<HTMLElement>('.reaction-strip')
    if (before.width !== width) {
      const singleLine =
        strip &&
        strip.offsetHeight <=
          (strip.firstElementChild as HTMLElement).offsetHeight + 1
      this.motions.push(
        bubble.animate(
          { width: [before.width, width], overflow: ['clip', 'clip'] },
          timing,
        ),
      )
      // The timestamp stays in its own flex item. Reveal the row from the
      // left without rewrapping it at intermediate or rounded pixel widths.
      if (singleLine) {
        this.motions.push(
          strip.animate(
            {
              flexWrap: ['nowrap', 'nowrap'],
              overflow: ['clip', 'clip'],
            },
            timing,
          ),
        )
      }
    }
    if (before.height !== height) {
      const wrapped =
        Math.abs(parseFloat(height) - parseFloat(before.height)) >=
        (row.lastElementChild as HTMLElement).offsetHeight
      const align = wrapped ? 'flex-end' : 'center'
      this.motions.push(
        row.animate(
          {
            height: [before.height, height],
            alignContent: [align, align],
            overflow: ['clip', 'clip'],
          },
          timing,
        ),
      )
    }
    // Reading the smaller target can clamp scrollTop even before first paint.
    if (before.pinned && before.height !== height)
      before.pinned.scrollTop = before.pinned.scrollHeight
    if (!strip) return
    for (const [i, key] of [...this.props.reactions.keys()]
      .slice(0, limit)
      .entries()) {
      if (!prev.reactions.has(key))
        this.motions.push(
          strip.children[i].animate(
            [
              { opacity: 0, transform: 'translateY(3px)' },
              { opacity: 1, transform: 'none' },
            ],
            { duration: 165, easing: 'ease-out' },
          ),
        )
    }
  }

  private stop() {
    for (const motion of this.motions) motion.cancel()
    this.motions = []
  }
  componentWillUnmount() {
    this.stop()
  }
  render() {
    const { reactions, uid, readOnly, onReact, children } = this.props
    const entries = [...reactions]
    const hidden = entries.slice(limit)
    return (
      <div ref={this.row} className="meta">
        {entries.length > 0 && (
          <div className="reaction-strip">
            {entries.slice(0, limit).map(([key, list]) => {
              const mine = list.some((x) => x.sender === uid)
              return (
                <Button
                  variant="ghost"
                  key={key}
                  className={mine ? 'sel' : ''}
                  aria-pressed={mine}
                  disabled={readOnly}
                  onClick={() => onReact(key)}
                >
                  {key} {list.length}
                </Button>
              )
            })}
            {hidden.length > 0 && (
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger
                  render={
                    <Button
                      variant="ghost"
                      className="reaction-more"
                      aria-label={`${tr('moreCount')}${hidden.length}`}
                    />
                  }
                >
                  +{hidden.length}
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="start"
                  className="max-h-64 min-w-28 max-w-64 overflow-y-auto rounded-2xl"
                  aria-label={tr('moreReactions')}
                >
                  {hidden.map(([key, list]) => {
                    const mine = list.some((x) => x.sender === uid)
                    return (
                      <DropdownMenuItem
                        key={key}
                        className="min-h-10 rounded-xl px-3"
                        disabled={readOnly}
                        aria-label={`${key} · ${list.length}${readOnly ? '' : mine ? tr('removeReaction') : tr('addReaction')}`}
                        onClick={() => onReact(key)}
                      >
                        <span className="truncate text-lg">{key}</span>
                        {list.length}
                        {mine && (
                          <span className="ml-auto" aria-hidden>
                            ✓
                          </span>
                        )}
                      </DropdownMenuItem>
                    )
                  })}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        )}
        {children}
      </div>
    )
  }
}
