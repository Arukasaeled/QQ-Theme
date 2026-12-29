import { useEffect, useMemo, useRef, useState } from 'react'
import { Plus } from 'lucide-react'
import { toast } from 'sonner'
import { findBotByWorkspace } from '@/lib/bots/workspaces/bot-workspace'
import { botOfFolders, selectFolderAncestorsByIdentity } from '@/components/bots/workspaces/use-worktree-bot'
import { ThreadDestinationPicker } from '@/components/sidebar/threads/ThreadDestinationPicker'
import { startThread, type ThreadDestination } from '@/components/sidebar/threads/start-thread'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { cancelPendingBotThreadOpen } from '@/lib/agent-session/open/bot-thread-open-lifecycle'
import { watchChatOpenIntent, type ChatOpenIntent } from '@/lib/agent-session/open/chat-open-intent'
import { useBots } from '@/lib/bot-catalog'
import { useBotGroups } from '@/lib/bot-group-list'
import { getIndexedRepoMap } from '@/store/repos/repository-catalog-index'
import { useShallow } from '@/store/shallow'
import { useRuntimeStatusByEnvironmentId } from '@/store/slices/runtime-status/views/use-runtime-status-view'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import {
  selectFolderWorkspaces,
  selectWorktreesByRepo
} from '@/store/workspaces/catalog/workspace-record-fields'
import { physicalWorkspaceOf } from '../../../shared/workspace/identity/person-workspace-key'
import { folderWorkspaceKey } from '../../../shared/workspace/identity/workspace-scope'
import { getWorktreeHostIdentity } from '../../../shared/worktree/host-qualified-identity'
import type { Worktree } from '../../../shared/worktree/types'

export function useNewConversation(onLaunch: () => void) {
  const store = useAppStoreFields(
    ['repos', 'projectGroups', 'folderWorkspaces', 'worktreesByRepo'],
    useShallow((state) => ({
      repos: state.repos,
      repoMap: getIndexedRepoMap(state.repos),
      projectGroups: state.projectGroups,
      folderWorkspaces: selectFolderWorkspaces(state),
      worktreesByRepo: selectWorktreesByRepo(state)
    }))
  )
  const bots = useBots()
  const groups = useBotGroups()
  const groupHomes = useMemo(
    () => new Set<string>(groups.map((group) => folderWorkspaceKey(group.folderWorkspaceId))),
    [groups]
  )
  const statuses = useRuntimeStatusByEnvironmentId()
  const ancestors = useAppStoreFields(
    [
      'worktreesByRepo',
      'worktreeLineageById',
      'crossStoreLineageByStoreKey',
      'ownLineageInstallationId',
      'removedRuntimeEnvironmentIds',
      'pendingSidebarParents',
      'workspaceLineageByChildKey',
      'folderWorkspaces'
    ],
    (state) => selectFolderAncestorsByIdentity(state, statuses)
  )
  function isBot(workspace: Worktree) {
    return Boolean(
      findBotByWorkspace(bots, workspace.id, workspace.hostId) ||
      groupHomes.has(physicalWorkspaceOf(workspace.id)) ||
      botOfFolders(ancestors.get(getWorktreeHostIdentity(workspace)) ?? [], bots)
    )
  }

  const [status, setStatus] = useState<'idle' | 'pending' | 'loading'>('idle')
  const pending = useRef<ChatOpenIntent | null>(null)
  useEffect(() => () => pending.current?.stop(), [])

  async function launch(destination: ThreadDestination) {
    if (pending.current) {
      return
    }
    cancelPendingBotThreadOpen()
    const intent = watchChatOpenIntent()
    pending.current = intent
    setStatus('pending')
    const delay = setTimeout(() => setStatus('loading'), 200)
    try {
      onLaunch()
      await startThread(destination, intent.moved)
    } catch (error) {
      if (!intent.moved()) {
        toast.error(error instanceof Error ? error.message : '无法新建会话')
      }
    } finally {
      clearTimeout(delay)
      intent.stop()
      pending.current = null
      setStatus('idle')
    }
  }
  return { store, busy: status !== 'idle', showSpinner: status === 'loading', isBot, launch }
}

export function QQNewConversation({
  showLabel,
  showSpinner,
  ...picker
}: ReturnType<typeof useNewConversation> & { showLabel?: boolean }) {
  return (
    <span className="qq-new-conversation" aria-busy={picker.busy}>
      <ThreadDestinationPicker {...picker} />
      <span className="qq-new-conversation-label" aria-hidden="true">
        {showSpinner ? <LoadingSpinner className="size-4" /> : <Plus className="size-4" />}
        {showLabel && '新建会话'}
      </span>
    </span>
  )
}
