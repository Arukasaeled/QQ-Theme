import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { observeElementResize } from '@/lib/dom/shared-resize-observer'
import { QQPromptFindButton } from './QQPromptTools'
import { findQQPromptChatRoot } from './qq-prompt-chat-target'

// The retained chat pane and its visible tab strip live in separate React subtrees.
const slots = new Map<string, HTMLElement>()
const menus = new Map<string, ReactNode>()
const menuListeners = new Set<() => void>()
const listeners = new Set<() => void>()
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useChatToolbarSlot(tabId: string) {
  return useSyncExternalStore(subscribe, () => slots.get(tabId))
}

function subscribeMenu(listener: () => void) {
  menuListeners.add(listener)
  return () => menuListeners.delete(listener)
}

// React portals preserve their source context. Render these items inside the Radix menu tree.
export function useChatToolbarMenuItems(tabId: string, items: ReactNode) {
  useLayoutEffect(() => {
    menus.set(tabId, items)
    menuListeners.forEach((listener) => listener())
    return () => {
      if (menus.get(tabId) === items) {
        menus.delete(tabId)
        menuListeners.forEach((listener) => listener())
      }
    }
  }, [tabId, items])
}

export function ChatToolbarMenuItems({ tabId }: { tabId: string }) {
  return useSyncExternalStore(subscribeMenu, () => menus.get(tabId))
}

export function ChatToolbarSlot({ tabId }: { tabId: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [enabled, setEnabled] = useState(false)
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
      const enabled = row.clientWidth >= 230 && row.closest('[data-qq-chat]') !== null
      publish(slot)
      setEnabled(enabled)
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
      {enabled && <QQPromptFindButton key={tabId} getChatRoot={getChatRoot} />}
    </div>
  )
}
