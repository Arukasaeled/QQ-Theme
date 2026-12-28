import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Conversation } from './conversation-service'
import type { Display } from './conversation-displays'
import { conversationFavoriteKey } from './qq-conversation-favorites'
import type { ConversationUnread } from './qq-conversation-unread'

export type ConversationFilter = 'all' | 'favorites' | 'unread' | 'waiting'

export function needsAttention(row: Conversation) {
  return row.status === 'waiting' || row.status === 'blocked'
}

const terms = new WeakMap<Conversation, string>()
function matches(row: Conversation, needle: string, display?: Display) {
  let text = terms.get(row)
  if (!text) {
    text = [row.name, row.title, row.root].join('\n').toLowerCase()
    terms.set(row, text)
  }
  return (
    text.includes(needle) ||
    display?.name.toLowerCase().includes(needle) ||
    display?.project.toLowerCase().includes(needle)
  )
}

export function getRowKey(row: Conversation) {
  return row.key
}

export function useConversationList(
  rows: readonly Conversation[],
  query: string,
  displays: Record<string, Display>,
  filter: ConversationFilter,
  favorites: ReadonlySet<string>,
  unread: ReadonlyMap<string, ConversationUnread>,
  waitingFirst: boolean
) {
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null)
  const search = useRef<HTMLInputElement>(null)
  const [focused, setFocused] = useState<string>()
  const [held, setHeld] = useState<{ key: string; order: readonly Conversation[] }>()
  const committed = useRef(rows)
  const lock = useCallback((key: string) => {
    setHeld({ key, order: committed.current })
    return () => setHeld((previous) => (previous?.key === key ? undefined : previous))
  }, [])
  const needle = query.trim().toLowerCase()
  const visible = useMemo(() => {
    if (held) {
      // Keep the menu's anchor still, but never keep a closed session actionable.
      const live = new Map(rows.map((row) => [row.key, row]))
      return held.order.map((row) => live.get(row.key)).filter((row) => row !== undefined)
    }
    if (!needle && filter === 'all' && !waitingFirst) {
      return rows
    }
    const matchesFilter = rows.filter(
      (row) =>
        (filter !== 'favorites' || favorites.has(conversationFavoriteKey(row))) &&
        (filter !== 'waiting' || needsAttention(row)) &&
        (filter !== 'unread' || unread.has(row.key)) &&
        (!needle || matches(row, needle, displays[row.key]))
    )
    if (!waitingFirst) return matchesFilter
    // Retain the original ordering within each section, including during tool activity.
    const pinned: Conversation[] = []
    const waiting: Conversation[] = []
    const rest: Conversation[] = []
    for (const row of matchesFilter) {
      (row.pinned ? pinned : needsAttention(row) ? waiting : rest).push(row)
    }
    return [...pinned, ...waiting, ...rest]
  }, [rows, held, needle, displays, filter, favorites, unread, waitingFirst])
  useLayoutEffect(() => {
    committed.current = visible
  }, [visible])
  const pending = useRef<string | null>(null)
  const active = visible.find((row) => row.active)?.key
  const activeRowKey = held?.key ?? focused ?? active
  useLayoutEffect(() => {
    if (scroller) {
      scroller.scrollTop = 0
    }
  }, [needle, filter, scroller])
  useLayoutEffect(() => {
    if (!scroller || !pending.current) {
      return
    }
    const button = scroller.querySelector<HTMLButtonElement>(
      `[data-qq-row="${CSS.escape(pending.current)}"]`
    )
    if (button) {
      pending.current = null
      button.focus({ preventScroll: true })
      button.scrollIntoView({ block: 'nearest' })
    }
  }, [focused, scroller, visible])
  function move(event: React.KeyboardEvent<HTMLElement>) {
    const target = event.target
    const key = target instanceof HTMLButtonElement ? target.dataset.qqRow : undefined
    const fromSearch = target === search.current
    if (fromSearch && event.key !== 'ArrowDown') {
      return
    }
    const index = key ? visible.findIndex((row) => row.key === key) : -1
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? visible.length - 1
          : index + (event.key === 'ArrowDown' ? 1 : -1)
    if (next === -1 && !fromSearch) {
      event.preventDefault()
      search.current?.focus()
    } else if (visible[next]) {
      event.preventDefault()
      if (index !== next) {
        pending.current = visible[next].key
        setFocused(visible[next].key)
      }
    }
  }
  return { search, scroller, setScroller, activeRowKey, visible, lock, move, setFocused }
}
