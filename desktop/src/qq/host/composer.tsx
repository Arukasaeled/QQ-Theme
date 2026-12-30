import { createContext, useCallback, useContext, useMemo, type ReactNode, type RefObject } from 'react'
import { FolderOpen } from 'lucide-react'
import type { NativeChatComposerControl } from '@/components/native-chat/composer/controls/NativeChatComposerToolbar'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { createNativeChatTabOwnerSelector } from '@/lib/agent-session/tab-identity/native-chat-tab-owner'
import { useAppStore } from '@/store'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { QQChatLayoutContext, QQComposerOwner } from '../qq-chat-layout'
import { QQPromptMenu } from '../QQPromptTools'
export { QQSendOptions } from '../QQSendOptions'

type Slot = {
  body: ReactNode
  workspaceDetails?: ReactNode
  tabId?: string
  getChatRoot: () => HTMLElement | null
}

const Composer = createContext<Slot | undefined>(undefined)
export const useQQComposer = () => useContext(Composer)
export const useQQComposerLayout = (docked: boolean) => useContext(QQChatLayoutContext) && docked

// Keep the editor and attachments in a single subtree. The host owns their refs,
// IME handlers, draft and send callbacks in both layouts.
export function QQComposerSlot({
  enabled, card, tabId, footer, children: [body, actions]
}: {
  enabled: boolean
  card: RefObject<HTMLElement | null>
  tabId?: string
  footer?: ReactNode
  children: [ReactNode, ReactNode]
}) {
  const showDetails = useAppStoreKey('settings', (settings) => settings?.nativeChatComposerDetails === true)
  const getChatRoot = useCallback(
    () => card.current?.closest<HTMLElement>('[data-native-chat-root="true"]') ?? null,
    [card]
  )
  const slot = enabled
    ? { body, workspaceDetails: showDetails ? footer : undefined, tabId, getChatRoot }
    : undefined
  return (
    <Composer value={slot}>
      {!slot && body}
      {actions}
    </Composer>
  )
}

function QuickPrompts({ slot, onPick }: { slot: Slot; onPick?: () => void }) {
  const worktreeId = useContext(QQComposerOwner)
  const selectOwner = useMemo(() => createNativeChatTabOwnerSelector(slot.tabId ?? ''), [slot.tabId])
  const owner = useAppStore((state) => worktreeId ?? selectOwner(state))
  return owner ? <QQPromptMenu worktreeId={owner} getChatRoot={slot.getChatRoot} onPick={onPick} /> : null
}

function WorkspaceDetails({ children }: { children: ReactNode }) {
  const label = useTranslate()('components.native-chat.composer.workspaceDetails', '工作区详情')
  return (
    <Popover>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button type="button" variant="ghost" size="icon-xs" aria-label={label}>
              <FolderOpen className="size-4" />
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="top">{label}</TooltipContent>
      </Tooltip>
      <PopoverContent side="top" align="end" tone="panel" className="w-[32rem] max-w-[calc(100vw-24px)] px-1 py-2">
        {children}
      </PopoverContent>
    </Popover>
  )
}

export function qqComposerControls(
  slot: Slot | undefined,
  left: NativeChatComposerControl[],
  right: NativeChatComposerControl[]
) {
  if (!slot) return { left, right }
  const prompts: NativeChatComposerControl = {
    id: 'quick-prompts',
    priority: 5,
    content: <QuickPrompts slot={slot} />,
    overflow: (close) => <QuickPrompts slot={slot} onPick={close} />
  }
  const details = slot.workspaceDetails && {
    id: 'workspace-details',
    priority: 1,
    content: <WorkspaceDetails>{slot.workspaceDetails}</WorkspaceDetails>
  }
  const index = left.findIndex((control) => control.id === 'attach') + 1
  return {
    composerBody: slot.body,
    left: [...left.slice(0, index), prompts, ...left.slice(index)],
    right: details ? [details, ...right] : right
  }
}
