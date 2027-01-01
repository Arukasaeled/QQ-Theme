import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { emulator } from './local.mjs'
import { issueProof } from '../../desktop/main/qq-transport.ts'

const audience = 'https://local.invalid'
function key() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  return { public: publicKey.export({ type: 'spki', format: 'der' }).toString('base64url'), privateKey }
}

test('workerd SQLite DO: proof, grant, offline delivery, receipt, attachment, WS and revocation', async t => {
  const issuer = key()
  const mf = emulator({ QQ_AUDIENCE: audience, QQ_ISSUER_SPKI: issuer.public })
  t.after(() => mf.dispose())
  const call = token => async (op, args = {}, status = 200) => {
    const response = await mf.dispatchFetch(audience + '/v1/' + op, {
      method: 'POST', body: JSON.stringify(args),
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }
    })
    const value = await response.json().catch(error => { throw Error(op + ' / ' + response.status, { cause: error }) })
    assert.equal(response.status, status, op + ' ' + (value.error || ''))
    return value
  }
  const open = async token => {
    const response = await mf.dispatchFetch(audience + '/v1/live', {
      headers: { Upgrade: 'websocket', Authorization: 'Bearer ' + token }
    })
    assert.equal(response.status, 101)
    response.webSocket.accept()
    return response.webSocket
  }
  const sign = subject => issueProof(subject, audience, issuer.privateKey)
  const signIn = subject => call()('login', { proof: sign(subject) })
  assert.equal((await mf.dispatchFetch(audience + '/health')).status, 200)
  assert.equal((await mf.dispatchFetch('https://wrong.invalid/health')).status, 503)
  await call()('state', {}, 401)
  await call()('login', { proof: sign('test') + '.bad' }, 401)
  await call()('login', { proof: issueProof('test', 'https://wrong.invalid', issuer.privateKey) }, 401)
  await call()('login', { proof: 'x'.repeat(512 * 1024) }, 413)
  const proof = sign('test-1')
  const a = await call()('login', { proof })
  await call()('login', { proof }, 401)
  const b = await signIn('test-2')
  const c = await signIn('test-3')
  const A = call(a.token), B = call(b.token), C = call(c.token)
  const { id } = await A('request', { peer: b.user })
  await B('answer', { id, accept: true })
  await B('logout')
  await B('state', {}, 401)
  const chat = await A('direct', { peer: b.user })
  const message = { ...chat, request: randomUUID(), body: 'test', file: { name: 'notes.txt', base64: 'aGk=', seconds: 300 } }
  const { seq } = await A('message', message)
  assert.deepEqual(await A('message', message), { seq })
  await A('message', { ...message, body: 'changed' }, 409)
  await C('history', chat, 403)
  const again = await signIn('test-2')
  const online = call(again.token)
  const [incoming] = (await online('state')).chats
  assert.equal(incoming.unread, 1)
  const peer = { thread: incoming.thread, membership: incoming.membership }
  assert.equal((await online('history', peer)).rows.length, 1)
  assert.equal((await online('download', { ...peer, seq })).base64, 'aGk=')
  await online('receipt', { ...peer, seq })
  assert.equal((await online('state')).chats[0].unread, 0)
  assert.equal((await A('history', chat)).members.find(m => m.id === b.user).read, seq)
  const device = key()
  const deviceLogin = (status = 200) => call()('login', {
    proof: issueProof('test-2', audience, device.privateKey, true), device: device.public
  }, status)
  await deviceLogin(401)
  await online('pair', { device: device.public, label: 'second' })
  const other = await deviceLogin()
  assert.equal((await call(other.token)('state')).paired, true)
  const ws = await open(other.token)
  await mf.unsafeEvictDurableObject('orca-qq-social', 'SocialDirectory', { name: 'social', webSockets: 'hibernate' })
  const next = name => once(ws, name, { signal: AbortSignal.timeout(5000) })
  const pong = next('message')
  ws.send('ping')
  assert.equal((await pong)[0].data, 'pong')
  assert.equal((await A('state')).friends[0].presence, 'online')
  const changed = next('message')
  await A('withdraw', { ...chat, seq })
  assert.equal((await changed)[0].data, 'changed')
  await online('download', { ...peer, seq }, 403)
  const close = next('close')
  await online('unpair', { device: device.public })
  assert.equal((await close)[0].code, 1008)
  await call(other.token)('state', {}, 401)
  await deviceLogin(401)
  const files = [{ name: 'sample.txt', text: 'before ', base: createHash('sha256').update('before ').digest('hex') }]
  const { ids } = await A('taskoffer', {
    request: randomUUID(), title: 'trim', peers: [b.user], seconds: 300, instruction: 'trim',
    criteria: 'no trailing spaces', tools: ['trim'], checks: ['nonempty', 'trim'], context: [], files
  })
  const task = { id: ids[0], revision: 1 }
  await C('taskget', task, 403)
  assert.equal((await online('taskget', task)).spec.files[0].text, '')
  await online('taskact', { ...task, op: 'accept', plan: { agent: 'trim', seconds: 60 } })
  assert.equal((await online('taskget', task)).spec.files[0].text, files[0].text)
  await A('taskact', { ...task, op: 'revoke' })
  assert.equal((await online('taskget', task)).spec, null)
  await online('taskact', { ...task, op: 'start' }, 403)
  for (let i = 0; i < 30; i++) await A('search', { peer: b.user })
  await A('search', { peer: b.user }, 429)
  await A('block', { peer: b.user })
  await online('history', peer, 403)
  await A('message', message, 403)
})

test('workerd SQLite DO: erasure closes all sessions and a repeated subject gets a fresh empty identity', async t => {
  const issuer = key()
  const mf = emulator({ QQ_AUDIENCE: audience, QQ_ISSUER_SPKI: issuer.public })
  t.after(() => mf.dispose())
  const call = token => async (op, args = {}, status = 200) => {
    const response = await mf.dispatchFetch(audience + '/v1/' + op, {
      method:'POST', body:JSON.stringify(args),
      headers:{ 'Content-Type':'application/json', ...(token ? { Authorization:'Bearer '+token } : {}) }
    })
    const value = await response.json()
    assert.equal(response.status,status,op+' '+(value.error||''))
    return value
  }
  const signIn = subject => call()('login',{ proof:issueProof(subject,audience,issuer.privateKey) })
  const open = async token => {
    const response = await mf.dispatchFetch(audience + '/v1/live',{
      headers:{ Upgrade:'websocket',Authorization:'Bearer '+token }
    })
    assert.equal(response.status,101)
    response.webSocket.accept()
    return response.webSocket
  }
  const a = await signIn('erase-do-a')
  const again = await signIn('erase-do-a')
  assert.equal(again.user,a.user)
  const b = await signIn('erase-do-b')
  const c = await signIn('erase-do-c')
  const A=call(a.token), AA=call(again.token), B=call(b.token), C=call(c.token)
  await B('answer',{ ...await A('request',{ peer:b.user }),accept:true })
  await C('answer',{ ...await B('request',{ peer:c.user }),accept:true })
  const bc=await B('direct',{ peer:c.user })
  await B('message',{ ...bc,request:randomUUID(),body:'third-party-survives' })
  const device=key()
  await A('pair',{ device:device.public,label:'test-device' })
  const deviceLogin=(status=200)=>call()('login',{
    proof:issueProof('erase-do-a',audience,device.privateKey,true),device:device.public
  },status)
  const paired=await deviceLogin()
  const first=await open(a.token), second=await open(again.token), third=await open(paired.token)
  for (const socket of [first,second,third]) {
    const pong=once(socket,'message',{ signal:AbortSignal.timeout(5000) })
    socket.send('ping')
    assert.equal((await pong)[0].data,'pong')
  }
  await mf.unsafeEvictDurableObject('orca-qq-social','SocialDirectory',{ name:'social',webSockets:'hibernate' })
  const closed = (socket,label) => once(socket,'close',{ signal:AbortSignal.timeout(5000) })
    .catch(error=>{ throw Error(label+' close was not received',{ cause:error }) })
  const firstClosed=closed(first,'managed first'), secondClosed=closed(second,'managed second'), thirdClosed=closed(third,'paired')
  assert.deepEqual(await A('erase',{ confirm:a.user }),{ erased:true })
  assert.equal((await firstClosed)[0].code,1008)
  assert.equal((await secondClosed)[0].code,1008)
  assert.equal((await thirdClosed)[0].code,1008)
  await A('state',{},401)
  await AA('state',{},401)
  await call(paired.token)('state',{},401)
  await deviceLogin(401)
  assert.deepEqual((await B('state')).friends.map(friend=>friend.id),[c.user])
  assert.equal((await B('history',bc)).rows[0].body,'third-party-survives')
  const fresh=await signIn('erase-do-a')
  assert.notEqual(fresh.user,a.user)
  assert.deepEqual((await call(fresh.token)('state')).friends,[])
  assert.deepEqual((await call(fresh.token)('state')).devices,[])
  await A('state',{},401)
})

test('workerd SQLite DO: sealed insert checks the final membership generation and roster in its transaction', async t => {
  const issuer=key()
  const mf=emulator({ QQ_AUDIENCE:audience,QQ_ISSUER_SPKI:issuer.public })
  t.after(()=>mf.dispose())
  const call=token=>async(op,args={},status=200)=>{
    const response=await mf.dispatchFetch(audience+'/v1/'+op,{
      method:'POST',body:JSON.stringify(args),
      headers:{ 'Content-Type':'application/json',...(token?{ Authorization:'Bearer '+token }:{}) }
    })
    const value=await response.json()
    assert.equal(response.status,status,op+' '+(value.error||''))
    return value
  }
  const signIn=subject=>call()('login',{ proof:issueProof(subject,audience,issuer.privateKey) })
  const a=await signIn('roster-do-a'),b=await signIn('roster-do-b')
  const A=call(a.token),B=call(b.token)
  await B('answer',{ ...await A('request',{ peer:b.user }),accept:true })
  const group=await A('group',{ title:'roster',request:randomUUID() })
  const add=async()=>{
    const invite=await A('groupinvite',{ ...group,peer:b.user,history:true,request:randomUUID() })
    await B('groupanswer',{ ...invite,accept:true })
    return { thread:group.thread,membership:invite.id }
  }
  const first=await add()
  const roster=page=>JSON.stringify(page.members.map(m=>[m.id,m.first,m.generation]).sort())
  const before=await A('history',group)
  const packet={ request:randomUUID(),body:'🔒 加密信件',
    file:{ name:'orca-letter.jwe',base64:'YWJj',seconds:300 },roster:roster(before) }
  await A('groupremove',{ ...group,peer:b.user })
  const second=await add()
  assert.notEqual(second.membership,first.membership)
  const after=await A('history',group)
  assert.equal(after.members.find(m=>m.id===b.user).first,before.members.find(m=>m.id===b.user).first)
  assert.notEqual(after.members.find(m=>m.id===b.user).generation,before.members.find(m=>m.id===b.user).generation)
  assert.notEqual(roster(after),roster(before))
  const failed=await A('message',{ ...group,...packet },409)
  assert.equal(failed.error,'sealed_members')
  assert.equal((await A('history',group)).rows.length,0)
  const missing=await A('message',{ ...group,...packet,roster:undefined },409)
  assert.equal(missing.error,'sealed_members')
  const sent=await A('message',{ ...group,...packet,roster:roster(after) })
  assert.equal((await B('history',second)).rows[0].seq,sent.seq)
  assert.deepEqual(await A('message',{ ...group,...packet,roster:roster(after) }),sent)
  await B('history',first,403)
})
