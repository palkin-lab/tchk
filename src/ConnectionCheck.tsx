import { useEffect, useState } from 'react'
import { SettingsRow } from '@/components/macos/settings-row'
import { tr } from './i18n.ts'
import { clock } from './clock-format.ts'
import { api, type Transport } from './server'

type Probe =
  number | 'invalidResponse' | 'timeout' | 'disconnected' | { status: number }
async function probe(
  test: (signal: AbortSignal) => Promise<boolean>,
  cancel: AbortSignal,
): Promise<Probe> {
  const start = performance.now()
  const signal = AbortSignal.any([cancel, AbortSignal.timeout(8000)])
  try {
    return (await test(signal))
      ? Math.round(performance.now() - start)
      : 'invalidResponse'
  } catch (error: any) {
    if (signal.aborted) return 'timeout'
    if (typeof error?.status === 'number') return { status: error.status }
    return error instanceof SyntaxError ? 'invalidResponse' : 'disconnected'
  }
}
function label(result: Probe) {
  if (typeof result === 'number') return result + tr('milliseconds')
  if (typeof result === 'object') return 'HTTP ' + result.status
  return tr(result)
}

export function ConnectionCheck({ transport }: { transport: Transport }) {
  const [running, run] = useState<AbortController>()
  const [result, set] = useState<[Probe, Probe]>()
  useEffect(() => () => running?.abort(), [running])
  async function check() {
    if (running) return
    const controller = new AbortController()
    run(controller)
    const [site, matrix] = await Promise.all([
      probe(async (signal) => {
        const response = await fetch('/chat/version.json?probe=' + Date.now(), {
          cache: 'no-store',
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
          redirect: 'error',
          signal,
        })
        if (!response.ok) throw { status: response.status }
        const data = await response.json()
        return typeof data?.version === 'string' && !!data.version
      }, controller.signal),
      probe(async (signal) => {
        const data = await transport.request(
          api + '/account/whoami',
          'GET',
          undefined,
          false,
          signal,
        )
        return data.user_id === transport.session.user_id
      }, controller.signal),
    ])
    if (controller.signal.aborted) return
    set([site, matrix])
    run(undefined)
  }
  return (
    <>
      <SettingsRow
        label={running ? tr('checkingConnection') : tr('checkConnection')}
        hint={
          result && !running
            ? tr('site') + label(result[0]) + ' / Matrix · ' + label(result[1])
            : tr('availability')
        }
        onClick={() => void check()}
      />
      {transport.agentLink && (
        <SettingsRow label={tr('agentConnection')} hint={
          tr(transport.agentLink) + (transport.agentCode ? ' · HTTP ' + transport.agentCode : '')
        } />
      )}
      {!!transport.failures.length && (
        <SettingsRow
          label={tr('recentErrors')}
          hint={
            <span className="block whitespace-pre-line">
              {transport.failures
                .map(({ at, stage, reason }) =>
                  [
                    clock(at),
                    tr(stage),
                    typeof reason === 'number' ? 'HTTP ' + reason : tr(reason),
                  ].join(' · '),
                )
                .join('\n')}
            </span>
          }
        />
      )}
    </>
  )
}
