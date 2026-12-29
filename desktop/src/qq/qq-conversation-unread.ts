import { useCallback, useSyncExternalStore } from 'react'
import { terminalTabHasUnreadActivity } from '@/components/tab-bar/terminal-tabs/terminal-tab-activity-status'
import {
  readBotGroups,
  readBotGroupsOnHost,
  subscribeToBotGroupChanges
} from '@/lib/bot-group-catalog-snapshot'
import { isBotHostDown } from '@/lib/bot-host-views'
import { isWorkspaceOwnedByThisWindow } from '@/lib/workspace/ownership/window-ownership-client'
import { isSharedBotHost } from '@/runtime/hosts/shared-bot-hosts/shared-bot-host-catalog'
import { useAppStore } from '@/store'
import { useShallow } from '@/store/shallow'
import type { OnScreenAttentionTarget } from '@/store/slices/workspace-attention/workspace-attention-contract'
import { onScreenHostId } from '@/store/slices/workspace-attention/workspace-unread-flag-reads'
import { findKnownWorktreeById } from '@/store/slices/worktrees/listing/detected-worktree-meta'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import { chatPaneKey } from '../../../shared/agent-session/view/chat-pane-address'
import { structuredAgentSessionTabId } from '../../../shared/agent-session/view/structured-agent-session-projection'
import { botGroupRoom, findBotGroupRoom, type BotGroup } from '../../../shared/bots/groups/bot-group'
import { isWorktreeRetiredByRemoval } from '../../../shared/worktree/removal/removal-visibility'
import { folderWorkspaceKey } from '../../../shared/workspace/identity/workspace-scope'
import { currentTab } from './conversation-actions'
import type { Conversation } from './conversation-service'

const fields = [
  'worktreesByRepo',
  'detectedWorktreesByRepo',
  'folderWorkspaces',
  'floatingWorkspacePath',
  'repos',
  'projectGroups',
  'unreadTerminalTabs',
  'unreadAgentCompletionPanes'
] as const

type Attention = Pick<ReturnType<typeof useAppStore.getState>, (typeof fields)[number]>
export type ConversationUnread = 'workspace' | 'room' | 'tab' | 'pane'

function roomSessions(row: Conversation, groups: readonly BotGroup[]) {
  const room = findBotGroupRoom(groups, row.entityId ?? '')
  if (!room || folderWorkspaceKey(room.group.folderWorkspaceId) !== row.workspaceId) {
    return []
  }
  return botGroupRoom(room.group, room.threadId).members.map(({ sessionId }) => ({
    tabId: structuredAgentSessionTabId(sessionId),
    worktreeId: row.workspaceId,
    sessionId
  }))
}

function hasTabUnread(state: Attention, tabId: string) {
  return terminalTabHasUnreadActivity({
    terminalTabId: tabId,
    unreadTerminalTabs: state.unreadTerminalTabs,
    unreadAgentCompletionPanes: state.unreadAgentCompletionPanes
  })
}

function unreadScope(
  state: Attention,
  row: Conversation,
  groupsOnHost: readonly BotGroup[]
): ConversationUnread | undefined {
  if (row.kind === 'bot') {
    return findKnownWorktreeById(state, row.workspaceId, row.hostId)?.isUnread
      ? 'workspace'
      : undefined
  }
  if (row.room) {
    return roomSessions(row, groupsOnHost).some(({ tabId }) => hasTabUnread(state, tabId))
      ? 'room'
      : undefined
  }
  const tabId = row.kind === 'terminal' ? row.entityId : row.tabId
  // A split tab's bell does not identify a leaf. Its completion markers do.
  if (!row.split && tabId && state.unreadTerminalTabs[tabId]) {
    return 'tab'
  }
  return row.tabId && row.paneKey && state.unreadAgentCompletionPanes[row.paneKey]
    ? 'pane'
    : undefined
}

// Observe attention once for the whole list. Stable results keep memoized rows and filters intact.
export function useConversationUnread(rows: readonly Conversation[]) {
  const groups = useSyncExternalStore(subscribeToBotGroupChanges, readBotGroups)
  const select = useCallback(
    (state: Attention) => {
      const unread = new Map<string, ConversationUnread>()
      const groupsByHost = new Map<string, BotGroup[]>()
      for (const group of groups) {
        const roster = groupsByHost.get(group.hostId)
        if (roster) {
          roster.push(group)
        } else {
          groupsByHost.set(group.hostId, [group])
        }
      }
      for (const row of rows) {
        const scope = unreadScope(state, row, groupsByHost.get(row.hostId) ?? [])
        if (scope) {
          unread.set(row.key, scope)
        }
      }
      return unread
    },
    [groups, rows]
  )
  return useAppStoreFields(fields, useShallow(select))
}

export function markConversationRead(row: Conversation, scope: ConversationUnread): boolean {
  const state = useAppStore.getState()
  const { hostId, workspaceId } = row
  const workspace = findKnownWorktreeById(state, workspaceId, hostId)
  if (workspace && (workspace.isArchived || isWorktreeRetiredByRemoval(workspace))) {
    return false
  }
  const groups = row.room ? (readBotGroupsOnHost(hostId) ?? []) : []
  const current = unreadScope(state, row, groups)
  if (!current) {
    return true
  }
  if (current !== scope) {
    return false
  }
  if (scope === 'workspace') {
    if (
      isSharedBotHost(hostId) ||
      isBotHostDown(hostId) ||
      !isWorkspaceOwnedByThisWindow(workspaceId, hostId)
    ) {
      return false
    }
    state.setWorkspaceUnreadByUser(workspaceId, false, hostId)
    return true
  }
  const tab = currentTab(row, true)
  if (!tab) {
    return false
  }
  const targets: OnScreenAttentionTarget[] = []
  const panes: string[] = []
  if (scope === 'room') {
    for (const target of roomSessions(row, groups)) {
      if (hasTabUnread(state, target.tabId)) {
        targets.push(target)
        const key = chatPaneKey(target.sessionId)
        if (state.unreadAgentCompletionPanes[key]) {
          panes.push(key)
        }
      }
    }
  } else {
    if (row.paneKey && state.unreadAgentCompletionPanes[row.paneKey]) {
      panes.push(row.paneKey)
    }
    if (scope === 'tab') {
      targets.push({
        worktreeId: workspaceId,
        tabId: tab.contentType === 'terminal' ? tab.entityId : tab.id,
        sessionId: tab.contentType === 'agent-session' ? tab.entityId : undefined
      })
    }
  }
  if (panes.length) {
    state.acknowledgeAgents(panes, undefined, 'explicit')
  }
  const screenHost = onScreenHostId(useAppStore.getState(), workspaceId)
  // Settle only flags raised by markers. An explicit workspace mark still needs a workspace read.
  state.readOnScreenAttention(
    { workspaceIds: screenHost && screenHost !== hostId ? [] : [workspaceId], targets },
    { screenArrived: false, markersRead: true }
  )
  return true
}
