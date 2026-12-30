import assert from 'node:assert/strict'
import test from 'node:test'
import { contactOf, qqContacts, sessionDisplays } from '../src/qq/qq-contacts.ts'
import { qqTaskStatus, qqTurnOutcome } from '../src/qq/qq-task-status.ts'
import { qqTopicOptions, readTopicConfig, registerTopicConfig, topicKey } from '../src/qq/qq-topic-options.ts'

const base = {
  key: 'one', name: 'Agent', kind: 'chat', agent: 'codex',
  workspaceId: 'project', sessionId: 's1', hostId: 'local', updatedAt: 500
}
const next = { ...base, key: 'two', sessionId: 's2', updatedAt: 600 }
const alias = { name: '小程', avatar: null, project: '桌面' }

test('a contact keeps separate sessions, with independent hosts, workspaces and Bot ids', () => {
  const remote = { ...base, key: 'remote', hostId: 'runtime:paired' }
  const other = { ...base, key: 'other', workspaceId: 'project-two' }
  const bot = { ...base, kind: 'bot', key: 'bot', bot: { id: 'a' } }
  const side = { ...next, key: 'side', bot: { id: 'a' } }
  const rows = [base, next, remote, other, bot, side, { ...bot, key: 'b', bot: { id: 'b' } },
    { ...base, room: true }, { ...base, kind: 'terminal' }]
  const id = contactOf(base)
  const contacts = qqContacts(rows, { [id]: alias })
  assert.equal(contacts.length, 5)
  assert.deepEqual(contacts.find((contact) => contact.name === alias.name).sessions, [next, base])
  assert.deepEqual(contacts.find((contact) => contact.id === contactOf(bot)).sessions, [side, bot])
  assert.deepEqual(sessionDisplays(rows, { [id]: alias }), { one: alias, two: alias })
  assert.deepEqual(sessionDisplays(rows, { one: alias }), { one: alias })
})

test('inherited options are reported or applied values in the current structured catalog only', () => {
  function option(id, value, extra) {
    return { id, valueSource: 'reported', transport: 'agent-session',
      kind: { type: 'select', currentValue: value, choices: [{ value }] }, ...extra }
  }
  const picks = [option('model', 'chosen'), option('effort', 'high', { valueSource: 'applied' })]
  const excluded = ['account', 'permissionMode', 'prompt', 'history', 'forkFrom', 'resumeFrom',
    'serviceTier', 'sessionId', 'draft'].map((id) => option(id, 'private'))
  for (const valueSource of ['dispatched', 'default', 'unknown']) {
    excluded.push(option('model', 'pending', { valueSource }))
  }
  excluded.push(option('effort', 'old', { transport: 'catalog' }),
    option('model', 'absent', { kind: { type: 'select', currentValue: 'absent', choices: [] } }))
  assert.deepEqual(qqTopicOptions([...picks, ...excluded]), { model: 'chosen', effort: 'high' })
  assert.deepEqual(qqTopicOptions(excluded), {})
})

test('configuration never crosses profiles, sessions, windows with different owners or stale mounts', () => {
  const key = topicKey('profile', base.hostId, base.workspaceId, base.sessionId)
  const older = registerTopicConfig(key, { agent: 'claude', options: {} })
  const current = registerTopicConfig(key, { agent: 'codex', options: { model: 'chosen' } })
  older()
  assert.equal(readTopicConfig('profile', base).agent, 'codex')
  assert.equal(readTopicConfig('profile', { ...base, chatTitleAgent: 'claude' }), undefined)
  assert.equal(readTopicConfig('other', base), undefined)
  assert.equal(readTopicConfig('profile', next), undefined)
  assert.equal(readTopicConfig('profile', { ...base, hostId: 'runtime:other' }), undefined)
  current()
  assert.equal(readTopicConfig('profile', base), undefined)
})

test('missing, interrupted and failed outcomes are never described as successful', () => {
  assert.equal(qqTaskStatus(undefined), '状态未知')
  assert.equal(qqTaskStatus('done'), '结果未确认')
  assert.equal(qqTaskStatus('done', 'interruption'), '已中断')
  assert.equal(qqTurnOutcome('failure'), '执行失败')
  assert.equal(qqTurnOutcome('success'), '已完成')
})
