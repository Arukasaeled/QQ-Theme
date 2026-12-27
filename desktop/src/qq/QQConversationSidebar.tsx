import { useMemo, useRef, useState } from 'react'
import { FolderTree, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useConversations } from './conversations'
import { ConversationRow } from './ConversationRow'
import { useConversationDisplays } from './ConversationEditor'
import { QQNewConversation, useNewConversation } from './QQNewConversation'

type SidebarProps = { onShowProjects: () => void }

export function QQConversationSidebar({ onShowProjects }: SidebarProps): React.JSX.Element {
  const profile = useAppStoreKey('activeOrcaProfileId') || 'local-default'
  return <ConversationList key={profile} profile={profile} onShowProjects={onShowProjects} />
}

function ConversationList({ profile, onShowProjects }: SidebarProps & { profile: string }) {
  const { rows, ready } = useConversations()
  const { displays, save } = useConversationDisplays(profile)
  const [query, setQuery] = useState('')
  const search = useRef<HTMLInputElement>(null)
  const newConversation = useNewConversation(() => setQuery(''))

  function clearSearch() {
    setQuery('')
    search.current?.focus()
  }

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return rows
      .filter((row) => {
        const display = displays[row.key]
        return (
          !needle ||
          [row.name, row.title, row.root, display?.name, display?.project].some((text) =>
            text?.toLowerCase().includes(needle)
          )
        )
      })
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt)
  }, [rows, query, displays])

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
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const buttons = Array.from(
        event.currentTarget.querySelectorAll<HTMLButtonElement>('.qq-conversation-row')
      )
      const index = target instanceof HTMLButtonElement ? buttons.indexOf(target) : -1
      const next = index + (event.key === 'ArrowDown' ? 1 : -1)
      const focus = next === -1 ? search.current : buttons[next]
      if (focus) {
        event.preventDefault()
        focus.focus()
      }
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
            variant="sidebarSearch"
            inset="leadingIcon"
            placeholder="搜索"
            aria-label="搜索智能体、会话或项目"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <QQNewConversation {...newConversation} />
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
      <div className="scrollbar-sleek min-h-0 flex-1 overflow-y-auto" aria-busy={!ready}>
        {visible.length === 0 ? (
          <div className="qq-conversation-empty" role="status">
            {!ready ? (
              <>
                <LoadingSpinner className="size-4" />
                正在加载会话…
              </>
            ) : (
              <div className="grid justify-items-center gap-2">
                <span>{query.trim() ? '没有匹配的会话' : '暂无会话'}</span>
                {query.trim() ? (
                  <Button type="button" variant="ghost" size="sm" onClick={clearSearch}>
                    清空搜索
                  </Button>
                ) : (
                  <QQNewConversation {...newConversation} showLabel />
                )}
              </div>
            )}
          </div>
        ) : (
          visible.map((row) => (
            <ConversationRow key={row.key} row={row} display={displays[row.key]} save={save} />
          ))
        )}
      </div>
    </section>
  )
}
