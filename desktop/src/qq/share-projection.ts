import type { NativeChatMessage } from '../../../shared/native-chat/native-chat-types'
export type SharedText = { kind: 'human' | 'agent' | 'status'; body: string }

// Only text already visible in an ordinary, settled exchange. Never serialize
// a journal item, metadata, tool block, file, markdown renderer or attachment.
const sensitive = /-----BEGIN [\w ]*PRIVATE KEY-----|(?:api[_-]?key|password|secret|token|authorization)\s*[:=]|bearer\s+\S+|\b(?:sk-|gh[pousr]_|github_pat_)[\w-]{12,}|(?:[a-z]:[\\/]|\\\\|file:\/\/|\/(?:home|Users|root|etc|mnt)\/)|\b[A-Z_][A-Z_0-9]{3,}=\S|data:\w+\/|<environment_context>|<system-reminder>/i
export function projectText(messages: readonly NativeChatMessage[]): SharedText[] {
  const result: SharedText[] = []
  for (const m of messages) {
    if ((m.role !== 'assistant' && m.role !== 'user') || m.state === 'running' || m.queued ||
      m.deliveryState || m.pendingSend || m.command || m.shortened || m.from || m.asker || m.typist ||
      m.agentStart || m.orcaNotice || m.automationRun || m.skillInvocation || m.drawnMarkdown ||
      m.botItemNote || m.agentHandoff || m.restartContinuation || m.tookOver || m.goalCheckAnswer) continue
    const body = m.blocks.flatMap(block => {
      if (block.type !== 'text' || Object.keys(block).some(k => !['type','text'].includes(k))) return []
      return [block.text]
    }).join('\n').trim()
    if (body && body.length <= 8000 && !sensitive.test(body)) {
      result.push({ kind: m.role === 'user' ? 'human' : 'agent', body })
    }
  }
  return result.slice(-40)
}
