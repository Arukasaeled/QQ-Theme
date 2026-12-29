import { UserRound } from 'lucide-react'
import { AgentTypeIcon } from '@/components/agent/icons/agent-type-icon'
import { BotAvatarTile } from '@/components/bots/avatars/BotAvatar'
import type { BotChatIdentity } from '@/components/bots/chats/use-bot-chat-identity'
import type { AgentType } from '../../../shared/agent-status/contracts/agent-status-types'
import { useQQPeer } from './QQSessionHeading'

export function QQUserAvatar() {
  return (
    <span data-qq-message-avatar aria-hidden data-native-chat-find-skip className="hidden">
      <UserRound className="size-5" />
    </span>
  )
}

export function QQAssistantIdentity({
  name,
  bot,
  agentType
}: {
  name: string
  bot?: BotChatIdentity | null
  agentType?: AgentType
}) {
  const peer = useQQPeer()
  return (
    <>
      <span data-qq-message-avatar aria-hidden data-native-chat-find-skip className="hidden">
        {peer?.avatar ? (
          <img className="size-full rounded-full object-cover" src={peer.avatar} alt="" draggable={false} />
        ) : bot ? (
          <BotAvatarTile
            src={bot.src}
            outfit={bot.outfit}
            fallback={bot.fallback}
            className="size-full rounded-full text-sm"
          />
        ) : (
          <AgentTypeIcon agentType={agentType} size={20} />
        )}
      </span>
      <span
        data-qq-message-sender
        data-native-chat-find-skip
        className="hidden truncate text-xs text-chat-foreground-faint select-none"
      >
        {peer?.name || name}
      </span>
    </>
  )
}
