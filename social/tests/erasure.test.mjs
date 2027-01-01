import assert from 'node:assert/strict'
import test from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { generateKeyPairSync, randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { WebSocket } from 'ws'
import { openStore } from '../store.mjs'
import { initialize } from '../init-local.mjs'
import { createSocial } from '../server.mjs'
import { callSocial, issueProof } from '../../desktop/main/qq-transport.ts'

// Each case creates a new service database. No paths, identities or keys are
// read from environment variables, user profiles or a running service.
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(),'qq-erase-'))
  const path = join(dir, 'new.sqlite')
  let time = 100000
  const store = openStore(path, () => time)
  const db = new DatabaseSync(path)
  t.after(() => {
    db.close()
    store.close()
    rmSync(dir, { recursive:true, force:true })
  })
  const nonce = randomUUID()
  const a = store.identify('erased-principal', nonce, time + 60000)
  const [b,c,d] = ['B','C','D'].map(sub => store.identify(sub,randomUUID(),time + 60000))
  const call = (...args) => store.dispatch(...args).value
  for (const [user,peer] of [[a,b],[a,c],[b,c]]) {
    call(peer,'answer',{ id:call(user,'request',{peer}).id, accept:true })
  }
  const key = generateKeyPairSync('ed25519').publicKey.export({type:'spki',format:'der'}).toString('base64url')
  call(a,'pair',{device:key,label:'erased-device'})
  const erase = () => store.dispatch(a, 'erase', {confirm:a})
  return { store, db, a,b,c,d, key,nonce, call,erase,advance:ms => { time+=ms } }
}

test('only managed self-confirmation succeeds, all old grants expire, proof replay stays blocked', t => {
  const {store,db,a,b,c,d,call,key,nonce,erase} = fixture(t)
  assert.equal(store.identify('erased-principal',randomUUID(),160000,key),a)
  assert.throws(() => call(a,'erase',{confirm:a},key), /managed_only/)
  for (const data of [{}, {confirm:b}, {confirm:a,peer:b}, {confirm:a+' '}, {confirm:[a]}]) {
    assert.throws(() => call(a,'erase',data), /confirmation_required/)
  }
  assert.equal(call(a,'state').friends.length,2)
  call(d,'block',{peer:a})
  const {value,notify} = erase()
  assert.deepEqual(value,{erased:true})
  assert.deepEqual(notify,new Set([b,c,d]))
  assert.equal(call(d,'state').blocked.length,0)
  assert.equal(store.isActive(a,key),false)
  assert.equal(store.isActive(a,null),false)
  assert.throws(erase,/unknown_identity/)
  assert.throws(() => call(b,'search',{peer:a}),/not_found/)
  assert.throws(() => store.identify('erased-principal',nonce,160000),/replay/)
  assert.throws(() => store.identify('erased-principal',randomUUID(),160000,key),/unpaired/)
  const fresh = store.identify('erased-principal',randomUUID(),160000)
  assert.notEqual(fresh,a)
  assert.deepEqual(call(fresh,'state').friends,[])
  assert.deepEqual(call(fresh,'state').devices,[])
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[])
})

test('remove owned containers and author data, preserve third-party entries, files and surviving grants', t => {
  const {db,a,b,c,d,call,key,erase} = fixture(t)
  call(a,'profile',{name:'erased-name'})
  call(a,'bio',{bio:'erased-bio'})
  call(a,'note',{peer:b,note:'erased-note',category:'erased-category'})
  call(d,'request',{peer:a})
  call(d,'hideposts',{peer:a,hidden:true})
  const group = (user,peer) => {
    const grant = call(user,'group',{request:randomUUID(),title:'group'})
    const {id} = call(user,'groupinvite',{...grant,peer,request:randomUUID(),history:true})
    call(peer,'groupanswer',{id,accept:true})
    return grant
  }
  const direct = call(a,'direct',{peer:b})
  const own = group(a,b)
  const other = group(b,a)
  const guest = call(a,'state').chats.find(chat => chat.thread === other.thread)
  const file = {name:'erased.txt',base64:'QUJD',seconds:600}
  for (const chat of [direct,own]) {
    call(a,'message',{...chat,request:randomUUID(),body:'erased-body',file})
  }
  const msg = call(a,'message',{...guest,request:randomUUID(),body:'erased-quote',file})
  call(b,'download',{...other,seq:msg.seq})
  const reply = call(b,'message',{...other,request:randomUUID(),reply:msg.seq,body:'kept reply',
    file:{name:'kept.txt',base64:'REVG',seconds:600}})
  call(a,'groupleave',guest)
  const share = (user,peer) => {
    const {room} = call(user,'create',{request:randomUUID(),peer,title:'room',seconds:900,role:'Commenter',
      rows:[{kind:'human',body:'history'}]})
    const {id} = call(peer,'state').invitations.find(i => i.room === room)
    call(peer,'respond',{id,accept:true})
    return room
  }
  const removed = share(a,b)
  const kept = share(b,a)
  call(a,'post',{room:kept,request:randomUUID(),kind:'comment',body:'erased-event'})
  call(b,'revoke',{room:kept,peer:a})
  const publish = (user,body) => call(user,'publish',{request:randomUUID(),kind:'status',visibility:'public',body}).id
  const mine = publish(a,'erased-post'), theirs = publish(c,'survives')
  for (const [actor,id] of [[b,mine],[a,theirs],[b,theirs]]) {
    call(actor,'like',{id,liked:true})
    call(actor,'comment',{id,request:randomUUID(),body:actor===a?'erased-comment':'ok'})
  }
  erase()
  assert.deepEqual(call(b,'state').friends.map(f=>f.id),[c])
  assert.deepEqual(call(d,'state').requests,[])
  assert.deepEqual(call(d,'space').hidden,[])
  assert.throws(() => call(b,'read',{room:removed}),/denied/)
  assert.deepEqual(call(b,'read',{room:kept}).rows.map(row=>row.body),['history'])
  assert.deepEqual(call(b,'state').chats.map(chat=>chat.thread),[other.thread])
  const history = call(b,'history',other)
  assert.equal(history.rows.length,1)
  assert.equal(history.rows[0].body,'kept reply')
  assert.equal(history.rows[0].reply,null)
  assert.equal(call(b,'download',{...other,seq:reply.seq}).base64,'REVG')
  const {rows} = call(c,'space')
  assert.equal(rows.length,1)
  assert.equal(rows[0].likes,1)
  assert.deepEqual(rows[0].comments.map(entry => entry.actor),[b])
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[])
  for (const {name} of db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%'").all()) {
    const dump = JSON.stringify(db.prepare('SELECT * FROM "' + name + '"').all())
    for (const value of [a,key,'erased-','erased.txt']) assert.equal(dump.includes(value),false,name)
  }
})

test('pending file lease blocks erasure, then only the affected task in a batch is removed', t => {
  const {db,a,b,c,call,erase,advance} = fixture(t)
  const {batch} = call(b,'taskoffer',{request:randomUUID(),peers:[a,c],seconds:120,title:'task',
    instruction:'trim',criteria:'no trailing spaces',checks:['nonempty'],tools:['trim'],context:[],
    files:[{name:'source.txt',text:'test  ',base:'1'.repeat(64)}]})
  const {id} = call(a,'state').tasks[0]
  const act = (op,data={}) => call(a,'taskact',{id,revision:1,op,...data})
  act('accept',{plan:{agent:'trim',seconds:30}})
  const {execution} = act('start')
  act('ready',{execution})
  call(a,'taskresult',{id,revision:1,execution,result:{
    changes:[{name:'source.txt',text:'test',base:'1'.repeat(64)}],
    tests:[{name:'source.txt',passed:['nonempty'],failed:[]}],summary:'trimmed'}})
  call(b,'taskapply',{id,revision:1,item:0,request:randomUUID(),base:'1'.repeat(64)})
  assert.throws(erase,/write_in_progress/)
  assert.throws(() => call(b,'erase',{confirm:b}),/write_in_progress/)
  assert.equal(call(b,'state').tasks.length,2)
  advance(15000)
  erase()
  assert.throws(() => call(b,'taskget',{id}),/denied/)
  const remaining = call(b,'state').tasks
  assert.equal(remaining.length,1)
  assert.equal(remaining[0].batch,batch)
  assert.equal(remaining[0].assignee,c)
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[])
})

test('a late failure rolls back identity, device, friendship and private data together', t => {
  const {db,a,b,call,key,store,erase} = fixture(t)
  const chat = call(a,'direct',{peer:b})
  call(a,'message',{...chat,request:randomUUID(),body:'retained'})
  db.exec("CREATE TRIGGER prevent_delete BEFORE DELETE ON identities BEGIN SELECT RAISE(ABORT,'stop'); END")
  assert.throws(erase,/stop/)
  assert.equal(store.isActive(a,key),true)
  assert.equal(call(a,'state').friends.length,2)
  assert.equal(call(a,'history',chat).rows[0].body,'retained')
})

test('HTTPS/WSS erasure invalidates every live session, preserves third-party data and rebuilds a clean identity', async t => {
  const root = mkdtempSync(join(tmpdir(),'qq-erase-http-'))
  const tls = join(root,'tls')
  initialize(tls)
  const read = name => readFileSync(join(tls,name))
  const ca = read('server.pem')
  const audience = 'https://127.0.0.1'
  let api
  t.after(async () => {
    if (api) await api.close()
    rmSync(root,{ recursive:true,force:true })
  })
  api = createSocial({ database:join(root,'social.sqlite'), cert:ca, key:read('server.key'), issuer:read('issuer.pub'), audience })
  api.server.listen(0,'127.0.0.1')
  await once(api.server,'listening')
  const origin = audience + ':' + api.server.address().port
  const login = async subject => {
    const proof = issueProof(subject,audience,read('issuer.key'))
    const { user,token } = await callSocial(origin,ca,null,'login',{ proof })
    return {
      user,
      token,
      call: (action,data) => callSocial(origin,ca,token,action,data),
      live: async (otherToken=token) => {
        const socket = new WebSocket(origin.replace('https:','wss:') + '/v1/live', {
          ca, headers:{ Authorization:'Bearer '+otherToken }
        })
        await once(socket,'open')
        return socket
      }
    }
  }

  const a = await login('erase-http-a')
  const again = await login('erase-http-a')
  assert.equal(again.user,a.user)
  const b = await login('erase-http-b')
  const c = await login('erase-http-c')
  const request = await a.call('request',{ peer:b.user })
  await b.call('answer',{ ...request, accept:true })
  const bcRequest = await b.call('request',{ peer:c.user })
  await c.call('answer',{ ...bcRequest, accept:true })
  const bc = await b.call('direct',{ peer:c.user })
  await b.call('message',{ ...bc, request:randomUUID(), body:'third-party-survives' })

  const first = await a.live()
  const second = await again.live()
  const device=generateKeyPairSync('ed25519')
  const publicKey=device.publicKey.export({ type:'spki',format:'der' }).toString('base64url')
  await a.call('pair',{ device:publicKey,label:'test-device' })
  const paired=await callSocial(origin,ca,null,'login',{
    proof:issueProof('erase-http-a',audience,device.privateKey,true),device:publicKey
  })
  const third=await a.live(paired.token)
  const firstClosed = once(first,'close')
  const secondClosed = once(second,'close')
  const thirdClosed = once(third,'close')
  assert.deepEqual(await a.call('erase',{ confirm:a.user }),{ erased:true })
  assert.equal((await firstClosed)[0],1008)
  assert.equal((await secondClosed)[0],1008)
  assert.equal((await thirdClosed)[0],1008)
  await assert.rejects(a.call('state'),/sign_in/)
  await assert.rejects(again.call('state'),/sign_in/)
  await assert.rejects(callSocial(origin,ca,paired.token,'state',{}),/sign_in/)
  await assert.rejects(callSocial(origin,ca,null,'login',{
    proof:issueProof('erase-http-a',audience,device.privateKey,true),device:publicKey
  }),/unpaired/)

  const bState = await b.call('state')
  assert.deepEqual(bState.friends.map(friend => friend.id).sort(),[c.user].sort())
  assert.equal((await b.call('history',bc)).rows[0].body,'third-party-survives')

  const fresh = await login('erase-http-a')
  assert.notEqual(fresh.user,a.user)
  assert.deepEqual((await fresh.call('state')).friends,[])
  assert.deepEqual((await fresh.call('state')).devices,[])
  await assert.rejects(callSocial(origin,ca,a.token,'state',{}),/sign_in/)
  first.terminate()
  second.terminate()
  third.terminate()
})
