import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Conversation } from './conversation-service'
import type { Display } from './conversation-displays'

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
  displays: Record<string, Display>
) {
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null)
  const search = useRef<HTMLInputElement>(null)
  const [focused, setFocused] = useState<string>()
  const [held, setHeld] = useState<{ key: string; order: readonly Conversation[] }>()
  const committed = useRef(rows)
  useLayoutEffect(() => {
    committed.current = rows
  }, [rows])
  const lock = useCallback((key: string) => {
    setHeld({ key, order: committed.current })
    return () => setHeld((previous) => (previous?.key === key ? undefined : previous))
  }, [])
  const needle = query.trim().toLowerCase()
  const visible = useMemo(() => {
    let ordered = rows
    if (held && held.order !== rows) {
      // Keep the menu's anchor still, but never keep a closed session actionable.
      const live = new Map(rows.map((row) => [row.key, row]))
      ordered = held.order.map((row) => live.get(row.key)).filter((row) => row !== undefined)
    }
    return needle ? ordered.filter((row) => matches(row, needle, displays[row.key])) : ordered
  }, [rows, held, needle, displays])
  const pending = useRef<string | null>(null)
  const active = visible.find((row) => row.active)?.key
  const activeRowKey = held?.key ?? focused ?? active
  useLayoutEffect(() => {
    if (scroller) {
      scroller.scrollTop = 0
    }
  }, [needle, scroller])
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
