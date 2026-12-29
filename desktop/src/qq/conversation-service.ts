import type { TerminalAgent } from '../../../shared/agent-status/identity/terminal-agent'
import type { AgentRowState } from '../../../shared/agent-status/presentation/agent-row-decay-state'
import type { ExecutionHostId } from '../../../shared/execution-host/execution-host'

export type ConversationBot = Readonly<{
  id: string
  hostId: ExecutionHostId
  folderWorkspaceId: string
  chatSessionId: string | null
  shareViewer: boolean
  name: string
  avatar: string | null
  avatarColor?: string | null
  avatarOutfit?: string | null
}>

// The row supplies display fields and stable identity. The adapter re-reads the current target.
export type ConversationItem = {
  key: string
  kind: 'chat' | 'terminal' | 'bot'
  name: string
  title: string
  root: string
  agent?: TerminalAgent
  chatTitleAgent?: string
  chatCustomTitle?: string | null
  bot?: ConversationBot
  status?: AgentRowState
  preview?: string
  question?: boolean
  updatedAt: number
  active: boolean
  pinned: boolean
  hostId: ExecutionHostId
  workspaceId: string
  sessionId?: string
  tabId?: string
  entityId?: string
  paneKey?: string
  leafId?: string
  sleeping?: boolean
  split?: boolean
  room?: boolean
}

export type Conversation = ConversationItem & {
  open: () => void
  canPin: () => boolean
  togglePin: () => void
  rename?: (name: string) => void
  close?: () => void
}

export type ConversationSnapshot = {
  rows: readonly Conversation[]
  ready: boolean
}
