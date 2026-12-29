import { findMovableTabOrGroup } from '@/components/tab-bar/pane-actions/tab-window-menu-model'
import { getResolvedExecutionHostIdForWorktree } from '@/lib/workspace/ownership/resolved-worktree-execution-host'
import { moveTabToNewWindow } from '@/lib/workspace/ownership/tab-window-moves'
import {
  hasWindowOwnershipSnapshotHydrated,
  isTabOwnedByThisWindow
} from '@/lib/workspace/ownership/window-ownership-client'
import { isPendingTab } from '@/runtime/workspace-layout/intents/layout-owner-pending-tabs'
import { useAppStore } from '@/store'
import type { TabWindowWorkspace } from '../../../shared/window-ownership/tab-window-destinations'
import { currentTab } from './conversation-actions'
import type { Conversation } from './conversation-service'

export function currentLayoutTab(row: Conversation) {
  if (row.split || row.kind === 'bot') {
    return undefined
  }
  const tab = currentTab(row, true)
  const state = useAppStore.getState()
  if (
    !tab ||
    isPendingTab(tab.id) ||
    getResolvedExecutionHostIdForWorktree(state, row.workspaceId) !== row.hostId ||
    !state.groupsByWorktree[row.workspaceId]?.some(
      (group) => group.id === tab.groupId && group.tabOrder.includes(tab.id)
    )
  ) {
    return undefined
  }
  return tab
}

type WindowTransfer =
  | { ready: false; reason?: string }
  | { ready: true; workspace: TabWindowWorkspace; tabId: string }

function windowTransfer(row: Conversation): WindowTransfer {
  const tab = currentLayoutTab(row)
  if (!tab || typeof window.api?.runtime?.call !== 'function') return { ready: false }
  if (!hasWindowOwnershipSnapshotHydrated()) {
    return { ready: false, reason: '正在确认会话的窗口归属，暂时无法移动' }
  }
  if (!isTabOwnedByThisWindow(tab.worktreeId, tab.id, row.hostId)) {
    return { ready: false, reason: '会话归属已变化，无法从此窗口移动' }
  }
  const target = findMovableTabOrGroup({
    scope: 'tab',
    worktreeId: tab.worktreeId,
    groupId: tab.groupId,
    tabId: tab.id
  })
  if (!target?.canMoveToNewWindow || target.workspace.hostId !== row.hostId) {
    return { ready: false }
  }
  return { ready: true, workspace: target.workspace, tabId: tab.id }
}

export function conversationWindowTransferState(row: Conversation) {
  const target = windowTransfer(row)
  return target.ready ? { ready: true as const } : target
}

export async function moveConversationToNewWindow(
  row: Conversation,
  appearance: 'compact' | 'native',
  point?: { x: number; y: number }
): Promise<string | undefined> {
  const target = windowTransfer(row)
  if (!target.ready) {
    return target.reason ?? '会话位置已变化，移动未完成'
  }
  const dropPoint = point && Number.isFinite(point.x) && Number.isFinite(point.y)
    ? point
    : undefined
  try {
    // Orca owns the move. The optional QQ sizing hint does not change the destination.
    const result = await moveTabToNewWindow(
      target.workspace,
      target.tabId,
      dropPoint,
      appearance === 'compact'
    )
    // Orca already reports failed commits through ownership:moveFailed.
    return !result.ok && result.code !== 'commit_failed' ? '无法将会话移到新窗口' : undefined
  } catch {
    return '无法将会话移到新窗口'
  }
}
