import {
  lazy,
  Suspense,
  memo,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  useCallback
} from 'react'
import { MailOpen, MessageSquarePlus, Moon, Pencil, Pin, PinOff, Star, UserPen, X } from 'lucide-react'
import { FolderSymlink } from 'lucide-react'
import { sessionKey } from './workspace-model'
import { openSpaces, useSpaces } from './workspaces'
import { useQQProfileId } from './appearance'
import { offersNewTopic, startQQTopic, topicHint } from './qq-new-topic'
import { conversationStatus } from './qq-task-status'
import { toast } from 'sonner'
import { AgentStateDot } from '@/components/agent/status/AgentStateDot'
import { useConversationPresentation } from './conversation-presentation'
import { QQNumber } from './QQNumber'
import { needsAttention } from './use-conversation-list'
import { structuredAgentSessionDraftScopeKey } from '@/store/native-chat/drafts/native-chat-draft-scope'
import {
  readNativeChatComposerDraft,
  subscribeToNativeChatComposerDraft
} from '@/store/native-chat/drafts/native-chat-composer-draft-store'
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
import { useQQAttention } from './qq-session-summary'

const ConversationNativeMenu = lazy(() => import('./ConversationNativeMenu'))
const attentionLabels = { approval: '[等你批准]', reply: '[等你回复]', pending: '[待处理]' }

function DraftLabel({ scope }: { scope: string }) {
  const hasDraft = useSyncExternalStore(
    useCallback((notify) => subscribeToNativeChatComposerDraft(scope, notify), [scope]),
    () => {
      const draft = readNativeChatComposerDraft(scope)
      return Boolean(draft.text.trim() || draft.images.length)
    }
  )
  return hasDraft ? <b className="qq-draft">[草稿]</b> : null
}

export const ConversationRow = memo(function ConversationRow({
  row: item,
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
  const row = useConversationPresentation(item)
  const profile = useQQProfileId()
  const { data } = useSpaces(profile)
  const key = !item.bot && !item.room && item.kind === 'chat' && item.sessionId
    ? sessionKey(item.hostId, item.workspaceId, item.sessionId) : undefined
  const status = conversationStatus(row)
  const [editing, setEditing] = useState<'rename' | 'display' | null>(null)
  const [menu, setMenu] = useState(false)
  const holding = menu || editing !== null
  useLayoutEffect(() => (holding ? lock(row.key) : undefined), [holding, lock, row.key])
  const trigger = useRef<HTMLButtonElement>(null)
  const locale = useIntlLocale()
  const working = row.status === 'working'
  const showTime = Number.isFinite(row.updatedAt) && row.updatedAt > 0
  const time = useNowSnapshot(
    working ? 1000 : 60000,
    (now) => {
      if (!working) return showTime ? formatUiShortTimeAgo(row.updatedAt, locale, now) : ''
      const seconds = Math.max(0, Math.floor((now - row.updatedAt) / 1000))
      return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
    },
    showTime
  )
  const name = display?.name || row.name
  const title = row.title || '未命名会话'
  const topic = row.kind==='chat' && !row.bot && !row.room && row.title && row.title!==name && !/^(?:New Chat|新会话|未命名会话)$/i.test(row.title)
  const nameHint = [...new Set([title, name, row.name, display?.project, row.root].filter(Boolean))].join('\n')
  const draftScope =
    row.kind === 'terminal'
      ? row.paneKey
      : row.sessionId && structuredAgentSessionDraftScopeKey(row.sessionId)
  const waiting = needsAttention(row)
  const attention = useQQAttention(row, waiting)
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
            data-outcome={row.status === 'done' && !row.sleeping ? row.outcome : undefined}
            aria-keyshortcuts="Shift+F10"
            onKeyDown={openKeyboardContextMenu}
            onClick={row.open}
          >
            <span className="relative shrink-0">
              <ConversationAvatar row={row} avatar={display?.avatar} />
              <span className="qq-conversation-status" data-status={row.status} title={status}>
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
                    title={nameHint}
                  >
                    {topic && !display?.name ? title : name}
                  </strong>
                  {favorite && (
                    <span className="shrink-0" title="已收藏">
                      <Star aria-hidden="true" className="size-3 fill-current text-(--qq-muted)" />
                      <span className="sr-only">已收藏</span>
                    </span>
                  )}
                </span>
                <span className="flex shrink-0 items-center gap-1">
                  {row.pinned && (
                    <span className="qq-conversation-pin" title="已置顶">
                      <Pin className="size-3" />
                      <span className="sr-only">已置顶</span>
                    </span>
                  )}
                  {showTime && (
                    <time
                      className="shrink-0 text-2xs tabular-nums"
                      title={(working ? '任务开始于 ' : '最近活跃于 ') + new Date(row.updatedAt).toLocaleString(locale)}
                    >
                      {working ? <QQNumber value={time} /> : time}
                    </time>
                  )}
                </span>
              </span>
              <span className="qq-summary truncate text-[13px] leading-5" title={title}>
                {!waiting && !row.room && (
                  <span className="mr-1 text-xs" data-qq-task={row.status || 'unknown'}>{status} ·</span>
                )}
                {waiting && (
                  <b className={`qq-${attention}`}>{attentionLabels[attention]}</b>
                )}
                {draftScope && <DraftLabel scope={draftScope} />}
                {topic && !display?.name && <span className="qq-row-agent">{name}{row.preview ? ' · ' : ''}</span>}
                {working ? (
                  <span className="qq-activity">{row.preview || (topic && !display?.name ? '' : title)}</span>
                ) : (
                  row.preview || (topic && !display?.name ? '' : title)
                )}
              </span>
            </span>
          </button>
        </ContextMenuTrigger>
        <ContextMenuContent aria-label="会话操作">
          {menu && offersNewTopic(item) && (
            <ContextMenuItem title={topicHint(item, profile)} onSelect={() => void startQQTopic(item, profile)}>
              <MessageSquarePlus />
              新话题
            </ContextMenuItem>
          )}
          {key && <ContextMenuItem onSelect={() => openSpaces({ key, title: item.title, path: item.root })}>
            <FolderSymlink />{data.links[key]?.current ? '更改或解除工作区' : '关联工作区'}
          </ContextMenuItem>}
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
