import { randomUUID } from 'node:crypto'

async function read(supported, operation) {
  if (!supported) return { state: 'unsupported' }
  try {
    return { state: 'ok', data: await operation() }
  } catch (error) {
    return { state: typeof error?.code === 'string' ? error.code : 'action_failed' }
  }
}

export default function activate(orca) {
  const references = new Map()
  orca.panels.handle('workspaces.snapshot', async (_input, { panel }) => {
    const includeStatus = orca.api.major === 1 && orca.api.minor >= 7
    const canOpen = orca.host.has('workspace.open') && orca.grantedCapabilities.includes('workspace:write')
    const current = new Map()
    references.delete(panel.id)
    if (canOpen) references.set(panel.id, current)
    // The public bridge provides no panel-close event for cleaning up a panel's references.
    if (references.size > 32) references.delete(references.keys().next().value)
    const [workspaces, history] = await Promise.all([
      read(orca.host.has('workspace.list'), async () => {
        const { workspaces: rows, truncated, statusTruncated, skippedHosts } =
          await orca.host.call('workspace.list', includeStatus ? { includeStatus: true } : {})
        // API 1.11 reports unavailable WSL hosts. The panel only needs aggregate reasons.
        const skipped = { offline: 0, timeout: 0, error: 0 }
        for (const { reason } of skippedHosts ?? []) {
          skipped[reason === 'offline' || reason === 'timeout' ? reason : 'error']++
        }
        // workspace.open cannot disambiguate a folder id shared by two hosts.
        const seen = new Set()
        const ambiguous = new Set()
        for (const { id } of rows) {
          if (seen.has(id)) ambiguous.add(id)
          seen.add(id)
        }
        return {
          rows: rows.map(({ id, name, branch, hostId, status }) => {
            const ref = canOpen && !ambiguous.has(id) ? randomUUID() : null
            if (ref) current.set(ref, id)
            return {
              ref, name, branch, host: hostId === 'local' ? 'local' : hostId ? 'remote' : 'unknown',
              state: status?.state ?? null
            }
          }),
          truncated, statusTruncated: statusTruncated === true, statusSupported: includeStatus,
          skipped, ambiguous: ambiguous.size > 0
        }
      }),
      read(orca.host.has('agent.listSessions'), async () => {
        const { sessions, truncated } = await orca.host.call('agent.listSessions', { limit: 20 })
        return { rows: sessions.map(({ agent, running }) => ({ agent, running })), truncated }
      })
    ])
    return { workspaces, history, canOpen }
  })

  orca.panels.handle('workspaces.open', async (input, { panel }) => {
    if (!orca.grantedCapabilities.includes('workspace:write')) return { state: 'capability_denied' }
    if (typeof input?.ref !== 'string' || input.ref.length !== 36) return { state: 'invalid_params' }
    const id = references.get(panel.id)?.get(input.ref)
    if (!id) return { state: 'stale_reference' }
    return read(orca.host.has('workspace.open'), () => orca.host.call('workspace.open', { workspaceId: id }))
  })
}
