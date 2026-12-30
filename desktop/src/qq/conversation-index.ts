import { shallow } from '@/store/shallow'
import { bindConversation, type ChatRenames } from './conversation-actions'
import {
  conversationFields,
  type ConversationItem,
  type ConversationState,
  type ConversationSources
} from './conversation-model'
import { conversationRows } from './conversation-rows'
import type { Conversation } from './conversation-service'

const layoutFields = conversationFields.filter(
  (field) => field !== 'agentStatusEpoch' && field !== 'agentStatusByPaneKey'
)

function activityOrder(a: Conversation, b: Conversation) {
  return (
    Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt || a.key.localeCompare(b.key)
  )
}

// A new projection, missed journal, layout or owner change invalidates the partition.
function affectedWorkspaces(
  state: ConversationState,
  before: ConversationState,
  cursor: number,
  worktrees: number
) {
  const projection = state.agentStatusByPaneKey.projection
  if (
    before.agentStatusByPaneKey.projection !== projection ||
    layoutFields.some((key) => state[key] !== before[key])
  ) {
    return null
  }
  const dirty = projection.worktreeChanges.since(worktrees)
  const keys = projection.changesSince(cursor)
  if (!dirty || !keys) {
    return null
  }
  const affected = new Set(dirty)
  for (const key of keys) {
    const workspace = projection.rowWorktree(key) ?? state.agentStatusByPaneKey.get(key)?.worktreeId
    if (!workspace) {
      return null
    }
    affected.add(workspace)
  }
  return affected
}

// Lifetime is one ProfileSidebar. Preserve row objects and ordering through tool and token events.
export function createConversationSelector(renames: ChatRenames) {
  let previous: ConversationState | undefined
  let previousSources: ConversationSources | undefined
  let cursor = -1
  let worktrees = -1
  let rows: Conversation[] = []
  const items = new Map<string, ConversationItem>()
  const indexed = new Map<string, Conversation>()
  const members = new Map<string, Set<string>>()
  return (state: ConversationState, sources: ConversationSources) => {
    const projection = state.agentStatusByPaneKey.projection
    const revision = projection.changeCursor()
    const workspaceRevision = projection.worktreeChanges.cursor()
    if (
      previous === state &&
      previousSources === sources &&
      cursor === revision &&
      worktrees === workspaceRevision
    ) {
      return rows
    }
    const changed =
      previous && previousSources === sources
        ? affectedWorkspaces(state, previous, cursor, worktrees)
        : null
    const next = changed?.size === 0 ? null : conversationRows(state, sources, changed)
    if (next) {
      let reordered = false
      let replaced = false
      const candidates = changed
        ? Array.from(changed).flatMap((id) => [...(members.get(id) ?? [])])
        : items.keys()
      for (const key of candidates) {
        if (next.has(key)) {
          continue
        }
        const item = items.get(key)
        if (item) {
          const bucket = members.get(item.workspaceId)
          bucket?.delete(key)
          if (!bucket?.size) {
            members.delete(item.workspaceId)
          }
        }
        items.delete(key)
        indexed.delete(key)
        reordered = true
      }
      for (let [key, item] of next) {
        const old = items.get(key)
        // Background side chats also publish timestamps on every streaming update.
        if (old?.status === 'working' && item.status === 'working' &&
          !item.tabId && item.kind === 'chat' && old.updatedAt > 0 && item.updatedAt > 0 &&
          old.updatedAt !== item.updatedAt) {
          item = { ...item, updatedAt: old.updatedAt }
        }
        if (old && shallow(old, item)) {
          continue
        }
        if (!old) {
          const bucket = members.get(item.workspaceId) ?? new Set<string>()
          bucket.add(key)
          members.set(item.workspaceId, bucket)
        }
        reordered ||= !old || old.updatedAt !== item.updatedAt || old.pinned !== item.pinned
        replaced = true
        items.set(key, item)
        indexed.set(key, bindConversation(item, renames))
      }
      if (reordered) {
        rows = [...indexed.values()].sort(activityOrder)
      } else if (replaced) {
        rows = rows.map((row) => indexed.get(row.key) ?? row)
      }
    }
    previous = state
    previousSources = sources
    cursor = revision
    worktrees = workspaceRevision
    return rows
  }
}
