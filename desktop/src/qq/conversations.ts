import { useEffect, useMemo } from 'react'
import { useBotPins } from '@/components/bots/bot-pins'
import { useBotHomeWorkspaces, useBots, useBotsEnabled, useHasBot } from '@/lib/bot-catalog'
import { useBotGroups } from '@/lib/bot-group-list'
import { useWindowOwnershipSnapshot } from '@/lib/workspace/ownership/window-ownership-client'
import { useStructuredChatTabNames } from '@/runtime/native-chat/naming/structured-chat-name-observation'
import { shallow } from '@/store/shallow'
import { useAppStoreFields, useAppStoreKey } from '@/store/use-app-store-keys'
import { bindConversation, type ChatRenames, type Conversation } from './conversation-actions'
import { useLiveBotSideChats } from './conversation-bot-chats'
import {
  conversationFields,
  type ConversationItem,
  type ConversationState,
  type ConversationSources
} from './conversation-model'
import { conversationRows } from './conversation-rows'

export type { Conversation } from './conversation-actions'

function createSelector(renames: ChatRenames) {
  let previous: ConversationState | undefined
  let previousSources: ConversationSources | undefined
  let cursor = -1
  let rows: Conversation[] = []
  let items = new Map<string, ConversationItem>()
  let indexed = new Map<string, Conversation>()
  return (state: ConversationState, sources: ConversationSources) => {
    // A foreground/title update can change the live projection without replacing its store handle.
    const revision = state.agentStatusByPaneKey.projection.changeCursor()
    if (previous === state && previousSources === sources && cursor === revision) {
      return rows
    }
    const next = conversationRows(state, sources)
    const list = Array.from(next, ([key, item]) => {
      const old = indexed.get(key)
      return old && shallow(items.get(key), item) ? old : bindConversation(item, renames)
    })
    if (!shallow(rows, list)) {
      rows = list
      items = next
      indexed = new Map(rows.map((row) => [row.key, row]))
    }
    previous = state
    previousSources = sources
    cursor = revision
    return rows
  }
}

export function useConversations(): { rows: Conversation[]; ready: boolean } {
  const hydrated = useAppStoreKey('startupSessionHydrated')
  const enabled = useBotsEnabled()
  const bots = useBots(enabled, 'roster')
  const background = useLiveBotSideChats(bots, hydrated)
  const listed = useHasBot(enabled)
  const hasRooms = useAppStoreKey('unifiedTabsByWorktree', (tabs) =>
    Object.values(tabs).some((workspace) => workspace.some((tab) => tab.contentType === 'room'))
  )
  const groups = useBotGroups(hasRooms)
  const homes = useBotHomeWorkspaces(bots, groups)
  const { keys } = useBotPins(enabled)
  const names = useStructuredChatTabNames()
  const ownership = useWindowOwnershipSnapshot()
  const renames = useMemo<ChatRenames>(() => new Map(), [])
  const select = useMemo(() => createSelector(renames), [renames])
  const sources = useMemo(
    () => ({ bots, background, groups, homes, pins: new Set(keys), names, ownership }),
    [bots, background, groups, homes, keys, names, ownership]
  )
  const rows = useAppStoreFields(conversationFields, (state) => select(state, sources))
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
