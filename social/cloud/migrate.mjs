import { DatabaseSync } from 'node:sqlite'
import { closeSync, mkdirSync, openSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { openStore, schema } from '../store.mjs'
import { emulator } from './local.mjs'
import { snapshot, restore, sizeLimit } from './transfer.mjs'

function local(path, readOnly, operation) {
  const db = new DatabaseSync(path, { readOnly })
  try {
    if (db.prepare('PRAGMA user_version').get().user_version !== schema) throw Error('Expected SQLite schema v' + schema)
    db.exec('PRAGMA foreign_keys=ON')
    const sql = {
      one: (query, ...args) => db.prepare(query).get(...args),
      all: (query, ...args) => db.prepare(query).all(...args),
      run: (query, ...args) => db.prepare(query).run(...args),
      atomic(fn) {
        db.exec(readOnly ? 'BEGIN' : 'BEGIN IMMEDIATE')
        try {
          const result = fn()
          db.exec('COMMIT')
          return result
        } catch (error) {
          db.exec('ROLLBACK')
          throw error
        }
      }
    }
    return operation(sql)
  } finally { db.close() }
}

async function directory(persist, operation) {
  const mf = emulator({}, { maintenance: true, persist })
  try {
    const binding = await mf.getDurableObjectNamespace('DIRECTORY')
    return await operation(binding.getByName('social'))
  } finally { await mf.dispose() }
}

export async function migrate(direction, from, to) {
  if (!from || !to) throw Error('Missing source or destination')
  const source = resolve(from), destination = resolve(to)
  if (direction === 'to-do') {
    const image = local(source, true, db => db.atomic(() => {
      const bytes = db.one('PRAGMA page_count').page_count * db.one('PRAGMA page_size').page_size
      if (bytes > sizeLimit) throw Error('Database exceeds local size limit')
      return snapshot(db)
    }))
    mkdirSync(destination, { mode: 0o700 })
    return directory(destination, stub => stub.importSnapshot(JSON.stringify(image)))
  }
  if (direction === 'to-node') {
    if (!statSync(source).isDirectory()) throw Error('Expected local Miniflare directory')
    const image = JSON.parse(await directory(source, stub => stub.exportSnapshot()))
    closeSync(openSync(destination, 'wx', 0o600))
    openStore(destination).close()
    return local(destination, false, db => restore(db, image))
  }
  throw Error('Use to-do or to-node')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const count = await migrate(...process.argv.slice(2))
  console.log('Local migration complete:', count, 'rows')
}
