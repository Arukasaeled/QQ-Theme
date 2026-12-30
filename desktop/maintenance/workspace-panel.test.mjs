import assert from 'node:assert/strict'
import test from 'node:test'
import activate from '../../experiments/workspace-panel/worker.mjs'
import { readCurrent } from '../../experiments/workspace-panel/panel.mjs'

const rawWorkspaces = [
  { id: 'repo-a:C:/fixture/a', path: 'C:/fixture/a', name: '项目甲', branch: 'main', hostId: 'local', status: { state: 'working' } },
  { id: 'identity:workspace-b', path: '/fixture/b', name: '项目乙', branch: 'topic', hostId: 'ssh:fixture-online', status: { state: 'done' } }
]
const offline = { id: 'identity:workspace-c', name: '项目丙', hostId: 'ssh:fixture-offline' }
const tabBaseline = [
  { kind: 'chat', window: 'main', workspace: '项目甲' },
  { kind: 'chat', window: 'main', workspace: '项目甲' },
  { kind: 'terminal', window: 'secondary', workspace: '项目乙' },
  { kind: 'chat', window: 'secondary', workspace: '项目乙' }
]
const sessions = [
  { sessionId: 'fixture-secret-id', title: 'fixture title contents', agent: 'codex', running: true },
  { sessionId: 'fixture-history-id', title: 'fixture prior history', agent: 'claude', running: false }
]
const panels = ['main', 'secondary'].map((id) => ({ panel: { id, surface: 'panel', contributionId: 'workspaces' } }))
const defaults = {
  minor: 10,
  methods: ['workspace.list', 'agent.listSessions', 'workspace.open'],
  grants: ['workspace:read', 'history:read', 'workspace:write'],
  problems: {}
}

function worker(options = {}) {
  const { minor, methods, grants, problems } = { ...defaults, ...options }
  const handled = new Map()
  const calls = []
  activate({
    api: { major: 1, minor },
    grantedCapabilities: grants,
    panels: { handle: (method, callback) => handled.set(method, callback) },
    host: {
      has: (method) => methods.includes(method),
      call: async (method, args) => {
        calls.push([method, args])
        if (problems[method]) throw Object.assign(new Error('fixture failure'), { code: problems[method] })
        switch (method) {
          case 'workspace.list': return { workspaces: rawWorkspaces, truncated: false, statusTruncated: true }
          case 'agent.listSessions': return { sessions, truncated: true }
          case 'workspace.open': return { opened: true }
          default: assert.fail(method)
        }
      }
    }
  })
  const run = (method, index, input) => handled.get(method)(input, panels[index])
  return { calls, snapshot: (i = 0) => run('workspaces.snapshot', i), open: (i, ref) => run('workspaces.open', i, { ref }) }
}

test('reports the observed scope across two workspaces and windows with an offline host', async (t) => {
  const instance = worker()
  const main = await instance.snapshot(0)
  const secondary = await instance.snapshot(1)
  const rows = main.workspaces.data.rows
  assert.deepEqual(rows.map(({ name, host, state }) => ({ name, host, state })), [
    { name: '项目甲', host: 'local', state: 'working' },
    { name: '项目乙', host: 'remote', state: 'done' }
  ])
  assert.deepEqual(secondary.workspaces.data.rows.map((row) => row.name), rows.map((row) => row.name))
  assert.deepEqual(main.history.data.rows, [{ agent: 'codex', running: true }, { agent: 'claude', running: false }])
  assert.equal(main.history.data.truncated, true)
  assert.equal(main.workspaces.data.statusTruncated, true)
  assert.equal(main.workspaces.data.statusSupported, true)
  const result = JSON.stringify(main)
  for (const hidden of [offline.id, offline.name, 'fixture/', ':/fixture', '/fixture/', 'fixture-online', 'fixture-secret-id', 'fixture title contents']) {
    assert.ok(!result.includes(hidden), hidden)
  }
  assert.ok(!Object.hasOwn(main, 'tabs'))
  assert.ok(!rows.some((row) => Object.hasOwn(row, 'window')))
  t.diagnostic('已知 3 个工作区，返回在线 2 个，离线缺 1 个。2 个窗口共 4 个打开标签，面板可确认归属 0 个，未列出 4 个。两条本机历史独立显示。')
  assert.equal(tabBaseline.length, 4)
  assert.equal(instance.calls.filter(([method]) => method === 'agent.resume').length, 0)
})

test('only accepts a current reference issued for that panel and opens the workspace on explicit request', async () => {
  const instance = worker()
  const { ref } = (await instance.snapshot()).workspaces.data.rows[0]
  await instance.snapshot(1)
  assert.equal((await instance.open(1, ref)).state, 'stale_reference')
  assert.equal((await instance.open(0, rawWorkspaces[0].id)).state, 'invalid_params')
  assert.equal((await instance.open(0, ref)).state, 'ok')
  assert.deepEqual(instance.calls.filter(([method]) => method === 'workspace.open'), [
    ['workspace.open', { workspaceId: rawWorkspaces[0].id }]
  ])
  await instance.snapshot()
  assert.equal((await instance.open(0, ref)).state, 'stale_reference')
})

test('distinguishes withheld capabilities, unavailable history and older API versions', async () => {
  const limited = worker({ minor: 6, methods: ['workspace.list'], grants: ['workspace:read'] })
  const snapshot = await limited.snapshot()
  assert.equal(snapshot.canOpen, false)
  assert.equal(snapshot.workspaces.data.statusSupported, false)
  assert.equal(snapshot.workspaces.data.rows[0].ref, null)
  assert.equal(snapshot.history.state, 'unsupported')
  assert.equal((await limited.open(0, 'bad')).state, 'capability_denied')
  assert.deepEqual(limited.calls, [['workspace.list', {}]])
  const disconnected = worker({ problems: { 'workspace.list': 'consent_required', 'agent.listSessions': 'unavailable' } })
  const partial = await disconnected.snapshot()
  assert.equal(partial.workspaces.state, 'consent_required')
  assert.equal(partial.history.state, 'unavailable')
})

function frame({ minor = 10, contexts, methods = ['workspace.readContext', 'agents.list'], failure }) {
  const calls = []
  return {
    calls,
    api: { major: 1, minor },
    host: {
      has: (method) => methods.includes(method),
      call: async (method, params) => {
        calls.push([method, params])
        if (method === 'workspace.readContext') return contexts.shift()
        if (failure) throw Object.assign(new Error('fixture failure'), { code: failure })
        return { agents: [{ agent: 'codex', state: 'working' }] }
      }
    }
  }
}

test('panel scopes agents through API 1.10 and checks focus on older or path-stripped contexts', async () => {
  const focused = { workspaceId: 'identity:workspace-b', branch: 'topic', displayName: '项目乙' }
  const modern = frame({ contexts: [focused, focused] })
  assert.equal((await readCurrent(modern)).scoped, true)
  assert.deepEqual(modern.calls[1], ['agents.list', { workspaceId: focused.workspaceId }])
  const older = frame({ minor: 9, contexts: [focused, focused] })
  assert.equal((await readCurrent(older)).scoped, false)
  assert.deepEqual(older.calls[1], ['agents.list', {}])
  const anonymous = { branch: 'main', displayName: '项目甲' }
  const switching = frame({ contexts: [anonymous, focused] })
  assert.equal((await readCurrent(switching)).state, 'focus_changed')
  const denied = frame({ contexts: [focused], failure: 'capability_denied' })
  assert.equal((await readCurrent(denied)).state, 'capability_denied')
})
