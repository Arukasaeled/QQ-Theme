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
        const { workspaces: rows, truncated, statusTruncated } = await orca.host.call('workspace.list', includeStatus ? { includeStatus: true } : {})
        return {
          rows: rows.map(({ id, name, branch, hostId, status }) => {
            const ref = canOpen ? randomUUID() : null
            if (ref) current.set(ref, id)
            return {
              ref, name, branch, host: hostId === 'local' ? 'local' : hostId ? 'remote' : 'unknown',
              state: status?.state ?? null
            }
          }),
          truncated, statusTruncated: statusTruncated === true, statusSupported: includeStatus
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
