// Separate, local-only entrypoint. Never referenced by worker.mjs or Wrangler.
// Maintenance access is in-process RPC, not an HTTP API.
import { DurableObject } from 'cloudflare:workers'
import { connect } from './sql.mjs'
import { restore, snapshot, sizeLimit } from './transfer.mjs'
import { schema } from '../schema.mjs'

export default { fetch: () => new Response(null, { status: 404 }) }

export class SocialDirectory extends DurableObject {
  exportSnapshot() {
    const sql = this.ctx.storage.sql
    if (sql.databaseSize > sizeLimit) throw Error('Database exceeds local size limit')
    if (sql.exec('SELECT version FROM qq_meta WHERE id=1').one().version !== schema) throw Error('Expected DO schema v' + schema)
    const db = connect(this.ctx.storage)
    return JSON.stringify(db.atomic(() => snapshot(db)))
  }
  importSnapshot(image) {
    return restore(connect(this.ctx.storage), JSON.parse(image))
  }
}
