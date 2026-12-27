import { createContext, useContext } from 'react'
import { Pin } from 'lucide-react'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { BotAvatar } from '@/components/bots/avatars/BotAvatar'
import { useBotForChatTab } from '@/components/bots/bot-workspace'
import { workspaceOwnerKeys } from '@/lib/workspace/ownership/worktree-runtime-owner-state'
import { structuredAgentSessionOwnerForTab } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { projectedStructuredChatTabSavedName } from '@/runtime/native-chat/naming/structured-chat-tab-name'
import { useStructuredChatTabNames } from '@/runtime/native-chat/naming/structured-chat-name-observation'
import { useStructuredChatTabPresentation } from '@/runtime/native-chat/naming/structured-conversation-name'
import { chatPaneKey } from '../../../shared/agent-session/view/chat-pane-address'
import { useLiveTabLabel } from '@/store/keyed-subscriptions/use-keyed-store-hooks'
import { useAppStoreEntry, useAppStoreFields } from '@/store/use-app-store-keys'
import type { Tab } from '../../../shared/workspace-layout/tab-groups/tab-types'
import type { Bot } from '../../../shared/bot-types'
import { isBotHomeTab } from '../../../shared/bots/bot-home-tab'
import { useAppearance, useQQProfileId } from './appearance'
import { type Display, useConversationDisplays } from './conversation-displays'
import { agentIdentity } from './conversation-model'

function useSessionDisplay(
  tab: Pick<Tab, 'worktreeId' | 'executionHostId' | 'contentType' | 'entityId'>,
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
  return host ? displays[JSON.stringify(key)] : undefined
}

export function QQSessionHeading({ tab }: { tab: Tab }) {
  const { value, update } = useAppearance()
  const bot = useBotForChatTab(tab.worktreeId, tab.executionHostId)
  const display = useSessionDisplay(tab, bot)
  const label = useLiveTabLabel(tab.id, tab.label)
  const names = useStructuredChatTabNames()
  const liveAgent = useAppStoreFields(['agentStatusByPaneKey', 'agentStatusEpoch'], (state) => {
    const entry = state.agentStatusByPaneKey.get(chatPaneKey(tab.entityId))
    return entry?.worktreeId === tab.worktreeId ? entry.agentType : undefined
  })
  const { preWork } = useStructuredChatTabPresentation(tab, liveAgent, label, Boolean(bot), undefined)
  const agent = agentIdentity(preWork?.agent ?? liveAgent ?? tab.agentSessionAgent)
  const title = projectedStructuredChatTabSavedName(tab, names) || preWork?.label || label || '新会话'
  const name = display?.name || bot?.name || agent.name
  if (!value.sessions) {
    return null
  }
  return (
    <button
      type="button"
      className="qq-session-heading titlebar-no-drag"
      onClick={() => update({ sessions: false })}
      aria-label={`${name} · ${title}，显示工作区标签`}
      title="显示工作区标签"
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
      <span className="qq-heading-divider" aria-hidden>
        ·
      </span>
      <span className="truncate">{title}</span>
      {tab.isPinned && <Pin aria-label="已置顶" className="size-3.5 shrink-0" />}
    </button>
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
  const executionHostId = useAppStoreEntry(
    'unifiedTabsByWorktree',
    worktreeId,
    (tabs) => tabs?.find((tab) => tab.id === tabId)?.executionHostId
  )
  const bot = useBotForChatTab(worktreeId, executionHostId)
  const display = useSessionDisplay(
    { worktreeId, executionHostId, contentType: 'agent-session', entityId: sessionId },
    bot
  )
  return <Peer value={display}>{children}</Peer>
}
