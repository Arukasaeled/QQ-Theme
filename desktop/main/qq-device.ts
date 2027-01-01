import { safeStorage } from 'electron'
import { createHash, createPublicKey, generateKeyPairSync } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// This key can only assert the device enrolled by its owner. It never signs other users in.
export function deviceKey(path: string, binding: string, origin: string, rotate = false) {
  if (!safeStorage.isEncryptionAvailable()) throw Error('identity')
  const id = createHash('sha256').update(JSON.stringify([origin, binding])).digest('hex')
  const file = join(path, 'qq-device-' + id + '.bin')
  let key: Buffer | undefined
  if (!rotate) {
    try { key = Buffer.from(safeStorage.decryptString(readFileSync(file))) }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw Error('identity') }
  }
  if (!key) {
    const privateKey = generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' })
    writeFileSync(file, safeStorage.encryptString(privateKey.toString()), { flag: rotate ? 'w' : 'wx', mode: 0o600 })
    key = Buffer.from(privateKey)
  }
  const device = createPublicKey(key).export({ type: 'spki', format: 'der' }).toString('base64url')
  return { key, device }
}
