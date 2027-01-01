import { createPublicKey, verify } from 'node:crypto'
import { Buffer } from 'node:buffer'
import { Rejected, requireValue } from './core.mjs'

export function authenticate(proof, issuer, audience, device) {
  if (device != null) {
    requireValue(typeof device === 'string' && device.length === 59, 'invalid_proof', 401)
    try {
      issuer = createPublicKey({key:Buffer.from(device,'base64url'),format:'der',type:'spki'})
    } catch { throw new Rejected('invalid_proof',401) }
    requireValue(issuer.asymmetricKeyType === 'ed25519', 'invalid_proof',401)
  }
  requireValue(typeof proof === 'string' && proof.length < 2048, 'invalid_proof',401)
  const [payload, signature, extra] = proof.split('.')
  requireValue(extra === undefined && signature && verify(null, Buffer.from(payload), issuer, Buffer.from(signature,'base64url')), 'invalid_proof',401)
  let claims
  try { claims = JSON.parse(Buffer.from(payload,'base64url').toString()) }
  catch { throw new Rejected('invalid_proof',401) }
  const now = Date.now()
  requireValue(claims?.iss===(device == null ? 'orca-qq:managed' : 'orca-qq:device') && claims.aud===audience &&
    (claims.resume === undefined || (typeof claims.resume === 'string' && /^[a-f0-9]{18}$/.test(claims.resume))) &&
    typeof claims.sub==='string' && claims.sub.length>0 && claims.sub.length<=256 &&
    typeof claims.nonce==='string' && /^[0-9a-f-]{36}$/.test(claims.nonce) &&
    Number.isSafeInteger(claims.exp) && claims.exp>now && claims.exp<=now+60000, 'invalid_proof',401)
  return claims
}
