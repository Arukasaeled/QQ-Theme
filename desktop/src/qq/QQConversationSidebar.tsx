import { SocialRows } from './SocialHub'
import { useCallback, useMemo } from 'react'
import { sessionDisplays } from './qq-contacts'
import { VirtualizedList } from '@/components/ui/virtualized-list'
import { getRowKey, useConversationList } from './use-conversation-list'
import { useAppearance } from './appearance'
import { QQNumber } from './QQNumber'
import { appStoreActions } from '@/store/actions'
import { openSpaces, useSpaces } from './workspaces'
import { sessionKey, orderedSpaces } from './workspace-model'
import { useState } from 'react'
import { FolderCog, ListFilter, Search, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import {
  DropdownMenu, DropdownMenuItem, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuRadioGroup,
  DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import type { ConversationSnapshot, Conversation } from './conversation-service'
import { ConversationRow } from './ConversationRow'
import { useConversationDisplays } from './conversation-displays'
import { useQQNavigation } from './QQNavigation'
import { conversationFavoriteKey, useConversationFavorites } from './qq-conversation-favorites'
import { useConversationUnread } from './qq-conversation-unread'
import { QQConversationPeek } from './QQConversationPeek'
import { QQConversationDrag } from './QQConversationDrag'

const filters = [
  ['all', '全部'],
  ['unread', '未读'],
  ['waiting', '待处理'],
  ['favorites', '收藏']
] as const

export type SidebarProps = ConversationSnapshot & {
  profile: string
  query: string
  setQuery: (query: string) => void
  createButton: (showLabel: boolean) => React.ReactNode
}

export function QQConversationSidebar({
  rows,
  ready,
  profile,
  query,
  setQuery,
  createButton
}: SidebarProps) {
  const { displays: saved, save } = useConversationDisplays(profile)
  const displays = useMemo(() => sessionDisplays(rows, saved), [rows, saved])
  const { favorites, setFavorite } = useConversationFavorites(profile)
  const unread = useConversationUnread(rows)
  const { filter, select } = useQQNavigation()
  const { data } = useSpaces(profile)
  const [requested, setSpace] = useState('')
  const space = requested === 'none' || data.spaces.some(s => s.id === requested) ? requested : ''
  const scoped = useMemo(() => !space ? rows : rows.filter(row => {
    const link = row.sessionId && data.links[sessionKey(row.hostId, row.workspaceId, row.sessionId)]
    return (link && link.current || 'none') === space
  }), [rows, data, space])
  const searching = Boolean(query.trim())
  const { value: appearance, update } = useAppearance()
  const { search, scroller, setScroller, visible, lock, activeRowKey, move, setFocused } =
    useConversationList(scoped, query, displays, filter, favorites, unread, appearance.waitingFirst)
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

  const getName = (row: Conversation) => displays[row.key]?.name || row.name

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
          <button type="button" className="absolute inset-y-0 left-0 z-10 grid w-7 place-items-center hover:text-(--qq-blue)"
            title="全局搜索与命令 (Ctrl+K)" aria-label="全局搜索与命令"
            onClick={() => appStoreActions.openModal('worktree-palette')}>
            <Search className="size-3.5" />
          </button>
          <Input
            ref={search}
            type="search"
            className="pr-7"
            variant="sidebarSearch"
            inset="leadingIcon"
            placeholder="搜索会话"
            title="搜索当前列表，Ctrl+K 全局搜索与命令"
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
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="qq-filter-button relative"
              data-filtered={filter !== 'all' || !!space}
              aria-label={`筛选会话 · ${filters.find(([value]) => value === filter)?.[1]}${unread.size ? `，${unread.size} 个未读会话` : ''}`}
            >
              <ListFilter />
              {unread.size > 0 && (
                <span className="qq-unread-count" aria-hidden>
                  <QQNumber value={unread.size > 99 ? '99+' : unread.size} />
                </span>
              )}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" aria-label="会话筛选" sideOffset={6}>
            <DropdownMenuRadioGroup value={filter} onValueChange={(next) => {
              const entry = filters.find(([value]) => value === next)
              if (entry) select({ filter: entry[0] })
            }}>
              {filters.map(([value, label]) => (
                <DropdownMenuRadioItem key={value} value={value}>
                  {label}
                  {value === 'unread' && unread.size > 0 && <QQNumber value={unread.size} />}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuCheckboxItem
              checked={appearance.waitingFirst}
              onCheckedChange={(waitingFirst) => update({ waitingFirst })}
            >
              待处理排在置顶之后
            </DropdownMenuCheckboxItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => openSpaces()}><FolderCog />管理工作区</DropdownMenuItem>
            <DropdownMenuRadioGroup value={space} onValueChange={setSpace}>
              <DropdownMenuRadioItem value="">所有工作区</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="none">未关联工作区</DropdownMenuRadioItem>
              {orderedSpaces(data).map(s => <DropdownMenuRadioItem key={s.id} value={s.id} title={s.path}>
                <span className="max-w-48 truncate">{s.pinned && '固定 · '}{s.name}</span>
              </DropdownMenuRadioItem>)}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        {createButton(false)}
      </div>
      {(filter !== 'all' || searching || !!space) && (
        <div className="qq-filter-result">
          <span role="status" className="truncate">{space ? data.spaces.find(s => s.id === space)?.name ?? '未关联' : filters.find(([key]) => key === filter)?.[1]} · {visible.length} 个会话</span>
          <button onClick={() => { setSpace(''); select({ filter: 'all' }); clearSearch() }}>清除条件 <X size={13} /></button>
        </div>
      )}
      {!space && (filter === 'all' || filter === 'unread') && <SocialRows query={query} unread={filter==='unread'}/>}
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
      <QQConversationPeek list={scroller} rows={visible} getName={getName} />
      <QQConversationDrag list={scroller} rows={visible} getName={getName} />
    </section>
  )
}
