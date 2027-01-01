import { insertNativeChatComposerDraftText } from '@/store/native-chat/drafts/native-chat-composer-draft-insertion'
import {
  readNativeChatComposerDraft,
  subscribeToNativeChatComposerDraft
} from '@/store/native-chat/drafts/native-chat-composer-draft-store'
import { structuredAgentSessionDraftScopeKey } from '@/store/native-chat/drafts/native-chat-draft-scope'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'

export function nativeSessionDraftScope(sessionId: string) {
  return structuredAgentSessionDraftScopeKey(sessionId)
}

export function hasNativeSessionDraft(scope: string) {
  const draft = readNativeChatComposerDraft(scope)
  return Boolean(draft.text.trim() || draft.images.length)
}

export function subscribeNativeSessionDraft(scope: string, listener: () => void) {
  return subscribeToNativeChatComposerDraft(scope, listener)
}

// Callers verify the source window and their social authorization before appending.
export function appendNativeSessionDraft(sessionId: string, workspaceId: string, text: string) {
  const scope = nativeSessionDraftScope(sessionId)
  const before = readNativeChatComposerDraft(scope)
  if (before.owner && (before.owner.executionHostId !== LOCAL_EXECUTION_HOST_ID ||
      before.owner.workspaceId !== workspaceId)) return 'scope-changed'

  // Match a whole preview on line boundaries. Preserve existing draft attachments and selection.
  const contains = (value: string) => (`\n${value}\n`).includes(`\n${text}\n`)
  if (!contains(before.text)) {
    insertNativeChatComposerDraftText(scope, (before.text ? '\n\n' : '') + text, {
      draftOnly: true, owner: { workspaceId, executionHostId: LOCAL_EXECUTION_HOST_ID }
    })
  }
  return contains(readNativeChatComposerDraft(scope).text) ? 'ready' : 'unavailable'
}
