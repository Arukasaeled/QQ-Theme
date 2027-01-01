// Offline only. Explicit dependency order and parameter binding; source data
// never supplies identifiers, SQL, roles, session tokens or executable code.
import { schema } from '../schema.mjs'

const tables = [
  'identities', 'requests', 'friends', 'blocks', 'rooms', 'invitations', 'members',
  'events', 'revocations', 'proofs', 'chats', 'chat_members', 'chat_invites',
  'messages', 'chat_files', 'chat_audit', 'bios', 'hidden_posts', 'posts', 'reactions',
  'comments', 'delegations', 'task_decisions', 'task_audit', 'devices'
]

export const sizeLimit = 8 * 1024 * 1024

export function snapshot(db) {
  if (db.one('PRAGMA foreign_key_check')) throw Error('Invalid foreign keys')
  const data = {}
  for (const name of tables) data[name] = db.all('SELECT * FROM ' + name + ' ORDER BY rowid').map(Object.values)
  const cursors = db.all('SELECT name,seq FROM sqlite_sequence').filter(({ name }) => tables.includes(name))
  const result = { version: schema, data, cursors }
  if (new TextEncoder().encode(JSON.stringify(result)).length > sizeLimit) throw Error('Snapshot exceeds local size limit')
  return result
}

export function restore(db, image) {
  if (image.version !== schema) throw Error('Unsupported social schema')
  return db.atomic(() => {
    let count = 0
    for (const name of tables) {
      if (db.one('SELECT 1 FROM ' + name + ' LIMIT 1')) throw Error('Target must be empty')
      const rows = image.data[name]
      if (!rows.length) continue
      const insert = 'INSERT INTO ' + name + ' VALUES (' + rows[0].map(() => '?').join(',') + ')'
      for (const values of rows) {
        db.run(insert, ...values)
        count++
      }
    }
    // High-water marks can exceed MAX(seq) after expiry or a deletion.
    for (const { name, seq } of image.cursors) {
      if (!tables.includes(name) || !Number.isSafeInteger(seq)) throw Error('Invalid sequence')
      const current = db.one('SELECT seq FROM sqlite_sequence WHERE name=?', name)
      if (!current) db.run('INSERT INTO sqlite_sequence(name,seq) VALUES(?,?)', name, seq)
      else if (current.seq < seq) db.run('UPDATE sqlite_sequence SET seq=? WHERE name=?', seq, name)
    }
    // Imported public keys do not carry an active grant into a new environment.
    db.run('UPDATE devices SET revoked=? WHERE revoked IS NULL', Date.now())
    if (db.one('PRAGMA foreign_key_check')) throw Error('Invalid foreign keys')
    return count
  })
}
