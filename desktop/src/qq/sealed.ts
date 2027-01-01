import {
  CompactSign, GeneralEncrypt, base64url, compactVerify, decodeProtectedHeader,
  generalDecrypt, type GeneralJWE
} from 'jose'

// Explicitly enrolled public cards only. No key directory, no plaintext fallback.
export const letterName = 'orca-letter.jwe'
export const letterBody = '🔒 加密信件'
export const attachmentLimit = 72 * 1024
const cardType = 'orca-device-v1+jws'
const signatureType = 'orca-letter-v1+jws'
const envelopeType = 'orca-letter-v1+jwe'
const signing = { name:'ECDSA', namedCurve:'P-256' }
const wrapping = { name:'ECDH', namedCurve:'P-256' }
const alg = 'ECDH-ES+A256KW'
const enc = 'A256GCM'
const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8',{ fatal:true })
const userId = /^[a-f0-9]{18}$/
const coordinate = /^[\w-]{43}$/
const maxRecipients = 96

export type Card = {
  actor:string; kid:string; code:string
  verify:CryptoKey; encrypt:CryptoKey
}
type OldKey = { card:Card; decrypt:CryptoKey }
export type Device = OldKey & { sign:CryptoKey }
export type Vault = {
  actor:string; revision:number; current?:Device; retired:OldKey[]; contacts:Card[]
}
export type InnerFile = { name:string; base64:string }
export type Letter = { body:string; file?:InnerFile }
export type Destination = { id:string; first:number; generation:string }
export type Route = { thread:string; actor:string; request:string }
export type Packet = { roster:string; request:string; body:string; file:{ name:string; base64:string; seconds:number } }

function ensure(value:unknown, code='sealed_invalid'): asserts value {
  if (!value) throw Error(code)
}
function encode(value:unknown) { return encoder.encode(JSON.stringify(value)) }
function parse(bytes:Uint8Array) { return JSON.parse(decoder.decode(bytes)) }
export function asBase64(bytes:Uint8Array) {
  let raw = ''
  for (let i=0;i<bytes.length;i+=8192) raw += String.fromCharCode(...bytes.subarray(i,i+8192))
  return btoa(raw)
}
export function asBytes(base64:string) {
  return Uint8Array.from(atob(base64),c=>c.charCodeAt(0))
}
async function publicPart(key:CryptoKey) {
  const { kty,crv,x,y } = await crypto.subtle.exportKey('jwk',key)
  return { kty,crv,x,y }
}
function checkedPublic(key:JsonWebKey) {
  ensure(key?.kty === 'EC' && key.crv === 'P-256' &&
    typeof key.x === 'string' && coordinate.test(key.x) && typeof key.y === 'string' && coordinate.test(key.y) &&
    Object.keys(key).length === 4)
  return { kty:key.kty,crv:key.crv,x:key.x,y:key.y }
}

// The self-signature proves possession only. The user must compare the full
// fingerprint with the device owner over an independent authenticated channel.
export async function inspectCard(code:string, actor:string):Promise<Card> {
  ensure(userId.test(actor) && code.length <= 2048)
  const parts = code.split('.')
  ensure(parts.length === 3)
  const card = parse(base64url.decode(parts[1]))
  ensure(card?.actor === actor && Object.keys(card).length === 3,'sealed_actor')
  const sign = checkedPublic(card.sign)
  const box = checkedPublic(card.box)
  const verify = await crypto.subtle.importKey('jwk',sign,signing,true,['verify'])
  const verified = await compactVerify(code,verify,{ algorithms:['ES256'] })
  ensure(verified.protectedHeader.typ === cardType && Object.keys(verified.protectedHeader).length === 2)
  const encrypt = await crypto.subtle.importKey('jwk',box,wrapping,true,[])
  const digest = await crypto.subtle.digest('SHA-256',encode({ actor,sign,box }))
  const kid = base64url.encode(new Uint8Array(digest))
  return { actor,kid,code,verify,encrypt }
}

export async function createDevice(actor:string):Promise<Device> {
  ensure(userId.test(actor))
  const signer = await crypto.subtle.generateKey(signing,false,['sign','verify'])
  const recipient = await crypto.subtle.generateKey(wrapping,false,['deriveBits'])
  const card = { actor,sign:await publicPart(signer.publicKey),box:await publicPart(recipient.publicKey) }
  const code = await new CompactSign(encode(card)).setProtectedHeader({ alg:'ES256',typ:cardType }).sign(signer.privateKey)
  return { card:await inspectCard(code,actor),sign:signer.privateKey,decrypt:recipient.privateKey }
}
export function rotate(vault:Vault, device:Device):Vault {
  ensure(vault.actor === device.card.actor)
  const old = vault.current
  const retired = old ? [{ card:old.card,decrypt:old.decrypt },...vault.retired] : vault.retired
  return { ...vault,current:device,retired }
}
export function enroll(vault:Vault, card:Card):Vault {
  ensure(vault.current && ![vault.current.card,...vault.retired.map(k=>k.card),...vault.contacts]
    .some(c=>c.kid===card.kid),'sealed_duplicate')
  return { ...vault,contacts:[...vault.contacts,card] }
}
export function recipients(vault:Vault,members:Destination[]) {
  ensure(vault.current && members.some(m=>m.id===vault.actor),'sealed_missing')
  const ids = new Set(members.map(m=>m.id))
  const cards = [vault.current.card,...vault.contacts.filter(c=>ids.has(c.actor))]
  ensure(members.length>1 && ids.size===members.length && cards.length<=maxRecipients &&
    members.every(m=>cards.some(c=>c.actor===m.id)),'sealed_missing')
  return cards
}
export function roster(members:Destination[]) {
  return JSON.stringify(members.map(m=>[m.id,m.first,m.generation]).sort())
}

function validate(letter:Letter) {
  ensure(typeof letter.body === 'string' && letter.body.length<=6000 && (letter.body.trim() || letter.file))
  if (letter.file !== undefined) {
    const { name,base64 } = letter.file
    ensure(typeof name==='string' && name.length>0 && name.length<=120 && !/[\\/<>:"|?*\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(name))
    ensure(typeof base64==='string' && base64.length>0 && base64.length<=attachmentLimit*4/3 &&
      asBytes(base64).length<=attachmentLimit,'sealed_size')
  }
}

export async function sealLetter(vault:Vault, members:Destination[], route:Route, letter:Letter, seconds:number):Promise<Packet> {
  ensure(vault.current && route.actor === vault.actor && route.thread && route.request)
  validate(letter)
  const cards = recipients(vault,members)
  const inner = {
    thread:route.thread,actor:route.actor,request:route.request,
    recipients:cards.map(c=>c.kid),body:letter.body,file:letter.file
  }
  const signed = await new CompactSign(encode(inner))
    .setProtectedHeader({ alg:'ES256',typ:signatureType,kid:vault.current.card.kid })
    .sign(vault.current.sign)
  const envelope = new GeneralEncrypt(encoder.encode(signed))
    .setProtectedHeader({ alg,enc,typ:envelopeType,cty:signatureType })
  for (const card of cards) envelope.addRecipient(card.encrypt).setUnprotectedHeader({ kid:card.kid })
  const bytes = encode(await envelope.encrypt())
  ensure(bytes.length<=300*1024,'sealed_size')
  return { roster:roster(members),request:route.request,body:letterBody,file:{ name:letterName,base64:asBase64(bytes),seconds } }
}

export async function openLetter(vault:Vault, base64:string, route:Omit<Route,'request'> & { request?:string|null }):Promise<Letter> {
  ensure(vault.current && base64.length<=400*1024)
  const envelope = parse(asBytes(base64)) as GeneralJWE
  ensure(Array.isArray(envelope.recipients) && envelope.recipients.length>0 && envelope.recipients.length<=maxRecipients)
  const header = decodeProtectedHeader(envelope)
  ensure(header.alg===alg && header.enc===enc && header.typ===envelopeType && header.cty===signatureType &&
    Object.keys(header).length===4 && envelope.unprotected===undefined)
  const own = [vault.current,...vault.retired]
  const ids = envelope.recipients.map(r=>r.header?.kid)
  const device = own.find(k=>ids.includes(k.card.kid))
  ensure(device,'sealed_not_recipient')
  const target = envelope.recipients.filter(r=>r.header?.kid===device.card.kid)
  ensure(target.length===1)
  const { plaintext } = await generalDecrypt({ ...envelope,recipients:target },device.decrypt,{
    keyManagementAlgorithms:[alg], contentEncryptionAlgorithms:[enc]
  })
  const signed = decoder.decode(plaintext)
  const { kid } = decodeProtectedHeader(signed)
  const author = [...own.map(k=>k.card),...vault.contacts].find(c=>c.actor===route.actor && c.kid===kid)
  ensure(author,'sealed_author')
  const { payload,protectedHeader } = await compactVerify(signed,author.verify,{ algorithms:['ES256'] })
  ensure(protectedHeader.typ===signatureType && protectedHeader.kid===author.kid)
  const letter = parse(payload)
  ensure(letter?.actor===route.actor && letter.thread===route.thread && typeof letter.request==='string' &&
    (!route.request || letter.request===route.request) && JSON.stringify(letter.recipients)===JSON.stringify(ids) &&
    ids.includes(author.kid),'sealed_route')
  validate(letter)
  return { body:letter.body,file:letter.file }
}
