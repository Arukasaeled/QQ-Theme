import { delegation, clearDelegation } from './qq-delegation'
import { deviceKey } from './qq-device'
import { dialog, Notification, powerMonitor } from 'electron'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { readFile, writeFile, lstat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import WebSocket from 'ws'
import { appWindows } from '../window/app-window-registry'
import { ensureActiveOrcaProfile } from '../orca-profiles/profile-index-store'
import { getProfileUserDataPath } from '../orca-profiles/profile-storage-paths'
import { getOrcaProfileAuthStatusFromProfile } from '../orca-profiles/cloud-auth/profile-cloud-auth-status'
import { getOrcaCloudAuthConfig, isOrcaCloudDevAuthEnabled } from '../orca-profiles/cloud-auth/profile-cloud-auth-config'
import { refreshOrcaCloudCapabilities } from '../orca-profiles/cloud-auth/profile-cloud-client'
import { forceRefreshOrcaCloudSession, runWithFreshOrcaCloudSession } from '../orca-profiles/cloud-session/profile-cloud-session-refresh'
import { callSocial, issueProof, ServiceFailure } from './qq-transport'

export async function pickFolder() {
  const result = await dialog.showOpenDialog({ title: '选择工作区目录', properties: ['openDirectory'] })
  const path = result.filePaths[0]
  if (result.canceled || !path) return null
  // Only inspect a regular HEAD under the folder explicitly selected in the OS dialog.
  // Never execute repository commands or follow .git files to other directories.
  try {
    const root = join(path, '.git')
    const head = join(root, 'HEAD')
    if (!(await lstat(root)).isDirectory()) return { path }
    const info = await lstat(head)
    if (!info.isFile() || info.size > 1024) return { path }
    const ref = (await readFile(head, 'utf8')).trim()
    const branch = ref.match(/^ref: refs\/heads\/(.+)$/)?.[1] ||
      (/^[a-f0-9]{40,64}$/.test(ref) ? ref.slice(0, 10) : null)
    return branch ? { path, git: { repo: basename(path), branch } } : { path }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.warn('[QQ] Git metadata unavailable')
    return { path }
  }
}

type Connection = { token: string; user: string; expires: number; binding: string; ca?: Buffer }
const origin = process.env.QQ_SOCIAL_URL || 'https://127.0.0.1:47437'
const dir = process.env.QQ_SOCIAL_DIR
const paired = process.env.QQ_SOCIAL_MODE === 'device'
const operations = new Set([
  'resume','remember','pair','unpair','deviceinfo','newdevice',
  'tasklocal','taskoffer','taskget','taskact','taskresult','taskapply','taskfinish',
  'direct','group','groupinvite','groupanswer','groupremove','groupleave','groupclose','renamegroup',
  'history','message','delivered','unsend','usage','receipt','chatprefs','download','withdraw','savefile','bio','space','hideposts','publish',
  'sharechat','sharepost','unpublish','visibility','like','comment','uncomment',
  'state', 'profile', 'search', 'request', 'answer', 'note', 'block', 'unblock', 'delete', 'erase',
  'create', 'invite', 'respond', 'read', 'post', 'revoke', 'leave', 'close', 'role'])
let session: Connection | undefined
let connecting: Promise<Connection> | undefined
let socket: WebSocket | undefined
let timer: NodeJS.Timeout | undefined
let retry = 0
let epoch = 0
let enabled = ''
let expectedUser: string | undefined
// A destructive operation in one window must exclude concurrent requests from
// every other window on that binding, even across an explicit disconnect.
const erasing = new Set<string>()
const notified = new Map<string, number>()

// Never include text or contact names in Windows' notification history.
function backgroundNotice(value: unknown) {
  const chats = (value as { chats?: {thread:string;latest:number;muted:boolean;unread:number}[] }).chats
  if (!Array.isArray(chats)) return
  let incoming = false
  for (const chat of chats) {
    const previous = notified.get(chat.thread) ?? 0
    if (chat.latest <= previous) continue
    notified.set(chat.thread,chat.latest)
    if (!chat.muted && chat.unread) incoming = true
  }
  if (!incoming || !Notification.isSupported()) return
  const windows = [...appWindows()].filter(entry => entry.trust === 'full' && !entry.window.isDestroyed())
  if (!windows.length || windows.some(entry => entry.window.isFocused())) return
  const notice = new Notification({ title: 'Orca QQ', body: '你有新的好友或群聊消息', silent: true })
  notice.once('click', () => {
    const target = windows[0]?.window
    if (target && !target.isDestroyed()) { target.show(); target.focus() }
  })
  notice.show()
}

function changed() {
  for (const { trust, window } of appWindows()) {
    if (trust === 'full' && !window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send('qq:changed')
  }
}

function account() {
  const path = getProfileUserDataPath()
  const active = ensureActiveOrcaProfile(path)
  const auth = getOrcaProfileAuthStatusFromProfile(active, path)
  if (auth.state !== 'connected' || !auth.cloud || auth.managedGate?.blocked ||
      auth.persistence !== 'encrypted' || isOrcaCloudDevAuthEnabled()) return null
  const { userId, cloudProfileId } = auth.cloud
  return { path, active, userId, cloudProfileId, binding: JSON.stringify([active.profile.id, userId, cloudProfileId]) }
}
type Account = NonNullable<ReturnType<typeof account>>

// Opt-in is local to the Profile, official identity, trust mode and exact server origin.
// Never cache a session or proof to reconnect.
function preference(current: Account) {
  const id = createHash('sha256').update(JSON.stringify([origin, paired, current.binding])).digest('hex')
  return join(current.path, 'qq-resume-' + id)
}

function rememberedUser(current: Account) {
  const file = preference(current)
  if (!existsSync(file)) return undefined
  const id = readFileSync(file, 'utf8')
  // A legacy boolean opt-in has no identity to restore. Require manual consent.
  return /^[a-f0-9]{18}$/.test(id) ? id : undefined
}

function disconnect() {
  clearDelegation()
  notified.clear()
  epoch++
  const old = session
  session = undefined
  connecting = undefined
  enabled = ''
  expectedUser = undefined
  clearTimeout(timer)
  const previous = socket
  socket = undefined
  previous?.terminate()
  retry = 0
  // Local access stops immediately. An unreachable server also enforces a short absolute expiry.
  if (old) void callSocial(origin, old.ca, old.token, 'logout', {}).catch(() => console.warn('[QQ] Logout not confirmed'))
}

function listen(connection: Connection) {
  if (connection !== session || connection.expires <= Date.now()) return
  const ws = new WebSocket(origin.replace(/^https:/, 'wss:') + '/v1/live', {
    headers: { Authorization: 'Bearer ' + connection.token }, ca: connection.ca, rejectUnauthorized: true,
    maxPayload: 128, handshakeTimeout: 8000, followRedirects: false, perMessageDeflate: false
  })
  socket = ws
  let last = ''
  let ping = Date.now()
  let checked = ping
  const status = () => {
    if (socket !== ws) return
    if (account()?.binding !== connection.binding) {
      disconnect()
      changed()
      return
    }
    if (Date.now() - ping > 50000 || connection.expires <= Date.now()) return ws.terminate()
    if (ws.readyState === WebSocket.OPEN && Date.now() - checked >= 20000) {
      ws.send('ping')
      checked = Date.now()
    }
    const next = powerMonitor.getSystemIdleTime() >= 300 ? 'away' : 'online'
    if (next !== last && ws.readyState === WebSocket.OPEN) {
      ws.send(next)
      last = next
    }
  }
  const heartbeat = setInterval(status, 5000)
  ws.on('ping', () => { ping = Date.now() })
  ws.on('open', () => { if (socket === ws) { retry = 0; status(); changed() } })
  ws.on('message', value => {
    if (ws !== socket) return
    if (value.toString() === 'pong') ping = Date.now()
    if (value.toString() === 'changed') changed()
  })
  ws.on('error', () => ws.terminate())
  ws.once('close', () => {
    clearInterval(heartbeat)
    if (ws !== socket) return
    socket = undefined
    changed()
    timer = setTimeout(() => listen(connection), Math.min(30000, 1000 * 2 ** retry++) + Math.random() * 450)
  })
}

async function connect(current: Account, generation: number, resume?: string): Promise<Connection> {
  if (!dir || new URL(origin).origin !== origin || !origin.startsWith('https://')) throw Error('config')
  const ca = process.env.QQ_SOCIAL_SYSTEM_CA === '1' ? undefined : await readFile(join(dir, 'server.pem'))
  const config = getOrcaCloudAuthConfig()
  const official = getOrcaCloudAuthConfig({}, true, false)
  if (!config.configured || !official.configured || config.config.capabilitiesEndpoint !== official.config.capabilitiesEndpoint ||
      config.config.refreshEndpoint !== official.config.refreshEndpoint || config.config.sessionEndpoint !== official.config.sessionEndpoint ||
      config.config.authorizeEndpoint !== official.config.authorizeEndpoint) throw Error('identity')
  const pinned = official.config
  const verified = await runWithFreshOrcaCloudSession(pinned, current.active, current.path, async cloud => {
    const result = await refreshOrcaCloudCapabilities(pinned, cloud)
    if (result.cloud) return result.cloud
    // A capabilities-only reply has no subject. Only the host owns token rotation.
    const rotated = await forceRefreshOrcaCloudSession(pinned, current.active, current.path, cloud)
    return rotated.status === 'found' ? rotated.session.identity : undefined
  })
  if (verified.status !== 'ok' || verified.value?.userId !== current.userId ||
    verified.value?.cloudProfileId !== current.cloudProfileId || generation !== epoch ||
    account()?.binding !== current.binding) throw Error('identity')
  const credentials = paired ? deviceKey(current.path, current.binding, origin)
    : { key: await readFile(join(dir, 'issuer.key')), device: undefined }
  if (generation !== epoch || account()?.binding !== current.binding) throw Error('identity')
  const proof = issueProof(verified.value.userId, origin, credentials.key, paired, resume)
  const result = await callSocial(origin, ca, null, 'login', { proof, device: credentials.device }) as Connection
  if (generation !== epoch || account()?.binding !== current.binding) {
    if (result?.token) void callSocial(origin, ca, result.token, 'logout', {}).catch(() => console.warn('[QQ] Stale login logout not confirmed'))
    throw Error('identity')
  }
  if (!result.token || !/^[a-f0-9]{18}$/.test(result.user) || (resume && result.user !== resume) ||
      !(result.expires > Date.now())) throw Error('protocol')
  expectedUser = result.user
  const connection = { ...result, binding: current.binding, ca }
  session = connection
  socket?.terminate()
  clearTimeout(timer)
  listen(connection)
  return connection
}

export async function social(action: unknown, data: unknown, retryState = true): Promise<{
  ok?: boolean; value?: unknown; live?: boolean; error?: string
}> {
  const input = data as { as?: string; payload?: unknown } | undefined
  if (action === 'disconnect') {
    const who = account()
    if (input?.as && (expectedUser !== input.as || enabled !== who?.binding)) return { error: 'identity' }
    disconnect()
    changed()
    if (who) {
      try { rmSync(preference(who), { force: true }) }
      catch { return { error: 'preference' } }
    }
    return { ok: true }
  }
  if (!dir) return { error: 'config' }
  if (typeof action !== 'string' || !operations.has(action) && action !== 'connect') return { error: 'invalid' }
  const current = account()
  if (enabled && enabled !== current?.binding) disconnect()
  if (!current) return { error: 'identity' }
  if (erasing.has(current.binding)) return { error: 'erasing' }
  if (action === 'deviceinfo' || action === 'newdevice') {
    if (!paired) return { ok: true, value: null }
    try {
      if (action === 'newdevice') disconnect()
      const { device } = deviceKey(current.path, current.binding, origin, action === 'newdevice')
      return { ok: true, value: device }
    } catch { return { error:'identity' } }
  }
  if (action === 'resume') {
    let remembered: string | undefined
    try { remembered = rememberedUser(current) } catch { return { error: 'preference' } }
    if (!remembered) return enabled === current.binding ? social('state', data) : { error: 'inactive' }
    if (!enabled) expectedUser = remembered
    action = 'connect'
  }
  if (action === 'connect') enabled = current.binding
  if (!enabled || typeof action !== 'string') return { error: 'inactive' }
  const readOnly = ['connect','state','read','search','history','download','space','taskget','usage'].includes(action)
  let sent = false
  let attempted: Connection | undefined
  const generation = epoch
  try {
    if (!session || session.expires <= Date.now() + 5000) {
      const auth = connecting ??= connect(current, epoch, expectedUser)
      try { await auth } finally { if (auth === connecting) connecting = undefined }
    }
    const live = attempted = session
    if (generation !== epoch || !live || live.binding !== current.binding || account()?.binding !== current.binding) throw Error('identity')
    if (erasing.has(current.binding)) return { error: 'erasing' }
    if (action !== 'connect' && action !== 'state' && live.user !== input?.as) throw Error('identity')
    if (action === 'remember') {
      if (typeof input?.payload !== 'boolean') return { error: 'invalid' }
      try {
        const file = preference(current)
        if (!input.payload) rmSync(file, { force: true })
        else writeFileSync(file, live.user, { mode: 0o600 })
        changed()
        return { ok: true, value: rememberedUser(current) === live.user }
      } catch { return { error: 'preference' } }
    }
    if (action === 'savefile') {
      const get = () => callSocial(origin, live.ca, live.token, 'download', input?.payload) as Promise<{name:string;base64:string}>
      const offered = await get()
      if (session !== live || erasing.has(live.binding) || account()?.binding !== live.binding) throw Error('identity')
      const name = basename(offered.name).replace(/[^\p{L}\p{N}_. -]/gu,'_').slice(0,100)
      const target = await dialog.showSaveDialog({
        title: '保存好友附件 · 仅选择新文件，打开前确认来源',
        defaultPath: 'QQ-' + name + (/\.(?:png|jpg|jpeg|webp|gif|txt|json|pdf)$/i.test(name) ? '' : '.download')
      })
      if (target.canceled || !target.filePath) return {ok:true,value:false}
      // Permission may have been revoked while the native picker was open.
      if (session !== live || erasing.has(live.binding) || account()?.binding !== live.binding) throw Error('identity')
      const currentFile = await get()
      if (session !== live || erasing.has(live.binding) || account()?.binding !== live.binding) throw Error('identity')
      if (currentFile.base64.length > 409600 || currentFile.name !== offered.name) throw Error('protocol')
      try { await writeFile(target.filePath, Buffer.from(currentFile.base64,'base64'), {flag:'wx'}) }
      catch { return {error:'save_failed'} }
      return {ok:true,value:true}
    }
    if (action === 'tasklocal') {
      return await delegation(live.user, input?.payload,
        (op, payload) => social(op, { as: live.user, payload }),
        () => session === live && !erasing.has(live.binding) && account()?.binding === live.binding)
    }
    if (action === 'erase') erasing.add(current.binding)
    sent = true
    const value = await callSocial(origin, live.ca, live.token, action === 'connect' ? 'state' : action, input?.payload)
    if (session !== live || account()?.binding !== current.binding) throw Error('identity')
    if (action !== 'erase' && erasing.has(current.binding)) return { error: readOnly ? 'erasing' : 'unknown' }
    if (action === 'state' || action === 'connect') {
      if (!value || typeof value !== 'object' || (value as {me?: {id?: string}}).me?.id !== live.user) {
        disconnect()
        changed()
        return { error: 'protocol' }
      }
      Object.assign(value, { remember: rememberedUser(current) === live.user })
      backgroundNotice(value)
    }
    if (action === 'erase') {
      if ((value as {erased?: boolean} | null)?.erased !== true) throw Error('protocol')
      disconnect()
      changed()
      try { rmSync(preference(current), { force: true }) }
      catch { console.warn('[QQ] Could not remove the obsolete reconnect preference') }
    }
    return { ok: true, value, live: socket?.readyState === WebSocket.OPEN }
  } catch (error) {
    if (generation !== epoch || account()?.binding !== current.binding ||
        (attempted && session !== attempted)) return { error: sent && !readOnly ? 'unknown' : 'identity' }
    if (action !== 'erase' && erasing.has(current.binding)) return { error: readOnly ? 'erasing' : 'unknown' }
    if (error instanceof ServiceFailure) {
      if (['identity_changed','unpaired'].includes(error.message) && enabled === current.binding &&
          (!attempted || session === attempted)) {
        disconnect()
        changed()
        try { rmSync(preference(current), { force: true }) }
        catch { console.warn('[QQ] Could not remove the obsolete reconnect preference') }
        return { error: error.message }
      }
      if (error.status === 401 && attempted && session === attempted) {
        session = undefined
        socket?.terminate()
        socket = undefined
      }
      // A restart loses volatile login sessions. Only repeat a read, never replay a write.
      if (error.message === 'sign_in' && retryState && (action === 'state' || action === 'connect') &&
          enabled === current.binding && account()?.binding === current.binding) return social('state', data, false)
      return { error: error.message }
    }
    if (sent && !readOnly) return { error: 'unknown' }
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { error: 'config' }
    if (error instanceof Error && ['config','identity','protocol'].includes(error.message)) return { error: error.message }
    return { error: 'offline' }
  } finally {
    if (action === 'erase' && sent) {
      erasing.delete(current.binding)
      if (generation === epoch) changed()
    }
  }
}
