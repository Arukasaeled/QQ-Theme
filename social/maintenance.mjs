import { DatabaseSync, backup } from 'node:sqlite'
import { closeSync, linkSync, lstatSync, mkdtempSync, openSync, readFileSync, rmdirSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { openStore, schema } from './store.mjs'

const suffixes = ['', '-wal', '-shm', '-journal']

function check(condition, code) {
  if (!condition) throw Object.assign(new Error(code), { code })
}

// user_version alone cannot establish that a file is a QQ service database.
// Compare the released schema and role policy, independent of checkout line endings.
function verifyLayout(db, version) {
  check(Number.isInteger(version) && version >= 1 && version <= schema, 'UNSUPPORTED_SCHEMA')
  const expected = new DatabaseSync(':memory:')
  try {
    for (let i = 1; i <= version; i++) {
      const file = new URL('./' + String(i).padStart(3, '0') + '.sql', import.meta.url)
      expected.exec(readFileSync(file, 'utf8'))
    }
    const same = sql => JSON.stringify(expected.prepare(sql).all()) === JSON.stringify(db.prepare(sql).all())
    check(same(`SELECT type,name,replace(sql,char(13),'') AS ddl FROM sqlite_schema
      WHERE name NOT GLOB 'sqlite_*' ORDER BY type,name`), 'SCHEMA_MISMATCH')
    check(same('SELECT * FROM permissions ORDER BY role'), 'ROLE_MISMATCH')
  } finally { expected.close() }
}

function inspect(db) {
  const value = (sql, ...args) => Object.values(db.prepare(sql).get(...args))[0]
  const version = value('PRAGMA user_version')
  verifyLayout(db, version)
  check(value('PRAGMA integrity_check') === 'ok', 'INTEGRITY_FAILED')
  check(!db.prepare('PRAGMA foreign_key_check').get(), 'FOREIGN_KEY_FAILED')
  check(!db.prepare(`SELECT 1 FROM friends f WHERE
    NOT EXISTS(SELECT 1 FROM friends g WHERE g.user=f.peer AND g.peer=f.user)
    OR EXISTS(SELECT 1 FROM blocks b WHERE b.user=f.user AND b.peer=f.peer) LIMIT 1`).get(), 'RELATION_MISMATCH')
  const now = Date.now()
  const counts = {
    accounts: value('SELECT count(*) FROM identities'),
    friendPairs: value('SELECT count(*) FROM friends') / 2,
    blocks: value('SELECT count(*) FROM blocks'),
    pendingRequests: value("SELECT count(*) FROM requests WHERE state='Pending'"),
    activeShares: value('SELECT count(*) FROM rooms WHERE closed IS NULL AND expires>?', now),
    revocations: value('SELECT count(*) FROM revocations')
  }
  if (version >= 2) Object.assign(counts, {
    direct: value('SELECT count(*) FROM chats WHERE closed IS NULL AND owner IS NULL'),
    groups: value('SELECT count(*) FROM chats WHERE closed IS NULL AND owner IS NOT NULL'),
    messages: value('SELECT count(*) FROM messages WHERE removed IS NULL'),
    attachmentBytes: value('SELECT coalesce(sum(bytes),0) FROM chat_files WHERE base64 IS NOT NULL AND expires>?', now),
    posts: value('SELECT count(*) FROM posts WHERE deleted IS NULL')
  })
  if (version >= 3) Object.assign(counts, {
    activeTasks: value(`SELECT count(*) FROM delegations WHERE expires>? AND
      status IN ('offered','accepted','running','ready','submitted')`, now),
    pendingWrites: value("SELECT count(*) FROM task_decisions WHERE outcome='pending'")
  })
  if (version >= 4) counts.activeDevices = value('SELECT count(*) FROM devices WHERE revoked IS NULL AND expires>?', now)
  return {
    schema: version, integrity: 'ok', journal: value('PRAGMA journal_mode'),
    databaseBytes: value('PRAGMA page_count') * value('PRAGMA page_size'), counts
  }
}

async function readSnapshot(file, copyTo) {
  check(lstatSync(file).isFile(), 'EXPECT_FILE')
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    // Pin one read view for both the report and SQLite's online backup API.
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=3000; PRAGMA query_only=ON; BEGIN')
    const report = inspect(db)
    if (copyTo) await backup(db, copyTo)
    return report
  } finally { db.close() }
}

function prepareCopy(file, restore) {
  if (restore) {
    const store = openStore(file)
    try { store.sweep() } finally { store.close() }
  }
  const db = new DatabaseSync(file)
  try {
    // Consolidate all committed changes before publishing one portable file.
    check(db.prepare('PRAGMA journal_mode=DELETE').get().journal_mode === 'delete', 'CHECKPOINT_FAILED')
    if (restore) db.prepare('UPDATE devices SET revoked=? WHERE revoked IS NULL').run(Date.now())
    const report = inspect(db)
    if (restore) check(report.schema === schema && report.counts.activeDevices === 0, 'RESTORE_FAILED')
    return report
  } finally { db.close() }
}

function unused(path) {
  for (const suffix of suffixes) {
    check(!lstatSync(path + suffix, { throwIfNoEntry: false }), 'TARGET_EXISTS')
  }
}

export async function maintain(action, source, destination, ...extra) {
  const status = action === 'status'
  check(['status', 'backup', 'restore'].includes(action) && !!source && !extra.length &&
    (status ? destination === undefined : !!destination), 'USAGE')
  const input = resolve(source)
  if (status) return readSnapshot(input)
  const target = resolve(destination)
  check(!/-(wal|shm|journal)$/i.test(target), 'RESERVED_TARGET')
  unused(target)
  const stage = mkdtempSync(join(dirname(target), '.qq-transfer-'))
  const file = join(stage, 'copy.sqlite')
  try {
    closeSync(openSync(file, 'wx', 0o600))
    const original = await readSnapshot(input, file)
    const report = prepareCopy(file, action === 'restore')
    check(report.counts.accounts === original.counts.accounts &&
      report.counts.friendPairs === original.counts.friendPairs, 'COPY_MISMATCH')
    unused(target)
    // link() atomically rejects a concurrently created target. Do not use
    // rename() or invoke SQLite backup() against a user-supplied destination.
    linkSync(file, target)
    return { action, sourceSchema: original.schema, ...report }
  } finally {
    for (const suffix of suffixes) rmSync(file + suffix, { force: true })
    rmdirSync(stage)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { console.log(JSON.stringify(await maintain(...process.argv.slice(2)))) }
  catch (error) {
    // Avoid paths, account IDs, SQL text and SQLite row contents in logs.
    console.error(error.code === 'USAGE'
      ? 'node maintenance.mjs status SOURCE | backup SOURCE NEW_FILE | restore SOURCE NEW_FILE'
      : 'Maintenance failed: ' + (error.code || 'UNKNOWN'))
    process.exitCode = 1
  }
}
