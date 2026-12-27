import { nativeChatComposerDestinationIn } from '@/components/native-chat/composer/focus/native-chat-composer-destination'
import { NATIVE_CHAT_SUBAGENT_SHEET_ATTRIBUTE } from '@/components/native-chat/subagents/native-chat-open-subagent'

const CHAT_ROOT = '[data-native-chat-root="true"]'
const HIDDEN = '[hidden], [inert], [aria-hidden="true"]'

export function findQQPromptChatRoot(slot: HTMLElement | null, tabId: string): HTMLElement | null {
  const workspace = slot?.closest('[data-qq-workspace]')
  if (!workspace || slot?.closest(HIDDEN)) {
    return null
  }
  const paneSelector = `[data-structured-agent-session-overlay-tab-id="${CSS.escape(tabId)}"]`
  for (const pane of workspace.querySelectorAll(paneSelector)) {
    const root = pane.querySelector<HTMLElement>(CHAT_ROOT)
    if (root && !root.closest(HIDDEN)) {
      return root
    }
  }
  return null
}

function qqPromptComposerIn(root: HTMLElement | null) {
  const editor = root && nativeChatComposerDestinationIn(root)
  return editor && !editor.element.closest(HIDDEN) ? editor : null
}

export function qqPromptInsertDestination(root: HTMLElement | null) {
  if (root?.querySelector(`[${NATIVE_CHAT_SUBAGENT_SHEET_ATTRIBUTE}]`)) {
    return null
  }
  return qqPromptComposerIn(root)
}

export function qqPromptCompositionActive(anchor: HTMLElement, root: HTMLElement | null): boolean {
  const focusedChat = anchor.ownerDocument.activeElement?.closest<HTMLElement>(CHAT_ROOT) ?? null
  return (
    qqPromptComposerIn(root)?.handle.isComposing?.() === true ||
    (focusedChat !== root && qqPromptComposerIn(focusedChat)?.handle.isComposing?.() === true)
  )
}
