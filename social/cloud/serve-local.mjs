// Loopback-only development. A managed desktop can use the same verified
// HTTPS and WSS transport as it does with the Node server.
import { createPublicKey } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { emulator } from './local.mjs'

export async function startLocal({ QQ_SOCIAL_DIR: dir, QQ_SOCIAL_URL: origin, QQ_CF_LOCAL_STATE: state }) {
  const url = new URL(origin)
  if (!isAbsolute(dir) || (state && !isAbsolute(state)) || url.hostname !== '127.0.0.1' ||
      url.protocol !== 'https:' || url.origin !== origin || !Number(url.port)) {
    throw Error('Expected absolute paths and an HTTPS loopback origin with an explicit port')
  }
  const read = name => readFileSync(join(dir, name), 'utf8')
  const issuer = createPublicKey(read('issuer.pub'))
  if (issuer.asymmetricKeyType !== 'ed25519') throw Error('Expected Ed25519 public key')
  const mf = emulator({
    QQ_ISSUER_SPKI: issuer.export({ type: 'spki', format: 'der' }).toString('base64url'),
    QQ_AUDIENCE: origin
  }, {
    tls: { key: read('server.key'), cert: read('server.pem'), port: Number(url.port) },
    persist: state || join(dir, 'worker-local')
  })
  try {
    const address = await mf.ready
    if (address.origin !== origin) throw Error('Unexpected local bind')
    return mf
  } catch (error) {
    await mf.dispose()
    throw error
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const mf = await startLocal(process.env)
  console.log('Local Worker ready', process.env.QQ_SOCIAL_URL)
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => void mf.dispose())
}
