import { allowedSession, type Session } from './server'

// One remembered Matrix login per browser profile. Keep this store
// independent of message drafts, the media cache and the offline shell.
function edit<T>(operation: (stored: Session | undefined, store: IDBObjectStore) => T) {
  return new Promise<T>((resolve, reject) => {
    const open = indexedDB.open('tchk-remembered-login-v1', 1)
    let abandoned = false
    const timer = setTimeout(() => {
      abandoned = true
      reject(Error('Storage unavailable'))
    }, 4000)
    open.onupgradeneeded = () => open.result.createObjectStore('session')
    open.onerror = () => {
      clearTimeout(timer)
      reject(open.error)
    }
    open.onsuccess = () => {
      clearTimeout(timer)
      const db = open.result
      if (abandoned) return db.close()
      try {
        // Compare and update in one transaction. Signing out of an older tab
        // must not remove a different login remembered more recently.
        const tx = db.transaction('session', 'readwrite')
        const store = tx.objectStore('session')
        const read = store.get('active')
        let result: T
        read.onsuccess = () => {
          try { result = operation(read.result, store) }
          catch { tx.abort() }
        }
        tx.oncomplete = () => resolve(result)
        tx.onabort = () => reject(tx.error)
      } catch (e) {
        reject(e)
      } finally {
        db.close()
      }
    }
  })
}

function matches(saved: Session | undefined, current: Session) {
  return saved?.server === current.server && saved.user_id === current.user_id &&
    saved.access_token === current.access_token
}

export function restoreLogin(servers: string[]) {
  return edit((saved, store) => {
    if (allowedSession(saved, servers)) return saved
    if (saved) { store.delete('active'); store.delete('preview') }
  })
}

// A reload can migrate an existing tab, but must not displace a newer login.
export function saveLogin(current: Session, fresh: boolean) {
  return edit((saved, store) => {
    if (saved && !fresh) return
    const { server, user_id, device_id, access_token, policy } = current
    store.delete('preview')
    store.put({ server, user_id, device_id, access_token, policy }, 'active')
  })
}

export function forgetLogin(current: Session) {
  return edit((saved, store) => {
    if (matches(saved, current)) {
      store.delete('active')
      store.delete('preview')
    }
  })
}

// The worker cannot read localStorage. Mirror only the opted-in room tags,
// never a second token or any message content.
export function storePreview(current: Session, app?: string, tags?: string[]) {
  return edit((saved, store) => {
    if (!matches(saved, current)) return
    if (app && tags?.length) store.put({ app, tags }, 'preview')
    else store.delete('preview')
  })
}
