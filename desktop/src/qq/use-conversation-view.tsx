import { MessageCircleMore } from 'lucide-react'
import { lazyWithPreload } from '@/app-shell/startup/lazy-with-retry'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { isPairedWebClientWindow } from '@/app-shell/chrome/desktop-window-chrome'
import { Button } from '@/components/ui/button'
import { SCROLL_TO_CURRENT_WORKSPACE_REVEAL_REQUEST_EVENT } from '@/lib/workspace/navigation/scroll-to-current-workspace-status'
import { useEffect, useRef } from 'react'
import { useQQNavigation } from './QQNavigation'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { isMainWindow } from '@/lib/workspace/ownership/window-ownership-client'
import { SeveredTerminalDaemonBanner } from '@/components/maintenance/terminal-daemon/SeveredTerminalDaemonBanner'
import { StalledTerminalDaemonBanner } from '@/components/maintenance/terminal-daemon/StalledTerminalDaemonBanner'
import { UnkeptTerminalsBanner } from '@/components/maintenance/terminal-daemon/UnkeptTerminalsBanner'

const Conversations = lazyWithPreload(() =>
  import('@/qq/NativeConversationSidebar').then(({ NativeConversationSidebar }) => ({
    default: NativeConversationSidebar
  }))
)

export function TerminalDaemonBanners() {
  return isPairedWebClientWindow() ? null : (
    <>
      <SeveredTerminalDaemonBanner />
      <StalledTerminalDaemonBanner />
      <UnkeptTerminalsBanner />
    </>
  )
}

export function useConversationView(mainList: boolean) {
  const desktopWorkspace =
    useAppStoreKey('activeView', (view) => view === 'terminal') &&
    isMainWindow() &&
    !isWebClientLocation()
  const { projects, select } = useQQNavigation()
  const conversations = desktopWorkspace && mainList && !projects
  const reveal = useRef<CustomEvent | null>(null)
  useEffect(() => {
    if (!conversations) {
      if (reveal.current) {
        const { detail } = reveal.current
        reveal.current = null
        window.dispatchEvent(
          new CustomEvent(SCROLL_TO_CURRENT_WORKSPACE_REVEAL_REQUEST_EVENT, { detail })
        )
      }
      return
    }
    function onReveal(event: Event) {
      if (event instanceof CustomEvent && event.detail?.highlight !== false) {
        reveal.current = event
        select({ projects: true })
      }
    }
    window.addEventListener(SCROLL_TO_CURRENT_WORKSPACE_REVEAL_REQUEST_EVENT, onReveal)
    return () =>
      window.removeEventListener(SCROLL_TO_CURRENT_WORKSPACE_REVEAL_REQUEST_EVENT, onReveal)
  }, [conversations, select])
  return {
    conversations: conversations ? (
      <>
        <Conversations.WithFallback
          fallback={
            <span className="p-3 text-xs text-muted-foreground" role="status">
              正在加载会话…
            </span>
          }
        />
        <TerminalDaemonBanners />
      </>
    ) : null,
    backToChats:
      desktopWorkspace && mainList ? (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="返回会话列表"
          title="返回会话列表"
          onClick={() => select({ projects: false })}
        >
          <MessageCircleMore />
        </Button>
      ) : null
  }
}
