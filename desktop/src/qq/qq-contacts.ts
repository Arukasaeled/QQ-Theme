import type { Conversation, ConversationItem } from './conversation-service'
import type { Display } from './conversation-displays'

// Keep identity independent of the tab, the provider's resume id and any user-facing label.
export function qqContactId(host: string, workspace: string, agent?: string, botId?: string) {
  if (botId) return JSON.stringify([host, 'bot-contact', botId])
  if (agent) return JSON.stringify([host, workspace, 'agent-contact', agent])
  return undefined
}

export function contactOf(row: ConversationItem) {
  if (row.room || row.kind === 'terminal') return undefined
  return qqContactId(row.hostId, row.workspaceId, row.chatTitleAgent ?? row.agent, row.bot?.id)
}

export type QQContact = {
  id: string
  name: string
  avatar?: string | null
  project?: string
  sessions: Conversation[]
  latest: Conversation
}

export function qqContacts(rows: readonly Conversation[], displays: Record<string, Display>) {
  const contacts = new Map<string, QQContact>()
  for (const row of rows) {
    const id = contactOf(row)
    if (!id) continue
    let contact = contacts.get(id)
    if (!contact) {
      const display = displays[id]
      contact = {
        id, name: display?.name || row.name, avatar: display?.avatar, project: display?.project,
        sessions: [], latest: row
      }
      contacts.set(id, contact)
    }
    if (row.sessionId) contact.sessions.push(row)
    if (row.updatedAt > contact.latest.updatedAt) contact.latest = row
  }
  for (const contact of contacts.values()) {
    contact.sessions.sort((a, b) => b.updatedAt - a.updatedAt)
  }
  return [...contacts.values()].sort((a, b) => b.latest.updatedAt - a.latest.updatedAt)
}

export function sessionDisplays(rows: readonly Conversation[], displays: Record<string, Display>) {
  if (!Object.keys(displays).length) return displays
  const result: Record<string, Display> = {}
  for (const row of rows) {
    const id = contactOf(row)
    const display = (id && displays[id]) || displays[row.key]
    if (display) result[row.key] = display
  }
  return result
}
