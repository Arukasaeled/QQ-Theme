import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { generateKeyPairSync, randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { maintain } from '../maintenance.mjs'
import { openStore, schema } from '../store.mjs'

function paths(t) {
  const dir = mkdtempSync(join(tmpdir(), 'qq-maintenance-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return { dir, source: join(dir,'active.sqlite'), snapshot: join(dir,'backup.sqlite'), target: join(dir,'restored.sqlite') }
}

test('online WAL backup excludes uncommitted and later writes, restores grants and disables old devices', async t => {
  const { source, snapshot, target } = paths(t)
  const store = openStore(source)
  const login = sub => store.identify(sub, randomUUID(), Date.now() + 30000)
  const owner = login('test-private-owner'), peer = login('test-private-peer')
  const A = (action, data) => store.dispatch(owner, action, data).value
  const B = (action, data) => store.dispatch(peer, action, data).value
  const key = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'der' }).toString('base64url')
  const { id } = A('request', { peer })
  B('answer', { id, accept: true })
  B('pair', { device: key, label: 'test-device' })
  const chat = A('direct', { peer })
  const cursor = B('direct', { peer: owner })
  const file = { name: 'private.txt', base64: 'aGk=', seconds: 3600 }
  const { seq } = A('message', { ...chat, request: 'first', body: 'private text', file })
  B('receipt', { ...cursor, seq })
  const { room } = A('create', {
    request: 'share', title: 'private title', seconds: 600, role: 'Viewer', rows: [], peer
  })
  B('respond', { id: B('state').invitations[0].id, accept: true })
  A('revoke', { room, peer })
  assert.ok(statSync(source + '-wal').size > 0)
  const write = new DatabaseSync(source)
  try {
    write.exec("BEGIN IMMEDIATE; INSERT INTO identities VALUES('uncommitted','pending','pending',1)")
    const report = await maintain('backup', source, snapshot)
    assert.equal(report.counts.accounts, 2)
    assert.equal(report.counts.messages, 1)
    assert.equal(report.counts.activeDevices, 1)
    assert.equal(report.counts.revocations, 1)
    assert.equal(report.counts.attachmentBytes, 2)
    assert.equal(report.journal, 'delete')
    assert.equal(existsSync(snapshot + '-wal'), false)
    write.exec('ROLLBACK')
    A('message', { ...chat, body: 'later', request: 'second' })
    assert.equal((await maintain('status', source)).counts.messages, 2)
    assert.equal(store.isActive(peer, key), true)
  } finally {
    write.close()
    store.close()
  }

  const output = await maintain('restore', snapshot, target)
  assert.equal(output.integrity, 'ok')
  assert.equal(output.counts.activeDevices, 0)
  assert.equal((await maintain('status', snapshot)).counts.activeDevices, 1)
  const cli = fileURLToPath(new URL('../maintenance.mjs', import.meta.url))
  const raw = execFileSync(process.execPath, [cli, 'status', target], { encoding: 'utf8', windowsHide: true })
  assert.equal(JSON.parse(raw).counts.friendPairs, 1)
  for (const secret of ['private', owner, peer, key, file.base64, 'test-device']) assert.ok(!raw.includes(secret))

  const restored = openStore(target)
  try {
    assert.equal(restored.identify('test-private-peer', randomUUID(), Date.now() + 30000), peer)
    assert.throws(() => restored.identify('test-private-peer', randomUUID(), Date.now() + 30000, key), /unpaired/)
    const call = (action, data) => restored.dispatch(peer, action, data).value
    assert.equal(call('state').friends[0].id, owner)
    assert.equal(call('state').chats[0].unread, 0)
    assert.deepEqual(call('history', cursor).rows.map(row => row.body), ['private text'])
    assert.deepEqual(call('download', { ...cursor, seq }), { name: file.name, base64: file.base64 })
    assert.throws(() => call('read', { room }), /denied/)
    const next = call('message', { ...cursor, request: 'next', body: 'after restart' })
    assert.ok(next.seq > seq)
  } finally { restored.close() }
})

test('v1 backup retains its schema, restore migrates a new file and preserves identities', async t => {
  const { source, snapshot, target } = paths(t)
  const v1 = new DatabaseSync(source)
  try {
    v1.exec(readFileSync(new URL('../001.sql', import.meta.url), 'utf8'))
    v1.exec("INSERT INTO identities VALUES('one','first','first',1),('two','second','second',2)")
    v1.exec("INSERT INTO friends(user,peer) VALUES('one','two'),('two','one')")
  } finally { v1.close() }
  const cli = fileURLToPath(new URL('../maintenance.mjs', import.meta.url))
  const run = (...args) => JSON.parse(execFileSync(process.execPath, [cli, ...args], { encoding:'utf8', windowsHide:true }))
  assert.equal(run('backup', source, snapshot).schema, 1)
  assert.equal(run('restore', snapshot, target).schema, schema)
  assert.equal((await maintain('status', source)).schema, 1)
  assert.equal((await maintain('status', snapshot)).schema, 1)
  const active = openStore(target)
  try {
    assert.equal(active.dispatch('one', 'state').value.friends[0].id, 'two')
    assert.ok(active.dispatch('two', 'direct', { peer:'one' }).value.thread)
  } finally { active.close() }
})

test('concurrent backups only publish a single verified file', async t => {
  const { dir, source, snapshot } = paths(t)
  openStore(source).close()
  const results = await Promise.allSettled([
    maintain('backup', source, snapshot),
    maintain('backup', source, snapshot)
  ])
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1)
  assert.equal(results.find(result => result.status === 'rejected').reason.code, 'TARGET_EXISTS')
  assert.equal((await maintain('status', snapshot)).integrity, 'ok')
  assert.equal(readdirSync(dir).some(name => name.startsWith('.qq-transfer-')), false)
})

test('invalid database, damaged constraints, sidecars and existing targets fail closed', async t => {
  const { dir, source, snapshot, target } = paths(t)
  openStore(source).close()
  writeFileSync(snapshot, 'reserved')
  writeFileSync(target + '-wal', 'reserved')
  for (const action of ['backup','restore']) {
    for (const path of [source, snapshot, target]) {
      await assert.rejects(maintain(action, source, path), { code:'TARGET_EXISTS' })
    }
  }
  assert.equal(readFileSync(snapshot,'utf8'), 'reserved')
  assert.equal(readFileSync(target + '-wal','utf8'), 'reserved')
  const out = join(dir, 'other.sqlite')
  await assert.rejects(maintain('restore', snapshot, out))
  const invalid = new DatabaseSync(source)
  try {
    invalid.exec('PRAGMA user_version=999')
    await assert.rejects(maintain('backup', source, out), { code:'UNSUPPORTED_SCHEMA' })
    invalid.exec('PRAGMA user_version=' + schema)
    invalid.exec("UPDATE permissions SET manage=1 WHERE role='Viewer'")
    await assert.rejects(maintain('restore', source, out), { code:'ROLE_MISMATCH' })
    invalid.exec("UPDATE permissions SET manage=0 WHERE role='Viewer'")
    invalid.exec("PRAGMA foreign_keys=OFF; INSERT INTO friends(user,peer) VALUES('one','two')")
    await assert.rejects(maintain('restore', source, out), { code:'FOREIGN_KEY_FAILED' })
    invalid.exec("INSERT INTO identities VALUES('one','first','first',1),('two','second','second',2)")
    await assert.rejects(maintain('status', source), { code:'RELATION_MISMATCH' })
  } finally { invalid.close() }
  assert.equal(existsSync(out), false)
  assert.equal(readdirSync(dir).some(name => name.startsWith('.qq-transfer-')), false)
})
