import { useLayoutEffect } from 'react'
import { Pin } from 'lucide-react'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { BotAvatar } from '@/components/bots/avatars/BotAvatar'
import { useBotForChatTab } from '@/components/bots/bot-workspace'
import { workspaceOwnerKeys } from '@/lib/workspace/ownership/worktree-runtime-owner-state'
import { structuredAgentSessionOwnerForTab } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { projectedStructuredChatTabSavedName } from '@/runtime/native-chat/naming/structured-chat-tab-name'
import { useStructuredChatTabNames } from '@/runtime/native-chat/naming/structured-chat-name-observation'
import { useLiveTabLabel } from '@/store/keyed-subscriptions/use-keyed-store-hooks'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import type { Tab } from '../../../shared/workspace-layout/tab-groups/tab-types'
import type { Bot } from '../../../shared/bot-types'
import { isBotHomeTab } from '../../../shared/bots/bot-home-tab'
import { useAppearance, useQQProfileId } from './appearance'
import { useConversationDisplays } from './conversation-displays'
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
  const agent = agentIdentity(tab.agentSessionAgent)
  const title = projectedStructuredChatTabSavedName(tab, names) || label || '新会话'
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

// Only the active pane owns the avatar. Message rows retain their existing memo and scroll state.
export function usePaneAvatar(
  ref: React.RefObject<HTMLElement | null>,
  tab: Pick<Tab, 'worktreeId' | 'executionHostId' | 'entityId'>,
  bot: Bot | null
) {
  const display = useSessionDisplay({ ...tab, contentType: 'agent-session' }, bot)
  const avatar = display?.avatar
  const name = display?.name
  useLayoutEffect(() => {
    const root = ref.current?.closest<HTMLElement>('[data-native-chat-root]')
    if (!root?.closest('[data-qq-workspace]')) {
      return
    }
    if (avatar) {
      root.style.setProperty('--qq-peer-avatar', `url("${avatar}")`)
      root.dataset.qqPeerAvatar = ''
    }
    if (name) {
      root.style.setProperty('--qq-peer-name', JSON.stringify(name))
      root.dataset.qqPeerName = ''
    }
    return () => {
      root.style.removeProperty('--qq-peer-avatar')
      delete root.dataset.qqPeerAvatar
      root.style.removeProperty('--qq-peer-name')
      delete root.dataset.qqPeerName
    }
  }, [avatar, name, ref, tab.entityId])
}
