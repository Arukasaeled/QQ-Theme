const status = {
  unsupported: '当前宿主没有开放此能力。',
  consent_required: '需要在 Orca 中授权。',
  capability_denied: '当前授权不允许此操作。',
  not_permitted: '当前面板无权调用。',
  unavailable: '宿主服务暂不可用。',
  timeout: '宿主服务响应超时。',
  rate_limited: '请求过于频繁，请稍后重试。',
  stale_reference: '工作区列表已更新，请刷新后重试。',
  action_failed: '请求失败，请在 Orca 中核对目标。'
}
const agentState = { working: '进行中', blocked: '受阻', waiting: '等待', done: '完成',
  permission: '待审批', active: '活动', inactive: '未活动' }
const byId = (id) => document.getElementById(id)
const showError = (node, state) => { node.textContent = status[state] ?? status.action_failed }

async function request(operation, input) {
  if (!window.orca?.host.has('plugin.request')) return { state: 'unsupported' }
  try {
    const { output } = await window.orca.host.call('plugin.request',
      { name: operation, ...(input ? { input } : {}) })
    return { state: 'ok', data: output }
  } catch (error) {
    return { state: error?.code ?? 'action_failed' }
  }
}

function showRows(node, rows, description, append) {
  const list = document.createElement('ul')
  for (const row of rows) {
    const item = document.createElement('li')
    item.textContent = description(row)
    append?.(item, row)
    list.append(item)
  }
  node.replaceChildren(list)
}

export async function readCurrent(orca) {
  if (!orca?.host.has('workspace.readContext')) return { state: 'unsupported' }
  try {
    const context = await orca.host.call('workspace.readContext', {})
    if (!context) return { state: 'no_workspace' }
    const name = context.displayName
    if (!orca.host.has('agents.list')) return { state: 'unsupported', name }
    const id = context.workspaceId
    const scoped = Boolean(id && orca.api.major === 1 && orca.api.minor >= 10)
    const { agents } = await orca.host.call('agents.list', scoped ? { workspaceId: id } : {})
    const updated = await orca.host.call('workspace.readContext', {})
    if (!updated || id !== updated.workspaceId || context.branch !== updated.branch || name !== updated.displayName) {
      return { state: 'focus_changed' }
    }
    return { state: 'ok', name, scoped, agents }
  } catch (error) {
    return { state: error?.code ?? 'action_failed' }
  }
}

async function showCurrent() {
  const node = byId('current')
  const result = await readCurrent(window.orca)
  if (result.state === 'no_workspace') { node.textContent = '当前未聚焦工作区。'; return }
  if (result.state === 'focus_changed') { node.textContent = '焦点已变化，请刷新。'; return }
  if (result.state !== 'ok') {
    showError(node, result.state)
    if (result.name) node.prepend(result.name + ' · ')
    return
  }
  const { name, agents, scoped } = result
  node.textContent = name + ' · 返回 ' + agents.length + ' 个智能体'
  if (!scoped) node.append(' · 按当前焦点查询')
  if (!agents.length) return
  const details = document.createElement('div')
  showRows(details, agents, (row) => [row.agent ?? '智能体', agentState[row.state] ?? '状态未知'].join(' · '))
  node.append(details)
}

export function workspaceNotes({ rows, truncated, statusTruncated, statusSupported, skipped, ambiguous }) {
  const notes = []
  if (!statusSupported) notes.push('当前宿主没有开放列表状态。')
  if (truncated) notes.push('工作区列表已截断。')
  if (statusTruncated) notes.push('部分工作区状态已截断。')
  if (ambiguous) notes.push('有重复的工作区标识，请在 Orca 侧栏选择对应主机。')
  if (!rows.length) notes.push('宿主未返回可达工作区。')
  const reasons = [['offline', '离线'], ['timeout', '超时'], ['error', '读取失败']]
    .filter(([key]) => skipped[key] > 0)
    .map(([key, label]) => label + ' ' + skipped[key] + ' 台')
  notes.push(reasons.length ? '已跳过部分 WSL 主机（' + reasons.join('，') + '）。'
    : '离线主机的工作区或状态可能不可见。')
  return notes.join('')
}

function showWorkspaces(result, canOpen) {
  const node = byId('workspaces')
  if (result.state !== 'ok') return showError(node, result.state)
  const { rows } = result.data
  showRows(node, rows, (row) => [row.name, row.branch,
    { local: '本机', remote: '远程', unknown: '主机未知' }[row.host],
    agentState[row.state] ?? '状态未知'].filter(Boolean).join(' · '),
  canOpen ? (item, row) => {
    if (!row.ref) return
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = '打开工作区'
    button.addEventListener('click', async () => {
      button.disabled = true
      const reply = await request('workspaces.open', { ref: row.ref })
      const state = reply.state === 'ok' ? reply.data.state : reply.state
      if (state === 'ok' && reply.data.data.opened) byId('notice').textContent = '已打开工作区。'
      else showError(byId('notice'), state)
      button.disabled = false
    })
    item.append(' ', button)
  } : undefined)
  node.append(workspaceNotes(result.data))
}

function showHistory(result) {
  const node = byId('history')
  if (result.state !== 'ok') return showError(node, result.state)
  const { rows, truncated } = result.data
  showRows(node, rows, (row) => [row.agent, row.running ? '本机运行中' : '历史'].join(' · '))
  if (truncated) node.append('本机历史已截断，当前显示 ' + rows.length + ' 条。')
  else if (!rows.length) node.append('宿主未返回本机历史。')
}

async function refresh() {
  const button = byId('refresh')
  button.disabled = true
  byId('notice').textContent = '正在读取…'
  try {
    const [answer] = await Promise.all([request('workspaces.snapshot'), showCurrent()])
    if (answer.state !== 'ok') {
      showError(byId('workspaces'), answer.state)
      showError(byId('history'), answer.state)
    } else {
      showWorkspaces(answer.data.workspaces, answer.data.canOpen)
      showHistory(answer.data.history)
    }
    byId('notice').textContent = ''
  } finally {
    button.disabled = false
  }
}

if (typeof document !== 'undefined') {
  byId('refresh').addEventListener('click', refresh)
  void refresh()
}
