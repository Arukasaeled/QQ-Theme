import { useCallback, useMemo, useSyncExternalStore } from 'react'
import { getStructuredAgentSessionStatusFeed } from '@/runtime/native-chat/status/structured-agent-session-status-feed'
import { structuredAgentSessionTargetForHost } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { currentWindowKey, ownerWindowKeyOfAgentSession, useWindowOwnershipSnapshot } from '@/lib/workspace/ownership/window-ownership-client'
import { isSharedBotHost } from '@/runtime/hosts/shared-bot-hosts/shared-bot-host-catalog'
import type { ConversationItem } from './conversation-service'

type SessionScope = Pick<ConversationItem, 'hostId' | 'workspaceId' | 'sessionId' | 'kind' | 'room' | 'bot'> & { shared?: boolean }

export function qqSessionReader(row: SessionScope) {
  const { hostId, workspaceId, sessionId } = row
  if (!sessionId || row.kind === 'terminal' || row.room || isSharedBotHost(hostId) ||
    (row.shared || row.bot?.shareViewer) || ownerWindowKeyOfAgentSession(workspaceId, sessionId, hostId) !== currentWindowKey()
  ) return null
  const target = structuredAgentSessionTargetForHost(hostId)
  return target ? { target, sessionId, feed: getStructuredAgentSessionStatusFeed(target) } : null
}

export function useQQAttention(row: ConversationItem, waiting: boolean) {
  const ownership = useWindowOwnershipSnapshot()
  const reader = useMemo(() => waiting ? qqSessionReader(row) : null, [row, waiting, ownership])
  const feed = reader?.feed
  const sessionId = reader?.sessionId
  const workspaceId = row.workspaceId
  const subscribe = useCallback((notify: () => void) => {
    if (!feed || !sessionId) return () => {}
    const stop = feed.subscribeSession(sessionId, notify)
    const release = feed.activate()
    return () => { stop(); release() }
  }, [feed, sessionId])
  return useSyncExternalStore(subscribe, () => {
    const summary = sessionId && feed?.getSessionObservation(sessionId) === 'live'
      ? feed.getSnapshot().get(sessionId) : undefined
    if (summary?.workspaceId === workspaceId) {
      if (summary.awaitsApproval) return 'approval'
      if (summary.awaitsBlockingQuestion || summary.awaitsAnswer || summary.attentionAsksOnlyQuestions) return 'reply'
    }
    return row.question ? 'reply' : 'pending'
  })
}
