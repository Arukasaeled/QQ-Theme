import test from 'node:test'
import assert from 'node:assert/strict'
import { projectText } from '../src/qq/share-projection.ts'

test('only ordinary text from visible speakers survives projection', () => {
  const user = { role: 'user', blocks: [{type:'text',text:'可以发布吗？'}] }
  assert.deepEqual(projectText([user, {role:'assistant',blocks:[
    {type:'text',text:'可以。'}, {type:'text',text:'reasoning',presentation:'thinking'},
    {type:'image-ref',url:'file://local'}, {type:'tool-call',input:'hidden'}, {type:'tool-result',output:'hidden'}
  ]}, ...[{state:'running'},{role:'system'},{from:{}},{queued:true},{pendingSend:'active'},{automationRun:{}},
    {typist:{}},{deliveryState:'unknown'},{skillInvocation:{}},{command:{}}].map(extra=>({...user,...extra})),
  ...['API_KEY=value','/home/me/something','D:\\work\\file.txt','A'.repeat(8001)].map(text=>({role:'user',blocks:[{type:'text',text}]}))
  ]), [{kind:'human',body:'可以发布吗？'},{kind:'agent',body:'可以。'}])
  assert.equal(projectText(Array(50).fill(user)).length,40)
})
