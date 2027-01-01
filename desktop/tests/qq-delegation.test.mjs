import assert from 'node:assert/strict'
import test from 'node:test'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, linkSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openStore } from '../../social/store.mjs'
import { delegation } from '../main/qq-delegation.ts'
import { applyFile, pickGrants, work } from '../main/qq-delegation-engine.ts'

// Runs on user-independent text files with the real SQLite state machine and Node worker.
// The tests supply the path a native user picker would otherwise return.
function isolated(t) {
  const root=mkdtempSync(join(tmpdir(),'qq-delegate-test-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const put=(name,text)=>{
    const path=join(root,name)
    writeFileSync(path,text)
    return path
  }
  return {put,root}
}

test('real file scope, untrusted paths, UTF-8 and secret checks',t=>{
  const {put,root}=isolated(t)
  assert.throws(()=>pickGrants([put('notes.txt','token = example')]),/task_sensitive/)
  assert.throws(()=>pickGrants([put('.env','value')]),/task_name/)
  assert.throws(()=>pickGrants([put('large.json','x'.repeat(66000))]),/task_scope|too_large/)
  assert.throws(()=>pickGrants([put('binary.txt',Buffer.from([0xff]))]),/task_text/)
  const path=put('example.md','原件')
  const [grant]=pickGrants([path])
  assert.throws(()=>pickGrants([path,path]),/task_name/)
  assert.throws(()=>applyFile(path,grant,{...grant,text:'replacement'},()=>false),/denied/)
  assert.equal(readFileSync(path,'utf8'),'原件')
  assert.ok(!readdirSync(root).some(name=>name.startsWith('.qq-review-')))
  linkSync(path,join(root,'duplicate.md'))
  assert.throws(()=>pickGrants([path]),/task_scope/)
})

test('independent copies preserve JSON lexemes, exact replacement, no paid model and stop policy',async t=>{
  const {put}=isolated(t)
  const input=String.raw`{"large":9007199254740993,"escaped":"{ \" } ","nested":{"ok":true},"duplicate":1,"duplicate":2}`
  const path=put('report.json',input)
  const files=pickGrants([path])
  const signal=new AbortController().signal
  const spec={files,checks:['nonempty','json'],tools:['json','replace']}
  const format={agent:'json',seconds:30}
  const result=await work(spec,format,{},signal)
  assert.equal(result.usage,null)
  assert.deepEqual(result.tests[0].failed,[])
  const formatted=result.changes[0].text
  assert.match(formatted,/9007199254740993/)
  assert.equal(formatted.match(/"duplicate"/g).length,2)
  assert.deepEqual(JSON.parse(formatted),JSON.parse(input))
  assert.equal(readFileSync(path,'utf8'),input)
  await assert.rejects(work(spec,{agent:'llama',seconds:30},{},signal),/task_scope/)
  await assert.rejects(work(spec,format,{runtime:'other'},signal),/task_scope/)
  await assert.rejects(work({...spec,tools:['llama']},{agent:'llama',seconds:30},{runtime:'wsl'},signal),/task_scope/)
  const saved = process.env.QQ_TASK_WSL
  try {
    delete process.env.QQ_TASK_WSL
    await assert.rejects(work(spec,format,{runtime:'wsl'},signal),/task_wsl_config/)
    process.env.QQ_TASK_WSL='docker-desktop'
    await assert.rejects(work(spec,format,{runtime:'wsl'},signal),/task_wsl_config/)
  } finally {
    if (saved===undefined) delete process.env.QQ_TASK_WSL
    else process.env.QQ_TASK_WSL=saved
  }
  await assert.rejects(work(spec,format,{},AbortSignal.abort()),/aborted/i)
  await assert.rejects(work(spec,{agent:'replace',seconds:30},{find:'duplicate',replacement:'new'},signal),/task_find/)
  const replaced=await work(spec,{agent:'replace',seconds:30},{find:'large',replacement:'$&'},signal)
  assert.match(replaced.changes[0].text,/"\$&":/)
  assert.equal(readFileSync(path,'utf8'),input)
})

test('owner grants, assignee runs isolated trim, confirms submission, owner checks drift and applies once',async t=>{
  const {put,root}=isolated(t)
  const seed='项目说明  \r\n已确认。\t\r\n'
  const path=put('项目.md',seed)
  const db=openStore(':memory:')
  t.after(()=>db.close())
  const [a,b]=['test-assignee','test-owner'].map(name=>db.identify(name,randomUUID(),Date.now()+60000))
  const call=(user,op,data)=>db.dispatch(user,op,data).value
  call(a,'answer',{id:call(b,'request',{peer:a}).id,accept:true})
  const picker={pick:async()=>[path],confirm:async()=>true}
  const act=(user,input,options=picker,active=()=>true)=>delegation(user,input,
    async(op,data)=>({ok:true,value:call(user,op,data)}),active,options)
  const files=(await act(b,{op:'pick'})).value
  const {ids:[id]}=call(b,'taskoffer',{request:randomUUID(),title:'Text cleanup',peers:[a],
    instruction:'Remove trailing space',criteria:'Check all lines',checks:['nonempty','trim'],tools:['trim'],
    files,context:[],seconds:600})
  const scope={id,revision:1}
  const run={...scope,op:'run'}
  const apply={...scope,op:'apply',item:0}
  assert.equal((await act(a,run)).error,'conflict')
  call(a,'taskact',{...scope,op:'accept',plan:{agent:'trim',seconds:30}})
  assert.equal((await act(b,run)).error,'conflict')
  const draft=await act(a,run)
  assert.ok(draft.ok)
  const {result}=draft.value
  assert.equal(result.changes[0].text,'项目说明\r\n已确认。\r\n')
  assert.equal(readFileSync(path,'utf8'),seed)
  assert.equal(call(b,'taskget',{id}).result,null)
  call(a,'taskresult',{...scope,...draft.value})
  assert.equal((await act(a,apply)).error,'task_scope')
  assert.equal((await act(b,apply,{...picker,confirm:async()=>false})).value,null)
  assert.equal((await act(b,apply,picker,()=>false)).error,'identity')
  assert.equal(readFileSync(path,'utf8'),seed)
  writeFileSync(path,'unrelated edit')
  assert.equal((await act(b,apply)).error,'task_base')
  assert.equal(readFileSync(path,'utf8'),'unrelated edit')
  writeFileSync(path,seed)
  const applied=await act(b,apply)
  assert.deepEqual(applied.value,{outcome:'applied'})
  assert.equal(readFileSync(path,'utf8'),result.changes[0].text)
  assert.deepEqual(readdirSync(root),['项目.md'])
  const details=call(a,'taskget',{id})
  assert.equal(details.status,'done')
  assert.equal(details.applied,1)
  assert.deepEqual(details.audit.slice(0,3).map(row=>row.op),['applied','pending','conflict'])
  assert.equal((await act(b,apply)).error,'task_scope')
  assert.equal(readFileSync(path,'utf8'),result.changes[0].text)
  // A second task loses its grant while the owner's native confirmation is open.
  writeFileSync(path,seed)
  const next=call(b,'taskoffer',{request:randomUUID(),title:'Second pass',peers:[a],
    instruction:'Trim',criteria:'Text',checks:['nonempty','trim'],tools:['trim'],files,context:[],seconds:600}).ids[0]
  call(a,'taskact',{id:next,revision:1,op:'accept',plan:{agent:'trim',seconds:30}})
  const second=await act(a,{...run,id:next})
  call(a,'taskresult',{id:next,revision:1,...second.value})
  const invalidated=await act(b,{...apply,id:next},{...picker,confirm:async()=>{
    call(b,'taskact',{id:next,revision:1,op:'revoke'})
    return true
  }})
  assert.equal(invalidated.error,'denied')
  assert.equal(readFileSync(path,'utf8'),seed)
})
