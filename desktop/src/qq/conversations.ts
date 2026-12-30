import { useEffect, useMemo } from 'react'
import { useBotPins } from '@/components/bots/sidebar/ordering/bot-pins'
import { useBotHomeWorkspaces, useBots, useBotsEnabled, useHasBot } from '@/lib/bot-catalog'
import { useBotGroups } from '@/lib/bot-group-list'
import { useWindowOwnershipSnapshot } from '@/lib/workspace/ownership/window-ownership-client'
import { useStructuredChatTabNames } from '@/runtime/native-chat/naming/structured-chat-name-observation'
import { useAppStoreFieldsWhen, useAppStoreKey, useAppStoreKeyWhen } from '@/store/use-app-store-keys'
import type { ChatRenames } from './conversation-actions'
import { useLiveBotSideChats } from './conversation-bot-chats'
import { conversationFields } from './conversation-model'
import { createConversationSelector } from './conversation-index'
import type { ConversationSnapshot } from './conversation-service'

const noRows: ConversationSnapshot['rows'] = []

export function useNativeConversations(visible = true): ConversationSnapshot {
  const hydrated = useAppStoreKey('startupSessionHydrated')
  const enabled = useBotsEnabled() && visible
  const bots = useBots(enabled, 'roster')
  const background = useLiveBotSideChats(bots, visible && hydrated)
  const listed = useHasBot(enabled)
  const hasRooms = useAppStoreKeyWhen(visible, 'unifiedTabsByWorktree', (tabs) =>
    Object.values(tabs).some((workspace) => workspace.some((tab) => tab.contentType === 'room')), false
  )
  const groups = useBotGroups(hasRooms)
  const homes = useBotHomeWorkspaces(bots, groups)
  const { keys } = useBotPins(enabled)
  const names = useStructuredChatTabNames()
  const ownership = useWindowOwnershipSnapshot()
  const renames = useMemo<ChatRenames>(() => new Map(), [])
  const select = useMemo(() => createConversationSelector(renames), [renames])
  const sources = useMemo(
    () => ({ bots, background, groups, homes, pins: new Set(keys), names, ownership }),
    [bots, background, groups, homes, keys, names, ownership]
  )
  const rows = useAppStoreFieldsWhen(visible, conversationFields, (state) => select(state, sources), noRows)
  useEffect(() => {
    if (renames.size) {
      const open = new Map(rows.map((row) => [row.key, row.tabId]))
      for (const [key, edit] of renames) {
        if (open.get(key) !== edit.tabId) {
          renames.delete(key)
        }
      }
    }
  }, [rows, renames])
  return { rows, ready: hydrated && (!enabled || listed !== null) }
}
