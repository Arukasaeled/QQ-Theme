import { useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Bot as BotIcon, ChevronRight, Plus, Search, Settings2, UsersRound } from 'lucide-react'
import { toast } from 'sonner'
import { openBotFromSidebar } from '@/components/bots/BotRow'
import { botErrorText } from '@/components/bots/bot-presentation'
import { LazyBotGroupMembersDialog } from '@/components/bots/create/lazy-bot-dialogs'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { readBots, useBots, useBotsEnabled } from '@/lib/bot-catalog'
import { BotGroupRoomUnavailableError, openBotGroup } from '@/lib/bot-group-catalog'
import { useBotGroups } from '@/lib/bot-group-list'
import { botRefKey, isSameBot } from '@/lib/bot-hosts'
import { readBotListsRead, subscribeToBotLists } from '@/lib/bot-lists-read'
import { isSharedBotPlaceholder } from '@/lib/shared-bot-placeholder'
import { routeWorkspaceSelectionToOwner } from '@/lib/workspace/ownership/window-ownership-client'
import {
  EXECUTION_HOST_LABEL_FIELDS,
  selectExecutionHostDisplayLabel
} from '@/runtime/hosts/display/execution-host-display-label'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import type { Bot } from '../../../shared/bot-types'
import type { BotGroup } from '../../../shared/bots/bot-group'
import { folderWorkspaceKey } from '../../../shared/workspace/identity/workspace-scope'

function needsNativeSidebar(bot: Bot) {
  return bot.firstRun === true || isSharedBotPlaceholder(bot)
}

const readHostFields = <T,>(state: T): T => state

/** Header control for the QQ sidebar. The caller owns switching to the native sidebar. */
export function QQPeople({ onShowProjects }: { onShowProjects: () => void }) {
  const enabled = useBotsEnabled()
  const [open, setOpen] = useState(false)
  const [dialog, setDialog] = useState<{ group?: BotGroup } | null>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const handingOff = useRef(false)

  function closeForNavigation() {
    handingOff.current = true
    setOpen(false)
  }

  function openBot(bot: Bot) {
    const current = readBots().find((entry) => isSameBot(entry, bot))
    if (!current) {
      toast.error('该智能体已不在目录中')
      return
    }
    closeForNavigation()
    // Native Home can retry the first-run prompt. A share placeholder has no confirmed Bot record yet.
    if (needsNativeSidebar(current)) {
      onShowProjects()
      return
    }
    openBotFromSidebar(current, () => {})
  }

  function openGroup(group: BotGroup) {
    closeForNavigation()
    if (routeWorkspaceSelectionToOwner(folderWorkspaceKey(group.folderWorkspaceId), group.hostId)) {
      return
    }
    void openBotGroup(group).catch((error: unknown) => {
      if (!(error instanceof BotGroupRoomUnavailableError && error.userNotified)) {
        toast.error(botErrorText(error))
      }
    })
  }

  function showGroupDialog(group?: BotGroup) {
    // The native dialog captures its opener for focus restoration.
    trigger.current?.focus()
    closeForNavigation()
    setDialog(group ? { group } : {})
  }

  if (!enabled) {
    return null
  }

  return (
    <>
      <Popover
        open={open}
        onOpenChange={(next) => {
          if (next) {
            handingOff.current = false
          }
          setOpen(next)
        }}
      >
        <PopoverTrigger asChild>
          <Button
            ref={trigger}
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="智能体与群协作"
            title="智能体与群协作"
          >
            <UsersRound aria-hidden="true" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          aria-label="智能体与群协作"
          align="end"
          sideOffset={6}
          collisionPadding={8}
          tone="panel"
          wheelScroll
          className="w-80 max-w-(--radix-popover-content-available-width)"
          onCloseAutoFocus={(event) => {
            if (handingOff.current) {
              event.preventDefault()
            }
          }}
        >
          {open && (
            <QQPeopleDirectory
              onOpenBot={openBot}
              onOpenGroup={openGroup}
              onShowGroupDialog={showGroupDialog}
            />
          )}
        </PopoverContent>
      </Popover>
      {dialog && <LazyBotGroupMembersDialog group={dialog.group} onClose={() => setDialog(null)} />}
    </>
  )
}

function QQPeopleDirectory({
  onOpenBot,
  onOpenGroup,
  onShowGroupDialog
}: {
  onOpenBot: (bot: Bot) => void
  onOpenGroup: (group: BotGroup) => void
  onShowGroupDialog: (group?: BotGroup) => void
}) {
  const bots = useBots(true, 'roster')
  const groups = useBotGroups()
  const ready = useSyncExternalStore(subscribeToBotLists, readBotListsRead)
  const hostState = useAppStoreFields(EXECUTION_HOST_LABEL_FIELDS, readHostFields)
  const [query, setQuery] = useState('')
  const match = query.trim().toLocaleLowerCase()
  const hostLabel = (entry: Bot | BotGroup) =>
    selectExecutionHostDisplayLabel(hostState, entry.hostId)
  const matches = (entry: Bot | BotGroup) =>
    !match ||
    [entry.name, hostLabel(entry)].some((part) => part.toLocaleLowerCase().includes(match))
  const visibleBots = bots.filter(matches)
  const visibleGroups = groups.filter(matches)
  const emptyText = (count: number, label: string) =>
    count && match ? '没有匹配的结果' : ready ? label : '目录尚未加载完成'
  const listClass = 'min-h-0 overflow-y-auto overscroll-contain scrollbar-sleek px-2 pb-2'

  return (
    <Tabs
      defaultValue="bots"
      className="max-h-[min(27rem,var(--radix-popover-content-available-height))] gap-0"
    >
      <div className="grid shrink-0 gap-2 border-b border-border/60 p-2">
        <TabsList aria-label="目录类别" className="w-full" size="segmented">
          <TabsTrigger value="bots">智能体</TabsTrigger>
          <TabsTrigger value="groups">群协作</TabsTrigger>
        </TabsList>
        <div className="relative">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            variant="sidebarSearch"
            inset="leadingIcon"
            aria-label="按名称或主机搜索智能体和群组"
            placeholder="按名称或主机搜索"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
      </div>
      <TabsContent value="bots" className={listClass}>
        {visibleBots.length ? (
          <ul className="space-y-0.5 pt-2">
            {visibleBots.map((bot) => (
              <li key={botRefKey(bot)} className="flex">
                <DirectoryRow
                  icon={BotIcon}
                  name={bot.name}
                  detail={
                    hostLabel(bot) + (needsNativeSidebar(bot) ? ' · 在原生 Bots 视图继续' : '')
                  }
                  onOpen={() => onOpenBot(bot)}
                >
                  <ChevronRight aria-hidden="true" className="size-3.5 text-muted-foreground" />
                </DirectoryRow>
              </li>
            ))}
          </ul>
        ) : (
          <p role="status" className="px-2 py-3 text-xs text-muted-foreground">
            {emptyText(bots.length, '暂无智能体')}
          </p>
        )}
      </TabsContent>
      <TabsContent value="groups" className="flex min-h-0 flex-col data-[state=inactive]:hidden">
        <div className="flex shrink-0 items-center justify-between gap-2 px-2 py-1.5">
          <span className="px-2 text-xs text-muted-foreground">
            {bots.length < 2 ? '创建群组至少需要两个智能体' : '在原生对话框中设置成员'}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={bots.length < 2}
            onClick={() => onShowGroupDialog()}
          >
            <Plus aria-hidden="true" />
            新建群组
          </Button>
        </div>
        <div className={listClass}>
          {visibleGroups.length ? (
            <ul className="space-y-0.5">
              {visibleGroups.map((group) => (
                <li key={botRefKey(group)} className="flex items-center gap-1">
                  <DirectoryRow
                    icon={UsersRound}
                    name={group.name}
                    detail={
                      hostLabel(group) +
                      ' · ' +
                      (group.members.length + (group.remoteMembers?.length ?? 0)) +
                      ' 位成员'
                    }
                    onOpen={() => onOpenGroup(group)}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={'管理群成员 ' + group.name}
                    title="管理群成员"
                    onClick={() => onShowGroupDialog(group)}
                  >
                    <Settings2 aria-hidden="true" />
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p role="status" className="px-2 py-3 text-xs text-muted-foreground">
              {emptyText(groups.length, '暂无群组')}
            </p>
          )}
        </div>
      </TabsContent>
    </Tabs>
  )
}

function DirectoryRow({
  icon: Icon,
  name,
  detail,
  onOpen,
  children
}: {
  icon: typeof BotIcon
  name: string
  detail: string
  onOpen: () => void
  children?: ReactNode
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      className="h-auto min-w-0 flex-1 justify-start gap-3 px-2 py-1.5"
      onClick={onOpen}
    >
      <Icon aria-hidden="true" className="text-muted-foreground" />
      <span className="min-w-0 flex-1 text-left">
        <span className="block truncate" title={name}>
          {name}
        </span>
        <span className="block truncate text-xs font-normal text-muted-foreground">{detail}</span>
      </span>
      {children}
    </Button>
  )
}
