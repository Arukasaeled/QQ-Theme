import { findStructuredAgentSessionReadOwner } from '@/runtime/native-chat/session-read/structured-agent-session-read-owner-registry'
import { projectStructuredAgentSessionMessages } from '@/runtime/native-chat/session-read/structured-agent-session-message-projection'
import { agentSessionCurrentContextRows } from '../../../../shared/agent-session/conversation-context/agent-session-context-clear'

// Keep Orca's internal Session read model at the host boundary. The QQ share
// flow consumes only the current, settled message projection.
export function readNativeSessionShareMessages(
  entityId: string,
  target: Parameters<typeof findStructuredAgentSessionReadOwner>[1]
) {
  const snapshot = findStructuredAgentSessionReadOwner(entityId, target)?.getSnapshot()
  const ready = snapshot?.current && snapshot.state.status === 'ready' && snapshot.state.epoch
  const rows = ready && snapshot
    ? agentSessionCurrentContextRows(snapshot.state.items, snapshot.state.submissions)
    : null
  return rows ? projectStructuredAgentSessionMessages(rows.items, [], rows.submissions) : []
}
