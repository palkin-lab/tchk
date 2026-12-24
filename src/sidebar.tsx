import { createContext, useContext, useEffectEvent, useLayoutEffect, type ReactNode } from 'react'

// Only the list and its buttons need a new render when the desktop sidebar
// changes. The chat history can keep its existing elements and event handlers.
export const SidebarVisible = createContext(true)
export const SetSidebar = createContext<(visible: boolean) => void>(() => {})

export function WhenCollapsed({ children }: { children: ReactNode }) {
  return useContext(SidebarVisible) ? null : children
}

// Keep the scroll position in the same layout pass as the sidebar change.
export function ScrollAnchor({
  geometry,
  restore,
}: {
  geometry: string
  restore: () => void
}) {
  const visible = useContext(SidebarVisible)
  const apply = useEffectEvent(restore)
  useLayoutEffect(() => apply(), [visible, geometry])
  return null
}
