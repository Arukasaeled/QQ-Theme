import { getAgentLabel } from '@/lib/agent-catalog/agent-catalog'
import {
  hasStructuredAgentLaunchCancellationTombstonePersisted,
  readStructuredAgentLaunchCancellationTombstoneSessionIds
} from '@/lib/agent-session/launch/structured-agent-session-launch-persistence'
import { wasStructuredAgentLaunchClosedByLocalCancel } from '@/lib/agent-session/launch/structured-agent-session-local-launch-cancel'
import { isExecutionHostForWorktree } from '@/lib/workspace/ownership/qualified-worktree-execution-owner'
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
import { agentTypeToIconAgent } from '../../../shared/agent-status/presentation/agent-type-icon-agent'
import { formatAgentTypeLabel } from '../../../shared/agent-status/presentation/agent-type-label'
import type { AgentStatusEntry } from '../../../shared/agent-status/contracts/agent-status-types'
import type { Bot } from '../../../shared/bot-types'
import { findBotGroupRoom, type BotGroup } from '../../../shared/bots/groups/bot-group'
import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../shared/execution-host/execution-host'
import type { FolderWorkspace } from '../../../shared/folder-workspaces/folder-workspace-types'
import { getPtyExecutionHost } from '../../../shared/terminal/pty/lifecycle/terminal-execution-host'
import type { Tab } from '../../../shared/workspace-layout/tab-groups/tab-types'
import type { WindowOwnershipSnapshot } from '../../../shared/window-ownership/window-claims'
import { folderWorkspaceKey } from '../../../shared/workspace/identity/workspace-scope'
import type { ConversationItem } from './conversation-service'

export type { ConversationItem } from './conversation-service'

export const conversationFields = [
  ...workspaceOwnerKeys,
  'floatingWorkspacePath',
  'activeView',
  'activeWorkspaceKey',
  'activeGroupIdByWorktree',
  'groupsByWorktree',
  'unifiedTabsByWorktree',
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

export function wasChatCancelled(hostId: ExecutionHostId, sessionId: string): boolean {
  // A local cancel may leave no tombstone. A paired host's tombstone belongs only to it.
  return (
    (hostId === LOCAL_EXECUTION_HOST_ID &&
      wasStructuredAgentLaunchClosedByLocalCancel(sessionId)) ||
    (hasStructuredAgentLaunchCancellationTombstonePersisted(sessionId) &&
      readStructuredAgentLaunchCancellationTombstoneSessionIds(hostId).includes(sessionId))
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
      !wasChatCancelled(hostId, tab.entityId) &&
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

export function conversationHost(state: ConversationState, tab: Tab, ptyId?: string | null) {
  if (tab.contentType === 'room') {
    return tab.executionHostId ?? getExecutionHostIdForWorktree(state, tab.worktreeId)
  }
  if (tab.contentType === 'agent-session') {
    return structuredAgentSessionOwnerForTab(state, tab)
  }
  const host = getPtyExecutionHost(ptyId)
  if (
    host === 'foreign' ||
    (host &&
      tab.executionHostId &&
      !isExecutionHostForWorktree(state, tab.worktreeId, tab.executionHostId, host))
  ) {
    return null
  }
  return tab.executionHostId ?? host ?? getExecutionHostIdForWorktree(state, tab.worktreeId)
}

// Tool pings and reconnect replays change updatedAt without beginning a new turn.
export function activityTime(entry?: AgentStatusEntry) {
  if (!entry) {
    return undefined
  }
  if (entry.state === 'working') {
    return entry.turnStartedAt ?? entry.stateStartedAt
  }
  return Math.max(entry.stateStartedAt, entry.turnEndedAt ?? 0)
}

export function agentIdentity(type: string | undefined) {
  const agent = agentTypeToIconAgent(type) ?? undefined
  return { agent, name: agent ? getAgentLabel(agent) : formatAgentTypeLabel(type) }
}

export function runningActivity(tool: string, input?: string): string {
  if (/read|open_file/i.test(tool)) {
    if (input?.startsWith('{')) {
      try {
        const args: unknown = JSON.parse(input)
        if (args && typeof args === 'object') {
          for (const key of ['paths', 'files', 'file_paths']) {
            const paths: unknown = Reflect.get(args, key)
            if (Array.isArray(paths) && paths.length > 1 && paths.every((path) => typeof path === 'string')) {
              return `[正在读取 ${paths.length} 个文件…]`
            }
          }
        }
      } catch { /* Structured previews may be truncated. */ }
    }
    return '[正在读取文件…]'
  }
  if (/edit|write|patch/i.test(tool)) return '[正在编辑文件…]'
  if (/search|grep|glob/i.test(tool)) return '[正在搜索…]'
  if (/bash|shell|exec|command/i.test(tool)) return '[正在执行命令…]'
  return '[正在输入…]'
}

export function conversationPreview(entry?: AgentStatusEntry) {
  if (!entry) return {}
  const tool = entry.toolName ?? ''
  const question =
    Boolean(entry.interactivePrompt) || /askuserquestion|request_user_input/i.test(tool)
  if (entry.state === 'working') {
    return { preview: runningActivity(tool, entry.toolInput) }
  }
  const reply = !entry.lastAssistantMessageIsToolOutput && entry.lastAssistantMessage
  const message = reply || entry.prompt || entry.lastCompletedAssistantMessage
  return {
    question,
    preview: message?.slice(0, 120).replace(/\s+/g, ' ').replaceAll('**', '').trim()
  }
}
