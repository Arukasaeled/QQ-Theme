import { MessageCircleMore } from 'lucide-react'
import { lazyWithPreload } from '@/app-shell/startup/lazy-with-retry'
import { qqWorkspaceLayout } from './host/workspace'
import { Button } from '@/components/ui/button'
import { SCROLL_TO_CURRENT_WORKSPACE_REVEAL_REQUEST_EVENT } from '@/lib/workspace/navigation/scroll-to-current-workspace-status'
import { useEffect, useRef } from 'react'
import { useQQNavigation } from './QQNavigation'
import { useAppStoreKey } from '@/store/use-app-store-keys'

const Conversations = lazyWithPreload(() =>
  import('@/qq/NativeConversationSidebar').then(({ NativeConversationSidebar }) => ({
    default: NativeConversationSidebar
  }))
)

export function useConversationView(mainList: boolean) {
  const { qqChrome: desktopWorkspace } = qqWorkspaceLayout(useAppStoreKey('activeView'))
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
    qqChrome: desktopWorkspace,
    conversations: conversations ? (
      <Conversations.WithFallback
        fallback={
          <span className="p-3 text-xs text-muted-foreground" role="status">
            正在加载会话…
          </span>
        }
      />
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
