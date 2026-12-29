import { useStructuredChatTabPresentation } from '@/runtime/native-chat/naming/structured-conversation-name'
import { agentIdentity } from './conversation-model'
import { conversationNamingTab } from './conversation-projection'
import type { Conversation } from './conversation-service'

export function useConversationPresentation(row: Conversation): Conversation {
  // Orca stages a pick on an empty chat without rewriting the original tab.
  const { preWork } = useStructuredChatTabPresentation(
    conversationNamingTab(row),
    row.title,
    Boolean(row.bot),
    undefined,
    row.hostId
  )
  return preWork?.agent && preWork.agent !== row.agent
    ? { ...row, ...agentIdentity(preWork.agent), title: preWork.label }
    : row
}
