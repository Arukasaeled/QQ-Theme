import { botSidebarEntryKey } from '@/components/bots/hosts/bot-sidebar-entry-keys'
import { findBotForChatTab } from '@/lib/bots/workspaces/bot-workspace'
import { isSharedBotPlaceholder } from '@/lib/shared-bot-placeholder'
import { getActivityThreadTaskTitle } from '@/lib/workspace/activity/activity-thread-display'
import {
  currentWindowKey,
  isWorkspaceOwnedByThisWindow,
  ownerWindowKeyOfAgentSession
} from '@/lib/workspace/ownership/window-ownership-client'
import {
  ownWorkspaceKeys,
  filterOwnWorkspaceKeys
} from '@/lib/workspace/ownership/own-workspace-entries'
import { hostlessChatsAreLocal } from '@/lib/workspace/ownership/recorded-workspace-owner'
import { getExecutionHostIdForWorktree } from '@/lib/workspace/ownership/worktree-runtime-owner'
import { projectedStructuredChatTabSavedName } from '@/runtime/native-chat/naming/structured-chat-tab-name'
import { getStructuredAgentSessionTabsByPaneKey } from '@/runtime/native-chat/tab-inventory/structured-agent-session-tabs'
import { selectFrontTab } from '@/store/slices/tabs/active-tab-selection'
import { findKnownWorktreeById } from '@/store/slices/worktrees/listing/detected-worktree-meta'
import { chatPaneKey } from '../../../shared/agent-session/view/chat-pane-address'
import { isWorktreeRetiredByRemoval } from '../../../shared/worktree/removal/removal-visibility'
import { isBotHomeTab } from '../../../shared/bots/chats/bot-home-tab'
import { indexBotHomes } from '../../../shared/bots/workspaces/bot-homes'
import { LOCAL_EXECUTION_HOST_ID } from '../../../shared/execution-host/execution-host'
import { isFloatingWorkspaceId } from '../../../shared/workspace/identity/floating-workspace-worktree'
import {
  folderWorkspaceKey,
  normalizeWorkspaceSessionKeyToWorkspaceId
} from '../../../shared/workspace/identity/workspace-scope'
import { terminalConversations } from './conversation-terminals'
import { projectConversationBot } from './conversation-projection'
import {
  activityTime,
  conversationPreview,
  agentIdentity,
  conversationHost,
  conversationRoom,
  ownsTab,
  wasChatCancelled,
  type ConversationState,
  type ConversationItem,
  type ConversationSources
} from './conversation-model'

export function conversationRows(
  state: ConversationState,
  sources: ConversationSources,
  changed: ReadonlySet<string> | null = null
) {
  const { bots, homes, names, pins, ownership } = sources
  const selected = selectFrontTab(state)
  const activeHost = state.activeWorkspaceExecutionHostId
  const front =
    selected?.executionHostId && activeHost && selected.executionHostId !== activeHost
      ? null
      : selected
  const activeKey = state.activeWorkspaceKey ?? state.activeWorktreeId
  const activeWorkspace = activeKey && normalizeWorkspaceSessionKeyToWorkspaceId(activeKey)
  const rows = new Map<string, ConversationItem>()
  const add = (item: ConversationItem) => {
    const old = rows.get(item.key)
    if (
      !old ||
      (item.active !== old.active
        ? item.active
        : item.pinned !== old.pinned
          ? item.pinned
          : item.updatedAt > old.updatedAt)
    ) {
      rows.set(item.key, item)
    }
  }
  const botHomes = indexBotHomes(bots, homes)
  const homeChats = new Map<string, ConversationItem>()
  const projectedTabs = getStructuredAgentSessionTabsByPaneKey(state.unifiedTabsByWorktree)
  const workspaces = changed
    ? filterOwnWorkspaceKeys(changed)
    : ownWorkspaceKeys(state.unifiedTabsByWorktree)
  for (const workspaceId of workspaces) {
    const tabs = state.unifiedTabsByWorktree[workspaceId]
    if (!tabs?.length) {
      continue
    }
    const hostlessLocal = hostlessChatsAreLocal(state, workspaceId)
    for (const tab of tabs) {
      if (
        tab.worktreeId !== workspaceId ||
        !tab.entityId ||
        (tab.contentType !== 'agent-session' && tab.contentType !== 'room')
      ) {
        continue
      }
      const hostId = conversationHost(state, tab)
      if (!hostId || !ownsTab(tab, hostId, ownership)) {
        continue
      }
      const sessionId = tab.entityId
      const workspace = findKnownWorktreeById(state, workspaceId, hostId)
      if (workspace && (workspace.isArchived || isWorktreeRetiredByRemoval(workspace))) {
        continue
      }
      if (tab.contentType === 'room') {
        const room = conversationRoom(tab, hostId, sources.groups)
        add({
          key: JSON.stringify([hostId, workspaceId, 'room', sessionId]),
          kind: 'chat',
          room: true,
          hostId,
          workspaceId,
          sessionId,
          tabId: tab.id,
          entityId: sessionId,
          name: room?.group.name || workspace?.displayName || tab.label,
          title: room?.title ?? tab.customLabel ?? tab.label,
          root: workspace?.path ?? '',
          updatedAt: 0,
          active: front === tab,
          pinned: Boolean(tab.isPinned)
        })
        continue
      }
      const paneKey = chatPaneKey(sessionId)
      const status = state.agentStatusByPaneKey.get(paneKey)
      // The native projection keeps one tab per pane key, even across hosts.
      const projected = projectedTabs.get(paneKey)
      const entry =
        status &&
        !status.restoredUnconfirmed &&
        projected?.worktreeId === workspaceId &&
        (!status.worktreeId || status.worktreeId === workspaceId) &&
        (!status.tabId || status.tabId === projected.id) &&
        (projected === tab || conversationHost(state, projected) === hostId)
          ? status
          : undefined
      const bot =
        findBotForChatTab(bots, workspaceId, tab.executionHostId, hostlessLocal) ?? undefined
      const identity = agentIdentity(entry?.agentType ?? tab.agentSessionAgent)
      const launch = state.structuredSessionLaunchDirectoryByTabId[tab.id]
      const root =
        (launch?.sessionId === sessionId && launch.launchDirectory) ||
        (!isFloatingWorkspaceId(workspaceId) && workspace?.path) ||
        ''
      const naming = names.get(tab)
      const saved =
        naming && naming.owner !== hostId
          ? tab.customLabel?.trim()
          : projectedStructuredChatTabSavedName(tab, names)
      const generatedTitlesEnabled = state.settings?.tabAutoGenerateTitle === true
      const title =
        saved ||
        (generatedTitlesEnabled && tab.generatedLabel?.trim()) ||
        (entry &&
          getActivityThreadTaskTitle({
            entry,
            tab: { customTitle: null, title: tab.label },
            generatedTitlesEnabled
          })) ||
        tab.label
      const item: ConversationItem = {
        key: JSON.stringify([hostId, workspaceId, 'chat', sessionId]),
        kind: 'chat',
        ...conversationPreview(entry),
        hostId,
        workspaceId,
        sessionId,
        tabId: tab.id,
        entityId: sessionId,
        paneKey,
        chatTitleAgent: bot ? undefined : tab.agentSessionAgent,
        chatCustomTitle: bot ? undefined : tab.customLabel,
        agent: identity.agent,
        name: bot?.name ?? identity.name,
        bot: bot && projectConversationBot(bot),
        title,
        root,
        updatedAt: activityTime(entry) ?? 0,
        outcome: entry?.mainAgent?.outcome,
        stopping: entry?.mainAgent?.stopping,
        status: entry && (state.agentStatusByPaneKey.projection.row(paneKey)?.state ?? entry.state),
        active: front === tab,
        pinned: Boolean(tab.isPinned)
      }
      if (
        bot &&
        isBotHomeTab(tab, bot) &&
        workspaceId === folderWorkspaceKey(bot.folderWorkspaceId)
      ) {
        const key = botSidebarEntryKey(bot)
        if (item.active || !homeChats.has(key)) {
          homeChats.set(key, item)
        }
      } else {
        add(item)
      }
    }
    terminalConversations(state, workspaceId, tabs, front, ownership, add)
  }
  for (const item of sources.background ?? []) {
    if (
      (changed && !changed.has(item.workspaceId)) ||
      !item.bot ||
      !item.sessionId ||
      rows.has(item.key) ||
      wasChatCancelled(item.hostId, item.sessionId) ||
      !isWorkspaceOwnedByThisWindow(item.workspaceId, item.hostId, ownership) ||
      ownerWindowKeyOfAgentSession(item.workspaceId, item.sessionId, item.hostId, ownership) !==
        currentWindowKey()
    ) {
      continue
    }
    const workspace = findKnownWorktreeById(state, item.workspaceId, item.hostId)
    if (workspace && (workspace.isArchived || isWorktreeRetiredByRemoval(workspace))) {
      continue
    }
    const home = botHomes.get(item.bot.folderWorkspaceId)?.get(item.hostId)
    add({ ...item, root: item.root || home?.folderPath || '' })
  }
  for (const bot of bots) {
    if (
      (changed && !changed.has(folderWorkspaceKey(bot.folderWorkspaceId))) ||
      isSharedBotPlaceholder(bot) ||
      (bot.chatSessionId && wasChatCancelled(bot.hostId, bot.chatSessionId)) ||
      (!bot.chatSessionId && bot.hostId !== LOCAL_EXECUTION_HOST_ID)
    ) {
      continue
    }
    const id = botSidebarEntryKey(bot)
    const home = botHomes.get(bot.folderWorkspaceId)?.get(bot.hostId)
    const chat = homeChats.get(id)
    const workspaceId = folderWorkspaceKey(bot.folderWorkspaceId)
    if (
      !chat &&
      (!isWorkspaceOwnedByThisWindow(workspaceId, bot.hostId, ownership) ||
        (bot.chatSessionId &&
          ownerWindowKeyOfAgentSession(workspaceId, bot.chatSessionId, bot.hostId, ownership) !==
            currentWindowKey()))
    ) {
      continue
    }
    const identity = agentIdentity(bot.chatAgent ?? bot.agent)
    add({
      key: JSON.stringify([bot.hostId, workspaceId, 'bot', bot.id, bot.chatSessionId]),
      kind: 'bot',
      hostId: bot.hostId,
      workspaceId,
      bot: projectConversationBot(bot),
      name: bot.name,
      sessionId: bot.chatSessionId ?? undefined,
      agent: chat?.agent ?? identity.agent,
      title: chat?.title || (bot.chatSessionId ? '主会话' : '智能体入口'),
      root: home?.folderPath || chat?.root || '',
      updatedAt: chat?.updatedAt ?? 0,
      outcome: chat?.outcome,
      stopping: chat?.stopping,
      status: chat?.status,
      preview: chat?.preview,
      question: chat?.question,
      active:
        chat?.active ??
        (!selected &&
          state.activeView === 'terminal' &&
          activeWorkspace === workspaceId &&
          (activeHost ?? getExecutionHostIdForWorktree(state, workspaceId)) === bot.hostId),
      pinned: pins.has(id)
    })
  }
  return rows
}
