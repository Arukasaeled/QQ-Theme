import { useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Bot as BotIcon, ChevronRight, Search, UsersRound } from 'lucide-react'
import { toast } from 'sonner'
import { openBotFromSidebar } from '@/components/bots/sidebar/rows/BotRow'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { readBots, useBots, useBotsEnabled } from '@/lib/bot-catalog'
import { botRefKey, isSameBot } from '@/lib/bot-hosts'
import { readBotListsRead, subscribeToBotLists } from '@/lib/bot-lists-read'
import { isSharedBotPlaceholder } from '@/lib/shared-bot-placeholder'
import {
  EXECUTION_HOST_LABEL_FIELDS,
  selectExecutionHostDisplayLabel
} from '@/runtime/hosts/display/execution-host-display-label'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import type { Bot } from '../../../shared/bot-types'

function needsNativeSidebar(bot: Bot) {
  return bot.firstRun === true || isSharedBotPlaceholder(bot)
}

const readHostFields = <T,>(state: T): T => state

/** Agent directory. First-run bots can hand off to the native workspace list. */
export function QQPeople({ onShowProjects, onShowActivity }: { onShowProjects: () => void; onShowActivity: () => void }) {
  const enabled = useBotsEnabled()
  const [open, setOpen] = useState(false)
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

  if (!enabled) {
    return (
      <Button type="button" variant="ghost" size="icon-sm" aria-label="智能体动态" title="智能体动态"
        onClick={onShowActivity}>
        <UsersRound aria-hidden />
      </Button>
    )
  }

  return (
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
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="智能体通讯录"
          title="智能体通讯录"
        >
          <UsersRound aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        aria-label="智能体通讯录"
        side="right"
        align="start"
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
        {open && <QQPeopleDirectory onOpenBot={openBot} />}
      </PopoverContent>
    </Popover>
  )
}

function QQPeopleDirectory({ onOpenBot }: { onOpenBot: (bot: Bot) => void }) {
  const bots = useBots(true, 'roster')
  const ready = useSyncExternalStore(subscribeToBotLists, readBotListsRead)
  const hostState = useAppStoreFields(EXECUTION_HOST_LABEL_FIELDS, readHostFields)
  const [query, setQuery] = useState('')
  const match = query.trim().toLocaleLowerCase()
  const hostLabel = (entry: Bot) => selectExecutionHostDisplayLabel(hostState, entry.hostId)
  const matches = (entry: Bot) =>
    !match ||
    [entry.name, hostLabel(entry)].some((part) => part.toLocaleLowerCase().includes(match))
  const visibleBots = bots.filter(matches)
  const emptyText = (count: number, label: string) =>
    count && match ? '没有匹配的结果' : ready ? label : '目录尚未加载完成'
  const listClass = 'min-h-0 overflow-y-auto overscroll-contain scrollbar-sleek px-2 pb-2'

  return (
    <div className="flex flex-col max-h-[min(27rem,var(--radix-popover-content-available-height))]">
      <div className="grid shrink-0 gap-2 border-b border-border/60 p-2">
        <div className="relative">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            variant="sidebarSearch"
            inset="leadingIcon"
            aria-label="按名称或主机搜索智能体"
            placeholder="按名称或主机搜索"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
      </div>
      <div className={listClass}>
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
      </div>
    </div>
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
