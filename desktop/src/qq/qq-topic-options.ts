import type { SessionOptionDescriptor } from '../../../shared/native-chat/input/native-chat-session-options'
import type { ConversationItem } from './conversation-service'

export type TopicConfig = {
  agent: string
  options: Record<string, string>
}

// Do not transfer permissions, account, instructions, pending selections or conversation state.
export function qqTopicOptions(snapshot: readonly SessionOptionDescriptor[]) {
  const options: Record<string, string> = {}
  for (const { id, transport, valueSource, kind } of snapshot) {
    if (
      (id === 'model' || id === 'effort') && transport === 'agent-session' &&
      (valueSource === 'applied' || valueSource === 'reported') &&
      kind.type === 'select' && kind.currentValue &&
      kind.choices.some((choice) => choice.value === kind.currentValue)
    ) {
      options[id] = kind.currentValue
    }
  }
  return options
}

export function topicKey(profile: string, host: string, workspace: string, session: string) {
  return 'orca-qq-topic-v1-' + JSON.stringify([profile, host, workspace, session])
}

// Only a mounted, published session can supply live configuration. Do not persist settings here.
const mounted = new Map<string, TopicConfig>()

export function registerTopicConfig(key: string, config: TopicConfig) {
  mounted.set(key, config)
  return () => {
    if (mounted.get(key) === config) mounted.delete(key)
  }
}

export function readTopicConfig(profile: string, row: ConversationItem) {
  if (!row.sessionId) return undefined
  const config = mounted.get(topicKey(profile, row.hostId, row.workspaceId, row.sessionId))
  // The active harness can change before the tab has published its new identity.
  if (!row.bot && config?.agent !== (row.chatTitleAgent ?? row.agent)) return undefined
  return config
}

export function markTopicStart(key: string) {
  try {
    window.localStorage.setItem(key, '1')
    window.dispatchEvent(new StorageEvent('storage', { key }))
    return true
  } catch {
    return false
  }
}
