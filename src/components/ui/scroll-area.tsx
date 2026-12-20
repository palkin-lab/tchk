import { ScrollArea as Area } from '@base-ui/react/scroll-area'
import type { ComponentPropsWithRef } from 'react'

/** Keep the viewport as the scroll target for chat anchors and keyboard navigation. */
export function ScrollArea({
  children,
  contentClassName,
  feed = false,
  ref,
  ...props
}: ComponentPropsWithRef<'div'> & {
  contentClassName: string
  feed?: boolean
}) {
  if (!feed && matchMedia('(pointer: coarse)').matches) {
    return (
      <div ref={ref} {...props}>
        <div className={contentClassName}>{children}</div>
      </div>
    )
  }
  return (
    <Area.Root
      data-slot="scroll-area"
      className={feed ? '' : 'relative flex min-h-0 flex-col'}
      style={feed ? { position: 'absolute', inset: 0, zIndex: 0 } : undefined}
    >
      <Area.Viewport ref={ref} data-slot="scroll-area-viewport" {...props}>
        <Area.Content className={contentClassName} style={{ minWidth: 0 }}>
          {children}
        </Area.Content>
      </Area.Viewport>
      <Area.Scrollbar
        data-slot="scroll-area-scrollbar"
        orientation="vertical"
        className="flex h-full w-2.5 touch-none select-none border-l border-l-transparent p-px transition-colors"
      >
        <Area.Thumb
          data-slot="scroll-area-thumb"
          className="relative flex-1 rounded-full bg-border"
        />
      </Area.Scrollbar>
      <Area.Corner />
    </Area.Root>
  )
}
