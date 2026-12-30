import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { isMainWindow, isTabWindow } from '@/lib/workspace/ownership/window-ownership-identity'

// Shared by the shell, sidebar resize, conversation list and palette. A web page
// or a host lacking the desktop bridge keeps Orca's own navigation and widths.
export function qqWorkspaceLayout(activeView: string) {
  const qqChat = activeView === 'terminal' && !isWebClientLocation() &&
    typeof window !== 'undefined' && typeof window.api?.runtime?.call === 'function'
  return {
    qqChat,
    qqChrome: qqChat && isMainWindow(),
    qqPopup: qqChat && isTabWindow()
  }
}
