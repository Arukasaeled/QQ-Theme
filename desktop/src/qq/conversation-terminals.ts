import { findKnownWorktreeById } from '@/store/slices/worktrees/listing/detected-worktree-meta'
import { findLastTabWithId } from '@/lib/agent-session/identity/pane-tab-conversation-resolution'
import type { DashboardAgentRow } from '@/lib/agent-status/presentation/dashboard-agent-row'
import { getActivityThreadTaskTitle } from '@/lib/workspace/activity/activity-thread-display'
import { legacyStatusTitleRowKey } from '@/store/slices/agent-status/projection/legacy-status-title-row-key'
import { sleepingAgentRecordIndex } from '@/store/terminals/sleep/sleeping-agent-record-index'
import { chatPaneKeySessionId } from '../../../shared/agent-session/view/chat-pane-address'
import { isPaneSleepRecord } from '../../../shared/agent-session/lifecycle/agent-session-resume'
import { aiVaultTitleOfSession } from '../../../shared/ai-vault/contracts/ai-vault-session-title'
import { isProgramStatusRow } from '../../../shared/program-status/program-status-row'
import { resolveTabNameSource } from '../../../shared/workspace-layout/tab-groups/tab-title-resolution'
import { isValidTerminalTabId } from '../../../shared/workspace-layout/terminal-surfaces/terminal-tab-id'
import { hasClosedTerminalTabRecord } from '../../../shared/workspace-layout/terminal-surfaces/closed-terminal-tab-tombstones'
import {
  isTerminalLeafId,
  makePaneKey,
  parsePaneKey
} from '../../../shared/workspace-layout/stable-pane-id'
import type { Tab } from '../../../shared/workspace-layout/tab-groups/tab-types'
import {
  collectTerminalLayoutPaneLeafIds,
  resolveRootlessTerminalLayoutLeafId
} from '../../../shared/workspace-layout/terminal-topology/terminal-pane-tree'
import {
  agentIdentity,
  conversationHost,
  ownsTab,
  type ConversationSources,
  type ConversationItem,
  type ConversationState
} from './conversation-model'

const groupedRows = new WeakMap<readonly DashboardAgentRow[], Map<string, DashboardAgentRow[]>>()

function rowsByTab(rows: readonly DashboardAgentRow[]) {
  const cached = groupedRows.get(rows)
  if (cached) {
    return cached
  }
  const panes = new Map<string, DashboardAgentRow[]>()
  for (const row of rows) {
    if (row.rowSource === 'subagent' || chatPaneKeySessionId(row.paneKey)) {
      continue
    }
    const group = panes.get(row.tab.id) ?? []
    group.push(row)
    panes.set(row.tab.id, group)
  }
  groupedRows.set(rows, panes)
  return panes
}

export function terminalConversations(
  state: ConversationState,
  workspaceId: string,
  tabs: readonly Tab[],
  front: Tab | null,
  ownership: ConversationSources['ownership'] | undefined,
  add: (item: ConversationItem) => void
): void {
  if (!state.tabsByWorktree[workspaceId]?.length) {
    return
  }
  const panes = rowsByTab(state.agentStatusByPaneKey.projection.list(workspaceId))
  const generatedTitlesEnabled = state.settings?.tabAutoGenerateTitle === true
  for (const tab of tabs) {
    if (
      tab.contentType !== 'terminal' ||
      tab.worktreeId !== workspaceId ||
      !isValidTerminalTabId(tab.entityId) ||
      hasClosedTerminalTabRecord(
        state.closedTerminalTabTombstonesByTabId,
        tab.entityId,
        workspaceId
      )
    ) {
      continue
    }
    const terminal = findLastTabWithId(state.tabsByWorktree, workspaceId, tab.entityId)
    if (!terminal || terminal.worktreeId !== workspaceId) {
      continue
    }
    const layout = state.terminalLayoutsByTabId[terminal.id]
    const leaves = collectTerminalLayoutPaneLeafIds(layout)
    if (layout && !layout.root) {
      const leaf = resolveRootlessTerminalLayoutLeafId(layout)
      if (leaf) {
        leaves.push(leaf)
      }
    }
    // Restore can publish a sleeping terminal before its layout. Never add panes to a live tree.
    if (!leaves.length && !terminal.ptyId && !state.ptyIdsByTabId[terminal.id]?.length) {
      for (const [key, record] of sleepingAgentRecordIndex.tabEntries(
        state.sleepingAgentSessionsByPaneKey,
        terminal.id
      )) {
        const pane = parsePaneKey(key)
        if (
          pane?.tabId === terminal.id &&
          record.worktreeId === workspaceId &&
          (!record.tabId || record.tabId === terminal.id)
        ) {
          leaves.push(pane.leafId)
        }
      }
    }
    const multiple =
      leaves.length > 1 ||
      state.ptyIdsByTabId[terminal.id]?.length > 1 ||
      (!layout?.root && Object.keys(layout?.ptyIdsByLeafId ?? {}).length > 1)
    const projected = panes.get(terminal.id) ?? []
    const reservation = terminal.agentLaunchPane
    if (!projected.length && !terminal.launchAgent && !leaves.length) {
      continue
    }
    const group = new Map<string, DashboardAgentRow | undefined>()
    for (const row of projected) {
      if (row.entry.worktreeId && row.entry.worktreeId !== workspaceId) {
        continue
      }
      const stable = parsePaneKey(row.paneKey)
      const key = stable
        ? row.paneKey
        : legacyStatusTitleRowKey(row.paneKey, state.terminalLayoutsByTabId, () => projected)
      const pane = stable ?? (key && parsePaneKey(key))
      if (
        pane &&
        (pane.tabId !== terminal.id || (leaves.length > 0 && !leaves.includes(pane.leafId)))
      ) {
        continue
      }
      if (!pane && multiple) {
        continue
      }
      const address =
        key ||
        (leaves[0] && isTerminalLeafId(leaves[0])
          ? makePaneKey(terminal.id, leaves[0])
          : row.paneKey)
      if (!group.has(address) || stable) {
        group.set(address, row)
      }
    }
    for (const leaf of leaves) {
      if (!isTerminalLeafId(leaf)) {
        continue
      }
      const key = makePaneKey(terminal.id, leaf)
      const sleep = state.sleepingAgentSessionsByPaneKey[key]
      const foreground = state.paneForegroundAgentByPaneKey[key]
      if (
        !group.has(key) &&
        ((sleep?.worktreeId === workspaceId &&
          (isPaneSleepRecord(sleep) ||
            (!layout?.ptyIdsByLeafId?.[leaf] && (multiple || !terminal.ptyId)))) ||
          (foreground?.agentEvidence === 'process-read' && foreground.agent) ||
          (reservation?.leafId === leaf && !reservation.outcome && terminal.launchAgent))
      ) {
        group.set(key, undefined)
      }
    }
    const split = multiple || group.size > 1
    if (
      !group.size &&
      !projected.length &&
      terminal.launchAgent &&
      !split &&
      !reservation?.outcome
    ) {
      const leaf = reservation?.leafId ?? leaves[0]
      if (leaf && leaves.length && !leaves.includes(leaf)) {
        continue
      }
      group.set(leaf && isTerminalLeafId(leaf) ? makePaneKey(terminal.id, leaf) : '', undefined)
    }
    for (const [key, row] of group) {
      const leafId = parsePaneKey(key)?.leafId
      const hostId = conversationHost(state, tab, leafId, terminal.ptyId)
      if (!hostId || !ownsTab(tab, hostId, ownership)) {
        continue
      }
      const sleep = state.sleepingAgentSessionsByPaneKey[key]
      const foreground = state.paneForegroundAgentByPaneKey[key]
      const entry = row?.entry.observation?.origin === 'title' ? undefined : row?.entry
      const processAgent = foreground?.agentEvidence === 'process-read' ? foreground.agent : null
      const launch =
        !split || (reservation && reservation.leafId === leafId) ? terminal.launchAgent : undefined
      if (
        foreground?.shellForeground ||
        entry?.resumeRetired ||
        (foreground?.routingRevoked && !processAgent && (!entry || entry.state === 'done')) ||
        (reservation?.outcome && reservation.leafId === leafId && !entry && !processAgent)
      ) {
        continue
      }
      const saved =
        sleep?.worktreeId === workspaceId && (!sleep.tabId || sleep.tabId === terminal.id)
          ? sleep
          : undefined
      const agent = row?.agentType ?? processAgent ?? saved?.agent ?? launch
      if (!agent || (entry && isProgramStatusRow(entry))) {
        continue
      }
      const sleeping =
        saved?.agent === agent &&
        (!entry?.providerSession || entry.providerSession.id === saved.providerSession.id)
          ? saved
          : undefined
      const recorded = state.agentConversationsByPaneKey[key]
      const reported =
        recorded?.executionHostId === hostId &&
        recorded.worktreeId === workspaceId &&
        recorded.agent === agent
          ? recorded.providerSession
          : undefined
      const provider =
        entry?.providerSession ?? (entry ? reported : sleeping?.providerSession) ?? reported
      const sessionId = entry?.orcaSessionId || provider?.id
      const paneTitle =
        (leafId && layout?.titlesByLeafId?.[leafId]) ||
        row?.entry.terminalTitle ||
        sleeping?.terminalTitle
      const identity = agentIdentity(agent)
      const titleTab = split
        ? {
            customTitle: null,
            title: paneTitle || identity.name,
            aiVaultTitle: terminal.aiVaultTitle
          }
        : terminal
      const title = entry
        ? getActivityThreadTaskTitle({ entry, tab: titleTab, generatedTitlesEnabled })
        : resolveTabNameSource(
            {
              customTitle: titleTab.customTitle,
              liveTitle: paneTitle || titleTab.title,
              sessionTitle: aiVaultTitleOfSession(terminal.aiVaultTitle, agent, provider?.id),
              generatedTitle: split ? null : terminal.generatedTitle,
              quickCommandLabel: split ? null : terminal.quickCommandLabel
            },
            generatedTitlesEnabled
          ) ||
          sleeping?.prompt ||
          paneTitle ||
          titleTab.title
      add({
        key: JSON.stringify([
          hostId,
          workspaceId,
          'terminal',
          agent,
          provider?.id ?? sessionId ?? (split ? key : terminal.id)
        ]),
        kind: 'terminal',
        hostId,
        workspaceId,
        tabId: tab.id,
        entityId: terminal.id,
        paneKey: key || undefined,
        sessionId,
        leafId,
        split,
        ...identity,
        title,
        root:
          findKnownWorktreeById(state, workspaceId, hostId)?.path ||
          terminal.startupCwd ||
          provider?.cwd ||
          '',
        updatedAt:
          entry?.updatedAt ?? sleeping?.updatedAt ?? tab.lastFocusedAt ?? terminal.createdAt,
        active:
          front === tab &&
          (!state.activeWorkspaceExecutionHostId ||
            state.activeWorkspaceExecutionHostId === hostId) &&
          (!split || Boolean(leafId && leafId === layout?.activeLeafId)),
        pinned: tab.isPinned === true,
        status: row?.state ?? (sleeping ? 'idle' : undefined)
      })
    }
  }
}
