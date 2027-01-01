import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { createStore } from './core.mjs'
import { schema } from './schema.mjs'
export { Rejected, requireValue } from './core.mjs'
export { schema } from './schema.mjs'

export function openStore(path, clock = Date.now) {
  const db = new DatabaseSync(path)
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL; PRAGMA secure_delete=ON')
  const one = (sql, ...params) => db.prepare(sql).get(...params)
  const all = (sql, ...params) => db.prepare(sql).all(...params)
  const run = (sql, ...params) => db.prepare(sql).run(...params)
  function atomic(operation) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = operation()
      db.exec('COMMIT')
      return result
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  try {
    atomic(() => {
      const version = one('PRAGMA user_version').user_version
      if (version < 0 || version > schema) throw Error('Unsupported social schema')
      for (let next = version + 1; next <= schema; next++) {
        const sql = readFileSync(new URL('./' + String(next).padStart(3,'0') + '.sql', import.meta.url), 'utf8')
        db.exec(sql)
        db.exec('PRAGMA user_version=' + next)
      }
      if (version !== schema && one('PRAGMA foreign_key_check')) throw Error('Social migration integrity check failed')
    })
    return { ...createStore({ one, all, run, atomic }, clock), close: () => db.close() }
  } catch (error) {
    db.close()
    throw error
  }
}
