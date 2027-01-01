import assert from 'node:assert/strict'
import test from 'node:test'
import { randomUUID } from 'node:crypto'
import { createRequire, registerHooks } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { openStore } from '../../social/store.mjs'

// Use the exact JOSE package that the renderer bundles from the pinned host.
if (!process.env.ORCA_CHECKOUT) throw Error('Set ORCA_CHECKOUT to the pinned checkout (docs/BUILD.md)')
const fromHost = createRequire(resolve(process.env.ORCA_CHECKOUT,'package.json'))
const jose = pathToFileURL(fromHost.resolve('jose')).href
const hook = registerHooks({
  resolve:(specifier,ctx,next)=>specifier==='jose' ? { url:jose,shortCircuit:true } : next(specifier,ctx)
})
const {
  asBase64,asBytes,attachmentLimit,createDevice,enroll,inspectCard,
  letterName,letterBody,openLetter,rotate,sealLetter,roster
} = await import('../src/qq/sealed.ts')
hook.deregister()

// These are disposable protocol subjects. Nothing is logged into Orca.
function network(t) {
  let now = Date.now()
  const store = openStore(':memory:',()=>now)
  t.after(()=>store.close())
  const [a,b,c] = ['A','B','C'].map(name=>store.identify(name,randomUUID(),now+60000))
  const call = (user,action,data)=>store.dispatch(user,action,data).value
  for (const peer of [b,c]) call(peer,'answer',{ ...call(a,'request',{ peer }),accept:true })
  const page = (user,cursor)=>call(user,'history',cursor)
  return { a,b,c,call,page,advance:ms=>now+=ms }
}
const device = async actor=>rotate({ actor,revision:0,contacts:[],retired:[] },await createDevice(actor))
const pair = async (vault,other)=>enroll(vault,await inspectCard(other.current.card.code,other.actor))

test('verified cards, non-exportable private keys, opaque body and attachment, service ACL, no silent fallback', async t=>{
  const { a,b,c,call,page,advance } = network(t)
  const sender = await device(a)
  const recipient = await device(b)
  const ab = call(a,'direct',{ peer:b })
  const ba = call(b,'direct',{ peer:a })
  const members = page(a,ab).members
  const route = { actor:a,thread:ab.thread,request:randomUUID() }
  assert.equal(sender.current.sign.extractable,false)
  assert.equal(recipient.current.decrypt.extractable,false)
  await assert.rejects(inspectCard(recipient.current.card.code,c),/sealed_actor/)
  const letter = { body:'仅在设备上解密',file:{ name:'验收.txt',base64:asBase64(new TextEncoder().encode('交付说明')) } }
  await assert.rejects(sealLetter(sender,members,route,letter,60),/sealed_missing/)
  const ready = await pair(sender,recipient)
  assert.throws(()=>enroll(ready,recipient.current.card),/sealed_duplicate/)
  const packet = await sealLetter(ready,members,route,letter,60)
  assert.equal(packet.body,letterBody)
  assert.equal(packet.file.name,letterName)
  assert.equal(packet.request,route.request)
  const wire = new TextDecoder().decode(asBytes(packet.file.base64))
  const jwe = JSON.parse(wire)
  assert.equal(jwe.recipients.length,2)
  assert.equal(wire.includes(letter.body),false)
  assert.equal(wire.includes(letter.file.name),false)
  assert.equal(wire.includes(letter.file.base64),false)
  const { seq } = call(a,'message',{ ...ab,...packet })
  assert.equal(call(a,'message',{ ...ab,...packet }).seq,seq)
  const row = page(b,ba).rows[0]
  assert.equal(row.body,letterBody)
  assert.equal(row.file.name,letterName)
  assert.equal(call(b,'state').chats[0].preview,letterBody)
  const { base64 } = call(b,'download',{ ...ba,seq })
  assert.throws(()=>call(c,'download',{ ...ba,seq }),/denied/)
  await assert.rejects(openLetter(recipient,base64,route),/sealed_author/)
  const enrolled = await pair(recipient,sender)
  assert.deepEqual(await openLetter(enrolled,base64,route),letter)
  assert.deepEqual(await openLetter(ready,base64,route),letter)
  await assert.rejects(openLetter(enrolled,base64,{ ...route,thread:'different' }),/sealed_route/)
  await assert.rejects(openLetter(enrolled,base64,{ ...route,actor:c }),/sealed_author/)
  await assert.rejects(openLetter(await device(b),base64,route),/sealed_not_recipient/)
  advance(60000)
  assert.throws(()=>call(b,'download',{ ...ba,seq }),/denied/)
})

test('group change, signed recipients, re-enrollment, key rotation, second device recovery and withdrawal', async t=>{
  const { a,b,c,call,page } = network(t)
  const owner = call(a,'group',{ title:'group',request:randomUUID() })
  function add(peer) {
    const invite = call(a,'groupinvite',{ ...owner,peer,history:true,request:randomUUID() })
    call(peer,'groupanswer',{ ...invite,accept:true })
    return { thread:owner.thread,membership:invite.id }
  }
  const bCursor = add(b)
  const before = page(a,owner).members
  const alice = await device(a)
  const bob = await pair(await device(b),alice)
  const spare = await pair(await device(b),alice)
  const carol = await pair(await device(c),alice)
  const sender = await pair(await pair(alice,bob),spare)
  const route = { actor:a,thread:owner.thread,request:randomUUID() }
  const data = { body:'group',file:{ name:'sample.bin',base64:asBase64(new Uint8Array(attachmentLimit)) } }
  const first = await sealLetter(sender,before,route,data,600)
  const early = call(a,'message',{ ...owner,...first })
  const cCursor = add(c)
  const after = page(a,owner).members
  assert.notEqual(roster(after),roster(before))
  assert.equal(roster(after),roster([...after].reverse()))
  const oldFile = call(c,'download',{ ...cCursor,...early })
  await assert.rejects(openLetter(carol,oldFile.base64,route),/sealed_not_recipient/)
  await assert.rejects(sealLetter(sender,after,route,data,600),/sealed_missing/)
  const team = await pair(sender,carol)
  const next = { ...route,request:randomUUID() }
  const packet = await sealLetter(team,after,next,data,600)
  const sent = call(a,'message',{ ...owner,...packet })
  const contents = call(b,'download',{ ...bCursor,...sent }).base64
  for(const vault of [bob,spare,carol]) assert.deepEqual(await openLetter(vault,contents,next),data)
  const rotated = rotate(bob,await createDevice(b))
  assert.equal(rotated.retired.length,1)
  assert.equal(rotated.retired[0].sign,undefined)
  assert.deepEqual(await openLetter(rotated,contents,next),data)
  call(a,'groupremove',{ ...owner,peer:c })
  assert.throws(()=>call(c,'download',{ ...cCursor,...sent }),/denied/)
  const renewed = await pair({ ...team,contacts:team.contacts.filter(card=>card.actor!==b) },rotated)
  const third = { ...route,request:randomUUID() }
  const updated = await sealLetter(renewed,page(a,owner).members,third,data,600)
  // Same person, same history range, different grant between encryption and insert.
  call(a,'groupremove',{ ...owner,peer:b })
  const rejoined=add(b)
  assert.throws(()=>call(a,'message',{ ...owner,...updated }),/sealed_members/)
  assert.throws(()=>call(a,'message',{ ...owner,...updated,roster:undefined }),/sealed_members/)
  assert.equal(page(a,owner).rows.length,2)
  const sealed = updated.file.base64
  assert.deepEqual(await openLetter(rotated,sealed,third),data)
  for(const vault of [bob,spare,carol]) await assert.rejects(openLetter(vault,sealed,third),/sealed_not_recipient/)
  call(a,'withdraw',{ ...owner,...sent })
  assert.throws(()=>call(b,'download',{ ...rejoined,...sent }),/denied/)
})
