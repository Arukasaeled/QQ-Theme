import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Columns2, SquareArrowOutUpRight } from 'lucide-react'
import { toast } from 'sonner'
import { findMovableTabOrGroup } from '@/components/tab-bar/pane-actions/tab-window-menu-model'
import {
  captureTabGroupPanelGeometrySnapshot, findTabGroupPanelUnderPointer, resolvePanelEdgePaneColumnSplit
} from '@/components/tab-group/drag/tab-group-panel-split-target'
import { getResolvedExecutionHostIdForWorktree } from '@/lib/workspace/ownership/resolved-worktree-execution-host'
import { moveTabToNewWindow } from '@/lib/workspace/ownership/tab-window-moves'
import { classifyWindowDropRelease } from '@/lib/workspace/ownership/window-drop'
import { isPendingTab } from '@/runtime/workspace-layout/intents/layout-owner-pending-tabs'
import { applyTabDropAsToday, dropTabThroughLayoutOwner } from '@/runtime/workspace-layout/commands/tab-group-layout-owner-commands'
import { useAppStore } from '@/store'
import { currentTab } from './conversation-actions'
import type { Conversation } from './conversation-service'
import type { PaneColumnSplitTarget } from '@/components/tab-group/drag/tab-drop-zone'

const DRAG_DISTANCE = 7

type Point = { x: number; y: number }
type Split = PaneColumnSplitTarget & { bounds: DOMRect }
type Target = { type: 'window' } | { type: 'split'; split: Split }
type Drag = {
  source: HTMLButtonElement
  row: Conversation
  origin: Point
  id: number
  moved: boolean
}

function currentMovableTab(row: Conversation) {
  if (row.room || row.split || row.kind === 'bot') return null
  const tab = currentTab(row, true)
  const state = useAppStore.getState()
  if (!tab || isPendingTab(tab.id) ||
    getResolvedExecutionHostIdForWorktree(state, row.workspaceId) !== row.hostId ||
    !state.groupsByWorktree[row.workspaceId]?.some((group) => group.id === tab.groupId && group.tabOrder.includes(tab.id))) return null
  return tab
}

function targetAt(row: Conversation, point: Point): Target | null {
  const tab = currentMovableTab(row)
  if (!tab || (tab.contentType !== 'agent-session' && tab.contentType !== 'terminal')) return null
  const decision = classifyWindowDropRelease({
    clientX: point.x, clientY: point.y,
    viewportWidth: window.innerWidth, viewportHeight: window.innerHeight
  })
  if (decision === 'transfer') {
    const movable = findMovableTabOrGroup({ scope: 'tab', tabId: tab.id, groupId: tab.groupId, worktreeId: tab.worktreeId })
    return movable?.canMoveToNewWindow && movable.workspace.hostId === row.hostId ? { type: 'window' } : null
  }
  if (decision !== 'local') return null
  // Native chat is an overlay sibling of the measured panel, not its DOM child.
  const state = useAppStore.getState()
  if (state.activeWorktreeId !== tab.worktreeId || state.activeModal !== 'none' ||
    !document.elementFromPoint(point.x, point.y)?.closest('[data-qq-workspace]')) return null
  const geometry = captureTabGroupPanelGeometrySnapshot(tab.worktreeId)
  const hit = findTabGroupPanelUnderPointer(tab.worktreeId, point, { geometry })
  const bounds = hit && geometry.byGroupId.get(hit.groupId)?.bodyRect
  if (!hit || !bounds || !bounds.width || !bounds.height) return null
  const split = resolvePanelEdgePaneColumnSplit({
    activeDrag: {
      kind: 'tab', worktreeId: tab.worktreeId, groupId: tab.groupId, unifiedTabId: tab.id,
      visibleTabId: tab.id, tabType: tab.contentType, label: row.name
    },
    targetGroupId: hit.groupId, worktreeId: tab.worktreeId, pointer: point,
    groupsByWorktree: state.groupsByWorktree, layoutByWorktree: state.layoutByWorktree,
    panelRect: hit.panelRect, bodyRect: bounds
  })
  return split ? { type: 'split', split: { ...split, bounds } } : null
}

function commit(row: Conversation, point: Point, screen: Point) {
  const tab = currentMovableTab(row)
  const target = targetAt(row, point)
  if (!tab || !target) return
  const fail = () => toast.error('会话位置已变化，移动未完成')
  if (target.type === 'window') {
    const movable = findMovableTabOrGroup({ scope: 'tab', tabId: tab.id, groupId: tab.groupId, worktreeId: tab.worktreeId })
    if (!movable?.canMoveToNewWindow || movable.workspace.hostId !== row.hostId) return
    const dropPoint = Number.isFinite(screen.x) && Number.isFinite(screen.y) ? screen : undefined
    void moveTabToNewWindow(movable.workspace, tab.id, dropPoint, true).then((result) => {
      if (!result.ok && result.code !== 'commit_failed') fail()
    }).catch(fail)
    return
  }
  const { groupId, zone } = target.split
  const drop = { kind: 'split' as const, tabId: tab.id, groupId, direction: zone }
  if (dropTabThroughLayoutOwner(tab.worktreeId, drop)) return
  const live = currentMovableTab(row)
  if (live !== tab || useAppStore.getState().getTab(tab.id) !== tab ||
    !applyTabDropAsToday(tab.worktreeId, drop)) fail()
}

export function QQConversationDrag({
  list, rows, getName
}: {
  list: HTMLElement | null
  rows: readonly Conversation[]
  getName: (row: Conversation) => string
}) {
  const [preview, setPreview] = useState<{ point: Point; target: Target | null; label: string }>()
  const latest = useRef({ rows, getName })
  useLayoutEffect(() => { latest.current = { rows, getName } }, [rows, getName])
  useEffect(() => {
    if (!list) return
    let drag: Drag | null = null
    let suppressClick: HTMLButtonElement | null = null
    function clear() {
      const current = drag
      drag = null
      if (current?.source.hasPointerCapture(current.id)) current.source.releasePointerCapture(current.id)
      setPreview(undefined)
    }
    function down(event: PointerEvent) {
      if (drag || event.button !== 0 || !event.isPrimary || event.pointerType !== 'mouse' ||
        event.altKey || event.shiftKey || event.ctrlKey || event.metaKey) return
      suppressClick = null
      const source = event.target instanceof Element
        ? event.target.closest<HTMLButtonElement>('button[data-qq-row]') : null
      const row = source && latest.current.rows.find((entry) => entry.key === source.dataset.qqRow)
      if (!source || !row || !currentMovableTab(row)) return
      drag = { source, row, origin: { x: event.clientX, y: event.clientY }, id: event.pointerId, moved: false }
    }
    function move(event: PointerEvent) {
      if (!drag || drag.id !== event.pointerId) return
      if (!event.buttons || !drag.source.isConnected || drag.source.dataset.qqRow !== drag.row.key) {
        clear()
        return
      }
      const point = { x: event.clientX, y: event.clientY }
      if (!drag.moved) {
        if (Math.hypot(point.x - drag.origin.x, point.y - drag.origin.y) < DRAG_DISTANCE) return
        try {
          drag.source.setPointerCapture(event.pointerId)
        } catch {
          clear()
          return
        }
        drag.moved = true
        suppressClick = drag.source
      }
      setPreview({ point, target: targetAt(drag.row, point), label: latest.current.getName(drag.row) })
    }
    function up(event: PointerEvent) {
      if (!drag || drag.id !== event.pointerId) return
      const { moved, row } = drag
      clear()
      if (moved && latest.current.rows.some((entry) => entry.key === row.key)) commit(row, { x: event.clientX, y: event.clientY }, { x: event.screenX, y: event.screenY })
    }
    function cancel(event: PointerEvent) {
      if (drag?.id === event.pointerId) clear()
    }
    function key(event: KeyboardEvent) {
      if (event.key !== 'Escape' || !drag?.moved) return
      event.preventDefault()
      event.stopPropagation()
      clear()
    }
    function click(event: MouseEvent) {
      // A captured mouseup dispatches click at the row even after it left the list.
      const source = suppressClick
      suppressClick = null
      if (event.detail > 0 && source && event.target instanceof Node && source.contains(event.target)) {
        event.preventDefault()
        event.stopPropagation()
      }
    }
    list.addEventListener('pointerdown', down)
    window.addEventListener('pointermove', move, true)
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', cancel, true)
    window.addEventListener('lostpointercapture', cancel, true)
    window.addEventListener('keydown', key, true)
    window.addEventListener('click', click, true)
    window.addEventListener('blur', clear)
    return () => {
      clear()
      list.removeEventListener('pointerdown', down)
      window.removeEventListener('pointermove', move, true)
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('pointercancel', cancel, true)
      window.removeEventListener('lostpointercapture', cancel, true)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('click', click, true)
      window.removeEventListener('blur', clear)
    }
  }, [list])

  if (!preview) return null
  const split = preview.target?.type === 'split' ? preview.target.split : null
  const edge = split?.zone
  const bounds = split?.bounds
  const outside = preview.target?.type === 'window'
  return createPortal(
    <div className="qq-conversation-drag" aria-hidden="true">
      {bounds && edge && <div className="qq-drag-split" data-edge={edge} style={{
        left: bounds.left, top: bounds.top, width: bounds.width, height: bounds.height
      }} />}
      <div className="qq-drag-label" style={{
        left: Math.max(8, Math.min(window.innerWidth - 214, preview.point.x + 14)),
        top: Math.max(8, Math.min(window.innerHeight - 38, preview.point.y + 12))
      }}>
        {outside ? <SquareArrowOutUpRight size={14} /> : <Columns2 size={14} />}
        <span>{outside ? '松开以打开小窗' : split ? '松开以分屏' : preview.label}</span>
      </div>
    </div>,
    document.body
  )
}
