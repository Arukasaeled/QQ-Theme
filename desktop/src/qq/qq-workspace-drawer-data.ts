import { getResolvedExecutionHostIdForWorktree } from '@/lib/workspace/ownership/resolved-worktree-execution-host'
import { isWorkspaceOwnedByThisWindow } from '@/lib/workspace/ownership/window-ownership-client'
import { isSharedBotHost } from '@/runtime/hosts/shared-bot-hosts/shared-bot-host-catalog'
import { runtimeRpcTargetForAuthorityKey } from '@/runtime/rpc/targets/runtime-client-target'
import { captureRuntimeTargetPairing } from '@/runtime/rpc/environment-revisions/runtime-target-pairing'
import { rangeReadTarget, readRuntimeFileChunk, statRuntimeReadTarget } from '@/runtime/files/reads/runtime-file-range-client'
import { getRuntimeGitStatus } from '@/runtime/source-control/git/runtime-git-status-client'
import { decodeBase64Bytes } from '@/lib/base64-bytes'
import { findKnownWorktreeById } from '@/store/slices/worktrees/listing/detected-worktree-meta'
import type { AppState } from '@/store/types'
import { LOCAL_EXECUTION_HOST_ID } from '../../../shared/execution-host/execution-host'
import { isFloatingWorkspaceId } from '../../../shared/workspace/identity/floating-workspace-worktree'
import { isPersonWorkspaceKey } from '../../../shared/workspace/identity/person-workspace-key'
import { isRuntimePathAbsolute } from '../../../shared/file-access/cross-platform-path'

const DOCUMENTS = ['AGENTS.md', 'HANDOFF.md', 'docs/HANDOFF.md'] as const
const DOC_BYTES = 24_576

export function drawerWorkspace(state: AppState) {
  const id = state.activeWorktreeId
  if (!id || isFloatingWorkspaceId(id) || isPersonWorkspaceKey(id)) return undefined
  const host = getResolvedExecutionHostIdForWorktree(state, id)
  if (!host || isSharedBotHost(host) || !isWorkspaceOwnedByThisWindow(id, host)) return undefined
  const worktree = findKnownWorktreeById(state, id, host)
  if (!worktree?.path || !isRuntimePathAbsolute(worktree.path)) return undefined
  return { id, host, path: worktree.path, name: worktree.displayName || worktree.path }
}

export type DrawerWorkspace = NonNullable<ReturnType<typeof drawerWorkspace>>

export function workspaceDrawerTarget(host: DrawerWorkspace['host']) {
  // Hosts lacking a verified file/RPC route must never fall back to this machine.
  return host === LOCAL_EXECUTION_HOST_ID
    ? { kind: 'local' as const }
    : runtimeRpcTargetForAuthorityKey(host)
}

export type DrawerDocument = {
  name: typeof DOCUMENTS[number]
  text: string
  clipped: boolean
}

async function readDocument(workspace: DrawerWorkspace, name: DrawerDocument['name'], signal: AbortSignal) {
  const target = workspaceDrawerTarget(workspace.host)
  if (!target) return null
  const pairing = captureRuntimeTargetPairing(target, undefined, () => signal.throwIfAborted())
  const args = {
    target: pairing.target,
    worktreeId: workspace.id,
    filePath: workspace.path.replace(/[\\/]$/, '') + '/' + name,
    relativePath: name,
    expectedEnvironmentPairingRevision: pairing.revision
  }
  try {
    const stat = await statRuntimeReadTarget(args)
    pairing.assertCurrent()
    if (stat.isDirectory) return null
    if (stat.size === 0) return { name, text: '', clipped: false }
    const length = Math.min(DOC_BYTES, stat.size)
    const part = await readRuntimeFileChunk(args, rangeReadTarget(args), 0, length)
    pairing.assertCurrent()
    const bytes = decodeBase64Bytes(part.contentBase64)
    if (bytes.length !== part.bytesRead || bytes.length > length || bytes.includes(0)) return null
    return {
      name,
      text: new TextDecoder().decode(bytes, { stream: stat.size > length }).trim(),
      clipped: stat.size > length
    }
  } catch {
    return null
  }
}

export async function readWorkspaceAnnouncements(workspace: DrawerWorkspace, signal: AbortSignal) {
  const target = workspaceDrawerTarget(workspace.host)
  if (!target) return null
  const pairing = captureRuntimeTargetPairing(target, undefined, () => signal.throwIfAborted())
  const [docs, git] = await Promise.all([
    Promise.all(DOCUMENTS.map((name) => readDocument(workspace, name, signal))),
    getRuntimeGitStatus({
      target: pairing.target, worktreeId: workspace.id, worktreePath: workspace.path
    }, {
      admissionTier: 'background', includeUpstreamStatus: false, includeLineStats: false, signal
    }).catch(() => null)
  ])
  pairing.assertCurrent()
  return { docs: docs.filter((doc) => doc !== null), git }
}
