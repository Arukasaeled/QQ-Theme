import { callStructuredAgentSession } from '@/runtime/native-chat/requests/structured-agent-session-call'
import { findStructuredAgentSessionReadOwner } from '@/runtime/native-chat/session-read/structured-agent-session-read-owner-registry'
import { projectStructuredAgentSessionMessages } from '@/runtime/native-chat/session-read/structured-agent-session-message-projection'
import { nativeChatMessageCopyText } from '../../../../shared/native-chat/transcript/messages/native-chat-message-copy-text'
import type { AgentSessionHistoryResult } from '../../../../shared/agent-session/agent-session-wire'
import { agentSessionCurrentContextRows } from '../../../../shared/agent-session/conversation-context/agent-session-context-clear'

// Keep Orca's private Session read and history interfaces behind this adapter.
// Consumers retain their own preview, export, share, and permission semantics.
export type NativeSessionReadTarget = Parameters<typeof callStructuredAgentSession>[0]
type NativeSessionMessage = ReturnType<typeof projectStructuredAgentSessionMessages>[number]
export type NativeSessionPreview = { output: string[]; runningToolName?: string }
type NativeSessionReadOwner = {
  readMessages: () => { hasRows: boolean; project: () => NativeSessionMessage[] } | undefined
  tailPreview: (limit: number) => NativeSessionPreview | undefined
  subscribe: (listener: () => void) => () => void
}

function currentNativeSessionTailPreview(
  items: Parameters<typeof agentSessionCurrentContextRows>[0],
  submissions: Parameters<typeof agentSessionCurrentContextRows>[1],
  limit: number
): NativeSessionPreview {
  const context = agentSessionCurrentContextRows(items.slice(-limit), submissions)
  const messages = projectStructuredAgentSessionMessages(context.items, [], context.submissions)
  const runningTool = context.items.findLast(({ body }) => body.kind === 'tool-call' && body.state === 'running')?.body
  const output = messages.flatMap((message) => {
    if (message.role !== 'assistant') return []
    const text = nativeChatMessageCopyText(message).trim()
    return text ? [text] : []
  }).slice(-2)
  return { output, runningToolName: runningTool?.kind === 'tool-call' ? runningTool.name : undefined }
}

export function findNativeSessionReadOwner(
  sessionId: string,
  target: NativeSessionReadTarget
): NativeSessionReadOwner | undefined {
  const owner = findStructuredAgentSessionReadOwner(sessionId, target)
  if (!owner) return undefined
  const readReady = () => {
    const { current, state } = owner.getSnapshot()
    return current && state.status === 'ready' && state.epoch ? state : undefined
  }
  return {
    readMessages() {
      const state = readReady()
      if (!state) return undefined
      return {
        hasRows: state.items.length > 0,
        project: () => {
          const { items, submissions } = agentSessionCurrentContextRows(state.items, state.submissions)
          return projectStructuredAgentSessionMessages(items, [], submissions)
        }
      }
    },
    tailPreview(limit) {
      const state = readReady()
      return state && currentNativeSessionTailPreview(state.items, state.submissions, limit)
    },
    subscribe: (listener: () => void) => owner.subscribe(listener)
  }
}

export function requestNativeSessionHistoryTail(
  target: NativeSessionReadTarget,
  sessionId: string,
  limit: number,
  signal: AbortSignal
) {
  // Use the method's contextual result type for both generic and method-specific host signatures.
  const history: Promise<AgentSessionHistoryResult> = callStructuredAgentSession(
    target,
    'agentSession.history',
    { sessionId, direction: 'tail', limit },
    { signal }
  )
  return history.then(({ page }) => ({
    sessionId: page.sessionId,
    preview: currentNativeSessionTailPreview(page.items, page.submissions, limit)
  }))
}
