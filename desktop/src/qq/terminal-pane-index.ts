import type { AgentProviderSessionMetadata } from '../../../shared/agent-session/lifecycle/agent-session-resume'
import { providerSessionLocatorIdentifies } from '../../../shared/agent-session/lifecycle/resume/agent-provider-session-equality'
import { fingerprintString } from '../../../shared/text/string-fingerprint'
import type { DashboardAgentRow } from '@/lib/agent-status/presentation/dashboard-agent-row'
import { chatPaneKeySessionId } from '../../../shared/agent-session/view/chat-pane-address'

const groupedRows = new WeakMap<readonly DashboardAgentRow[], Map<string, DashboardAgentRow[]>>()

export function rowsByTab(rows: readonly DashboardAgentRow[]) {
  const cached = groupedRows.get(rows)
  if (cached) {
    return cached
  }
  const panes = new Map<string, DashboardAgentRow[]>()
  for (const row of rows) {
    if (row.rowSource === 'subagent' || chatPaneKeySessionId(row.paneKey)) {
      continue
    }
    const group = panes.get(row.tab.id) ?? []
    group.push(row)
    panes.set(row.tab.id, group)
  }
  groupedRows.set(rows, panes)
  return panes
}

export function terminalConversationKey(
  hostId: string,
  workspaceId: string,
  agent: string,
  provider: AgentProviderSessionMetadata | undefined,
  sessionId: string | undefined,
  tabId: string,
  pane: string | undefined
) {
  // Keep the usual provider key stable. Only Pi-family resumes use the transcript locator.
  const rowKey = [
    hostId,
    workspaceId,
    'terminal',
    agent,
    provider?.id ?? sessionId ?? pane ?? tabId
  ]
  if (provider && provider.key !== (agent === 'antigravity' ? 'conversation_id' : 'session_id')) {
    rowKey.push(provider.key)
  }
  if (provider?.transcriptPath && providerSessionLocatorIdentifies(agent)) {
    rowKey.push(fingerprintString(provider.transcriptPath))
  }
  if (pane && sessionId) {
    rowKey.push(pane)
  }
  return JSON.stringify(rowKey)
}
