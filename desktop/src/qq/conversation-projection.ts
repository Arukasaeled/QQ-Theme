import type { Bot } from '../../../shared/bot-types'
import type { ConversationBot, ConversationItem } from './conversation-service'

const botRows = new WeakMap<Bot, ConversationBot>()

export function projectConversationBot(bot: Bot): ConversationBot {
  let projected = botRows.get(bot)
  if (!projected) {
    const { id, hostId, folderWorkspaceId, chatSessionId, name, avatar, avatarColor, avatarOutfit } = bot
    projected = {
      id,
      hostId,
      folderWorkspaceId,
      chatSessionId,
      name,
      avatar,
      avatarColor,
      avatarOutfit,
      ...(bot.firstRun ? { firstRun: true } : {}),
      shareViewer: Boolean(bot.shareViewer)
    }
    botRows.set(bot, projected)
  }
  return projected
}

export function conversationNamingTab(row: ConversationItem) {
  const { kind, room, bot, hostId, workspaceId, tabId, sessionId, chatTitleAgent, chatCustomTitle } = row
  if (kind !== 'chat' || room || bot || !tabId || !sessionId) {
    return undefined
  }
  return {
    entityId: sessionId,
    worktreeId: workspaceId,
    executionHostId: hostId,
    agentSessionAgent: chatTitleAgent,
    customLabel: chatCustomTitle ?? null
  }
}
