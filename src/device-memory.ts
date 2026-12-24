// Login is stored separately. Retry IDs stay tab-local.
// Never persist the entire session, including future additions to it.
const settings = new Set([
  'active', 'keys', 'multi', 'layout', 'fleetFocus', 'fleetCols', 'fleetActive',
  'alertingVisible', 'newsVisible', 'sidebarVisible', 'panelVisible', 'opened',
  'messageScale', 'pinnedRooms', 'alerts', 'alertSound', 'alertText',
])
const allowed = (suffix: string) =>
  settings.has(suffix) || /^![^:]+:(draft(:following)?|quote|at)$/.test(suffix)

export class DeviceMemory {
  private readonly root: string
  constructor(private prefix: string, private warn: () => void) {
    this.root = 'tchk:device:v1:' + prefix
  }

  private active = false
  get alertTextKey() { return this.root + 'alertText' }
  getItem(key: string) {
    // A stale tab must not restore notification previews disabled in another tab.
    if (key === this.prefix + 'alertText' && this.active) {
      try { return localStorage.getItem(this.alertTextKey) }
      catch { return null }
    }
    return sessionStorage.getItem(key)
  }
  setItem(key: string, value: string) { this.write(key, String(value)) }
  removeItem(key: string) { this.write(key, null) }

  private write(key: string, value: string | null) {
    const previous = sessionStorage.getItem(key)
    if (value === null) sessionStorage.removeItem(key)
    else sessionStorage.setItem(key, value)
    const suffix = key.slice(this.prefix.length)
    if (!key.startsWith(this.prefix) || !allowed(suffix) || !this.active) return
    const saved = this.root + suffix
    try {
      // Another tab may have signed out since this one last wrote a draft.
      if (!localStorage.getItem(this.root + 'enabled')) return
      if (value !== null) localStorage.setItem(saved, value)
      // An acknowledgement in this tab must not erase another tab's newer draft.
      else if (localStorage.getItem(saved) === previous) localStorage.removeItem(saved)
    } catch {
      this.active = false
      this.warn()
    }
  }

  // Only after whoami and the first successful sync. Reload keeps tab edits.
  restore() {
    try {
      // Import drafts and layout from pre-upgrade tabs once. Never copy
      // transaction IDs or the session token.
      // Version 153 kept notification preferences in the tab only.
      if (localStorage.getItem(this.root + 'alerts') === null &&
          sessionStorage.getItem(this.prefix + 'alerts') === 'true') {
        for (const suffix of ['alertSound', 'alertText', 'alerts']) {
          const value = sessionStorage.getItem(this.prefix + suffix)
          if (value === 'true' || value === 'false')
            localStorage.setItem(this.root + suffix, value)
        }
      }
      if (!localStorage.getItem(this.root + 'enabled')) {
        for (const key of Object.keys(sessionStorage)) {
          const suffix = key.slice(this.prefix.length)
          if (key.startsWith(this.prefix) && allowed(suffix))
            localStorage.setItem(this.root + suffix, sessionStorage.getItem(key)!)
        }
        localStorage.setItem(this.root + 'enabled', '1')
      }
      this.active = true
      if (sessionStorage.getItem(this.prefix + 'restored')) return
      for (const key of Object.keys(localStorage)) {
        const suffix = key.slice(this.root.length)
        if (!key.startsWith(this.root) || !allowed(suffix)) continue
        const value = localStorage.getItem(key)
        const target = this.prefix + suffix
        if (value !== null && sessionStorage.getItem(target) === null)
          sessionStorage.setItem(target, value)
      }
      sessionStorage.setItem(this.prefix + 'restored', '1')
    } catch { this.warn() }
  }

  clear() {
    this.active = false
    try {
      localStorage.removeItem(this.root + 'enabled')
      for (const key of Object.keys(localStorage))
        if (key.startsWith(this.root)) localStorage.removeItem(key)
    } catch { this.warn() }
  }
}
