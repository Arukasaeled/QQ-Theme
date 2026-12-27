import { getAgentLabel } from '@/lib/agent-catalog/agent-catalog'
import {
  currentWindowKey,
  isTabOwnedByThisWindow,
  ownerWindowKeyOfAgentSession
} from '@/lib/workspace/ownership/window-ownership-client'
import { getExecutionHostIdForWorktree } from '@/lib/workspace/ownership/worktree-runtime-owner'
import { workspaceOwnerKeys } from '@/lib/workspace/ownership/worktree-runtime-owner-state'
import type { StructuredChatTabNames } from '@/runtime/native-chat/naming/structured-chat-tab-name'
import { structuredAgentSessionOwnerForTab } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import type { AppState } from '@/store/types'
import type { TerminalAgent } from '../../../shared/agent-status/identity/terminal-agent'
import { agentTypeToIconAgent } from '../../../shared/agent-status/presentation/agent-type-icon-agent'
import { formatAgentTypeLabel } from '../../../shared/agent-status/presentation/agent-type-label'
import type { AgentRowState } from '../../../shared/agent-status/presentation/agent-row-decay-state'
import type { Bot } from '../../../shared/bot-types'
import { findBotGroupRoom, type BotGroup } from '../../../shared/bots/bot-group'
import type { ExecutionHostId } from '../../../shared/execution-host/execution-host'
import type { FolderWorkspace } from '../../../shared/folder-workspaces/folder-workspace-types'
import { getPtyExecutionHost } from '../../../shared/terminal/pty/lifecycle/terminal-execution-host'
import type { Tab } from '../../../shared/workspace-layout/tab-groups/tab-types'
import type { WindowOwnershipSnapshot } from '../../../shared/window-ownership/window-claims'
import { folderWorkspaceKey } from '../../../shared/workspace/identity/workspace-scope'

export const conversationFields = [
  ...workspaceOwnerKeys,
  'floatingWorkspacePath',
  'activeView',
  'activeWorkspaceKey',
  'activeGroupIdByWorktree',
  'groupsByWorktree',
  'unifiedTabsByWorktree',
  'recentlyClosedChatTabsByWorktree',
  'tabsByWorktree',
  'closedTerminalTabTombstonesByTabId',
  'terminalLayoutsByTabId',
  'ptyIdsByTabId',
  'structuredSessionLaunchDirectoryByTabId',
  'agentStatusByPaneKey',
  'agentStatusEpoch',
  'agentConversationsByPaneKey',
  'sleepingAgentSessionsByPaneKey',
  'paneForegroundAgentByPaneKey'
] as const

export type ConversationState = Readonly<Pick<AppState, (typeof conversationFields)[number]>>
export type ConversationSources = {
  bots: readonly Bot[]
  background?: readonly ConversationItem[]
  groups: readonly BotGroup[]
  homes: readonly FolderWorkspace[]
  pins: ReadonlySet<string>
  names: StructuredChatTabNames
  ownership: WindowOwnershipSnapshot
}

export type ConversationItem = {
  key: string
  kind: 'chat' | 'terminal' | 'bot'
  name: string
  title: string
  root: string
  agent?: TerminalAgent
  bot?: Bot
  status?: AgentRowState
  updatedAt: number
  active: boolean
  pinned: boolean
  hostId: ExecutionHostId
  workspaceId: string
  sessionId?: string
  tabId?: string
  entityId?: string
  paneKey?: string
  leafId?: string
  split?: boolean
  room?: boolean
}

export function wasChatClosed(state: ConversationState, row: ConversationItem): boolean {
  return (
    state.recentlyClosedChatTabsByWorktree[row.workspaceId]?.some(
      (closed) => closed.executionHostId === row.hostId && closed.sessionId === row.sessionId
    ) ?? false
  )
}

export function conversationRoom(tab: Tab, hostId: ExecutionHostId, groups: readonly BotGroup[]) {
  const room = findBotGroupRoom(groups, tab.entityId)
  if (
    !room ||
    room.group.hostId !== hostId ||
    folderWorkspaceKey(room.group.folderWorkspaceId) !== tab.worktreeId
  ) {
    return undefined
  }
  const { group, threadId } = room
  const title = threadId
    ? group.threads?.find((thread) => thread.id === threadId)?.title
    : group.name
  return { group, threadId, title: tab.customLabel ?? title ?? tab.label }
}

export function ownsTab(
  tab: Tab,
  hostId: ExecutionHostId,
  snapshot?: WindowOwnershipSnapshot
): boolean {
  if (!isTabOwnedByThisWindow(tab.worktreeId, tab.id, hostId, snapshot)) {
    return false
  }
  if (tab.contentType === 'agent-session') {
    return (
      ownerWindowKeyOfAgentSession(tab.worktreeId, tab.entityId, hostId, snapshot) ===
      currentWindowKey()
    )
  }
  return (
    tab.contentType !== 'terminal' ||
    tab.id === tab.entityId ||
    isTabOwnedByThisWindow(tab.worktreeId, tab.entityId, hostId, snapshot)
  )
}

export function conversationHost(
  state: ConversationState,
  tab: Tab,
  leafId?: string,
  ptyId?: string | null
) {
  if (tab.contentType === 'room') {
    return tab.executionHostId ?? getExecutionHostIdForWorktree(state, tab.worktreeId)
  }
  if (tab.contentType === 'agent-session') {
    return structuredAgentSessionOwnerForTab(state, tab)
  }
  const layout = state.terminalLayoutsByTabId[tab.entityId]
  const pty =
    (leafId && layout?.ptyIdsByLeafId?.[leafId]) || ptyId || state.ptyIdsByTabId[tab.entityId]?.[0]
  const host = getPtyExecutionHost(pty)
  return (
    tab.executionHostId ??
    (host === 'foreign' ? null : (host ?? getExecutionHostIdForWorktree(state, tab.worktreeId)))
  )
}

export function agentIdentity(type: string | undefined) {
  const agent = agentTypeToIconAgent(type) ?? undefined
  return { agent, name: agent ? getAgentLabel(agent) : formatAgentTypeLabel(type) }
}
