import { createServer } from 'node:https'
import { readFileSync } from 'node:fs'
import { createPublicKey, randomBytes } from 'node:crypto'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { WebSocketServer, WebSocket } from 'ws'
import { openStore, Rejected, requireValue } from './store.mjs'

import { authenticate } from './authenticate.mjs'

async function readBody(req) {
  requireValue(req.headers['content-type']==='application/json','json_only',415)
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    requireValue(size<=512*1024,'too_large',413)
    chunks.push(chunk)
  }
  try { return JSON.parse(Buffer.concat(chunks).toString()) }
  catch { throw new Rejected('invalid',400) }
}

export function createSocial({ database, key, cert, issuer, audience }) {
  const publicKey = createPublicKey(issuer)
  requireValue(publicKey.asymmetricKeyType === 'ed25519' && new URL(audience).protocol==='https:' &&
    new URL(audience).origin===audience, 'invalid_server_config')
  const store = openStore(database)
  const sessions = new Map()
  const sockets = new WebSocketServer({ noServer:true, maxPayload:128, perMessageDeflate:false })
  const limits = new Map()
  const validSession = req => {
    const key = req.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1]
    const session = sessions.get(key)
    requireValue(session && session.expires>Date.now(),'sign_in',401)
    requireValue(store.isActive(session.user,session.device),'unpaired',401)
    return session
  }
  function notify(ids) {
    for (const ws of sockets.clients) {
      if (ws.readyState===WebSocket.OPEN && ws.session.expires>Date.now() && ids.has(ws.session.user) && store.isActive(ws.session.user,ws.session.device)) {
        if (ws.bufferedAmount > 4096) ws.terminate()
        else ws.send('changed')
      }
    }
  }
  function presence(id) {
    let result = 'offline'
    for (const ws of sockets.clients) {
      if (ws.readyState===WebSocket.OPEN && ws.session.user===id && ws.session.expires>Date.now()) {
        if (!ws.away) return 'online'
        result = 'away'
      }
    }
    return result
  }
  function friendsChanged(user) {
    notify(new Set(store.peers(user)))
  }
  function limit(id, cap) {
    const slot = limits.get(id)
    if (!slot || slot.until<Date.now()) limits.set(id,{ count:1, until:Date.now()+60000 })
    else requireValue(++slot.count<=cap,'rate_limit',429)
  }
  const server = createServer({ key, cert, minVersion:'TLSv1.2', requestTimeout:15000, headersTimeout:10000 }, async (req,res) => {
    const send = (code, data) => {
      res.writeHead(code, { 'Content-Type':'application/json', 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff' })
      res.end(JSON.stringify(data))
    }
    try {
      if (req.url==='/health' && req.method==='GET') return send(200,{ service:'orca-qq', version:1 })
      requireValue(req.method==='POST' && !req.headers.origin && /^\/v1\/[a-z]+$/.test(req.url),'not_found',404)
      const action = req.url.slice(4)
      if (action==='login') {
        limit('login:'+req.socket.remoteAddress,60)
        const proof = await readBody(req)
        const { sub,nonce,exp,resume } = authenticate(proof?.proof, publicKey, audience, proof?.device)
        const device = proof.device ?? null
        const user = store.identify(sub,nonce,exp,device,resume)
        const token = randomBytes(32).toString('base64url')
        const expires = Date.now()+15*60000
        sessions.set(token,{ user,expires,device })
        return send(200,{ token, expires, user, device })
      }
      const session = validSession(req)
      if (action==='search' || action==='request') limit(session.user+action,30)
      limit(session.user,600)
      const data = await readBody(req)
      requireValue(validSession(req)===session,'sign_in',401)
      if (action==='logout') {
        session.expires=0
        for (const ws of sockets.clients) if (ws.session===session) ws.close(1000)
        return send(200,{})
      }
      const { value,notify:ids } = store.dispatch(session.user,action,data,session.device)
      if (action === 'erase') {
        // Account erasure commits domain data and then immediately invalidates
        // every in-memory bearer session and live socket for that identity.
        // The next request cannot observe a deleted identity even before the
        // five-second cleanup interval runs.
        for (const entry of sessions.values()) if (entry.user===session.user) entry.expires=0
        for (const ws of sockets.clients) if (ws.session.user===session.user) ws.close(1008)
      } else if (action === 'unpair') {
        for (const entry of sessions.values()) if (entry.user===session.user && entry.device===data.device) entry.expires=0
        for (const ws of sockets.clients) if (!ws.session.expires) ws.close(1008)
      }
      if (action==='state') {
        for (const friend of value.friends) friend.presence=presence(friend.id)
      }
      send(200,value)
      if (ids.size) notify(ids)
    } catch (error) {
      if (error instanceof Rejected) send(error.status,{ error:error.message })
      else {
        console.error('Request failed',error.code || error.name)
        send(500,{ error:'server' })
      }
    }
  })
  server.on('upgrade',(req,socket,head) => {
    try {
      requireValue(req.url==='/v1/live' && !req.headers.origin)
      const session = validSession(req)
      limit('ws:'+session.user,60)
      sockets.handleUpgrade(req,socket,head,ws => {
        ws.session=session
        ws.alive=true
        ws.on('pong',()=>{ ws.alive=true })
        ws.on('error',()=>ws.terminate())
        ws.on('message',data=>{
          const value = data.toString()
          if (value === 'ping' && session.expires>Date.now()) return ws.send('pong')
          if (!['away','online'].includes(value) || session.expires<=Date.now()) return ws.close(1008)
          if (ws.away !== (value==='away')) {
            ws.away=value==='away'
            friendsChanged(session.user)
          }
        })
        ws.once('close',()=>friendsChanged(session.user))
        friendsChanged(session.user)
      })
    } catch { socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n') }
  })
  const cleanup = setInterval(()=>{
    const now=Date.now()
    for (const [key,slot] of limits) if (slot.until<=now) limits.delete(key)
    for (const [key,session] of sessions) if (session.expires<=now || !store.isActive(session.user, session.device)) {
      session.expires=0
      sessions.delete(key)
    }
    for (const ws of sockets.clients) if (ws.session.expires<=now) ws.close(1008)
    notify(store.sweep())
  },5000)
  const pulse = setInterval(()=>{
    for (const ws of sockets.clients) {
      if (!ws.alive) ws.terminate()
      else { ws.alive=false; ws.ping() }
    }
  },20000)
  return {
    server,
    async close() {
      clearInterval(cleanup)
      clearInterval(pulse)
      for (const ws of sockets.clients) ws.terminate()
      await Promise.all([new Promise(done=>sockets.close(done)), new Promise(done=>server.close(done))])
      store.close()
    }
  }
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const dir = resolve(process.env.QQ_SOCIAL_DIR || 'local')
  const read = name => readFileSync(join(dir,name))
  const audience = process.env.QQ_SOCIAL_URL || 'https://127.0.0.1:47437'
  const service = createSocial({
    database:join(dir,'social.sqlite'), issuer:read('issuer.pub'), key:read('server.key'), cert:read('server.pem'), audience
  })
  const port = Number(process.env.QQ_SOCIAL_PORT || new URL(audience).port || 443)
  service.server.listen(port,process.env.QQ_SOCIAL_BIND || '127.0.0.1',()=>console.log('Orca QQ Social ready',audience))
  for (const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>void service.close())
}
