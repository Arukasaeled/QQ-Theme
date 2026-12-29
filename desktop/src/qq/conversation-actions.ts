import { toast } from 'sonner'
import { readBotPins, toggleBotPin } from '@/components/bots/sidebar/ordering/bot-pins'
import { botErrorMessage, botGroupRenameErrorMessage } from '@/components/bots/core/bot-presentation'
import { botSidebarEntryKey } from '@/components/bots/hosts/bot-sidebar-entry-keys'
import { isBotChatTab } from '@/lib/bots/workspaces/bot-workspace'
import { cancelPendingBotThreadOpen } from '@/lib/agent-session/open/bot-thread-open-lifecycle'
import { cancelPendingChatOpen } from '@/lib/agent-session/open/chat-open-intent'
import { activateStructuredAgentSessionTab } from '@/lib/agent-session/structured-agent-session-tab-activation'
import { openBotHomeTabById, readHostBots } from '@/lib/bot-catalog'
import { readBotGroups } from '@/lib/bot-group-catalog-snapshot'
import { renameBotGroupRoom } from '@/lib/bot-group-room-rename'
import { isSharedBotPlaceholder } from '@/lib/shared-bot-placeholder'
import { BOT_NAME_MAX_LENGTH } from '../../../shared/bot-types'
import { cutBotGroupThreadTitle } from '../../../shared/bots/groups/bot-group-schema'
import { sliceAtCodeUnitLimit } from '../../../shared/text/surrogate-safe-text-slice'
import { normalizeAgentSessionConversationName } from '../../../shared/agent-session/conversation-naming/agent-session-conversation-name'
import { readStructuredChatTabSavedName } from '@/runtime/native-chat/naming/structured-chat-tab-name'
import { activateAndRevealWorkspace } from '@/lib/workspace/activation/worktree-activation'
import { activateTabAndFocusPane } from '@/lib/workspace/tabs/activate-tab-and-focus-pane'
import { activateTerminalTabOnOwner } from '@/lib/workspace/tabs/terminal-tab-owner-activation'
import { dispatchWorkspaceTabCommand } from '@/lib/workspace/tabs/workspace-tab-commands'
import { structuredAgentSessionTargetForTab } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { isTabClosePending } from '@/runtime/workspace-layout/intents/layout-owner-pending-tabs'
import { useAppStore } from '@/store'
import { appStoreActions } from '@/store/actions'
import { readRuntimeStatuses } from '@/store/slices/runtime-status/views/runtime-status-owner'
import { refusingBotSideChats } from '@/store/slices/tabs/bot-side-chat-pin-rule'
import { isFloatingWorkspaceId } from '../../../shared/workspace/identity/floating-workspace-worktree'
import type { Tab } from '../../../shared/workspace-layout/tab-groups/tab-types'
import {
  conversationHost,
  conversationRoom,
  ownsTab,
  wasChatCancelled,
  type ConversationItem
} from './conversation-model'
import { terminalConversations } from './conversation-terminals'
import { openLiveBotSideChat } from './conversation-bot-chats'
import type { Conversation } from './conversation-service'

export type ChatRenames = Map<string, { tabId: string; previous: string; name: string }>

// A menu can outlive its tab or a slot can be reused for a different session.
export function currentTab(item: ConversationItem, scoped = false): Tab | undefined {
  const state = useAppStore.getState()
  const tab = scoped
    ? state.unifiedTabsByWorktree[item.workspaceId]?.find(
        (candidate) => candidate.id === item.tabId
      )
    : item.tabId && state.getTab(item.tabId)
  if (
    !tab ||
    isTabClosePending(tab.id) ||
    tab.worktreeId !== item.workspaceId ||
    tab.entityId !== item.entityId ||
    tab.contentType !== (item.room ? 'room' : item.kind === 'chat' ? 'agent-session' : 'terminal')
  ) {
    return undefined
  }
  if (tab.contentType === 'terminal') {
    let current = false
    terminalConversations(state, tab.worktreeId, [tab], null, undefined, (pane) => {
      if (pane.key === item.key && pane.leafId === item.leafId && pane.split === item.split) {
        current = true
      }
    })
    return current ? tab : undefined
  }
  return conversationHost(state, tab) === item.hostId &&
    ownsTab(tab, item.hostId) &&
    !isBotChatTab(tab, state)
    ? tab
    : undefined
}

export function canPinConversation(item: ConversationItem): boolean {
  if (item.split) {
    return false
  }
  if (item.pinned || item.kind === 'bot') {
    return true
  }
  if (!item.tabId) {
    return false
  }
  if (!item.bot) {
    return true
  }
  const tab = currentTab(item)
  if (!tab) {
    return false
  }
  // Ask the store's guard about this host and layout without dispatching a pin.
  let allowed = false
  refusingBotSideChats(useAppStore.getState, readRuntimeStatuses, () => {
    allowed = true
  })(tab.id)
  return allowed
}

function openTab(item: ConversationItem): void {
  if (!currentTab(item, true)) {
    return
  }
  cancelPendingChatOpen()
  cancelPendingBotThreadOpen()
  const worktreeId = item.workspaceId
  if (
    activateAndRevealWorkspace(worktreeId, {
      executionHostId: item.hostId,
      revealInSidebar: false,
      clearSidebarFilters: false,
      providesInitialSurface: true
    }) === false
  ) {
    return
  }
  const state = useAppStore.getState()
  if (
    !isFloatingWorkspaceId(worktreeId) &&
    (state.activeWorktreeId !== worktreeId ||
      (state.activeWorkspaceExecutionHostId &&
        state.activeWorkspaceExecutionHostId !== item.hostId))
  ) {
    return
  }
  const tab = currentTab(item, true)
  if (!tab) {
    return
  }
  if (tab.contentType === 'agent-session') {
    const target = structuredAgentSessionTargetForTab(state, tab)
    if (target) {
      activateStructuredAgentSessionTab({
        worktreeId,
        tabId: tab.id,
        sessionId: tab.entityId,
        target
      })
    }
  } else if (tab.contentType === 'room') {
    appStoreActions.focusGroup(worktreeId, tab.groupId)
    appStoreActions.activateTab(tab.id, { worktreeId })
    appStoreActions.setActiveTabType('agent-session', worktreeId)
  } else {
    const leaf = item.leafId ?? null
    activateTabAndFocusPane(tab.entityId, leaf, {
      ackPaneKeyOnSuccess: item.paneKey,
      collapseExpandedPane: item.split,
      scrollToBottomIfOutputSinceLastView: true
    })
    activateTerminalTabOnOwner(worktreeId, tab.entityId, leaf)
  }
}

function renameTab(item: ConversationItem, input: string, renames: ChatRenames): void {
  const tab = currentTab(item)
  const title = input.trim()
  if (!tab || (title && title === item.title.trim())) {
    return
  }
  if (tab.contentType === 'terminal') {
    appStoreActions.setTabCustomTitle(tab.entityId, title || null)
    return
  }
  const room =
    tab.contentType === 'room' ? conversationRoom(tab, item.hostId, readBotGroups()) : undefined
  if (tab.contentType === 'room' && !room) {
    return
  }
  const current =
    room?.title ?? (readStructuredChatTabSavedName(tab, useAppStore.getState()) || item.title)
  const edit = renames.get(item.key)
  const undo = edit?.tabId === tab.id && current === edit.name ? edit : undefined
  const normalized = title ? normalizeAgentSessionConversationName(title) : undo?.previous
  const name =
    normalized && room
      ? (room.threadId
          ? cutBotGroupThreadTitle(normalized)
          : sliceAtCodeUnitLimit(normalized, BOT_NAME_MAX_LENGTH)
        ).trimEnd()
      : normalized
  if (!name || name === current) {
    return
  }
  if (room) {
    void renameBotGroupRoom(tab.entityId, name, current).catch((error: unknown) =>
      toast.error(botGroupRenameErrorMessage(error))
    )
  } else {
    appStoreActions.setTabCustomTitle(tab.id, name)
  }
  if (title && name !== undo?.previous) {
    renames.set(item.key, { tabId: tab.id, previous: undo?.previous ?? current, name })
  } else {
    renames.delete(item.key)
  }
}

export function bindConversation(item: ConversationItem, renames: ChatRenames): Conversation {
  const { bot } = item
  if (item.kind === 'bot' && bot) {
    const currentBot = () =>
      readHostBots(bot.hostId).find(
        (entry) =>
          entry.id === bot.id &&
          entry.folderWorkspaceId === bot.folderWorkspaceId &&
          entry.chatSessionId === bot.chatSessionId &&
          (!entry.chatSessionId || !wasChatCancelled(entry.hostId, entry.chatSessionId)) &&
          !isSharedBotPlaceholder(entry)
      )
    return {
      ...item,
      canPin: () => canPinConversation(item),
      open: () => {
        const current = currentBot()
        if (current) {
          void openBotHomeTabById(current).catch((error: unknown) =>
            toast.error(botErrorMessage(error))
          )
        }
      },
      togglePin: () => {
        const current = currentBot()
        if (current) {
          toggleBotPin(botSidebarEntryKey(current), !readBotPins().keys.length)
        }
      }
    }
  }
  const row: Conversation = {
    ...item,
    canPin: () => canPinConversation(item),
    open: () => (item.tabId ? openTab(item) : openLiveBotSideChat(item)),
    togglePin: () => {
      if (item.split) {
        return
      }
      const tab = currentTab(item)
      if (tab?.isPinned) {
        appStoreActions.unpinTab(tab.id)
      } else if (tab) {
        appStoreActions.pinTab(tab.id)
      }
    }
  }
  if (item.tabId && !item.split) {
    row.rename = (name) => renameTab(item, name, renames)
    row.close = () => {
      const tab = currentTab(item)
      if (tab) {
        dispatchWorkspaceTabCommand({
          type: 'close',
          target: { kind: 'tab', worktreeId: tab.worktreeId, tabId: tab.id }
        })
      }
    }
  }
  return row
}
