import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import {
  agents,budgets,checks,declaration,fromEntry,initial,parseCapability,seconds
} from '../src/qq/capability.ts'
import { openStore } from '../../social/store.mjs'

test('template schema rejects executable and sensitive fields, unknown versions and out-of-band options',()=>{
  for (const patch of [
    {format:'orca-qq-capability/2'},{version:'1.0'},{version:'0.00.1'},{version:'1.0.0\n'},
    {agent:'constructor'},{agent:['trim']},{agent:'shell'},{check:'contains'},{seconds:20},
    {tokens:2048},{agent:'llama'},{agent:'llama',tokens:32},{command:'demo'},{model:'local'},
    {actor:'example'},{apiKey:'example'},{workflow:'demo'},{source:'demo'},{tools:['read']}
  ]) assert.throws(()=>parseCapability({...initial,...patch}),/invalid_capability/)
  for (const value of [[],null,undefined,{},JSON.parse('{"__proto__":{}}')])
    assert.throws(()=>parseCapability(value),/invalid_capability/)
})

test('all controlled variants round-trip through existing publish, space ACL, withdrawal and strict import',t=>{
  const store = openStore(':memory:')
  t.after(()=>store.close())
  const [owner,peer,other] = ['writer','friend','stranger'].map(name=>store.identify(name,randomUUID(),Date.now()+60000))
  const call = (user,op,payload)=>store.dispatch(user,op,payload).value
  call(peer,'answer',{...call(owner,'request',{peer}),accept:true})
  for (const agent of Object.keys(agents)) for (const check of Object.keys(checks))
    for (const limit of seconds) for (const tokens of agent==='llama'?budgets:[0]) {
      const spec = {...initial,agent,check,seconds:limit,tokens}
      const payload = {kind:'ability',...declaration(spec),visibility:'friends',request:randomUUID()}
      const {id} = call(owner,'publish',payload)
      assert.equal(call(owner,'publish',payload).id,id)
      const list = user=>call(user,'space',{kind:'ability',before:id+1}).rows
      const row = list(peer)[0]
      assert.deepEqual(fromEntry(row),{spec,actor:owner,post:id})
      for (const patch of [{tools:['read']},{source:'unknown'},{workflow:'custom'},{extra:true}])
        assert.equal(fromEntry({...row,ability:{...row.ability,...patch}}),null)
      assert.equal(fromEntry({...row,body:'unrelated'}),null)
      assert.deepEqual(list(other),[])
      assert.throws(()=>call(peer,'unpublish',{id}),/denied/)
      call(owner,'unpublish',{id})
      assert.deepEqual(list(peer),[])
    }
})
