import { useState } from 'react'
import { Columns2, Copy, FileDown, FolderOpen, PanelTop, SquareArrowOutUpRight } from 'lucide-react'
import { toast } from 'sonner'
import { findBotByWorkspace } from '@/components/bots/bot-workspace'
import { buildMarkdownExportHtml } from '@/components/editor/markdown/export/markdown-export-html'
import { pdfExportErrorText } from '@/components/editor/markdown/export/pdf-export-error-copy'
import { projectStructuredAgentSessionMessages } from '@/components/native-chat/conversation/projection/structured-agent-session-message-projection'
import { findStructuredAgentSessionReadOwner } from '@/components/native-chat/session/structured/read/structured-agent-session-read-owner-registry'
import { openWorktreePath } from '@/components/sidebar/workspace-actions/open/WorktreeOpenInMenu'
import {
  canMoveTabToNewPaneColumn,
  moveTabToNewPaneColumn
} from '@/components/tab-bar/pane-actions/tab-move-to-pane-column'
import { findMovableTabOrGroup } from '@/components/tab-bar/pane-actions/tab-window-menu-model'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { readTerminalContextText } from '@/lib/agent-session/context/terminal-context-text'
import { readHostBots } from '@/lib/bot-catalog-snapshot'
import { readBotGroups } from '@/lib/bot-group-catalog-snapshot'
import { isBotHostDown } from '@/lib/bot-host-views'
import { formatClipboardFilePath } from '@/lib/clipboard/clipboard-file-path'
import { copyPathText } from '@/lib/clipboard/copy-path-text'
import {
  getRouteForLocalPathOpenOwner,
  isRevealOrEditorOpenBlocked
} from '@/lib/files/os-open/local-path-open-guard'
import { isSharedBotPlaceholder } from '@/lib/shared-bot-placeholder'
import { findIndexedRepoOwnerForHost } from '@/lib/workspace/ownership/repo-owner-index'
import { getResolvedExecutionHostIdForWorktree } from '@/lib/workspace/ownership/resolved-worktree-execution-host'
import { moveTabToNewWindow } from '@/lib/workspace/ownership/tab-window-moves'
import {
  currentWindowKey,
  isWorkspaceOwnedByThisWindow,
  ownerWindowKeyOfAgentSession,
  useWindowOwnershipSnapshot
} from '@/lib/workspace/ownership/window-ownership-client'
import { getWorktreeRowLocalPathOpenOwner } from '@/lib/workspace/ownership/worktree-row-open-in-owner'
import { isSharedBotHost } from '@/runtime/hosts/shared-bot-hosts/shared-bot-host-catalog'
import { findRegisteredTerminalTab } from '@/runtime/hosted-terminals/mounted-surfaces/mounted-terminal-tab-registry'
import { structuredAgentSessionTargetForTab } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { isPendingTab } from '@/runtime/workspace-layout/intents/layout-owner-pending-tabs'
import { useAppStore } from '@/store'
import { findKnownWorktreeById } from '@/store/slices/worktrees/listing/detected-worktree-meta'
import { useAppStoreEntry } from '@/store/use-app-store-keys'
import { agentSessionCurrentContextRows } from '../../../shared/agent-session/conversation-context/agent-session-context-clear'
import { buildBoundedSessionTranscript } from '../../../shared/agent-session/conversation-context/agent-session-fork-context'
import { LOCAL_EXECUTION_HOST_ID } from '../../../shared/execution-host/execution-host'
import { isRuntimePathAbsolute } from '../../../shared/file-access/cross-platform-path'
import { buildAgentSessionHandoffContext } from '../../../shared/native-chat/transcript/agent-session-handoff-context'
import { isPersonWorkspaceKey } from '../../../shared/workspace/identity/person-workspace-key'
import type { Tab } from '../../../shared/workspace-layout/tab-groups/tab-types'
import { isWorktreeRetiredByRemoval } from '../../../shared/worktree/removal/removal-visibility'
import { currentTab } from './conversation-actions'
import { conversationHost, conversationRoom, wasChatCancelled } from './conversation-model'
import type { Conversation } from './conversation-service'

const items = [
  ['compact', PanelTop, '用小窗打开'],
  ['window', SquareArrowOutUpRight, '移到新窗口'],
  ['split', Columns2, '移动到右侧分屏'],
  ['open', FolderOpen, '在资源管理器打开目录'],
  ['path', Copy, '复制目录路径'],
  ['pdf', FileDown, '导出会话摘录为 PDF…']
] as const

type MenuActions = Partial<Record<(typeof items)[number][0], () => void>>

// Only export already loaded context. A CLI fork would launch another agent.
function contextReader(row: Conversation, tab: Tab): (() => string) | undefined {
  if (
    row.bot ||
    row.room ||
    row.hostId !== LOCAL_EXECUTION_HOST_ID ||
    typeof window.api?.export?.htmlToPdf !== 'function'
  ) {
    return undefined
  }
  const state = useAppStore.getState()
  if (tab.contentType === 'terminal') {
    if (!row.leafId) {
      return undefined
    }
    const mounted = findRegisteredTerminalTab(tab.entityId, tab.worktreeId)?.tab
    const pane = mounted
      ?.getManager()
      ?.getPanes()
      .find((entry) => entry.leafId === row.leafId)
    const pty = pane && mounted?.getPtyIdForPane(pane.id)
    const binding = state.terminalLayoutsByTabId[tab.entityId]?.ptyIdsByLeafId?.[row.leafId]
    return pane && pty && pty === binding && conversationHost(state, tab, pty) === row.hostId
      ? () => readTerminalContextText(pane.terminal)
      : undefined
  }
  const target = structuredAgentSessionTargetForTab(state, tab)
  const snapshot =
    target && findStructuredAgentSessionReadOwner(tab.entityId, target)?.getSnapshot()
  if (
    !snapshot?.current ||
    snapshot.state.status !== 'ready' ||
    !snapshot.state.epoch ||
    !snapshot.state.items.length
  ) {
    return undefined
  }
  return () => {
    const { items, submissions } = agentSessionCurrentContextRows(
      snapshot.state.items,
      snapshot.state.submissions
    )
    return buildAgentSessionHandoffContext(
      projectStructuredAgentSessionMessages(items, [], submissions)
    )
  }
}

async function exportExcerpt(row: Conversation, read: () => string): Promise<void> {
  const text = buildBoundedSessionTranscript(read())
  if (!text) {
    toast.error('没有可导出的会话内容')
    return
  }
  // Keep chat text inert, including links, images and literal HTML from tool output.
  const title = row.title || '未命名会话'
  const heading = document.createElement('h1')
  heading.textContent = title
  const body = document.createElement('div')
  body.style.whiteSpace = 'pre-wrap'
  body.style.overflowWrap = 'anywhere'
  body.textContent = text
  const html = buildMarkdownExportHtml({
    title,
    renderedHtml: `${heading.outerHTML}<p>会话摘录 · 仅含已加载的部分内容</p>${body.outerHTML}`
  })
  const result = await window.api.export.htmlToPdf({ title, html })
  if (result.success) {
    toast.success('会话摘录已导出')
  } else if (!result.cancelled) {
    toast.error(pdfExportErrorText(result))
  }
}

function layoutActions(tab: Tab, hostId: Conversation['hostId']): MenuActions {
  const { id: tabId, groupId, worktreeId } = tab
  const state = useAppStore.getState()
  const group = state.groupsByWorktree[worktreeId]?.find((entry) => entry.id === groupId)
  if (
    !group?.tabOrder.includes(tabId) ||
    getResolvedExecutionHostIdForWorktree(state, worktreeId) !== hostId
  ) {
    return {}
  }
  const actions: MenuActions = {}
  const movable = findMovableTabOrGroup({ scope: 'tab', worktreeId, tabId, groupId })
  if (
    movable?.canMoveToNewWindow &&
    movable.workspace.hostId === hostId &&
    typeof window.api?.runtime?.call === 'function'
  ) {
    const move = (compact: boolean) => {
      void moveTabToNewWindow(movable.workspace, tabId, undefined, compact)
        .then((result) => {
          // Orca already reports failed commits through ownership:moveFailed.
          if (!result.ok && result.code !== 'commit_failed') {
            toast.error('无法将会话移到新窗口')
          }
        })
        .catch(() => toast.error('无法将会话移到新窗口'))
    }
    actions.window = () => move(false)
    actions.compact = () => move(true)
  }
  // The local drop fallback looks up the tab by ID alone.
  if (state.getTab(tabId) === tab && canMoveTabToNewPaneColumn(tabId, groupId)) {
    actions.split = () => {
      if (
        !moveTabToNewPaneColumn({ worktreeId, unifiedTabId: tabId, groupId, direction: 'right' })
      ) {
        toast.error('无法将会话移到右侧分屏')
      }
    }
  }
  return actions
}

function menuActions(row: Conversation): MenuActions {
  const { workspaceId, hostId, root } = row
  const state = useAppStore.getState()
  const workspace = findKnownWorktreeById(state, workspaceId, hostId)
  if (
    isSharedBotHost(hostId) ||
    isPersonWorkspaceKey(workspaceId) ||
    (workspace && (workspace.isArchived || isWorktreeRetiredByRemoval(workspace)))
  ) {
    return {}
  }
  const tab = row.tabId ? currentTab(row, true) : undefined
  if (row.bot) {
    const bot = findBotByWorkspace(readHostBots(hostId), workspaceId, hostId)
    if (!bot || bot.id !== row.bot.id || bot.shareViewer || isSharedBotPlaceholder(bot)) {
      return {}
    }
    // A Home row identifies a bot, never a movable tab. Its own folder can still be copied.
    if (
      row.kind === 'bot' &&
      (bot.chatSessionId !== row.bot.chatSessionId ||
        !isWorkspaceOwnedByThisWindow(workspaceId, hostId) ||
        (row.sessionId &&
          (wasChatCancelled(hostId, row.sessionId) ||
            ownerWindowKeyOfAgentSession(workspaceId, row.sessionId, hostId) !==
              currentWindowKey())))
    ) {
      return {}
    }
  }
  if (!tab && !(row.kind === 'bot' && row.bot && workspace?.path === root)) {
    return {}
  }
  if (
    tab &&
    (isPendingTab(tab.id) || (row.room && !conversationRoom(tab, hostId, readBotGroups())))
  ) {
    return {}
  }

  const offline = (row.bot || row.room) && isBotHostDown(hostId)
  const actions: MenuActions = tab && !row.split && !offline ? layoutActions(tab, hostId) : {}
  const launch =
    tab?.contentType === 'agent-session'
      ? state.structuredSessionLaunchDirectoryByTabId[tab.id]
      : undefined
  const sessionPath = launch && launch.sessionId === row.sessionId && launch.launchDirectory
  const directory = sessionPath || workspace?.path || (row.kind === 'terminal' && root)
  if (root && root === directory && isRuntimePathAbsolute(root)) {
    const owner = workspace
      ? getWorktreeRowLocalPathOpenOwner(
          state,
          workspace,
          findIndexedRepoOwnerForHost(state.repos, workspace.repoId, hostId)?.connectionId
        )
      : getResolvedExecutionHostIdForWorktree(state, workspaceId)
    if (
      !offline &&
      owner === hostId &&
      !isRevealOrEditorOpenBlocked(owner) &&
      typeof window.api?.shell?.openInFileManager === 'function'
    ) {
      actions.open = () => {
        void openWorktreePath({
          target: 'file-manager',
          worktreePath: root,
          ...getRouteForLocalPathOpenOwner(owner),
          subject: 'path'
        }).catch(() => toast.error('无法打开会话目录'))
      }
    }
    if (typeof window.api?.ui?.writeClipboardText === 'function') {
      actions.path = () =>
        void copyPathText(
          formatClipboardFilePath(root, owner === hostId ? owner : 'unresolved'),
          '目录路径已复制'
        )
    }
  }
  const read = tab && contextReader(row, tab)
  if (read) {
    actions.pdf = () => void exportExcerpt(row, read).catch(() => toast.error('导出会话摘录失败'))
  }
  return actions
}

// Mount inside ContextMenuContent so closed rows never observe layout or ownership.
export function ConversationNativeMenu({ row }: { row: Conversation }) {
  const [opened] = useState(row)
  useWindowOwnershipSnapshot()
  useAppStoreEntry('groupsByWorktree', row.workspaceId)
  useAppStoreEntry('unifiedTabsByWorktree', row.workspaceId)
  if (opened.key !== row.key || opened.tabId !== row.tabId || opened.leafId !== row.leafId) {
    return null
  }
  const actions = menuActions(row)
  const visible = items.filter(([key]) => actions[key])
  if (!visible.length) {
    return null
  }
  return (
    <>
      <ContextMenuSeparator />
      {visible.map(([key, Icon, label]) => (
        <ContextMenuItem
          key={key}
          onSelect={() => {
            const run = menuActions(row)[key]
            if (run) {
              run()
            } else {
              toast.error('会话状态已变化，请重新打开菜单')
            }
          }}
        >
          <Icon />
          {label}
        </ContextMenuItem>
      ))}
    </>
  )
}

export default ConversationNativeMenu
