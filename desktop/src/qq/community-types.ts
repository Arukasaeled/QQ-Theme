// HTTPS /v1 operations. Never put message content, names or file metadata in push notifications.
type Person = { id: string; name: string }
type Empty = Record<string, never>
type Cursor = { thread: string; membership: string }
type Once = { request: string }
type Page = { before?: number }

export type Chat = Cursor & {
  kind: 'direct' | 'group'
  title: string
  peer: string | null
  owner: string | null
  muted: boolean
  archived: boolean
  unread: number
  read: number
  latest: number
  preview: string
  at: number
}
export type GroupInvite = { id: string; thread: string; owner: string; title: string; name: string; history: boolean; expires: number }
export type Community = { chats: Chat[]; groupInvites: GroupInvite[]; sessionSnapshots?: true }
export type ChatMember = Person & { generation:string; read: number; delivered: number; first: number }
export type ChatFile = { name: string; bytes: number; expires: number; available: boolean }
export type SessionSnapshot = { title: string; rows: { kind: 'human' | 'agent'; body: string }[] }
export type ChatMessage = {
  seq: number; actor: string; name: string; body: string; at: number; request: string | null
  reply: { seq: number; name: string; body: string } | null
  file: ChatFile | null; removed: boolean
  snapshot?: SessionSnapshot | null
}
export type ChatPage = {
  rows: ChatMessage[]; more: boolean; members: ChatMember[]; pending: Person[]
}
export type Visibility = 'private' | 'friends' | 'public'
export type Ability = {
  version: string; source: string; tools: ('read' | 'edit' | 'test')[]; workflow: string
}
export type EntryInput = {
  kind: 'status' | 'result' | 'ability'; body: string; visibility: Visibility
  ability?: Ability
}
export type Entry = Omit<EntryInput, 'ability'> & {
  id: number; actor: string; name: string; at: number; liked: boolean; likes: number
  comments: { id: number; actor: string; name: string; at: number; body: string }[]
  ability: Ability | null
  snapshot?: SessionSnapshot | null
}
export type Space = {
  profile: (Person & { bio: string }) | null
  hidden: string[]
  rows: Entry[]; more: boolean
}

export type CommunityApi = {
  direct: [{ peer: string }, Cursor]
  group: [{ title: string } & Once, Cursor]
  groupinvite: [Cursor & Once & { peer: string; history: boolean }, { id: string }]
  groupanswer: [{ id: string; accept: boolean }, { thread: string }]
  groupremove: [Cursor & { peer: string }, Empty]
  groupleave: [Cursor, Empty]
  groupclose: [Cursor, Empty]
  renamegroup: [Cursor & { title: string }, Empty]
  history: [Cursor & Page & { after?: number }, ChatPage]
  message: [Cursor & Once & {
    body: string; reply?: number; roster?: string
    file?: { name: string; base64: string; seconds: number } // <=300 KiB, 30s..7d
  }, { seq: number }]
  sharechat: [Once & { peer: string; body: string; snapshot: SessionSnapshot }, { thread: string; seq: number }]
  delivered: [Cursor & { seq: number }, { delivered: number }]
  unsend: [Cursor & { seq: number }, Empty]
  usage: [Empty, { messages: number; files: number; bytes: number; posts: number; limit: number }]
  receipt: [Cursor & { seq: number }, { read: number }]
  chatprefs: [Cursor & { muted?: boolean; archived?: boolean }, Empty]
  download: [Cursor & { seq: number }, { name: string; base64: string }]
  withdraw: [Cursor & { seq: number }, Empty] // revoke the attachment only
  bio: [{ bio: string }, Empty]
  space: [Page & { peer?: string; kind?: Entry['kind'] }, Space] // omit peer for feed
  hideposts: [{ peer: string; hidden: boolean }, Empty]
  publish: [EntryInput & Once, { id: number }]
  sharepost: [Once & { visibility: 'friends' | 'private'; body: string; snapshot: SessionSnapshot }, { id: number }]
  unpublish: [{ id: number }, Empty]
  visibility: [{ id: number; visibility: Visibility }, Empty]
  like: [{ id: number; liked: boolean }, Empty]
  comment: [{ id: number; body: string } & Once, { id: number }]
  uncomment: [{ id: number }, Empty]
}
