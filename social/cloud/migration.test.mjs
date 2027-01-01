import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID, generateKeyPairSync } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { openStore } from '../store.mjs'
import { issueProof } from '../../desktop/main/qq-transport.ts'
import { emulator } from './local.mjs'
import { migrate } from './migrate.mjs'

test('Node v1 → current schema → local SQLite DO, restart and issuer rotation → new Node', async t => {
  const root = mkdtempSync(join(tmpdir(), 'qq-do-move-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const source = join(root, 'source.sqlite'), persist = join(root, 'cloud'), restored = join(root, 'restored.sqlite')
  const v1 = new DatabaseSync(source)
  const a = 'a'.repeat(18), b = 'b'.repeat(18)
  try {
    v1.exec(readFileSync(new URL('../001.sql', import.meta.url), 'utf8'))
    v1.prepare('INSERT INTO identities VALUES(?,?,?,?),(?,?,?,?)')
      .run(a, 'test-owner', 'first', Date.now(), b, 'test-reader', 'second', Date.now())
    v1.prepare('INSERT INTO friends (user,peer) VALUES(?,?),(?,?)').run(a,b,b,a)
    assert.equal(v1.prepare('PRAGMA user_version').get().user_version, 1)
  } finally { v1.close() }
  const old = openStore(source)
  const A = (op, data) => old.dispatch(a, op, data).value
  const B = (op, data) => old.dispatch(b, op, data).value
  const device = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'der' }).toString('base64url')
  B('pair', { device, label: 'old' })
  assert.equal(B('state').devices[0].active, true)
  const { room } = A('create', {
    request: randomUUID(), peer: b, title: 'scope', seconds: 3600, role: 'Viewer',
    rows: [{ kind: 'human', body: 'private' }]
  })
  B('respond', { id: B('state').invitations[0].id, accept: true })
  A('close', { room })
  const chat = A('direct', { peer: b })
  const { seq } = A('message', { ...chat, body: 'before', request: randomUUID() })
  const snapshot = { title:'design', rows:[{kind:'human',body:'preview'}] }
  A('sharepost',{visibility:'friends',body:'',request:randomUUID(),snapshot})
  const peer = B('direct', { peer: a })
  old.close()
  assert.ok(await migrate('to-do', source, persist) > 0)
  await assert.rejects(migrate('to-do', source, persist), { code: 'EEXIST' })

  const issuer = generateKeyPairSync('ed25519')
  const audience = 'https://local.invalid'
  const bindings = {
    QQ_AUDIENCE: audience,
    QQ_ISSUER_SPKI: issuer.publicKey.export({ type: 'spki', format: 'der' }).toString('base64url')
  }
  const boot = async fn => {
    const mf = emulator(bindings, { persist })
    try {
      const call = async (token, op, body = {}, status = 200) => {
        const response = await mf.dispatchFetch(audience + '/v1/' + op, {
          method: 'POST', body: JSON.stringify(body),
          headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }
        })
        assert.equal(response.status, status, op)
        return response.json()
      }
      return await fn(call)
    } finally { await mf.dispose() }
  }
  const token = await boot(async call => {
    const login = await call(null, 'login', { proof: issueProof('test-reader', audience, issuer.privateKey) })
    assert.equal(login.user, b)
    const state = await call(login.token, 'state')
    assert.equal(state.chats[0].unread, 1)
    assert.equal(state.devices[0].active, false)
    assert.equal(state.friends[0].id, a)
    assert.deepEqual((await call(login.token,'space',{peer:a})).rows[0].snapshot,snapshot)
    await call(login.token, 'read', { room }, 403)
    await call(login.token, 'receipt', { ...peer, seq })
    return login.token
  })
  await boot(async call => {
    assert.equal((await call(token, 'state')).chats[0].unread, 0)
    await call(token, 'message', { ...peer, body: 'after', request: randomUUID(), reply: seq })
    await call(token, 'sharechat', { peer:a,body:'card',request:randomUUID(),snapshot })
    await call(token, 'read', { room }, 403)
  })
  const replacement = generateKeyPairSync('ed25519')
  bindings.QQ_ISSUER_SPKI = replacement.publicKey.export({ type: 'spki', format: 'der' }).toString('base64url')
  await boot(async call => {
    await call(token, 'state', {}, 401)
    await call(null, 'login', { proof: issueProof('test-reader', audience, issuer.privateKey) }, 401)
    const next = await call(null, 'login', { proof: issueProof('test-reader', audience, replacement.privateKey) })
    assert.equal(next.user, b)
    await call(next.token, 'read', { room }, 403)
  })
  assert.ok(await migrate('to-node', persist, restored) > 0)
  const active = openStore(restored)
  try {
    const rows = active.dispatch(a, 'history', chat).value.rows
    assert.deepEqual(rows.map(row => row.body), ['before', 'after', 'card'])
    assert.deepEqual(rows.at(-1).snapshot,snapshot)
    assert.deepEqual(active.dispatch(b,'space',{peer:a}).value.rows[0].snapshot,snapshot)
    assert.equal(active.dispatch(b, 'state').value.chats[0].unread, 0)
    assert.throws(() => active.dispatch(b, 'read', { room }), /denied/)
  } finally { active.close() }
  const retained = new DatabaseSync(source, { readOnly: true })
  try {
    assert.equal(retained.prepare('SELECT revoked FROM devices').get().revoked, null)
    assert.equal(retained.prepare('SELECT count(*) AS n FROM messages').get().n, 1)
  } finally { retained.close() }
  const db = new DatabaseSync(restored, { readOnly: true })
  try {
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok')
    assert.equal(db.prepare('PRAGMA foreign_key_check').get(), undefined)
    assert.equal(db.prepare("SELECT seq FROM sqlite_sequence WHERE name='events'").get().seq, 1)
    assert.equal(db.prepare("SELECT name FROM sqlite_schema WHERE name='qq_access'").get(), undefined)
  } finally { db.close() }
})
