import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Eye } from 'lucide-react'
import { projectStructuredAgentSessionMessages } from '@/components/native-chat/conversation/projection/structured-agent-session-message-projection'
import { findStructuredAgentSessionReadOwner } from '@/components/native-chat/session/structured/read/structured-agent-session-read-owner-registry'
import { callStructuredAgentSession } from '@/runtime/native-chat/requests/structured-agent-session-call'
import { needsAttention } from './use-conversation-list'
import { currentTab } from './conversation-actions'
import { conversationHost } from './conversation-model'
import { findRegisteredTerminalTab } from '@/runtime/hosted-terminals/mounted-surfaces/mounted-terminal-tab-registry'
import { useAppStore } from '@/store'
import { useWindowOwnershipSnapshot } from '@/lib/workspace/ownership/window-ownership-client'
import type { AgentSessionHistoryPage, AgentSessionHistoryResult, AgentSessionStatusSummary } from '../../../shared/agent-session/agent-session-wire'
import { agentSessionCurrentContextRows } from '../../../shared/agent-session/conversation-context/agent-session-context-clear'
import { nativeChatMessageCopyText } from '../../../shared/native-chat/transcript/messages/native-chat-message-copy-text'
import { qqSessionReader } from './qq-session-summary'
import { runningActivity } from './conversation-model'
import type { Conversation } from './conversation-service'

const TAIL_LIMIT = 75
const PEEK_DELAY_MS = 220
const PEEK_WIDTH = 352

type Preview = {
  output: string[]
  tool?: string
  status?: string
}
type Tail = Pick<AgentSessionHistoryPage, 'items' | 'submissions'>
type Anchor = { element: HTMLButtonElement; key: string }

function clip(text: string, max: number) {
  const chars = Array.from(text.trim())
  return chars.length > max ? chars.slice(0, max).join('') + '…' : chars.join('')
}

export function conversationTailPreview(tail: Tail, active: boolean): Preview {
  const { items, submissions } = agentSessionCurrentContextRows(tail.items.slice(-TAIL_LIMIT), tail.submissions)
  const output = projectStructuredAgentSessionMessages(items, [], submissions).flatMap((message) => {
    if (message.role !== 'assistant') return []
    // Use the message's prose and code. Tool output belongs on its own line.
    const text = nativeChatMessageCopyText(message).trim()
    return text ? [clip(text, 430)] : []
  }).slice(-2)
  const tool = active && items.findLast(({ body }) => body.kind === 'tool-call' && body.state === 'running')?.body
  return { output, tool: tool && tool.kind === 'tool-call' ? clip(tool.name, 90) : undefined }
}

function terminalPreview(row: Conversation): string[] | null {
  if (row.kind !== 'terminal' || !row.leafId) return null
  const tab = currentTab(row, true)
  if (!tab) return null
  const mounted = findRegisteredTerminalTab(tab.entityId, tab.worktreeId)?.tab
  const pane = mounted?.getManager()?.getPanes().find((entry) => entry.leafId === row.leafId)
  const pty = pane && mounted?.getPtyIdForPane(pane.id)
  const state = useAppStore.getState()
  const binding = state.terminalLayoutsByTabId[tab.entityId]?.ptyIdsByLeafId?.[row.leafId]
  if (!pane || !pty || pty !== binding || conversationHost(state, tab, pty) !== row.hostId) return null
  const buffer = pane.terminal.buffer.active
  const lines: string[] = []
  for (let i = buffer.length - 1; i >= Math.max(0, buffer.length - 28); i--) {
    const text = buffer.getLine(i)?.translateToString(true).trim()
    if (text) lines.unshift(clip(text, 430))
    if (lines.length === 2) break
  }
  return lines
}

function usePeekPreview(row: Conversation) {
  const ownership = useWindowOwnershipSnapshot()
  const { hostId, workspaceId: rowWorkspaceId, sessionId: rowSessionId, kind, room } = row
  const shared = !!row.bot?.shareViewer
  // Scope the read to identity and ownership. Stream updates only change the preview.
  const targetReader = useMemo(() => qqSessionReader({ hostId, workspaceId: rowWorkspaceId,
    sessionId: rowSessionId, kind, room, shared }), [ownership, hostId, rowWorkspaceId, rowSessionId, kind, room, shared])
  const feed = targetReader?.feed
  const target = targetReader?.target
  const sessionId = targetReader?.sessionId
  const workspaceId = row.workspaceId
  const [result, setResult] = useState<{
    source: typeof feed
    tail?: Tail
    failed?: boolean
  }>()
  const [observation, setObservation] = useState<{ source: typeof feed; summary: AgentSessionStatusSummary }>()

  useEffect(() => {
    if (!feed || !target || !sessionId) return
    const controller = new AbortController()
    const syncStatus = () => {
      const summary = feed.getSessionObservation(sessionId) === 'live' ? feed.getSnapshot().get(sessionId) : undefined
      setObservation(summary ? { source: feed, summary } : undefined)
    }
    const unsubscribeStatus = feed.subscribeSession(sessionId, syncStatus)
    const release = feed.activate()
    syncStatus()
    const owner = findStructuredAgentSessionReadOwner(sessionId, target)
    function syncOwner() {
      const snapshot = owner?.getSnapshot()
      if (snapshot?.current && snapshot.state.status === 'ready' && snapshot.state.epoch) {
        setResult({ source: feed, tail: snapshot.state })
        return true
      }
      return false
    }
    const unsubscribeOwner = owner?.subscribe(syncOwner)
    if (!syncOwner()) {
      void callStructuredAgentSession<AgentSessionHistoryResult>(
        target, 'agentSession.history', { sessionId, direction: 'tail', limit: TAIL_LIMIT },
        { signal: controller.signal }
      ).then(({ page }) => {
        if (controller.signal.aborted || syncOwner()) return
        setResult(page.sessionId === sessionId ? { source: feed, tail: page } : { source: feed, failed: true })
      }).catch(() => {
        if (!controller.signal.aborted) setResult({ source: feed, failed: true })
      })
    }
    return () => {
      controller.abort()
      unsubscribeOwner?.()
      unsubscribeStatus()
      release()
    }
  }, [feed, target, sessionId])

  const summary = feed && observation?.source === feed && observation.summary.workspaceId === workspaceId &&
    observation.summary.sessionId === sessionId ? observation.summary : undefined
  const request = summary?.awaitsApproval
  const tool = request ? '等你批准 · ' + clip(request.tool, 90)
    : summary?.awaitsBlockingQuestion || summary?.awaitsAnswer ? '等你回复'
    : summary?.toolName ? runningActivity(summary.toolName, summary.toolInput) : undefined
  const pending = Boolean(feed && (!result || result.source !== feed))
  const tail = feed && result?.source === feed ? result.tail : undefined
  const active = row.status === 'working' || needsAttention(row)
  const preview = useMemo(() => tail ? conversationTailPreview(tail, active) : null, [tail, active])
  const terminal = terminalPreview(row)
  return {
    output: preview?.output ?? terminal ?? (row.preview ? [clip(row.preview, 430)] : []),
    tool: tool ?? preview?.tool,
    status: pending ? '正在读取最近回复…'
      : row.kind === 'terminal' ? (terminal ? '终端最近输出' : '终端最近摘要')
      : !feed || result?.failed ? '仅显示会话列表已有摘要' : undefined
  }
}

function Peek({ anchor, row, name }: { anchor: HTMLButtonElement; row: Conversation; name: string }) {
  const surface = useRef<HTMLElement>(null)
  const { output, tool, status } = usePeekPreview(row)
  useEffect(() => {
    const panel = surface.current
    if (!panel) return
    const position = () => {
      const rect = anchor.getBoundingClientRect()
      const width = Math.min(PEEK_WIDTH, Math.max(0, window.innerWidth - 16))
      panel.style.width = width + 'px'
      panel.style.left = Math.max(8, Math.min(window.innerWidth - width - 8, rect.right + 8)) + 'px'
      panel.style.top = Math.max(8, Math.min(window.innerHeight - panel.offsetHeight - 8, rect.top)) + 'px'
    }
    position()
    const observer = new ResizeObserver(position)
    observer.observe(panel)
    return () => observer.disconnect()
  }, [anchor])
  return (
    <aside ref={surface} className="qq-conversation-peek" aria-label={name + '的最近回复'}>
      <header><Eye size={15} /> <strong>{name}</strong><small>会话预览</small></header>
      {tool && <p className="qq-peek-tool">{tool}</p>}
      {output.map((message, index) => <p className="qq-peek-output" key={index}>{message}</p>)}
      {status && <small role="status">{status}</small>}
      {!output.length && !status && <small>这个会话还没有回复</small>}
    </aside>
  )
}

export function QQConversationPeek({
  list,
  rows,
  getName
}: {
  list: HTMLElement | null
  rows: readonly Conversation[]
  getName: (row: Conversation) => string
}) {
  const [anchor, setAnchor] = useState<Anchor | null>(null)
  useEffect(() => {
    if (!list) return
    let hovered: Anchor | null = null
    let timer: number | undefined
    let alt = false
    let suppressed = false
    let dragging = false
    const hide = () => {
      window.clearTimeout(timer)
      timer = undefined
      setAnchor(null)
    }
    const schedule = () => {
      if (!hovered || !alt || suppressed || dragging || timer !== undefined) return
      const candidate = hovered
      timer = window.setTimeout(() => {
        timer = undefined
        if (candidate.element.isConnected && candidate.element.dataset.qqRow === candidate.key) setAnchor(candidate)
      }, PEEK_DELAY_MS)
    }
    const leave = () => {
      hovered = null
      hide()
    }
    const move = (event: PointerEvent) => {
      const element = event.target instanceof Element
        ? event.target.closest<HTMLButtonElement>('button[data-qq-row]') : null
      const altStarted = event.altKey && !alt
      alt = event.altKey
      if (!alt) suppressed = false
      const key = element?.dataset.qqRow
      if (!element || !key || event.buttons || element.hasAttribute('aria-current')) {
        leave()
        return
      }
      if (hovered?.element === element && hovered.key === key) {
        if (!alt) hide()
        else if (altStarted) schedule()
        return
      }
      leave()
      hovered = { element, key }
      schedule()
    }
    const down = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        suppressed = true
        hide()
      }
      if (event.key === 'Alt' && !event.repeat) {
        alt = true
        suppressed = false
        schedule()
      }
    }
    const up = (event: KeyboardEvent) => {
      if (event.key === 'Alt' || !event.altKey) {
        alt = false
        suppressed = false
        hide()
      }
    }
    const press = () => { dragging = true; hide() }
    const release = () => { dragging = false }
    const blur = () => { alt = false; dragging = false; leave() }
    list.addEventListener('pointermove', move)
    list.addEventListener('pointerleave', leave)
    list.addEventListener('pointerdown', press)
    list.addEventListener('scroll', leave, { passive: true })
    window.addEventListener('pointerup', release, true)
    window.addEventListener('pointercancel', release, true)
    window.addEventListener('keydown', down, true)
    window.addEventListener('keyup', up, true)
    window.addEventListener('blur', blur)
    window.addEventListener('resize', leave)
    return () => {
      window.clearTimeout(timer)
      list.removeEventListener('pointermove', move)
      list.removeEventListener('pointerleave', leave)
      list.removeEventListener('pointerdown', press)
      list.removeEventListener('scroll', leave)
      window.removeEventListener('pointerup', release, true)
      window.removeEventListener('pointercancel', release, true)
      window.removeEventListener('keydown', down, true)
      window.removeEventListener('keyup', up, true)
      window.removeEventListener('blur', blur)
      window.removeEventListener('resize', leave)
    }
  }, [list])

  const row = anchor?.element.isConnected && anchor.element.dataset.qqRow === anchor.key
    ? rows.find((entry) => entry.key === anchor.key && !entry.active) : undefined
  return row && anchor ? createPortal(
    <Peek key={row.key} row={row} name={getName(row)} anchor={anchor.element} />,
    document.body
  ) : null
}
