import { lazy, Suspense, memo, useLayoutEffect, useRef, useState } from 'react'
import { Folder, MailOpen, Moon, Pencil, Pin, PinOff, Star, UserPen, X } from 'lucide-react'
import { toast } from 'sonner'
import { AgentStateDot } from '@/components/agent/status/AgentStateDot'
import { MiddleEllipsisLabel } from '@/components/new-workspace/run-target/MiddleEllipsisLabel'
import { openKeyboardContextMenu } from '@/components/right-sidebar/activity-bar/activity-bar-buttons'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger
} from '@/components/ui/context-menu'
import { formatUiShortTimeAgo } from '@/i18n/short-time-ago'
import { useIntlLocale } from '@/i18n/use-translate'
import { useNowSnapshot } from '@/lib/window-activity/use-now'
import {
  ConversationAvatar,
  ConversationEditor,
  type ConversationDisplayProps
} from './ConversationEditor'
import { conversationFavoriteKey } from './qq-conversation-favorites'
import { markConversationRead, type ConversationUnread } from './qq-conversation-unread'

const ConversationNativeMenu = lazy(() => import('./ConversationNativeMenu'))

export const ConversationRow = memo(function ConversationRow({
  row,
  display,
  favorite,
  setFavorite,
  unread,
  save,
  lock
}: ConversationDisplayProps & {
  favorite: boolean
  setFavorite: (key: string, favorite: boolean) => void
  unread?: ConversationUnread
  lock: (key: string) => () => void
}) {
  const [editing, setEditing] = useState<'rename' | 'display' | null>(null)
  const [menu, setMenu] = useState(false)
  const holding = menu || editing !== null
  useLayoutEffect(() => (holding ? lock(row.key) : undefined), [holding, lock, row.key])
  const trigger = useRef<HTMLButtonElement>(null)
  const locale = useIntlLocale()
  const showTime = !row.pinned && row.updatedAt > 0
  const time = useNowSnapshot(
    60000,
    (now) => (showTime ? formatUiShortTimeAgo(row.updatedAt, locale, now) : ''),
    showTime
  )
  const name = display?.name || row.name
  const title = row.title || '未命名会话'
  return (
    <>
      <ContextMenu onOpenChange={setMenu}>
        <ContextMenuTrigger asChild>
          <button
            ref={trigger}
            type="button"
            className="qq-conversation-row"
            aria-current={row.active || undefined}
            data-current={row.active}
            data-qq-row={row.key}
            aria-keyshortcuts="Shift+F10"
            onKeyDown={openKeyboardContextMenu}
            onClick={row.open}
          >
            <span className="relative shrink-0">
              <ConversationAvatar row={row} avatar={display?.avatar} />
              <span className="qq-conversation-status" data-status={row.status}>
                {row.sleeping ? (
                  <Moon aria-label="休眠" className="size-3 text-(--qq-muted)" />
                ) : (
                  <AgentStateDot
                    state={row.status ?? 'unverifiable'}
                    size="md"
                    tooltipSide="right"
                  />
                )}
              </span>
            </span>
            <span className="grid min-w-0 flex-1 grid-cols-1 gap-0.5">
              <span className="flex items-center justify-between gap-2 leading-5">
                <span className="flex min-w-0 items-center gap-1.5">
                  {unread && (
                    <span
                      title={unread === 'workspace' ? '工作区未读' : '未读'}
                      className="size-2 shrink-0 rounded-full bg-(--qq-blue)"
                    >
                      <span className="sr-only">
                        {unread === 'workspace' ? '工作区未读' : '未读'}
                      </span>
                    </span>
                  )}
                  <strong
                    className="truncate text-sm font-semibold"
                    title={display?.name ? [name, row.name].join(' · ') : name}
                  >
                    {name}
                  </strong>
                  {favorite && (
                    <span className="shrink-0" title="已收藏">
                      <Star aria-hidden="true" className="size-3 fill-current text-(--qq-muted)" />
                      <span className="sr-only">已收藏</span>
                    </span>
                  )}
                </span>
                {row.pinned ? (
                  <span className="qq-conversation-pin" title="已置顶">
                    <Pin className="size-3.5" />
                    <span className="sr-only">已置顶</span>
                  </span>
                ) : (
                  showTime && (
                    <time
                      className="shrink-0 text-2xs tabular-nums"
                      title={new Date(row.updatedAt).toLocaleString(locale)}
                    >
                      {time}
                    </time>
                  )
                )}
              </span>
              <span className="truncate text-[13px] leading-4.5" title={title}>
                {title}
              </span>
              <span
                className="qq-conversation-project flex items-center gap-1 text-xs leading-4"
                title={row.root || display?.project}
              >
                <Folder className="size-3 shrink-0" />
                {display?.project ? (
                  <span className="truncate">{display.project}</span>
                ) : row.root ? (
                  <MiddleEllipsisLabel text={row.root} />
                ) : (
                  '未指定目录'
                )}
              </span>
            </span>
          </button>
        </ContextMenuTrigger>
        <ContextMenuContent aria-label="会话操作">
          <ContextMenuItem onSelect={() => setFavorite(conversationFavoriteKey(row), !favorite)}>
            <Star className={favorite ? 'fill-current' : undefined} />
            {favorite ? '取消收藏' : '收藏会话'}
          </ContextMenuItem>
          {unread && (
            <ContextMenuItem
              onSelect={() => {
                if (!markConversationRead(row, unread)) {
                  toast.error('当前无法标为已读')
                }
              }}
            >
              <MailOpen />
              {unread === 'workspace' ? '将工作区标为已读' : '标为已读'}
            </ContextMenuItem>
          )}
          {menu && row.canPin() && (
            <ContextMenuItem onSelect={row.togglePin}>
              {row.pinned ? <PinOff /> : <Pin />}
              {row.pinned ? '取消置顶' : row.kind === 'bot' ? '置顶智能体' : '置顶会话'}
            </ContextMenuItem>
          )}
          {row.rename && (
            <ContextMenuItem onSelect={() => setEditing('rename')}>
              <Pencil />
              重命名会话
            </ContextMenuItem>
          )}
          <ContextMenuItem onSelect={() => setEditing('display')}>
            <UserPen />
            自定义显示
          </ContextMenuItem>
          <Suspense fallback={null}>
            <ConversationNativeMenu row={row} />
          </Suspense>
          {row.close && (
            <>
              <ContextMenuSeparator />
              <ContextMenuItem onSelect={row.close}>
                <X />
                {row.bot ? '关闭标签页' : '关闭会话'}
              </ContextMenuItem>
            </>
          )}
        </ContextMenuContent>
      </ContextMenu>
      {editing && (
        <ConversationEditor
          row={row}
          display={display}
          save={save}
          mode={editing}
          trigger={trigger}
          onDismiss={() => setEditing(null)}
        />
      )}
    </>
  )
})
