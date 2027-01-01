import { createContext, useContext } from 'react'
import { findKnownWorktreeById } from '@/store/slices/worktrees/listing/detected-worktree-meta'
import { useAppStore } from '@/store'
import { useSpaces, openSpaces } from './workspaces'
import { sessionKey } from './workspace-model'
import { shareSession } from './share-source'
import { LOCAL_EXECUTION_HOST_ID } from '../../../shared/execution-host/execution-host'
import { Folder, Pin, Share2 } from 'lucide-react'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { BotAvatar } from '@/components/bots/avatars/BotAvatar'
import { useBotForChatTab } from '@/lib/bots/workspaces/bot-workspace'
import { structuredAgentSessionOwnerForTab, workspaceOwnerKeys } from './host/ownership'
import { projectedStructuredChatTabSavedName } from '@/runtime/native-chat/naming/structured-chat-tab-name'
import { useStructuredChatTabNames } from '@/runtime/native-chat/naming/structured-chat-name-observation'
import { useStructuredChatTabPresentation } from '@/runtime/native-chat/naming/structured-conversation-name'
import { chatPaneKey } from '../../../shared/agent-session/view/chat-pane-address'
import { useLiveTabLabel } from '@/store/keyed-subscriptions/use-keyed-store-hooks'
import { useAppStoreEntry, useAppStoreFields } from '@/store/use-app-store-keys'
import type { Tab } from '../../../shared/workspace-layout/tab-groups/tab-types'
import type { Bot } from '../../../shared/bot-types'
import { isBotHomeTab } from '../../../shared/bots/chats/bot-home-tab'
import { QQComposerOwner } from './qq-chat-layout'
import { useAppearance, useQQProfileId } from './appearance'
import { type Display, useConversationDisplays } from './conversation-displays'
import { agentIdentity } from './conversation-model'
import { qqTaskStatus } from './qq-task-status'
import { qqContactId } from './qq-contacts'

function useSessionDisplay(
  tab: Pick<Tab, 'worktreeId' | 'executionHostId' | 'contentType' | 'entityId' | 'agentSessionAgent'>,
  bot: Bot | null
) {
  const host = useAppStoreFields(workspaceOwnerKeys, (state) =>
    structuredAgentSessionOwnerForTab(state, tab)
  )
  const { displays } = useConversationDisplays(useQQProfileId())
  const key =
    bot && isBotHomeTab(tab, bot)
      ? [host, tab.worktreeId, 'bot', bot.id, bot.chatSessionId]
      : [host, tab.worktreeId, 'chat', tab.entityId]
  if (!host) return undefined
  const id = qqContactId(host, tab.worktreeId, tab.agentSessionAgent, bot?.id)
  return (id && displays[id]) || displays[JSON.stringify(key)]
}

export function QQSessionHeading({ tab }: { tab: Tab }) {
  const { data } = useSpaces(useQQProfileId())
  const host = useAppStoreFields(workspaceOwnerKeys, state => structuredAgentSessionOwnerForTab(state, tab))
  const key = host && sessionKey(host, tab.worktreeId, tab.entityId)
  const space = key && data.spaces.find(s => s.id === data.links[key]?.current)
  const { value, update } = useAppearance()
  const bot = useBotForChatTab(tab.worktreeId, tab.executionHostId)
  const display = useSessionDisplay(tab, bot)
  const label = useLiveTabLabel(tab.id, tab.label)
  const names = useStructuredChatTabNames()
  const pane = chatPaneKey(tab.entityId)
  const live = useAppStoreFields(['agentStatusByPaneKey', 'agentStatusEpoch'], (state) => {
    const entry = state.agentStatusByPaneKey.get(pane)
    return entry?.worktreeId === tab.worktreeId && (!entry.tabId || entry.tabId === tab.id)
      ? entry : undefined
  })
  const rowState = useAppStoreFields(['agentStatusByPaneKey', 'agentStatusEpoch'], (state) =>
    live && !live.restoredUnconfirmed
      ? state.agentStatusByPaneKey.projection.row(pane)?.state ?? live.state
      : undefined
  )
  const task = rowState === 'working' && live?.mainAgent?.stopping
    ? '正在停止' : qqTaskStatus(rowState, live?.mainAgent?.outcome)
  const { preWork } = useStructuredChatTabPresentation(tab, label, Boolean(bot), undefined)
  const agent = agentIdentity(preWork?.agent ?? live?.agentType ?? tab.agentSessionAgent)
  const title = projectedStructuredChatTabSavedName(tab, names) || preWork?.label || label || '新会话'
  const name = display?.name || bot?.name || agent.name
  if (!value.sessions) {
    return null
  }
  return (
    <><button
      type="button"
      className="qq-session-heading titlebar-no-drag"
      onClick={() => update({ sessions: false })}
      aria-label={`${name} · ${agent.name} · ${title} · ${task}，显示工作区标签`}
      title={`${agent.name} · ${title} · ${task}，点击显示工作区标签`}
    >
      <span className="qq-heading-avatar" aria-hidden>
        {display?.avatar ? (
          <img src={display.avatar} alt="" draggable={false} />
        ) : bot ? (
          <BotAvatar bot={bot} className="size-full rounded-full" />
        ) : (
          <AgentIcon agent={agent.agent} size={18} />
        )}
      </span>
      <strong>{name}</strong>
      {name !== agent.name && <span className="qq-heading-agent truncate">{agent.name}</span>}
      <span className="qq-heading-title truncate">{title}</span>
      <span className="qq-heading-state" data-state={rowState} data-outcome={rowState === 'done' ? live?.mainAgent?.outcome : undefined}>{task}</span>
      {tab.isPinned && <Pin aria-label="已置顶" className="size-3.5 shrink-0" />}
    </button>
    {key && host && !bot && <button type="button" className="qq-association titlebar-no-drag"
      title={space ? space.name + ' · ' + space.path : '关联工作区'} aria-label="会话工作区"
      onClick={() => openSpaces({ key, title, path: findKnownWorktreeById(useAppStore.getState(), tab.worktreeId, host)?.path })}>
      <Folder size={15} /><span>{space ? space.name : '工作区'}</span>
    </button>}
    {host === LOCAL_EXECUTION_HOST_ID && !bot && tab.contentType === 'agent-session' &&
      <button type="button" className="qq-share titlebar-no-drag" title="把会话发给好友或发到动态" aria-label="分享此会话"
        onClick={() => shareSession(tab, title, task)}><Share2 size={15} /><span>分享</span></button>}
    </>
  )
}

// Keep identity with the session, even when the pane header is hidden or portaled.
const Peer = createContext<Display | undefined>(undefined)
export const useQQPeer = () => useContext(Peer)

export function QQPopupIcon({ children }: { children: React.ReactNode }) {
  const peer = useQQPeer()
  return peer?.avatar ? (
    <img className="mr-1 size-4 rounded-full" src={peer.avatar} alt="" draggable={false} />
  ) : (
    children
  )
}

export function QQPeer({
  worktreeId,
  tabId,
  sessionId,
  children
}: {
  worktreeId: string
  tabId: string
  sessionId: string
  children: React.ReactNode
}) {
  const tab = useAppStoreEntry(
    'unifiedTabsByWorktree',
    worktreeId,
    (tabs) => tabs?.find((tab) => tab.id === tabId && tab.entityId === sessionId)
  )
  const executionHostId = tab?.executionHostId
  const bot = useBotForChatTab(worktreeId, executionHostId)
  const display = useSessionDisplay(
    { worktreeId, executionHostId, contentType: 'agent-session', entityId: sessionId,
      agentSessionAgent: tab?.agentSessionAgent },
    bot
  )
  return (
    <QQComposerOwner value={worktreeId || undefined}>
      <Peer value={display}>{children}</Peer>
    </QQComposerOwner>
  )
}
