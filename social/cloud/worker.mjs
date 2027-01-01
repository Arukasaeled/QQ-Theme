import { DurableObject } from 'cloudflare:workers'
import { createHash, createPublicKey, randomBytes } from 'node:crypto'
import { Buffer } from 'node:buffer'
import { createStore, Rejected, requireValue } from '../core.mjs'
import { authenticate } from '../authenticate.mjs'
import { connect } from './sql.mjs'

const maxBody = 512 * 1024
const digest = text => createHash('sha256').update(text).digest('base64url')
const json = (status, data) => Response.json(data, {
  status, headers: {
    'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
    ...([429, 503].includes(status) ? { 'retry-after': '60' } : {})
  }
})
const unavailable = () => json(503, { error: 'unavailable' })
const notFound = () => json(404, { error: 'not_found' })

// One authority per deployment. Never derive the DO name or proof audience from
// untrusted request fields. No network-facing administration or snapshot route.
export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (url.protocol !== 'https:' || url.origin !== env.QQ_AUDIENCE ||
        !/^[A-Za-z0-9_-]{59}$/.test(env.QQ_ISSUER_SPKI || '')) return unavailable()
    if (url.search || request.headers.has('origin')) return notFound()
    const live = url.pathname === '/v1/live' && request.method === 'GET' &&
      request.headers.get('upgrade')?.toLowerCase() === 'websocket'
    const health = url.pathname === '/health' && request.method === 'GET'
    if (!live && !health && (request.method !== 'POST' || !/^\/v1\/[a-z]+$/.test(url.pathname))) return notFound()
    try {
      return await env.DIRECTORY.getByName('social').fetch(request)
    } catch {
      // Includes DO Free limits that reject starting the object.
      return unavailable()
    }
  }
}

export class SocialDirectory extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    this.issuer = createPublicKey({ key: Buffer.from(env.QQ_ISSUER_SPKI, 'base64url'), format: 'der', type: 'spki' })
    if (this.issuer.asymmetricKeyType !== 'ed25519') throw Error('Invalid public issuer')
    this.db = connect(ctx.storage)
    this.store = createStore(this.db)
    // A DO can hibernate while sockets remain open. Attachments contain neither
    // bearer tokens nor messages. Rotation changes the namespace for session IDs.
    this.namespace = digest(env.QQ_ISSUER_SPKI + ' ' + env.QQ_AUDIENCE)
  }

  #session(id) {
    const entry = this.db.one('SELECT user,device FROM qq_access WHERE id=? AND expires>?', id, Date.now())
    return entry && this.store.isActive(entry.user, entry.device) ? entry : null
  }

  #limit(id, cap) {
    const now = Date.now()
    const { changes } = this.db.run(`INSERT INTO qq_limits(id,until,hits) VALUES(?,?,1)
      ON CONFLICT(id) DO UPDATE SET
        hits=CASE WHEN until<=? THEN 1 ELSE hits+1 END,
        until=CASE WHEN until<=? THEN excluded.until ELSE until END
      WHERE hits<? OR until<=?`, id, now + 60000, now, now, cap, now)
    requireValue(changes, 'rate_limit', 429)
  }

  #sweep() {
    const now = Date.now()
    if (this.db.one('SELECT next FROM qq_maintenance WHERE id=1').next > now) return
    this.db.run('DELETE FROM qq_access WHERE expires<=?', now)
    this.db.run('DELETE FROM qq_limits WHERE until<=?', now)
    this.#notify(this.store.sweep())
    for (const ws of this.ctx.getWebSockets()) this.#activeSocket(ws)
    this.db.run('UPDATE qq_maintenance SET next=? WHERE id=1', now + 60000)
  }

  #activeSocket(ws) {
    if (ws.readyState !== WebSocket.OPEN) return null
    const meta = ws.deserializeAttachment()
    if (meta && meta.namespace === this.namespace && this.#session(meta.id)) return meta
    ws.close(1008, 'sign_in')
    return null
  }

  #notify(users) {
    for (const user of users) {
      for (const ws of this.ctx.getWebSockets(user)) {
        if (!this.#activeSocket(ws)) continue
        // A late socket failure must not turn an already committed write into
        // a failed HTTP operation. The desktop also refreshes after reconnect.
        try { ws.send('changed') }
        catch { ws.close(1011) }
      }
    }
  }

  #presence(user) {
    let result = 'offline'
    for (const ws of this.ctx.getWebSockets(user)) {
      const meta = this.#activeSocket(ws)
      if (!meta) continue
      if (!meta.away) return 'online'
      result = 'away'
    }
    return result
  }

  #upgrade(id, user) {
    this.#limit('ws:' + user, 60)
    const [client, server] = Object.values(new WebSocketPair())
    this.ctx.acceptWebSocket(server, [user])
    server.serializeAttachment({ user, id, namespace: this.namespace, away: false })
    this.#notify(this.store.peers(user))
    return new Response(null, { status: 101, webSocket: client })
  }

  webSocketMessage(ws, text) {
    const meta = this.#activeSocket(ws)
    if (!meta) return
    if (text === 'ping') return ws.send('pong')
    if (text !== 'online' && text !== 'away') return ws.close(1008)
    const away = text === 'away'
    if (meta.away !== away) {
      ws.serializeAttachment({ ...meta, away })
      this.#notify(this.store.peers(meta.user))
    }
  }

  webSocketClose(ws) {
    const meta = ws.deserializeAttachment()
    if (meta) this.#notify(this.store.peers(meta.user))
  }

  webSocketError(ws) {
    ws.close(1011)
  }

  async fetch(request) {
    try {
      const url = new URL(request.url)
      if (url.pathname === '/health') return json(200, { service: 'orca-qq', version: 1 })
      const action = url.pathname.slice(4)
      const auth = request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)
      const id = auth && digest(this.namespace + auth[1])
      if (action === 'login') {
        const ip = request.headers.get('cf-connecting-ip') || 'local'
        this.#limit('login:' + digest(ip), 60)
      } else {
        const entry = id && this.#session(id)
        requireValue(entry, 'sign_in', 401)
        if (action === 'live' && request.method === 'GET') return this.#upgrade(id, entry.user)
        if (action === 'search' || action === 'request') this.#limit(entry.user + ':' + action, 30)
        this.#limit(entry.user, 600)
      }
      requireValue(request.headers.get('content-type') === 'application/json', 'json_only', 415)
      // Bound the actual stream, including chunked requests. Rejecting a small
      // overrun from Content-Length alone can truncate the 413 on loopback.
      const chunks = []
      let size = 0
      for await (const chunk of request.body ?? []) {
        size += chunk.byteLength
        requireValue(size <= maxBody, 'too_large', 413)
        chunks.push(chunk)
      }
      let data
      try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')) }
      catch { throw new Rejected('invalid', 400) }
      this.#sweep()
      if (action === 'login') {
        const device = data?.device ?? null
        const { sub, nonce, exp, resume } = authenticate(data?.proof, this.issuer, this.env.QQ_AUDIENCE, device)
        const user = this.store.identify(sub, nonce, exp, device, resume)
        const token = randomBytes(32).toString('base64url')
        const expires = Date.now() + 15 * 60000
        this.db.run('INSERT INTO qq_access VALUES(?,?,?,?)', digest(this.namespace + token), user, device, expires)
        return json(200, { token, user, expires, device })
      }
      // Reading the body yielded. Re-check the grant before touching domain data.
      const session = this.#session(id)
      requireValue(session, 'sign_in', 401)
      const { user, device } = session
      if (action === 'logout') {
        this.db.run('DELETE FROM qq_access WHERE id=?', id)
        for (const ws of this.ctx.getWebSockets(user)) this.#activeSocket(ws)
        return json(200, {})
      }
      const { value, notify } = this.store.dispatch(user, action, data, device)
      if (action === 'erase') {
        // The identity row is gone after the committed transaction. Remove
        // every Durable Object bearer grant and close live sockets now so a
        // deleted account cannot wait for the next maintenance sweep.
        this.db.run('DELETE FROM qq_access WHERE user=?', user)
        for (const ws of this.ctx.getWebSockets(user)) ws.close(1008, 'erased')
      } else if (action === 'unpair') this.db.run('DELETE FROM qq_access WHERE device=? AND user=?', data.device, user)
      if (action === 'state') for (const friend of value.friends) friend.presence = this.#presence(friend.id)
      this.#notify(notify)
      return json(200, value)
    } catch (error) {
      if (error instanceof Rejected) return json(error.status, { error: error.message })
      console.error('Social request failed', error.name)
      return unavailable()
    }
  }
}
