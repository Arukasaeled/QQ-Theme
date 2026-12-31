import { dialog, powerMonitor } from 'electron'
import { readFile, lstat } from 'node:fs/promises'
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
const operations = new Set(['state', 'profile', 'search', 'request', 'answer', 'note', 'block', 'unblock', 'delete',
  'create', 'invite', 'respond', 'read', 'post', 'revoke', 'leave', 'close', 'role'])
let session: Connection | undefined
let connecting: Promise<Connection> | undefined
let socket: WebSocket | undefined
let timer: NodeJS.Timeout | undefined
let retry = 0
let epoch = 0
let enabled = ''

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

function disconnect() {
  epoch++
  const old = session
  session = undefined
  connecting = undefined
  enabled = ''
  clearTimeout(timer)
  socket?.terminate()
  socket = undefined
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
  const status = () => {
    if (socket !== ws) return
    if (account()?.binding !== connection.binding) {
      disconnect()
      changed()
      return
    }
    if (Date.now() - ping > 50000 || connection.expires <= Date.now()) return ws.terminate()
    const next = powerMonitor.getSystemIdleTime() >= 300 ? 'away' : 'online'
    if (next !== last && ws.readyState === WebSocket.OPEN) {
      ws.send(next)
      last = next
    }
  }
  const heartbeat = setInterval(status, 5000)
  ws.on('ping', () => { ping = Date.now() })
  ws.on('open', () => { retry = 0; status(); changed() })
  ws.on('message', () => { if (ws === socket) changed() })
  ws.on('error', () => ws.terminate())
  ws.once('close', () => {
    clearInterval(heartbeat)
    if (ws !== socket) return
    socket = undefined
    changed()
    timer = setTimeout(() => listen(connection), Math.min(30000, 1000 * 2 ** retry++) + Math.random() * 450)
  })
}

async function connect(current: Account, generation: number): Promise<Connection> {
  if (!dir || new URL(origin).origin !== origin || !origin.startsWith('https://')) throw Error('config')
  const [key, ca] = await Promise.all([
    readFile(join(dir, 'issuer.key')),
    process.env.QQ_SOCIAL_SYSTEM_CA === '1' ? undefined : readFile(join(dir, 'server.pem'))
  ])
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
  const proof = issueProof(verified.value.userId, origin, key)
  const result = await callSocial(origin, ca, null, 'login', { proof }) as Connection
  if (generation !== epoch || account()?.binding !== current.binding) throw Error('identity')
  if (!result.token || !result.user || !(result.expires > Date.now())) throw Error('protocol')
  const connection = { ...result, binding: current.binding, ca }
  session = connection
  socket?.terminate()
  clearTimeout(timer)
  listen(connection)
  return connection
}

export async function social(action: unknown, data: unknown) {
  if (action === 'disconnect') {
    disconnect()
    changed()
    return { ok: true }
  }
  if (!dir) return { error: 'config' }
  if (typeof action !== 'string' || !operations.has(action) && action !== 'connect') return { error: 'invalid' }
  const current = account()
  if (enabled && enabled !== current?.binding) disconnect()
  if (!current) return { error: 'identity' }
  if (action === 'connect') enabled = current.binding
  if (!enabled) return { error: 'inactive' }
  const readOnly = ['connect','state','read','search'].includes(action)
  let sent = false
  try {
    if (!session || session.expires <= Date.now() + 5000) {
      const auth = connecting ??= connect(current, epoch)
      try { await auth } finally { if (auth === connecting) connecting = undefined }
    }
    const live = session
    if (!live || live.binding !== current.binding || account()?.binding !== current.binding) throw Error('identity')
    const input = data as { as?: string; payload?: unknown } | undefined
    if (action !== 'connect' && action !== 'state' && live.user !== input?.as) throw Error('identity')
    sent = true
    const value = await callSocial(origin, live.ca, live.token, action === 'connect' ? 'state' : action, input?.payload)
    if (session !== live || account()?.binding !== current.binding) throw Error('identity')
    return { ok: true, value, live: socket?.readyState === WebSocket.OPEN }
  } catch (error) {
    if (error instanceof ServiceFailure) {
      if (error.status === 401 && sent) {
        session = undefined
        socket?.terminate()
        socket = undefined
      }
      return { error: error.message }
    }
    if (sent && !readOnly) return { error: 'unknown' }
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { error: 'config' }
    if (error instanceof Error && ['config','identity','protocol'].includes(error.message)) return { error: error.message }
    return { error: 'offline' }
  }
}
