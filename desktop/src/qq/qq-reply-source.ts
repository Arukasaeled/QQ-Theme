import { useAppStore } from '@/store'
import { structuredAgentSessionOwnerForTab } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'

export function findAgentSessionPinScope(root: Element) {
  const pane = root.closest('[data-structured-agent-session-overlay-tab-id]')
  const group = pane?.closest('[data-tab-group-body-id][data-worktree-id]')
  const workspaceId = group?.getAttribute('data-worktree-id')
  const tabId = pane?.getAttribute('data-structured-agent-session-overlay-tab-id')
  const state = useAppStore.getState()
  const tab = (workspaceId && state.unifiedTabsByWorktree[workspaceId]?.find((item) => item.id === tabId))
    || (tabId && state.getTab(tabId))
  if (!tab || tab.contentType !== 'agent-session') return null
  const hostId = structuredAgentSessionOwnerForTab(state, tab)
  return hostId ? {
    identity: [hostId, tab.worktreeId, tab.entityId],
    label: tab.customLabel || tab.label
  } : null
}
