import { execFileSync } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'

export function initialize(directory) {
  const dir = resolve(directory)
  mkdirSync(dir, { mode:0o700 })
  const git = 'C:/Program Files/Git/usr/bin/openssl.exe'
  const openssl = process.env.OPENSSL || (existsSync(git) ? git : 'openssl')
  execFileSync(openssl, ['req','-x509','-newkey','rsa:3072','-nodes','-days','30',
    '-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1',
    '-out','server.pem','-keyout','server.key'],{ cwd:dir, windowsHide:true })
  const pair = generateKeyPairSync('ed25519')
  const save = (file,key,type) => writeFileSync(join(dir,file),key.export({ format:'pem',type }),{ mode:0o600, flag:'wx' })
  save('issuer.key',pair.privateKey,'pkcs8')
  save('issuer.pub',pair.publicKey,'spki')
}
if (process.argv[1] && import.meta.filename===resolve(process.argv[1])) initialize(process.env.QQ_SOCIAL_DIR || 'local')
