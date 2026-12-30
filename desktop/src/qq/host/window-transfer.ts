import { moveTabToNewWindow } from '@/lib/workspace/ownership/tab-window-moves'
import type { TabWindowWorkspace } from '../../../../shared/window-ownership/tab-window-destinations'
import type { ClaimResult, WindowDropPoint } from '../../../../shared/window-ownership/window-ownership-contracts'

// A host with the original three-argument function ignores the size hint.
// Never retry a failed claim: Orca may already have transferred the tab.
type OpenTabWindow = (
  workspace: TabWindowWorkspace,
  tabId: string,
  point?: WindowDropPoint,
  compact?: boolean
) => Promise<ClaimResult>

export const openTabWindow: OpenTabWindow = moveTabToNewWindow
