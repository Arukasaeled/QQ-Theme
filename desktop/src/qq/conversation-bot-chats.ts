import { useMemo, useSyncExternalStore } from 'react'
import {
  readBotBackgroundSessionTabs,
  subscribeBotBackgroundSessionTabs
} from '@/components/bots/chats/bot-background-sessions'
import { openBotSession } from '@/components/bots/chats/bot-session-open'
import { subscribeStructuredAgentLaunchStatus } from '@/lib/agent-session/launch/structured-agent-session-launch-state-store'
import { readHostBots } from '@/lib/bot-catalog-snapshot'
import { ownBotHost } from '@/lib/bot-hosts'
import { readBotOwnChats, refreshBotOwnChats, useBotOwnChatsSnapshot } from '@/lib/bot-own-work'
import { isSharedBotPlaceholder } from '@/lib/shared-bot-placeholder'
import {
  getWindowOwnershipSnapshot,
  isWorkspaceOwnedByThisWindow,
  subscribeWindowOwnershipSnapshot
} from '@/lib/workspace/ownership/window-ownership-client'
import { structuredChatShownName } from '@/runtime/native-chat/naming/structured-chat-shown-name'
import { getStructuredAgentSessionStatusFeed } from '@/runtime/native-chat/status/structured-agent-session-status-feed'
import { shallow } from '@/store/shallow'
import { chatPaneKey } from '../../../shared/agent-session/view/chat-pane-address'
import { structuredAgentSessionAgentStatus } from '../../../shared/agent-session/view/structured-agent-session-agent-status'
import type { Bot } from '../../../shared/bot-types'
import { isBotGroupMemberSession } from '../../../shared/bots/groups/bot-group'
import type { BotRowLineChat } from '../../../shared/bots/sidebar/bot-row-line'
import { folderWorkspaceKey } from '../../../shared/workspace/identity/workspace-scope'
import { agentIdentity, runningActivity, wasChatCancelled, type ConversationItem } from './conversation-model'
import { projectConversationBot } from './conversation-projection'

function subscribe(listener: () => void) {
  const { hostId, target } = ownBotHost()
  let ownership = getWindowOwnershipSnapshot()
  const stopOwnership = subscribeWindowOwnershipSnapshot(() => {
    const before = ownership
    ownership = getWindowOwnershipSnapshot()
    // The native reader skips changes for homes held by another window.
    for (const bot of readHostBots(hostId)) {
      const home = folderWorkspaceKey(bot.folderWorkspaceId)
      if (
        !isWorkspaceOwnedByThisWindow(home, hostId, before) &&
        isWorkspaceOwnedByThisWindow(home, hostId, ownership)
      ) {
        void refreshBotOwnChats(hostId)
        break
      }
    }
  })
  const stopTabs = subscribeBotBackgroundSessionTabs(listener)
  const feed = getStructuredAgentSessionStatusFeed(target)
  const stopStatus = feed.subscribe((change) => {
    if (!change || readBotBackgroundSessionTabs().some((tab) => change.has(tab.entityId))) {
      listener()
    }
  })
  const deactivate = feed.activate()
  const stopLaunch = subscribeStructuredAgentLaunchStatus(listener)
  return () => {
    stopLaunch()
    stopStatus()
    stopTabs()
    stopOwnership()
    deactivate()
  }
}

const sideChats = new WeakMap<readonly BotRowLineChat[], Map<string, BotRowLineChat>>()

function ownSideChat(bot: Bot, paneKey: string) {
  const chats = readBotOwnChats(bot)
  if (!chats?.length) {
    return undefined
  }
  let byPane = sideChats.get(chats)
  if (!byPane) {
    byPane = new Map(chats.map((chat) => [chat.paneKey, chat]))
    sideChats.set(chats, byPane)
  }
  return byPane.get(paneKey)
}

function liveSideChat(bot: Bot, sessionId: string): ConversationItem | undefined {
  const { hostId, target } = ownBotHost()
  const workspaceId = folderWorkspaceKey(bot.folderWorkspaceId)
  const feed = getStructuredAgentSessionStatusFeed(target)
  const summary = feed.getSnapshot().get(sessionId)
  if (
    bot.hostId !== hostId ||
    isSharedBotPlaceholder(bot) ||
    bot.chatSessionId === sessionId ||
    isBotGroupMemberSession(sessionId) ||
    summary?.workspaceId !== workspaceId ||
    feed.getSessionObservation(sessionId) !== 'live' ||
    !summary.hostExecutionOwned ||
    summary.hostExecutionPhase !== 'ready' ||
    !summary.keepRunningOnClose ||
    summary.stopping ||
    summary.commandOnly ||
    wasChatCancelled(hostId, sessionId)
  ) {
    return undefined
  }
  // The native background list also includes runs, workers and connector threads.
  const paneKey = chatPaneKey(sessionId)
  const side = ownSideChat(bot, paneKey)
  if (!side) {
    return undefined
  }
  const { state } = structuredAgentSessionAgentStatus({
    status: summary.status ?? 'idle',
    childWork: summary.children ?? summary.backgroundTasks,
    turnOutcome: summary.turnOutcome,
    awaitsAnswer: summary.awaitsAnswer,
    attentionAsksOnlyQuestions: summary.attentionAsksOnlyQuestions
  })
  if (state === 'done') {
    return undefined
  }
  return {
    key: JSON.stringify([hostId, workspaceId, 'chat', sessionId]),
    kind: 'chat',
    hostId,
    workspaceId,
    sessionId,
    paneKey,
    bot: projectConversationBot(bot),
    name: bot.name,
    agent: agentIdentity(summary.agent).agent,
    title: structuredChatShownName(feed, sessionId) || side.title || '侧聊',
    root: summary.launchDirectory ?? '',
    updatedAt: summary.updatedAt,
    status: summary.status ? state : undefined,
    outcome: summary.turnOutcome,
    preview: state === 'working'
      ? runningActivity(summary.toolName ?? '', summary.toolInput)
      : (summary.lastAssistantMessage || summary.latestPrompt)?.slice(0, 120).replace(/\s+/g, ' ').trim(),
    question: summary.attentionAsksOnlyQuestions,
    active: false,
    pinned: false
  }
}

const empty: readonly ConversationItem[] = []
const skip = () => () => {}

export function useLiveBotSideChats(bots: readonly Bot[], hydrated: boolean) {
  const homes = useMemo(() => {
    const { hostId } = ownBotHost()
    const byWorkspace = new Map<string, Bot>()
    if (hydrated) {
      for (const bot of bots) {
        if (bot.hostId === hostId && !isSharedBotPlaceholder(bot)) {
          byWorkspace.set(folderWorkspaceKey(bot.folderWorkspaceId), bot)
        }
      }
    }
    return byWorkspace
  }, [bots, hydrated])
  const snapshot = useMemo(() => {
    let previous = empty
    return () => {
      if (!homes.size) {
        return empty
      }
      const rows: ConversationItem[] = []
      for (const tab of readBotBackgroundSessionTabs()) {
        const bot = homes.get(tab.worktreeId)
        const row = bot && tab.executionHostId === bot.hostId && liveSideChat(bot, tab.entityId)
        if (row) {
          rows.push(row)
        }
      }
      if (
        rows.length !== previous.length ||
        rows.some((row, index) => !shallow(row, previous[index]))
      ) {
        previous = rows
      }
      return previous
    }
  }, [homes])
  // A confirmed own-chats read can land after the last status event, or finish unchanged.
  useBotOwnChatsSnapshot(homes.size > 0, snapshot)
  return useSyncExternalStore(homes.size ? subscribe : skip, snapshot)
}

export function openLiveBotSideChat(item: ConversationItem): void {
  const { workspaceId, sessionId, hostId } = item
  const bot = readHostBots(hostId).find(
    (entry) =>
      entry.id === item.bot?.id && folderWorkspaceKey(entry.folderWorkspaceId) === workspaceId
  )
  if (
    bot &&
    sessionId &&
    readBotBackgroundSessionTabs().some(
      (tab) =>
        tab.entityId === sessionId &&
        tab.worktreeId === workspaceId &&
        tab.executionHostId === hostId
    ) &&
    liveSideChat(bot, sessionId)
  ) {
    openBotSession(bot, sessionId, workspaceId)
  }
}
