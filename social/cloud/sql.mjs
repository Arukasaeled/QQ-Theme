import first from '../001.sql'
import community from '../002.sql'
import tasks from '../003.sql'
import devices from '../004.sql'
import shares from '../005.sql'
import fileHashes from '../006.sql'

// DO SQLite rejects PRAGMA user_version and SQL BEGIN / COMMIT. Keep DO-only
// state separate from the domain tables shared with the self-hosted backend.
const migrations = [first.replace(/PRAGMA user_version=1;\s*$/, ''), community, tasks, devices, shares, fileHashes]
export function connect(storage) {
  const exec = (query, ...values) => storage.sql.exec(query, ...values)
  const one = (...args) => exec(...args).toArray()[0]
  const all = (...args) => exec(...args).toArray()
  const run = (...args) => {
    exec(...args)
    // DO's rowsWritten also counts modified indexes. Use SQLite row changes.
    return one('SELECT changes() AS changes, last_insert_rowid() AS lastInsertRowid')
  }
  const atomic = callback => storage.transactionSync(callback)
  atomic(() => {
    exec('CREATE TABLE IF NOT EXISTS qq_meta (id INTEGER PRIMARY KEY CHECK(id=1), version INTEGER NOT NULL)')
    let version = one('SELECT version FROM qq_meta WHERE id=1')?.version ?? 0
    if (!Number.isInteger(version) || version < 0 || version > migrations.length) throw Error('Unsupported social schema')
    if (!version) {
      exec(`CREATE TABLE qq_access (id TEXT PRIMARY KEY, user TEXT NOT NULL, device TEXT, expires INTEGER NOT NULL);
        CREATE INDEX qq_access_until ON qq_access(expires);
        CREATE TABLE qq_limits (id TEXT PRIMARY KEY, until INTEGER NOT NULL, hits INTEGER NOT NULL);
        CREATE TABLE qq_maintenance (id INTEGER PRIMARY KEY CHECK(id=1), next INTEGER NOT NULL);
        INSERT INTO qq_maintenance VALUES(1,0);`)
    }
    while (version < migrations.length) {
      exec(migrations[version])
      exec('INSERT OR REPLACE INTO qq_meta VALUES (1,?)', ++version)
    }
  })
  return { one, all, run, atomic }
}
