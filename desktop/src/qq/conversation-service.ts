import type { Tab } from '../../../shared/workspace-layout/tab-groups/tab-types'
import type { TerminalAgent } from '../../../shared/agent-status/identity/terminal-agent'
import type { AgentRowState } from '../../../shared/agent-status/presentation/agent-row-decay-state'
import type { Bot } from '../../../shared/bot-types'
import type { ExecutionHostId } from '../../../shared/execution-host/execution-host'

// Keys identify conversations. The adapter retains the current host, window, tab and split target.
export type ConversationItem = {
  key: string
  kind: 'chat' | 'terminal' | 'bot'
  name: string
  title: string
  root: string
  agent?: TerminalAgent
  chatTab?: Tab
  bot?: Bot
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
