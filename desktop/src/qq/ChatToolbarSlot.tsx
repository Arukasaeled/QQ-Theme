import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { observeElementResize } from '@/lib/dom/shared-resize-observer'
import { QQPromptTools } from './QQPromptTools'
import { findQQPromptChatRoot } from './qq-prompt-chat-target'

// The retained chat pane and its visible tab strip live in separate React subtrees.
const slots = new Map<string, HTMLElement>()
const listeners = new Set<() => void>()
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useChatToolbarSlot(tabId: string) {
  return useSyncExternalStore(subscribe, () => slots.get(tabId))
}

export function ChatToolbarSlot({ tabId }: { tabId: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [worktreeId, setWorktreeId] = useState<string | null>(null)
  const getChatRoot = useCallback(() => findQQPromptChatRoot(ref.current, tabId), [tabId])
  useLayoutEffect(() => {
    const slot = ref.current
    const row = slot?.parentElement
    if (!slot || !row) {
      return
    }
    function publish(node: HTMLElement | null) {
      if (node) {
        if (slots.get(tabId) === node) {
          return
        }
        slots.set(tabId, node)
      } else if (slots.get(tabId) === slot) {
        slots.delete(tabId)
      } else {
        return
      }
      for (const listener of listeners) {
        listener()
      }
    }
    const sync = () => {
      const enabled = row.clientWidth >= 230 && row.closest('[data-qq-workspace]') !== null
      publish(enabled ? slot : null)
      setWorktreeId(
        enabled
          ? (row.closest<HTMLElement>('[data-shell-top-strip]')?.dataset.worktreeId ?? null)
          : null
      )
    }
    sync()
    const stop = observeElementResize(row, sync)
    return () => {
      stop()
      publish(null)
    }
  }, [tabId])
  return (
    <div ref={ref} className="qq-chat-tools titlebar-no-drag">
      {worktreeId !== null && (
        <QQPromptTools key={tabId} worktreeId={worktreeId} getChatRoot={getChatRoot} />
      )}
    </div>
  )
}
