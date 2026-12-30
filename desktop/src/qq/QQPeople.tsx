import { useMemo, useRef, useState } from 'react'
import { ArrowLeft, Bell, Bot as BotIcon, Check, ChevronRight, History, MessageSquarePlus } from 'lucide-react'
import { toast } from 'sonner'
import { openBotFromSidebar } from '@/components/bots/sidebar/rows/BotRow'
import { Button } from '@/components/ui/button'
import {
  CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList
} from '@/components/ui/command'
import { formatUiShortTimeAgo } from '@/i18n/short-time-ago'
import { useIntlLocale } from '@/i18n/use-translate'
import { readBots, useBots, useBotsEnabled } from '@/lib/bot-catalog'
import { botRefKey, isSameBot } from '@/lib/bot-hosts'
import { isSharedBotPlaceholder } from '@/lib/shared-bot-placeholder'
import { useNowSnapshot } from '@/lib/window-activity/use-now'
import {
  EXECUTION_HOST_LABEL_FIELDS,
  selectExecutionHostDisplayLabel
} from '@/runtime/hosts/display/execution-host-display-label'
import { appStoreActions } from '@/store/actions'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import type { Bot } from '../../../shared/bot-types'
import { ConversationAvatar } from './ConversationEditor'
import { useConversationDisplays, type Display } from './conversation-displays'
import type { Conversation, ConversationSnapshot } from './conversation-service'
import { useNativeConversations } from './conversations'
import { contactOf, qqContactId, qqContacts } from './qq-contacts'
import type { QQDirectoryRequest } from './qq-directory'
import { offersNewTopic, startQQTopic, topicHint } from './qq-new-topic'
import { conversationStatus } from './qq-task-status'

type Props = {
  request: QQDirectoryRequest
  profile: string
  onClose: () => void
  onShowProjects: () => void
  onShowActivity: () => void
}

const readHostFields = <T,>(state: T): T => state

export function QQPeople(props: Props) {
  const bots = useBots(useBotsEnabled(), 'roster')
  const snapshot = useNativeConversations()
  const { displays } = useConversationDisplays(props.profile)
  const hostState = useAppStoreFields(EXECUTION_HOST_LABEL_FIELDS, readHostFields)
  return (
    <QQDirectoryList {...props} {...snapshot} bots={bots} displays={displays}
      hostLabel={(id) => selectExecutionHostDisplayLabel(hostState, id)} />
  )
}

type DirectoryProps = Props & ConversationSnapshot & {
  bots: readonly Bot[]
  displays: Record<string, Display>
  hostLabel: (hostId: Conversation['hostId']) => string
}

function Recent({ row }: { row: Conversation }) {
  const locale = useIntlLocale()
  const time = useNowSnapshot(60000, (now) =>
    row.updatedAt > 0 ? formatUiShortTimeAgo(row.updatedAt, locale, now) : '', row.updatedAt > 0)
  return (
    <span className="shrink-0 text-right text-xs text-muted-foreground">
      <span className={row.status === 'working' ? 'text-primary' : undefined}>{conversationStatus(row)}</span>
      {time && <time className="block tabular-nums" title={new Date(row.updatedAt).toLocaleString(locale)}>{time}</time>}
    </span>
  )
}

function workspaceLabel(row: Conversation) {
  return row.root.split(/[\\/]/u).filter(Boolean).at(-1) || row.workspaceId
}

function needsNativeSidebar(bot: Bot) {
  return bot.firstRun === true || isSharedBotPlaceholder(bot)
}

export function QQDirectoryList({
  request, profile, onClose, onShowProjects, onShowActivity, bots, rows, ready, displays, hostLabel
}: DirectoryProps) {
  const [selected, setSelected] = useState(request.contactId)
  const [query, setQuery] = useState('')
  const contacts = useMemo(() => qqContacts(rows, displays), [rows, displays])
  const contact = contacts.find((entry) => entry.id === selected)
  const sessions = contact?.sessions ?? (selected ? [] : rows)
  const topics = request.mode === 'topics'
  const directory = request.mode === 'contacts' && !selected
  const heading = contact?.name ?? (directory ? '联系人' : topics ? '选择新话题的配置来源' : '切换会话')
  const existing = new Set(contacts.map(({ id }) => id))
  const others = bots.filter((bot) => !existing.has(qqContactId(bot.hostId, '', undefined, bot.id)!))
  const input = useRef<HTMLInputElement>(null)
  const handingOff = useRef(false)
  const needle = query.trim().normalize().toLocaleLowerCase()
  const matches = (...values: (string | undefined)[]) =>
    !needle || values.some((value) => value?.normalize().toLocaleLowerCase().includes(needle))
  const matchesRow = (row: Conversation) => matches(
    row.name, displays[row.key]?.name, displays[contactOf(row) ?? '']?.name,
    displays[row.key]?.project, displays[contactOf(row) ?? '']?.project,
    row.title, row.root, hostLabel(row.hostId), row.agent
  )
  function drill(id?: string) {
    setQuery('')
    setSelected(id)
    input.current?.focus()
  }
  function go(run: () => void) {
    handingOff.current = true
    onClose()
    run()
  }
  function openBot(bot: Bot) {
    const current = readBots().find((entry) => isSameBot(entry, bot))
    if (!current) return void toast.error('该智能体已不在目录中')
    go(() => needsNativeSidebar(current) ? onShowProjects() : openBotFromSidebar(current, () => {}))
  }
  const source = contact?.sessions.find((row) => row.active && offersNewTopic(row)) ??
    contact?.sessions.find(offersNewTopic)
  const newTopic = (row: Conversation) => go(() => void startQQTopic(row, profile))
  return (
    <CommandDialog
      open onOpenChange={(open) => { if (!open) onClose() }}
      title={heading} description="按名称、项目、主机或标题搜索，使用方向键和回车选择。"
      shouldFilter={false}
      commandProps={{ label: heading, loop: true }}
      contentClassName="qq-directory max-w-[min(31rem,calc(100vw-1.5rem))]"
      overlayClassName="qq-directory-overlay"
      onCloseAutoFocus={(event) => { if (handingOff.current) event.preventDefault() }}
    >
      <div className="flex min-w-0 items-center gap-2 px-3 pt-3">
        {selected && (
          <Button type="button" size="icon-xs" variant="ghost" aria-label="返回联系人"
            onClick={() => drill()}><ArrowLeft /></Button>
        )}
        <strong className="min-w-0 truncate text-sm">{heading}</strong>
        {contact && <span className="shrink-0 text-xs text-muted-foreground">{sessions.length} 个会话</span>}
      </div>
      <CommandInput ref={input} value={query} onValueChange={setQuery} aria-label="搜索联系人或会话"
        placeholder={directory ? '搜索联系人、项目或主机' : '搜索会话标题、项目或主机'}
        onKeyDown={(event) => {
          if (!event.nativeEvent.isComposing && event.key === 'Backspace' && !query && selected) drill()
        }}
      />
      <CommandList key={selected ?? request.mode} className="max-h-[min(24rem,55vh)]">
        <CommandEmpty>{!ready ? '目录正在加载' : needle ? '没有匹配的结果' :
          topics ? '暂无可新建话题的会话' : '暂无会话'}</CommandEmpty>
        {directory ? (
          <>
            <CommandGroup>
              {contacts.filter((entry) => matches(entry.name) || entry.sessions.some(matchesRow) ||
                matchesRow(entry.latest)).map(({ id, name, latest, sessions: chats, avatar, project }) => (
                <CommandItem key={id} value={id} onSelect={() => chats.length ? drill(id) : go(latest.open)}>
                  <ConversationAvatar row={latest} avatar={avatar} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{name}</span>
                    <span className="block truncate text-xs text-muted-foreground" title={latest.root}>
                      {project || workspaceLabel(latest)} · {hostLabel(latest.hostId)} · {chats.length} 个会话
                    </span>
                  </span>
                  <Recent row={latest} />
                  <ChevronRight aria-hidden />
                </CommandItem>
              ))}
              {others.filter((bot) => matches(bot.name, hostLabel(bot.hostId))).map((bot) => (
                <CommandItem key={botRefKey(bot)} value={botRefKey(bot)} onSelect={() => openBot(bot)}>
                  <BotIcon aria-hidden />{bot.name}
                  <span className="min-w-0 truncate text-xs text-muted-foreground">
                    {hostLabel(bot.hostId)}{needsNativeSidebar(bot) && ' · 在原生视图继续'}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
            {matches('智能体动态') && <CommandItem value="activity" onSelect={() => go(onShowActivity)}>
              <Bell aria-hidden />智能体动态
            </CommandItem>}
          </>
        ) : (
          <>
            {source && matches('新建话题') && (
              <CommandItem value="topic" onSelect={() => newTopic(source)}>
                <MessageSquarePlus aria-hidden />
                <span className="min-w-0">
                  <span className="block font-medium">新话题</span>
                  <span className="block truncate text-xs text-muted-foreground">{topicHint(source, profile)} · 不带入历史</span>
                </span>
              </CommandItem>
            )}
            <CommandGroup heading={topics ? '新会话不带入历史消息或草稿' : '会话'}>
              {sessions.filter((row) => (!topics || offersNewTopic(row)) && matchesRow(row)).map((row) => (
                <CommandItem key={row.key} value={row.key} onSelect={() => topics ? newTopic(row) : go(row.open)}>
                  {topics ? <MessageSquarePlus aria-hidden /> : <History aria-hidden />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium" title={row.title}>{row.title}</span>
                    <span className="block truncate text-xs text-muted-foreground" title={row.root}>
                      {topics ? topicHint(row, profile) : displays[contactOf(row) ?? '']?.name || row.name} · {displays[contactOf(row) ?? '']?.project || workspaceLabel(row)} · {hostLabel(row.hostId)}
                    </span>
                  </span>
                  <Recent row={row} />
                  {row.active && <Check aria-label="当前会话" />}
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        )}
        {matches('全局历史搜索') && (
          <CommandItem value="history" onSelect={() => go(appStoreActions.showAiVaultSearch)}>
            <History aria-hidden />全局历史搜索
          </CommandItem>
        )}
      </CommandList>
      <div className="flex justify-end gap-4 border-t border-border px-3 py-2 text-xs text-muted-foreground">
        <span>↑ ↓ 选择</span><span>Enter 确认</span><span>Esc 关闭</span>
      </div>
    </CommandDialog>
  )
}
