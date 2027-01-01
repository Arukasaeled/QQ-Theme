import {
  findNativeSessionReadOwner,
  type NativeSessionReadTarget
} from './native-session-read'
import { buildAgentSessionHandoffContext } from '../../../../shared/native-chat/transcript/agent-session-handoff-context'
import { projectText, type SharedText } from '../share-projection'

// Keep Orca's internal Session read model at the host boundary. The QQ share
// flow consumes only the current, settled message projection.
export function readNativeSessionShareRows(
  entityId: string,
  target: NativeSessionReadTarget
): SharedText[] | undefined {
  const messages = findNativeSessionReadOwner(entityId, target)?.readMessages()
  return messages ? projectText(messages.project()) : undefined
}

export function nativeSessionHandoffReader(
  entityId: string,
  target: NativeSessionReadTarget
): (() => string) | undefined {
  const messages = findNativeSessionReadOwner(entityId, target)?.readMessages()
  if (!messages?.hasRows) return undefined
  return () => buildAgentSessionHandoffContext(messages.project())
}
