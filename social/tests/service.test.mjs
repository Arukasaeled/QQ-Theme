import assert from 'node:assert/strict'
import test from 'node:test'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { WebSocket } from 'ws'
import { initialize } from '../init-local.mjs'
import { createSocial } from '../server.mjs'
import { openStore } from '../store.mjs'
import { callSocial, issueProof } from '../../desktop/main/qq-transport.ts'

// Protocol tests use isolated issuer keys. They cannot verify an Orca login.
test('TLS, one-use proof, WSS invalidations, acceptance, role checks and server revocation', async t => {
  const root = mkdtempSync(join(tmpdir(),'qq-social-'))
  t.after(()=>rmSync(root,{ recursive:true,force:true }))
  const dir=join(root,'cert')
  initialize(dir)
  const read = file=>readFileSync(join(dir,file))
  const ca = read('server.pem')
  const audience='https://127.0.0.1'
  const api=createSocial({ database:join(root,'db'), cert:ca, key:read('server.key'),issuer:read('issuer.pub'),audience })
  api.server.listen(0,'127.0.0.1')
  await once(api.server,'listening')
  const origin=audience+':'+api.server.address().port
  try {
    const call=(token,action,data)=>callSocial(origin,ca,token,action,data)
    const login=proof=>call(null,'login',{proof})
    const sign=sub=>issueProof(sub,audience,read('issuer.key'))
    await assert.rejects(call(null,'state',{user:'A'}),/sign_in/)
    await assert.rejects(login('untrusted'),/invalid_proof/)
    await assert.rejects(login(issueProof('A','https://invalid.local',read('issuer.key'))),/invalid_proof/)
    const proof=sign('A')
    const a=await login(proof)
    await assert.rejects(login(proof),/replay/)
    assert.equal((await login(sign('A'))).user,a.user)
    const resume=id=>login(issueProof('resume',audience,read('issuer.key'),false,id))
    const old=await login(sign('resume'))
    assert.equal((await resume(old.user)).user,old.user)
    await assert.rejects(resume(a.user),/identity_changed/)
    await assert.rejects(resume(''),/invalid_proof/)
    await call(old.token,'erase',{confirm:old.user})
    await assert.rejects(resume(old.user),/identity_changed/)
    assert.notEqual((await login(sign('resume'))).user,old.user)
    await assert.rejects(resume(old.user),/identity_changed/)
    const b=await login(sign('B'))
    const c=await login(sign('C'))
    const A=(...args)=>call(a.token,...args)
    const B=(...args)=>call(b.token,...args)
    const C=(...args)=>call(c.token,...args)
    const live=async session=>{
      const ws=new WebSocket(origin.replace('https:','wss:')+'/v1/live',{ca,headers:{Authorization:'Bearer '+session.token}})
      await once(ws,'open')
      return ws
    }
    let ws=await live(b)
    const notice=once(ws,'message',{signal:AbortSignal.timeout(5000)})
    assert.equal((await A('search',{peer:b.user})).id,b.user)
    const request=()=>A('request',{peer:b.user})
    const [q,q2]=await Promise.all([request(),request()])
    assert.equal(q.id,q2.id)
    assert.equal((await notice)[0].toString(),'changed')
    await assert.rejects(C('answer',{id:q.id,accept:true}),/denied/)
    await B('answer',{id:q.id,accept:false})
    const {id}=await request()
    await B('answer',{id,accept:true})
    assert.equal((await A('state')).friends[0].presence,'online')
    assert.equal((await B('state')).friends[0].id,a.user)
    await A('note',{peer:b.user,note:'private',category:'team'})
    assert.equal((await B('state')).friends[0].note,'')
    const input={request:randomUUID(),peer:b.user,title:'Shared',seconds:3600,role:'Viewer',rows:[{kind:'human',body:'visible'}]}
    await assert.rejects(A('create',{...input,rows:[{kind:'tool',body:'hidden'}]}),/invalid_projection/)
    const {room}=await A('create',input)
    assert.equal((await A('create',input)).room,room)
    await assert.rejects(A('create',{...input,title:'different'}),/conflict/)
    await assert.rejects(B('read',{room}),/denied/)
    await assert.rejects(C('read',{room}),/denied/)
    const incoming=(await B('state')).invitations
    assert.equal(incoming.length,1)
    await B('respond',{id:incoming[0].id,accept:true})
    assert.deepEqual((await B('read',{room})).rows.map(r=>r.body),['visible'])
    const post=kind=>B('post',{room,kind,body:kind==='task'?'进行中':'body',request:randomUUID()})
    for (const kind of ['comment','message','task','agent']) await assert.rejects(post(kind),/denied/)
    const grant=role=>A('role',{room,role,peer:b.user})
    await grant('Commenter')
    await post('comment')
    await assert.rejects(post('message'),/denied/)
    await grant('Collaborator')
    await post('message')
    await assert.rejects(post('task'),/denied/)
    await grant('Operator')
    await post('task')
    await assert.rejects(post('agent'),/denied/)
    await assert.rejects(B('role',{room,role:'Viewer',peer:a.user}),/denied/)
    const event={room,kind:'message',body:'one',request:randomUUID()}
    const events=await Promise.all([A('post',event),A('post',event)])
    assert.equal(events[0].seq,events[1].seq)
    assert.equal((await B('read',{room})).rows.length,5)
    ws.close()
    await once(ws,'close')
    await A('revoke',{room,peer:b.user})
    await A('post',{...event,request:randomUUID(),body:'after'})
    ws=await live(b)
    await assert.rejects(B('read',{room,after:events[0].seq}),/denied/)
    assert.deepEqual((await B('state')).rooms,[])
    const again={room,role:'Viewer',seconds:90,peer:b.user,request:randomUUID()}
    const inv=await A('invite',again)
    assert.equal((await A('invite',{...again,request:randomUUID()})).id,inv.id)
    await B('respond',{id:inv.id,accept:true})
    assert.deepEqual((await B('read',{room})).rows,[])
    assert.equal((await B('state')).rooms[0].membership,inv.id)
    await assert.rejects(B('read',{room,membership:incoming[0].id}),/denied/)
    await assert.rejects(A('invite',{...again,role:'Operator'}),/conflict/)
    await B('block',{peer:a.user})
    await assert.rejects(B('read',{room}),/denied/)
    await assert.rejects(A('request',{peer:b.user}),/not_found/)
    await B('logout')
    await assert.rejects(B('state'),/sign_in/)
  } finally { await api.close() }
})

test('restart, membership expiry before sweep, deletion and multiple recipients', t=>{
  const dir=mkdtempSync(join(tmpdir(),'qq-db-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  let time=1000
  const start=()=>openStore(join(dir,'social.sqlite'),()=>time)
  let db=start()
  const [a,b,c]=['a','b','c'].map(s=>db.identify(s,randomUUID(),time+60000))
  const call=(...args)=>db.dispatch(...args).value
  for(const peer of [b,c]){
    const {id}=call(a,'request',{peer})
    call(peer,'answer',{id,accept:true})
  }
  const {room}=call(a,'create',{request:randomUUID(),peer:b,title:'shared',seconds:120,role:'Viewer',rows:[]})
  const invite=call(a,'invite',{room,peer:c,request:randomUUID(),role:'Viewer',seconds:30})
  call(b,'respond',{id:call(b,'state').invitations[0].id,accept:true})
  call(c,'respond',{id:invite.id,accept:true})
  db.close()
  db=start()
  try {
    assert.equal(call(b,'read',{room}).members.length,3)
    time+=31000
    assert.throws(()=>call(c,'read',{room}),/denied/)
    assert.equal(call(b,'read',{room}).members.length,2)
    const renewed=call(a,'invite',{room,peer:c,request:randomUUID(),role:'Viewer',seconds:30})
    call(c,'respond',{id:renewed.id,accept:true})
    assert.equal(call(c,'state').rooms.length,1)
    assert.equal(call(c,'read',{room}).grant.membership,renewed.id)
    db.sweep()
    call(a,'delete',{peer:b})
    assert.throws(()=>call(b,'read',{room}),/denied/)
    time+=90000
    assert.throws(()=>call(a,'read',{room}),/denied/)
    db.sweep()
    assert.deepEqual(call(a,'state').rooms,[])
  } finally {db.close()}
})
