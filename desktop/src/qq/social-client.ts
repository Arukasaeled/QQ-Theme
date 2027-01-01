import type { SharedText } from './share-projection'
export const chatEvent = 'qq:open-chat'
export function openChat(thread: string) {
  window.dispatchEvent(new CustomEvent(chatEvent, { detail: thread }))
}
export const socialEvent = 'qq:social-open'
export const roles = ['Viewer','Commenter','Collaborator','Operator'] as const
export const labels = { Viewer:'只读', Commenter:'评论', Collaborator:'协作发言', Operator:'任务管理', Owner:'所有者' }
export type Role = keyof typeof labels
export type Person = { id: string; name: string }
export type Friend = Person & { note: string; category: string; presence: 'online' | 'away' | 'offline' }
export type Room = { membership: string | null; id: string; title: string; name: string; role: Role; owner: string; expires: number }
export type Feed = import('./community-types').Community & {
  tasks: import('./delegation-types').TaskSummary[]
  remember?: boolean
  paired: boolean
  devices: {device:string;label:string;issued:number;expires:number;lastSeen:number|null;revoked:number|null;active:boolean;current:boolean}[]
  me: Person; friends: Friend[]; blocked: Person[]; rooms: Room[]
  requests: { id: string; sender: string; recipient: string; name: string }[]
  invitations: (Omit<Room,'membership'> & { room: string; first: number })[]
}
export type RoomEvent = { seq: number; actor: string; name: string; kind: string; body: string; at: number }
export type Detail = {
  grant: Room
  rows: RoomEvent[]
  members: (Person & { role: Role })[]
  pending: (Person & { role: Role })[]
  more: boolean
}
export type Source = { local: string; title: string; status: string; rows: SharedText[] }
export type SocialPage = 'chats' | 'people' | 'inbox' | 'space' | 'rooms' | 'tasks' | 'capabilities' | 'send' | 'devices'
export type SocialOpenRequest = { source?: Source; page?: SocialPage; thread?: string }
export function openSocial(request?: SocialOpenRequest) {
  window.dispatchEvent(new CustomEvent(socialEvent, { detail: request }))
}

export const explanations: Record<string,string> = {
  erasing: '正在删除好友服务账号，请等待处理完成。',
  managed_only: '只有受管端可以执行此操作。',
  confirmation_required: '请输入本人的完整好友 ID。',
  write_in_progress: '委托原件正在写入，请先等待写入结束并核对结果。',
  identity_changed: '原好友身份已失效。请手动连接，确认是否重新加入。',
  preference: '无法保存自动连接偏好，请检查本机 Profile 写入权限。',
  unpaired: '此设备尚未获准或授权已失效。请在受管端核对公钥并配对。',
  device_exists: '此公钥已登记。如需重新配对，请在目标设备生成新公钥。',
  save_failed: '保存失败，请选择尚不存在的文件名和可写目录。',
  device_limit: '有效设备已满 10 台，请先撤销旧设备。',
  expired: '内容或授权已过期。',
  protocol: '服务响应不兼容，请核对桌面与服务版本。',
  config: '尚未配置好友服务。请设置 QQ_SOCIAL_DIR 并启动本地 HTTPS 服务。',
  inactive: '连接后使用已登录的 Orca 账号验证身份。好友只能看到你的好友 ID 和公开名称。',
  identity: '请先登录 Orca 账号。需要通过官方身份验证、系统加密与组织策略检查。',
  offline: '连接失败。请检查本机服务、TLS 证书与 Orca 网络，随后重试。',
  denied: '权限已失效，或当前角色不允许此操作。',
  unknown: '未收到操作回执，结果未知。请先刷新核对。',
  invalid_proof: '身份签发方、时钟或服务地址不匹配。',
  sign_in: '连接已过期，请重新连接。',
  not_found: '未找到可添加的用户。请核对好友 ID。',
  incoming_request: '对方已发来申请，请在通知中处理。',
  already_friends: '对方已经是你的好友。',
  already_member: '对方已加入此会话。',
  rate_limit: '操作过于频繁，请稍后重试。',
  too_large: '内容过长，请减少共享的消息数量。',
  conflict: '内容或权限已改变，请刷新后核对。',
  invalid: '请核对输入内容。'
}
export async function send<T>(action: string, as?: string, payload?: unknown) {
  if (!window.api?.qq) throw Error('config')
  const response = await window.api.qq.social(action, { as, payload }) as { ok?: boolean; value: T; error?: string; live: boolean }
  if (!response.ok) throw Error(response.error || 'offline')
  return response
}
export function failure(error: unknown) {
  return error instanceof Error && explanations[error.message] || explanations.offline
}

export function invitationId(text: string) {
  return text.trim().match(/^(?:orca-qq:\/\/friend\/)?([a-f0-9]{18})$/i)?.[1]?.toLowerCase()
}

export function cursor(chat: import('./community-types').Chat) {
  return { thread: chat.thread, membership: chat.membership }
}
export async function community<K extends keyof import('./community-types').CommunityApi>(
  feed: Feed, action: K, data: import('./community-types').CommunityApi[K][0]
) {
  return (await send<import('./community-types').CommunityApi[K][1]>(action,feed.me.id,data)).value
}
export function pendingTasks(feed: Feed) {
  return (feed.tasks ?? []).filter(t => (t.assignee === feed.me.id && t.status === 'offered') ||
    (t.owner === feed.me.id && t.status === 'submitted'))
}
export function inboxCount(feed: Feed) {
  return feed.invitations.length + feed.requests.filter(r => r.recipient === feed.me.id).length + feed.groupInvites.length
}
