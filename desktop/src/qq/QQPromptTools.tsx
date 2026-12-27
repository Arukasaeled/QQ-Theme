import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { flushSync } from 'react-dom'
import { MessageSquarePlus, Search, Settings2 } from 'lucide-react'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { Button } from '@/components/ui/button'
import { ShortcutKeyCombo } from '@/components/ui/ShortcutKeyCombo'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { getShortcutPlatform } from '@/lib/keyboard/shortcut-platform'
import { keepFocusPressProps } from '@/lib/overlay-interaction/focus-keeping-press'
import { isImeOwnedKeyboardEvent } from '@/lib/text-input/ime/ime-composition-keyboard-event'
import {
  getHostedTerminalQuickCommandKey,
  useTerminalQuickCommandHosts
} from '@/lib/terminal/quick-commands/use-terminal-quick-command-hosts'
import { useVisibleTerminalQuickCommandHosts } from '@/lib/terminal/quick-commands/use-visible-terminal-quick-command-hosts'
import { appStoreActions } from '@/store/actions'
import { getIndexedReposById } from '@/store/repos/repository-catalog-index'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { formatKeybinding } from '../../../shared/keybindings/formatting'
import { isTerminalAgentQuickCommand } from '../../../shared/terminal/quick-commands/terminal-quick-commands'
import { getRepoIdFromWorktreeId } from '../../../shared/worktree/id'
import { qqPromptCompositionActive, qqPromptInsertDestination } from './qq-prompt-chat-target'
import { qqPromptFindBinding } from './qq-prompt-native-find'

type GetChatRoot = () => HTMLElement | null

function ignoreImeKey(event: KeyboardEvent): void {
  if (isImeOwnedKeyboardEvent(event)) {
    event.preventDefault()
    event.stopPropagation()
  }
}

export function QQPromptTools({
  worktreeId,
  getChatRoot
}: {
  worktreeId: string
  getChatRoot: GetChatRoot
}) {
  return (
    <div className="pane-title-actions flex shrink-0 items-center">
      <QQPromptMenu worktreeId={worktreeId} getChatRoot={getChatRoot} />
      {!isWebClientLocation() && <QQPromptFindButton getChatRoot={getChatRoot} />}
    </div>
  )
}

function QQPromptMenu({
  worktreeId,
  getChatRoot
}: {
  worktreeId: string
  getChatRoot: GetChatRoot
}) {
  const t = useTranslate()
  const label = t('qq.chat.insertQuickPrompt', 'Insert quick prompt')
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const afterClose = useRef<((event: Event) => void) | null>(null)
  const unavailable = t('qq.chat.promptEditorUnavailable', 'The current editor is unavailable.')
  const [editorUnavailable, setEditorUnavailable] = useState(false)

  function insert(prompt: string): void {
    const root = getChatRoot()
    const trigger = triggerRef.current
    const editor = qqPromptInsertDestination(root)
    if (
      !trigger ||
      !editor ||
      qqPromptCompositionActive(trigger, root) ||
      !editor.handle.acceptsText()
    ) {
      setEditorUnavailable(true)
      return
    }
    if (!editor.handle.insertTypedText(prompt)) {
      setEditorUnavailable(true)
      return
    }
    afterClose.current = (event) => {
      const { activeElement, body } = trigger.ownerDocument
      const menu = event.target
      const menuHadFocus = menu instanceof HTMLElement && menu.contains(activeElement)
      if (
        trigger.isConnected &&
        getChatRoot() === root &&
        (activeElement === body || activeElement === trigger || menuHadFocus)
      ) {
        const current = qqPromptInsertDestination(root)
        if (current?.element === editor.element && !qqPromptCompositionActive(trigger, root)) {
          current.handle.focus()
        }
      }
    }
    setOpen(false)
  }

  return (
    <DropdownMenu
      modal={false}
      open={open}
      onOpenChange={(next) => {
        if (next) {
          if (!triggerRef.current || qqPromptCompositionActive(triggerRef.current, getChatRoot())) {
            return
          }
          afterClose.current = null
          setEditorUnavailable(!qqPromptInsertDestination(getChatRoot())?.handle.acceptsText())
        }
        setOpen(next)
      }}
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              ref={triggerRef}
              type="button"
              variant="pane-title"
              size="icon-xs"
              aria-label={label}
              {...keepFocusPressProps}
              onPointerDownCapture={(event) => {
                if (qqPromptCompositionActive(event.currentTarget, getChatRoot())) {
                  event.preventDefault()
                }
              }}
              onKeyDownCapture={ignoreImeKey}
            >
              <MessageSquarePlus aria-hidden />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom">{label}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent
        side="bottom"
        align="end"
        hideWhenDetached
        onKeyDownCapture={ignoreImeKey}
        onCloseAutoFocus={(event) => {
          const action = afterClose.current
          afterClose.current = null
          if (action) {
            event.preventDefault()
            action(event)
          }
        }}
      >
        <DropdownMenuLabel>{label}</DropdownMenuLabel>
        {editorUnavailable && <DropdownMenuItem disabled>{unavailable}</DropdownMenuItem>}
        {open && (
          <QQPromptMenuItems worktreeId={worktreeId} disabled={editorUnavailable} onPick={insert} />
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => {
            afterClose.current = () => {}
            appStoreActions.openSettingsTarget({ pane: 'quick-commands', repoId: null })
          }}
        >
          <Settings2 />
          {t('qq.chat.manageQuickPrompts', 'Manage Quick Commands…')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function QQPromptMenuItems({
  worktreeId,
  disabled,
  onPick
}: {
  worktreeId: string
  disabled: boolean
  onPick: (prompt: string) => void
}) {
  const t = useTranslate()
  const candidate = getRepoIdFromWorktreeId(worktreeId)
  const repoId = useAppStoreKey(
    'repos',
    (repos) => getIndexedReposById(repos, candidate)[0]?.id ?? null
  )
  const { hosts, executionHostId, refreshRemoteHost, remoteHostLoadFailed, remoteHostPending } =
    useTerminalQuickCommandHosts(worktreeId)
  useEffect(() => {
    refreshRemoteHost()
  }, [refreshRemoteHost])
  const groups = useVisibleTerminalQuickCommandHosts(hosts, executionHostId, repoId)
    .map((host) => ({
      ...host,
      prompts: [...host.repoCommands, ...host.globalCommands].filter(isTerminalAgentQuickCommand)
    }))
    .filter((host) => host.prompts.length > 0)

  return (
    <>
      {groups.map((host) => (
        <div key={host.hostId} role="group" aria-label={host.label}>
          {groups.length > 1 && <DropdownMenuLabel>{host.label}</DropdownMenuLabel>}
          {host.prompts.map((command) => (
            <DropdownMenuItem
              key={getHostedTerminalQuickCommandKey(host.hostId, command.id)}
              disabled={disabled}
              onSelect={(event) => {
                event.preventDefault()
                onPick(command.prompt)
              }}
            >
              <span className="max-w-64 truncate">{command.label}</span>
            </DropdownMenuItem>
          ))}
        </div>
      ))}
      {remoteHostPending ? (
        <DropdownMenuItem disabled>
          {remoteHostLoadFailed
            ? t(
                'auto.components.terminal.pane.TerminalQuickCommandsSubmenu.3ccc7981bb',
                'Host unavailable'
              )
            : t(
                'auto.components.terminal.pane.TerminalQuickCommandsSubmenu.54f29b7c0d',
                'Loading host…'
              )}
        </DropdownMenuItem>
      ) : groups.length === 0 ? (
        <DropdownMenuItem disabled>
          {t('qq.chat.noQuickPrompts', 'No saved prompts')}
        </DropdownMenuItem>
      ) : null}
    </>
  )
}

function QQPromptFindButton({ getChatRoot }: { getChatRoot: GetChatRoot }) {
  const t = useTranslate()
  const keybindings = useAppStoreKey('keybindings')
  const platform = getShortcutPlatform()
  const shortcut = qqPromptFindBinding(platform, keybindings)
  const label = t('components.native-chat.find.label', 'Find in chat')
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="pane-title"
          size="icon-xs"
          aria-label={label}
          aria-disabled={!shortcut}
          {...keepFocusPressProps}
          onPointerDown={(event) => {
            if (event.button === 0) {
              event.preventDefault()
            }
          }}
          onKeyDownCapture={ignoreImeKey}
          onClick={(event) => {
            const root = getChatRoot()
            if (!shortcut || !root || qqPromptCompositionActive(event.currentTarget, root)) {
              return
            }
            // Native Find listens only in the focused split. Focusing its root activates that split.
            if (root.closest('[data-unfocused-split-group]')) {
              flushSync(() => root.focus({ preventScroll: true }))
            }
            if (getChatRoot() === root && !root.closest('[data-unfocused-split-group]')) {
              root.dispatchEvent(new KeyboardEvent('keydown', shortcut.event))
            }
          }}
        >
          <Search aria-hidden />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom" className="flex items-center gap-2">
        {label}
        {shortcut ? (
          <ShortcutKeyCombo keys={formatKeybinding(shortcut.binding, platform)} size="compact" />
        ) : (
          t('qq.chat.findShortcutRequired', 'Assign a Find in chat shortcut to use this button.')
        )}
      </TooltipContent>
    </Tooltip>
  )
}
