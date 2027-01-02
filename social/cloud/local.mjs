// Local workerd only. No account, Cloudflare API, telemetry or remote bindings.
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { readFileSync } from 'node:fs'

const require = createRequire(import.meta.url)
const { Miniflare } = require(process.env.QQ_MINIFLARE_PATH || 'miniflare')
const config = JSON.parse(readFileSync(new URL('./wrangler.jsonc', import.meta.url), 'utf8'))
export function emulator(bindings, { persist, maintenance = false, tls } = {}) {
  const root = join(import.meta.dirname, '..')
  const modules = {}
  for (const file of [
    'cloud/worker.mjs', 'cloud/sql.mjs', 'core.mjs', 'authenticate.mjs', 'devices.mjs',
    'community.mjs', 'tasks.mjs', 'erasure.mjs', '001.sql', '002.sql', '003.sql', '004.sql', '005.sql', '006.sql',
    ...(maintenance ? ['cloud/offline.mjs', 'cloud/transfer.mjs', 'schema.mjs'] : [])
  ]) {
    modules[file] = { type: file.endsWith('.sql') ? 'text' : 'esm', contents: readFileSync(join(root, file), 'utf8') }
  }
  const env = Object.fromEntries(Object.entries(bindings).map(([name, value]) => [name, { type: 'text', value }]))
  env.DIRECTORY = { type: 'durable-object', worker: config.name, exportName: 'SocialDirectory' }
  return new Miniflare({
    cf: false, host: '127.0.0.1', port: tls?.port || 0, logRequests: false,
    ...(tls ? { https: true, httpsKey: tls.key, httpsCert: tls.cert } : {}),
    resourcePersistencePath: persist, enableDevRegistry: false, telemetry: { enabled: false },
    workers: [{
      config: {
        name: config.name, compatibilityDate: config.compatibility_date,
        compatibilityFlags: config.compatibility_flags, env,
        manifest: { mainModule: maintenance ? 'cloud/offline.mjs' : 'cloud/' + config.main, modulesRoot: root, modules },
        exports: { SocialDirectory: { type: 'durable-object', storage: 'sqlite' } }
      },
      dev: { outboundService: { type: 'fetcher', handler: () => { throw Error('Outbound connections disabled') } } }
    }]
  })
}
