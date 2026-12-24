// Optional, install-specific presentation. Never send room IDs, user IDs or
// Matrix credentials to the static host. A digest is a lookup key, not an ACL.
export type RoomProfile = {
  role?: 'news' | 'alerting' | 'saved'
  label?: string
  icon?: string
  primary?: boolean
  commands?: boolean
  statusKey?: string
  agentHash?: string
}
export type WorkspaceConfig = {
  webPush?: { app: string; key: string; exclusiveApps?: string[]; probeOnly?: boolean; previewPush?: boolean }
  uploadProgress?: boolean
  pairing?: boolean
  agentStatus?: boolean
  savedEvent?: string
  legacyBatch?: string
  legacySource?: string
  rooms?: Record<string, RoomProfile & { customLabel?: boolean }>
}

export async function profileHash(...parts: string[]) {
  const bytes = new TextEncoder().encode(JSON.stringify(parts))
  return Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
    (b) => b.toString(16).padStart(2, '0'),
  ).join('')
}

export async function roomProfile(
  config: WorkspaceConfig | undefined,
  server: string,
  user: string,
  id: string,
): Promise<RoomProfile> {
  if (!config?.rooms) return {}
  const hash = await profileHash(server, user, id)
  const entry = config.rooms[hash.slice(0, 32)]
  if (!entry) return {}
  if (entry.role === 'news' || entry.role === 'alerting')
    return { role: entry.role }
  const profile: RoomProfile = {
    icon: typeof entry.icon === 'string' ? entry.icon : undefined,
    primary: entry.primary === true,
    agentHash: typeof entry.agentHash === 'string' && /^[a-f0-9]{64}$/.test(entry.agentHash)
      ? entry.agentHash : undefined,
    commands: entry.commands === true,
    statusKey: config.agentStatus === true && entry.commands === true ? hash.slice(0, 32) : undefined,
  }
  if (entry.customLabel === true) {
    try {
      const response = await fetch('/chat/labels/' + hash + '.json', {
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(2000),
      })
      const label = response.ok && (await response.json()).label
      if (typeof label === 'string' && label.trim())
        profile.label = label.trim()
    } catch {
      /* Offline or missing label: keep the Matrix name. */
    }
  }
  return profile
}
