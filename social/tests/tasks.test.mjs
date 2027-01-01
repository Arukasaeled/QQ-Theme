import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash,randomUUID } from 'node:crypto'
import { openStore } from '../store.mjs'

// Isolated protocol principals only. No Orca profile, model, network or user files.
function fixture(t) {
  let time=100000
  const db=openStore(':memory:',()=>time)
  t.after(()=>db.close())
  const [a,b,c,d]=['A','B','C','D'].map(s=>db.identify(s,randomUUID(),time+60000))
  const call=(...args)=>db.dispatch(...args).value
  const pair=peer=>call(peer,'answer',{id:call(b,'request',{peer}).id,accept:true})
  pair(a)
  pair(c)
  const file=(name,text)=>({name,text,base:createHash('sha256').update(text).digest('hex')})
  const files=[file('source.txt','Hi  \n'),file('note.md','Hi!  \n')]
  const payload={title:'Review',instruction:'Trim end spaces',criteria:'No trailing spaces',tools:['trim'],
    checks:['nonempty','trim','contains'],expected:'Hi',context:[{kind:'human',body:'Approved'}],files,peers:[a],seconds:120}
  const offer=(overrides={})=>call(b,'taskoffer',{request:randomUUID(),...payload,...overrides})
  const plan={agent:'trim',seconds:30}
  const result={changes:files.map(f=>({...f,text:f.text.trimEnd()+'\n'})),usage:null,summary:'Trimmed',
    tests:files.map(f=>({name:f.name,passed:payload.checks,failed:[]}))}
  const act=(user,id,op,more={})=>call(user,'taskact',{id,op,revision:1,...more})
  function prepare(id,user=a) {
    act(user,id,'accept',{plan})
    const {execution}=act(user,id,'start')
    act(user,id,'ready',{execution})
    return {id,revision:1,execution,result}
  }
  return {a,b,c,d,call,offer,payload,prepare,act,pair,plan,advance:ms=>{ time+=ms },sweep:db.sweep}
}

test('task scope, file and context privacy, batch isolation, expiry and friendship reset',t=>{
  const {a,b,c,d,call,offer,payload,act,pair,plan,advance,sweep}=fixture(t)
  for (const overrides of [
    {peers:[a,d]}, {peers:[a,a]}, {tools:['shell']}, {files:[]}, {context:[{kind:'tool',body:'tool'}]},
    {files:[{...payload.files[0],name:'../out.txt'}]}, {files:[{...payload.files[0],name:'config.env'}]},
    {files:[{...payload.files[0],text:'\0'}]}, {files:[payload.files[0],payload.files[0]]}, {criteria:'password=sensitive'}
  ]) assert.throws(()=>offer(overrides),/denied|invalid|task_sensitive/)
  assert.deepEqual(call(b,'state').tasks,[])
  const batch={request:randomUUID(),peers:[a,c]}
  const sent=offer(batch)
  assert.deepEqual(offer(batch),sent)
  assert.throws(()=>offer({...batch,title:'Other'}),/conflict/)
  assert.equal(sent.ids.length,2)
  const id=call(a,'state').tasks[0].id
  assert.equal(call(b,'state').tasks.length,2)
  const get=user=>call(user,'taskget',{id})
  assert.equal(get(a).spec.files[0].text,'')
  assert.equal(get(a).spec.context.length,0)
  assert.throws(()=>get(c),/denied/)
  assert.throws(()=>act(b,id,'accept',{plan}),/denied/)
  assert.throws(()=>act(a,id,'accept',{plan:{...plan,agent:'llama'}}),/denied/)
  act(a,id,'accept',{plan})
  assert.equal(get(a).spec.context[0].body,'Approved')
  assert.deepEqual(get(a).spec.files,payload.files)
  call(a,'block',{peer:b})
  assert.throws(()=>get(a),/denied/)
  assert.throws(()=>get(b),/denied/)
  call(a,'unblock',{peer:b})
  pair(a)
  assert.equal(get(a).status,'revoked')
  assert.equal(get(a).spec,null)
  const other=call(c,'state').tasks[0].id
  advance(120000)
  assert.throws(()=>act(c,other,'accept',{plan}),/denied/)
  assert.throws(()=>call(b,'taskget',{id:other}),/denied/)
  assert.equal(call(c,'state').tasks[0].title,'')
  assert.deepEqual(sweep(),new Set([b,c]))
  assert.equal(call(c,'taskget',{id:other}).spec,null)
})

test('owner-only review, independent checks, retry, conflicting base, pending lease and audit',t=>{
  const {a,b,c,call,offer,prepare,act,advance}=fixture(t)
  const {ids:[id]}=offer()
  const packet=prepare(id)
  const {result}=packet
  const submit=patch=>call(a,'taskresult',{...packet,result:{...result,...patch}})
  assert.throws(()=>submit({changes:[{...result.changes[0],name:'out.js'}]}),/denied/)
  assert.throws(()=>submit({changes:[{...result.changes[0],text:'incorrect'}]}),/task_tests/)
  assert.throws(()=>submit({changes:[{...result.changes[0],text:'Hi altered'},result.changes[1]]}),/task_scope/)
  assert.throws(()=>call(c,'taskresult',packet),/denied/)
  assert.equal(submit().status,'submitted')
  assert.equal(submit().status,'submitted')
  assert.throws(()=>submit({summary:'Other'}),/conflict/)
  const decision={id,revision:1,item:0,base:result.changes[0].base,request:randomUUID()}
  const apply=(user,patch={})=>call(user,'taskapply',{...decision,...patch})
  assert.throws(()=>apply(a),/denied/)
  assert.throws(()=>apply(b,{base:result.changes[1].base}),/task_tests/)
  act(b,id,'conflict',{item:0,request:randomUUID()})
  assert.equal(apply(b).deadline,115000)
  assert.throws(()=>apply(b),/conflict/)
  assert.throws(()=>apply(b,{request:randomUUID()}),/conflict/)
  assert.throws(()=>act(b,id,'revoke'),/conflict/)
  assert.throws(()=>call(b,'taskfinish',{...decision,outcome:'observed'}),/conflict/)
  advance(16000)
  for(let i=0;i<2;i++) assert.equal(call(b,'taskfinish',{...decision,outcome:'observed'}).status,'submitted')
  assert.throws(()=>act(b,id,'reject'),/denied/)
  assert.throws(()=>act(b,id,'revise',{feedback:'again'}),/denied/)
  assert.equal(act(b,id,'rejectfile',{item:1,request:randomUUID()}).status,'done')
  assert.throws(()=>apply(b),/conflict/)
  const task=call(a,'taskget',{id})
  assert.equal(task.applied,1)
  assert.equal(task.rejected,1)
  assert.deepEqual(task.audit.reverse().map(e=>e.op),['offered','accepted','running','ready','submitted','conflict','pending','observed','rejected'])
  act(b,id,'revoke')
  assert.equal(call(a,'taskget',{id}).result,null)
})

test('decline, stop, revoke and resubmit enforce revision and execution identity',t=>{
  const {a,b,call,offer,act,prepare,plan,advance}=fixture(t)
  const first=offer().ids[0]
  act(a,first,'decline')
  assert.equal(call(a,'taskget',{id:first}).spec,null)
  assert.throws(()=>act(a,first,'accept',{plan}),/denied/)
  const id=offer().ids[0]
  const packet=prepare(id)
  call(a,'taskresult',packet)
  act(b,id,'revise',{feedback:'Please repeat'})
  assert.throws(()=>call(a,'taskresult',packet),/conflict/)
  const detail=call(a,'taskget',{id})
  assert.equal(detail.spec.feedback,'Please repeat')
  assert.equal(detail.result,null)
  assert.equal(detail.spec.files[0].text,'')
  act(a,id,'accept',{plan,revision:2})
  const {execution}=act(a,id,'start',{revision:2})
  assert.throws(()=>act(a,id,'start',{revision:2}),/denied/)
  assert.throws(()=>act(a,id,'ready',{execution:packet.execution,revision:2}),/denied/)
  advance(32000)
  assert.throws(()=>act(a,id,'ready',{execution,revision:2}),/denied/)
  act(a,id,'reset',{execution,revision:2})
  act(a,id,'cancel',{revision:2})
  assert.equal(call(b,'taskget',{id}).spec,null)
  const next=offer().ids[0]
  const draft=prepare(next)
  act(b,next,'revoke')
  assert.throws(()=>call(a,'taskresult',draft),/denied/)
  const last=offer().ids[0]
  call(a,'taskresult',prepare(last))
  act(b,last,'reject')
  assert.equal(call(a,'taskget',{id:last}).result,null)
  assert.throws(()=>call(b,'taskapply',{id:last,item:0,revision:1,request:randomUUID()}),/denied/)
})

test('JSON grant protects numbers, strings, duplicate keys and failed acceptance checks',t=>{
  const {a,b,offer,call,act}=fixture(t)
  const text='{"n":9007199254740993,"n":"a b"}'
  const original={name:'data.json',text,base:createHash('sha256').update(text).digest('hex')}
  const {ids:[id]}=offer({files:[original],tools:['json'],checks:['nonempty','json','contains'],expected:'absent'})
  const plan={agent:'json',seconds:15}
  act(a,id,'accept',{plan})
  const {execution}=act(a,id,'start')
  act(a,id,'ready',{execution})
  const submit=body=>call(a,'taskresult',{id,revision:1,execution,result:{
    changes:[{...original,text:body}],usage:null,summary:'Pretty JSON',
    tests:[{name:original.name,passed:['nonempty','json'],failed:['contains']}]
  }})
  for (const other of ['{"n":"a b"}',text.replace('a b','ab'),text.replace('993','992')]) {
    assert.throws(()=>submit(other),/task_scope/)
  }
  assert.equal(submit(text.replace(',',',\n  ')).status,'submitted')
  assert.throws(()=>call(b,'taskapply',{id,revision:1,item:0,base:original.base,request:randomUUID()}),/task_tests/)
})
