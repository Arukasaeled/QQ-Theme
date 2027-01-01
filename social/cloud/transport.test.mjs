import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { WebSocket } from 'ws'
import { callSocial, issueProof } from '../../desktop/main/qq-transport.ts'
import { initialize } from '../init-local.mjs'
import { createSocial } from '../server.mjs'
import { startLocal } from './serve-local.mjs'

async function groupAndSpace(origin, audience, ca, key) {
  const account = async subject => {
    const proof = issueProof(subject, audience, key)
    const { user, token } = await callSocial(origin, ca, null, 'login', { proof })
    return { user, call: (op, payload) => callSocial(origin, ca, token, op, payload) }
  }
  const owner = await account('group-owner')
  const member = await account('group-member')
  const third = await account('group-third')
  const { id } = await owner.call('request', { peer: member.user })
  await member.call('answer', { id, accept: true })
  const cursor = await owner.call('group', { title: 'Protocol', request: 'group' })
  await owner.call('message', { ...cursor, body: 'old', request: 'first' })
  const invite = await owner.call('groupinvite', { ...cursor, history: false, peer: member.user, request: 'invite' })
  await member.call('groupanswer', { id: invite.id, accept: true })
  const peer = { thread: cursor.thread, membership: invite.id }
  const { seq } = await owner.call('message', { ...cursor, body: 'new', request: 'second' })
  const page = await member.call('history', peer)
  await member.call('delivered', { ...peer, seq })
  const receipt = (await owner.call('history', cursor)).members.find(row => row.id === member.user)
  await owner.call('groupremove', { ...cursor, peer: member.user })
  await assert.rejects(member.call('history', peer), /denied/)
  const post = await owner.call('publish', { request: 'post', kind: 'result', visibility: 'friends', body: 'approved' })
  await member.call('comment', { id: post.id, request: 'reply', body: 'read' })
  await member.call('like', { id: post.id, liked: true })
  const entry = (await member.call('space', { peer: owner.user })).rows[0]
  const hidden = (await third.call('space', { peer: owner.user })).rows.length
  await owner.call('visibility', { id: post.id, visibility: 'public' })
  const publicEntry = (await third.call('space', { peer: owner.user })).rows[0]
  return {
    messages: page.rows.map(m => m.body), delivered: receipt.delivered === seq,
    unread: receipt.read < seq, comments: entry.comments.map(c => c.body), likes: entry.likes,
    hidden, publicComments: publicEntry.comments.length, publicLikes: publicEntry.likes
  }
}

test('desktop HTTPS/WSS transport and equivalent Node / workerd group and space grants', async t => {
  const root = mkdtempSync(join(tmpdir(), 'qq-worker-tls-'))
  const dir = join(root, 'keys')
  t.after(() => rmSync(root, { recursive: true, force: true }))
  initialize(dir)
  const read = file => readFileSync(join(dir, file))
  const reservation = createServer()
  reservation.listen(0, '127.0.0.1')
  await once(reservation, 'listening')
  const origin = 'https://127.0.0.1:' + reservation.address().port
  await new Promise(resolve => reservation.close(resolve))
  const ca = read('server.pem')
  const worker = await startLocal({ QQ_SOCIAL_URL: origin, QQ_SOCIAL_DIR: dir })
  try {
    const audience = 'https://127.0.0.1'
    const node = createSocial({
      database: join(root, 'node.sqlite'), key: read('server.key'), cert: ca, issuer: read('issuer.pub'), audience
    })
    node.server.listen(0, '127.0.0.1')
    await once(node.server, 'listening')
    try {
      const nodeOrigin = audience + ':' + node.server.address().port
      const expected = await groupAndSpace(nodeOrigin, audience, ca, read('issuer.key'))
      assert.deepEqual(expected, {
        messages: ['new'], delivered: true, unread: true, comments: ['read'], likes: 1,
        hidden: 0, publicComments: 0, publicLikes: 0
      })
      assert.deepEqual(await groupAndSpace(origin, origin, ca, read('issuer.key')), expected)
    } finally { await node.close() }
    const proof = issueProof('transport-test', origin, read('issuer.key'))
    const { token, user } = await callSocial(origin, ca, null, 'login', { proof })
    assert.equal((await callSocial(origin, ca, token, 'state', {})).me.id, user)
    const ws = new WebSocket(origin.replace('https:', 'wss:') + '/v1/live', {
      ca, headers: { Authorization: 'Bearer ' + token }, handshakeTimeout: 5000
    })
    try {
      await once(ws, 'open')
      const received = once(ws, 'message', { signal: AbortSignal.timeout(5000) })
      ws.send('ping')
      assert.equal((await received)[0].toString(), 'pong')
      const changed = once(ws, 'message', { signal: AbortSignal.timeout(5000) })
      await callSocial(origin, ca, token, 'profile', { name: 'TLS test' })
      assert.equal((await changed)[0].toString(), 'changed')
      const closed = once(ws, 'close', { signal: AbortSignal.timeout(5000) })
      await callSocial(origin, ca, token, 'logout', {})
      await closed
      await assert.rejects(callSocial(origin, ca, token, 'state', {}), /sign_in/)
    } finally { ws.terminate() }
  } finally { await worker.dispose() }
})
