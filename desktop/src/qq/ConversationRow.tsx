import { lazy, Suspense, memo, useRef, useState } from 'react'
import { Folder, Moon, Pencil, Pin, PinOff, UserPen, X } from 'lucide-react'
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

const ConversationNativeMenu = lazy(() => import('./ConversationNativeMenu'))

export const ConversationRow = memo(function ConversationRow({
  row,
  display,
  save
}: ConversationDisplayProps) {
  const [editing, setEditing] = useState<'rename' | 'display' | null>(null)
  const [canPin, setCanPin] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const locale = useIntlLocale()
  const showTime = !row.pinned && row.updatedAt > 0
  const time = useNowSnapshot(
    30000,
    (now) => (showTime ? formatUiShortTimeAgo(row.updatedAt, locale, now) : ''),
    showTime
  )
  const name = display?.name || row.name
  const title = row.title || '未命名会话'
  return (
    <>
      <ContextMenu onOpenChange={(open) => setCanPin(open && row.canPin())}>
        <ContextMenuTrigger asChild>
          <button
            ref={trigger}
            type="button"
            className="qq-conversation-row"
            aria-current={row.active || undefined}
            data-current={row.active}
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
                <strong
                  className="truncate text-sm font-semibold"
                  title={display?.name ? [name, row.name].join(' · ') : name}
                >
                  {name}
                </strong>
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
          {canPin && (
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
