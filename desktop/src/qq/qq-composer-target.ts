import { useAppStore } from '@/store'
import { isWorkspaceOwnedByThisWindow } from '@/lib/workspace/ownership/window-ownership-client'
import { conversationHost, ownsTab } from './conversation-model'
import { qqPromptInsertDestination } from './qq-prompt-chat-target'

export function qqActiveChatTarget() {
  const state = useAppStore.getState()
  const worktreeId = state.activeWorktreeId
  if (!worktreeId || state.activeView !== 'terminal') return null
  const groupId = state.activeGroupIdByWorktree[worktreeId]
  const selected = state.groupsByWorktree[worktreeId]?.find((group) => group.id === groupId)?.activeTabId
  const tab = state.unifiedTabsByWorktree[worktreeId]?.find((candidate) => candidate.id === selected)
  if (tab?.contentType !== 'agent-session') return null
  const hostId = conversationHost(state, tab)
  if (!hostId || !isWorkspaceOwnedByThisWindow(worktreeId, hostId) || !ownsTab(tab, hostId)) return null
  return { worktreeId, groupId, tabId: tab.id, sessionId: tab.entityId, hostId }
}

export type QQActiveChatTarget = NonNullable<ReturnType<typeof qqActiveChatTarget>>

export function qqChatTargetUnchanged(target: QQActiveChatTarget) {
  const active = qqActiveChatTarget()
  return active?.worktreeId === target.worktreeId && active.groupId === target.groupId &&
    active.tabId === target.tabId && active.sessionId === target.sessionId && active.hostId === target.hostId
}

export function qqChatRoot(target: QQActiveChatTarget) {
  const paneSelector = `[data-structured-agent-session-overlay-tab-id="${CSS.escape(target.tabId)}"]`
  return [...document.querySelectorAll(`[data-qq-chat] ${paneSelector} [data-native-chat-root="true"]`)]
    .find((el): el is HTMLElement =>
      el instanceof HTMLElement &&
      !el.closest('[hidden], [inert], [aria-hidden="true"], [data-unfocused-split-group]')) ?? null
}

// Allow React to mount the exact editor after activation. A later interaction owns focus again.
export function insertQQChatDraft(target: QQActiveChatTarget, text: string, unavailable: () => void) {
  const end = performance.now() + 1500
  let frame = 0
  // Closing a menu blurs its items. Only a real window blur cancels delivery.
  const events = ['pointerdown', 'keydown'] as const
  const cancel = () => {
    cancelAnimationFrame(frame)
    window.removeEventListener('blur', cancel)
    for (const event of events) window.removeEventListener(event, cancel, true)
  }
  const attempt = () => {
    if (!qqChatTargetUnchanged(target)) { cancel(); return }
    const root = qqChatRoot(target)
    const editor = qqPromptInsertDestination(root)
    const focused = document.activeElement
    if (focused?.closest('[data-native-chat-root]') && !root?.contains(focused)) { cancel(); return }
    if (editor?.handle.acceptsText() && !editor.handle.isComposing?.()) {
      cancel()
      if (editor.handle.insertTypedText(text)) editor.handle.focus()
      else unavailable()
      return
    }
    if (performance.now() < end) frame = requestAnimationFrame(attempt)
    else { cancel(); unavailable() }
  }
  window.addEventListener('blur', cancel)
  for (const event of events) window.addEventListener(event, cancel, true)
  frame = requestAnimationFrame(attempt)
}
