// The authoritative IDs, ownership snapshot and pending moves all come from Orca.
// Keep imports explicit so an upgrade can be checked against this one contract.
export { filterOwnWorkspaceKeys, ownWorkspaceKeys } from '@/lib/workspace/ownership/own-workspace-entries'
export { isExecutionHostForWorktree } from '@/lib/workspace/ownership/qualified-worktree-execution-owner'
export { hostlessChatsAreLocal } from '@/lib/workspace/ownership/recorded-workspace-owner'
export { findIndexedRepoOwnerForHost } from '@/lib/workspace/ownership/repo-owner-index'
export { getResolvedExecutionHostIdForWorktree } from '@/lib/workspace/ownership/resolved-worktree-execution-host'
export { classifyWindowDropRelease } from '@/lib/workspace/ownership/window-drop'
export {
  currentWindowKey,
  getWindowOwnershipSnapshot,
  hasWindowOwnershipSnapshotHydrated,
  isTabOwnedByThisWindow,
  isWorkspaceOwnedByThisWindow,
  ownerWindowKeyOfAgentSession,
  subscribeWindowOwnershipSnapshot,
  useWindowOwnershipSnapshot
} from '@/lib/workspace/ownership/window-ownership-client'
export { getWorktreeRowLocalPathOpenOwner } from '@/lib/workspace/ownership/worktree-row-open-in-owner'
export { getExecutionHostIdForWorktree } from '@/lib/workspace/ownership/worktree-runtime-owner'
export { workspaceOwnerKeys } from '@/lib/workspace/ownership/worktree-runtime-owner-state'
export {
  structuredAgentSessionOwnerForTab,
  structuredAgentSessionTargetForHost,
  structuredAgentSessionTargetForTab
} from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
export { isPendingTab, isTabClosePending } from '@/runtime/workspace-layout/intents/layout-owner-pending-tabs'
