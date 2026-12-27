import { useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { observeElementResize } from '@/lib/dom/shared-resize-observer'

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
  useLayoutEffect(() => {
    const slot = ref.current
    const row = slot?.parentElement
    if (!slot || !row || !row.closest('[data-qq-workspace]')) {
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
    const sync = () => publish(row.clientWidth >= 230 ? slot : null)
    sync()
    const stop = observeElementResize(row, sync)
    return () => {
      stop()
      publish(null)
    }
  }, [tabId])
  return <div ref={ref} className="qq-chat-tools titlebar-no-drag" />
}
