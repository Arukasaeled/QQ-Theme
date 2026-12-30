import { useCallback, useContext, useMemo } from 'react'
import { useNativeChatExpandedTurns } from '@/components/native-chat/messages/disclosure/use-native-chat-expanded-turns'
import { toggleNativeChatExpandedKey } from '@/components/native-chat/messages/disclosure/native-chat-expanded-keys'
import {
  KEPT_TRANSCRIPTS_PER_TAB,
  useNativeChatViewState
} from '@/components/native-chat/pane/ownership/native-chat-view-memory'
import type { NativeChatTurnStatus } from '../../../shared/native-chat/transcript/turns/native-chat-turn-status'
import { QQChatLayoutContext } from './qq-chat-layout'

const none: ReadonlySet<string> = new Set()

// Only an explicit success folds by default. Find can reopen a manually closed failed turn.
export function useQQTurnDisclosure(
  transcriptKey: string,
  completed: Readonly<Record<string, NativeChatTurnStatus>>
) {
  const qq = useContext(QQChatLayoutContext)
  const [opened, toggle, expand] = useNativeChatExpandedTurns(transcriptKey)
  const [closed, setClosed] = useNativeChatViewState(
    `qq-closed-turns:${transcriptKey}`, none, KEPT_TRANSCRIPTS_PER_TAB
  )
  const defaults = useMemo(() => {
    if (!qq) return none
    const keys = new Set<string>()
    for (const [key, status] of Object.entries(completed)) {
      if (status.workedSeconds != null && status.verdict !== 'success') keys.add(key)
    }
    return keys
  }, [qq, completed])
  const expanded = useMemo(() => {
    if (!defaults.size) return opened
    const visible = new Set(opened)
    for (const key of defaults) {
      if (closed.has(key)) visible.delete(key)
      else visible.add(key)
    }
    return visible
  }, [opened, defaults, closed])
  const toggleTurn = useCallback((key: string) => {
    if (!defaults.has(key)) return toggle(key)
    setClosed((current) => toggleNativeChatExpandedKey(current, key))
  }, [defaults, toggle, setClosed])
  const reveal = useCallback((key: string) => {
    if (!defaults.has(key)) return expand(key)
    setClosed((current) => current.has(key) ? toggleNativeChatExpandedKey(current, key) : current)
  }, [defaults, expand, setClosed])
  return [expanded, toggleTurn, reveal] as const
}
