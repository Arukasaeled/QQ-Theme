import { useCallback, useState } from 'react'
import { VirtualizedList } from '@/components/ui/virtualized-list'
import { getRowKey, useConversationList, type ConversationFilter } from './use-conversation-list'
import { useAppearance } from './appearance'
import { QQNumber } from './QQNumber'
import { FolderTree, Search, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { ConversationSnapshot, Conversation } from './conversation-service'
import { ConversationRow } from './ConversationRow'
import { useConversationDisplays } from './conversation-displays'
import { QQPeople } from './QQPeople'
import { conversationFavoriteKey, useConversationFavorites } from './qq-conversation-favorites'
import { useConversationUnread } from './qq-conversation-unread'

const filters = [
  ['all', '全部'],
  ['unread', '未读'],
  ['waiting', '待处理'],
  ['favorites', '收藏']
] as const

export type SidebarProps = ConversationSnapshot & {
  profile: string
  onShowProjects: () => void
  query: string
  setQuery: (query: string) => void
  createButton: (showLabel: boolean) => React.ReactNode
}

export function QQConversationSidebar({
  rows,
  ready,
  profile,
  onShowProjects,
  query,
  setQuery,
  createButton
}: SidebarProps) {
  const { displays, save } = useConversationDisplays(profile)
  const { favorites, setFavorite } = useConversationFavorites(profile)
  const unread = useConversationUnread(rows)
  const [filter, setFilter] = useState<ConversationFilter>('all')
  const searching = Boolean(query.trim())
  const { value: appearance } = useAppearance()
  const { search, scroller, setScroller, visible, lock, activeRowKey, move, setFocused } =
    useConversationList(rows, query, displays, filter, favorites, unread)
  const renderRow = useCallback(
    (row: Conversation) => (
      <ConversationRow
        key={row.key}
        row={row}
        display={displays[row.key]}
        favorite={favorites.has(conversationFavoriteKey(row))}
        setFavorite={setFavorite}
        unread={unread.get(row.key)}
        save={save}
        lock={lock}
      />
    ),
    [displays, favorites, setFavorite, unread, save, lock]
  )

  function clearSearch() {
    setQuery('')
    search.current?.focus()
  }

  function handleSearchKeys(event: React.KeyboardEvent<HTMLElement>) {
    const target = event.target
    if (
      event.defaultPrevented ||
      event.nativeEvent.isComposing ||
      event.nativeEvent.keyCode === 229 ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      (target !== search.current &&
        !(target instanceof HTMLButtonElement && target.matches('.qq-conversation-row')))
    ) {
      return
    }
    if (event.key === 'Escape' && query) {
      event.preventDefault()
      event.stopPropagation()
      clearSearch()
    } else if (
      event.key === 'Enter' &&
      target === search.current &&
      query.trim() &&
      visible.length
    ) {
      event.preventDefault()
      if (!event.repeat) {
        visible[0].open()
      }
    } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      move(event)
    }
  }

  return (
    <section className="qq-conversations" aria-label="会话列表" onKeyDown={handleSearchKeys}>
      <div className="qq-conversation-header">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2" />
          <Input
            ref={search}
            type="search"
            className="pr-7"
            variant="sidebarSearch"
            inset="leadingIcon"
            placeholder="搜索"
            aria-label="搜索智能体、会话或项目"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <button
            type="button"
            className="qq-clear"
            aria-label="清除搜索"
            disabled={!query}
            onClick={clearSearch}
          >
            <X size={12} />
          </button>
        </div>
        {createButton(false)}
        <QQPeople onShowProjects={onShowProjects} />
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="切换到项目和 Bot 视图"
              onClick={onShowProjects}
            >
              <FolderTree />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={4}>
            项目和 Bot
          </TooltipContent>
        </Tooltip>
      </div>
      <div
        role="group"
        aria-label="会话筛选"
        className="qq-filters flex shrink-0 gap-1 border-b border-(--qq-line) px-2 py-1.5"
      >
        {filters.map(([value, label]) => (
          <Button
            key={value}
            type="button"
            variant="ghost"
            size="sm"
            aria-pressed={filter === value}
            className="h-6 px-2 text-xs text-(--qq-muted) aria-pressed:bg-(--qq-hover) aria-pressed:text-(--qq-text)"
            onClick={() => setFilter(value)}
          >
            {label}
            {value === 'unread' && unread.size > 0 && <QQNumber value={unread.size} />}
          </Button>
        ))}
      </div>
      <div
        className="scrollbar-sleek min-h-0 flex-1 overflow-y-auto"
        aria-busy={!ready}
        ref={setScroller}
        onFocus={(event) => {
          if (event.target instanceof HTMLButtonElement) {
            setFocused(event.target.dataset.qqRow)
          }
        }}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) {
            setFocused(undefined)
          }
        }}
      >
        {visible.length === 0 ? (
          <div className="qq-conversation-empty" role="status">
            {!ready ? (
              <>
                <LoadingSpinner className="size-4" />
                正在加载会话…
              </>
            ) : (
              <div className="grid justify-items-center gap-2">
                <span>
                  {searching
                    ? '没有匹配的会话'
                    : filter === 'favorites'
                      ? '暂无收藏的会话'
                      : filter === 'unread'
                        ? '暂无未读会话'
                        : filter === 'waiting'
                          ? '没有待处理的会话'
                          : '暂无会话'}
                </span>
                {searching ? (
                  <Button type="button" variant="ghost" size="sm" onClick={clearSearch}>
                    清空搜索
                  </Button>
                ) : filter === 'all' ? (
                  createButton(true)
                ) : null}
              </div>
            )}
          </div>
        ) : (
          <VirtualizedList
            rows={visible}
            getRowKey={getRowKey}
            renderRow={renderRow}
            scrollElement={scroller}
            estimateRowHeightPx={appearance.compact ? 54 : 68}
            activeRowKey={activeRowKey}
            revealActiveRowOnKeyChangeOnly
            announceListPosition
          />
        )}
      </div>
    </section>
  )
}
