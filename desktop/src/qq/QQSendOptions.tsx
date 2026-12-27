import { ChevronDown } from 'lucide-react'
import type { ReactNode } from 'react'
import { useNativeChatPickerFocusReturn } from '@/components/native-chat/composer/focus/native-chat-picker-focus-return'
import { useNativeChatShownChat } from '@/components/native-chat/pane/ownership/use-native-chat-shown-chat'
import { Button } from '@/components/ui/button'
import { ShortcutKeyCombo } from '@/components/ui/ShortcutKeyCombo'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import {
  getNativeChatSendShortcutKeys,
  getNativeChatSendShortcutLabel
} from '@/lib/keyboard/native-chat-send-shortcut-label'
import { appStoreActions } from '@/store/actions'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import type { NativeChatSendShortcut } from '../../../shared/native-chat/input/composer/native-chat-send-shortcut'

const choices: readonly NativeChatSendShortcut[] = ['enter', 'mod-enter', 'shift-enter']

type Props = {
  children: ReactNode
  shortcut?: NativeChatSendShortcut
  focusComposer?: () => void
}

// Keep the native button and its disabled-state tooltip together when the toolbar moves them.
export function QQSendOptions({ children, shortcut, focusComposer }: Props): React.JSX.Element {
  const inWorkspace = useAppStoreKey('activeView', (view) => view === 'terminal')
  return (
    <span data-qq-send-group="" className="contents">
      {children}
      {inWorkspace && shortcut && (
        <ShortcutMenu shortcut={shortcut} focusComposer={focusComposer} />
      )}
    </span>
  )
}

function ShortcutMenu({
  shortcut,
  focusComposer
}: {
  shortcut: NativeChatSendShortcut
  focusComposer?: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const label = t('components.settings.nativeChat.sendShortcutTitle', 'Send messages with')
  const shownChat = useNativeChatShownChat()
  const focus = useNativeChatPickerFocusReturn(focusComposer)
  return (
    <DropdownMenu key={shownChat} modal={false}>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              ref={focus.triggerRef}
              type="button"
              variant="composer-primary"
              size="icon-sm"
              className="hidden"
              data-qq-send-options=""
              aria-label={label}
            >
              <ChevronDown className="size-4" aria-hidden />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={4} className="flex items-center gap-2">
          {label}
          <ShortcutKeyCombo keys={getNativeChatSendShortcutKeys(shortcut, 'send')} size="compact" />
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent
        side="top"
        align="end"
        density="comfortable"
        hideWhenDetached
        onInteractOutside={focus.onInteractOutside}
        onCloseAutoFocus={focus.onCloseAutoFocus}
      >
        <DropdownMenuLabel>{label}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={shortcut} aria-label={label}>
          {choices.map((value) => (
            <DropdownMenuRadioItem
              key={value}
              value={value}
              textValue={getNativeChatSendShortcutLabel(value)}
              indicator="check"
              className="pointer-coarse:min-h-11"
              onSelect={() => {
                focus.notePick()
                if (value !== shortcut) {
                  void appStoreActions.updateSettings({ nativeChatSendShortcut: value })
                }
              }}
            >
              <ShortcutKeyCombo keys={getNativeChatSendShortcutKeys(value, 'send')} />
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
