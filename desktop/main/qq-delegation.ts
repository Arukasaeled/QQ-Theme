import { randomUUID } from 'node:crypto'
import { configuredWSL } from './qq-delegation-wsl.ts'
import { applyFile, check, checksPass, localModel, pickGrants, work,
  type FileGrant, type Plan, type Proposal, type Replacement } from './qq-delegation-engine.ts'

type Envelope = { ok?: boolean; error?: string; value?: unknown; live?: boolean }
type Call = (op: string, payload: unknown) => Promise<Envelope>
type Current = () => boolean
type Input = Replacement & {
  op: string; id: string; revision: number; item: number
}
type Detail = {
  id: string; owner: string; assignee: string; status: string; revision: number; expires: number
  plan: Plan; spec: Parameters<typeof work>[0]; result: Proposal; execution: string
  decisions: { item: number; outcome: string; request: string; deadline: number }[]
}
type Picker = {
  pick: (target?: string) => Promise<string[]>
  confirm: (path: string, file: FileGrant) => Promise<boolean>
  confirmModel?: (plan: Plan, count: number) => Promise<boolean>
}

const running = new Map<string,AbortController>()
export function clearDelegation() {
  for (const worker of running.values()) worker.abort()
  running.clear()
}

function publicCode(error: unknown) {
  const code = error instanceof Error ? error.message : ''
  return /^(?:task_[a-z_]+|identity|inactive|offline|unknown|sign_in|invalid|conflict|too_large|denied|rate_limit)$/.test(code)
    ? code : 'task_disk'
}

async function handle(user: string, input: Input, call: Call, current: Current, picker: Picker) {
  const { op, id, revision, item } = input
  const key = JSON.stringify([user,id])
  const verify = () => check(current(), 'identity')
  verify()
  if (op === 'config') return { model: localModel()?.model ?? null, wsl:configuredWSL() }
  if (op === 'pick') {
    const paths = await picker.pick()
    verify()
    return paths.length ? pickGrants(paths) : null
  }
  check(typeof id === 'string' && id.length <= 64 && Number.isSafeInteger(revision))
  if (op === 'interrupt') {
    running.get(key)?.abort()
    return {}
  }
  async function send<T>(action: string, payload: object = {}): Promise<T> {
    verify()
    const reply = await call(action, { id, revision, ...payload })
    if (!reply.ok) throw Error(reply.error || 'unknown')
    verify()
    return reply.value as T
  }
  async function load() {
    const task = await send<Detail>('taskget')
    check(task.id === id && task.revision === revision && task.expires > Date.now() && task.spec, 'denied')
    return task
  }
  const task = await load()
  if (op === 'run') {
    check(task.assignee === user && task.status === 'accepted' && task.plan && !running.has(key), 'conflict')
    if (input.runtime === 'wsl') check(task.plan.agent !== 'llama' && configuredWSL(), 'task_wsl_config')
    if (task.plan.agent === 'llama') {
      check(task.plan.model === localModel()?.model, 'task_model')
      check(await picker.confirmModel?.(task.plan, task.spec.files.length), 'task_stopped')
      verify()
      check(!running.has(key), 'conflict')
    }
    const controller = new AbortController()
    running.set(key, controller)
    let timer: ReturnType<typeof setTimeout> | undefined
    let checkTimer: ReturnType<typeof setInterval> | undefined
    let execution: string | undefined
    try {
      const started = await send<{ execution: string; runUntil: number }>('taskact', { op:'start' })
      execution = started.execution
      const budget = Math.min(task.plan.seconds * 1000, started.runUntil - Date.now())
      check(budget > 0 && execution, 'denied')
      timer = setTimeout(() => controller.abort(), budget)
      // External cancellation also interrupts a local model without waiting for a reply.
      let pending = false
      checkTimer = setInterval(() => {
        if (pending) return
        pending = true
        void load().then(latest => {
          if (latest.status !== 'running' || latest.execution !== execution) controller.abort()
        }, () => controller.abort()).finally(() => { pending = false })
      }, 2000)
      const result = await work(task.spec, task.plan, input, controller.signal)
      clearInterval(checkTimer)
      controller.signal.throwIfAborted()
      await send('taskact', { op:'ready', execution })
      controller.signal.throwIfAborted()
      // The assignee reviews this local proposal before a separate taskresult call.
      return { execution, result }
    } catch (error) {
      if (execution && current()) {
        try { await send('taskact', { op:'reset', execution }) }
        catch { throw Error('task_reset') }
      }
      if (controller.signal.aborted) throw Error('task_stopped')
      if (task.plan.agent === 'llama' && publicCode(error) === 'task_disk') throw Error('task_model')
      throw error
    } finally {
      clearTimeout(timer)
      clearInterval(checkTimer)
      if (running.get(key) === controller) running.delete(key)
    }
  }
  check(op === 'apply' || op === 'reconcile')
  check(task.owner === user && task.status === 'submitted' && Number.isInteger(item) && task.result)
  const candidate = task.result.changes[item]
  const base = task.spec.files.find(file => file.name === candidate?.name)
  check(base && candidate && checksPass(task.spec, task.result.changes), 'task_tests')
  const paths = await picker.pick(base.name)
  verify()
  if (!paths.length) return null
  const [observed] = pickGrants(paths)
  check(paths.length === 1 && observed.name === base.name, 'task_name')
  if (op === 'reconcile') {
    const pending = task.decisions.find(d => d.item === item && d.outcome === 'pending')
    check(pending && pending.deadline <= Date.now(), 'conflict')
    const outcome = observed.text === candidate.text ? 'observed' : observed.text === base.text ? 'error' : 'conflict'
    await send('taskfinish', { item, request:pending.request, outcome })
    return { outcome }
  }
  const request = randomUUID()
  if (observed.text !== base.text || observed.base !== base.base) {
    await send('taskact', { item, op:'conflict', request })
    throw Error('task_base')
  }
  if (!await picker.confirm(paths[0], base)) return null
  const permit = await send<{ deadline: number }>('taskapply', { item, request, base:base.base })
  const latest = await load()
  const pending = latest.decisions.find(d => d.item === item && d.request === request && d.outcome === 'pending')
  check(pending && pending.deadline === permit.deadline && latest.owner === user && latest.status === 'submitted' &&
    latest.result.changes[item]?.text === candidate.text && latest.result.changes[item]?.base === candidate.base, 'denied')
  try {
    applyFile(paths[0], base, candidate, () => current() && Date.now() < permit.deadline)
  } catch (error) {
    // If a filesystem error may have occurred after rename, never grant another write on trust.
    const code = publicCode(error)
    if (code === 'task_base') {
      await send('taskfinish', { item, request, outcome:'conflict' })
      throw error
    }
    throw Error('task_uncertain')
  }
  try { await send('taskfinish', { item, request, outcome:'applied' }) }
  catch { throw Error('task_uncertain') }
  return { outcome:'applied' }
}

const nativePicker: Picker = {
  async confirmModel(plan, count) {
    const { dialog } = await import('electron')
    const reply = await dialog.showMessageBox({
      type:'question', title:'运行本机模型', message:'确认向本机 llama.cpp 提交本次委托？',
      detail:'模型别名 ' + plan.model + ' · ' + count + ' 份文件及核准的上下文\n单次最多 ' +
        plan.tokens + ' 个输出 Token，超时 ' + plan.seconds + ' 秒。\n请确认这是由你管理的本机模型服务，且未接入计费代理。',
      buttons:['取消','在本机运行'], defaultId:0, cancelId:0, noLink:true
    })
    return reply.response === 1
  },
  async pick(target) {
    const { dialog } = await import('electron')
    const reply = await dialog.showOpenDialog({
      title: target ? '核对本机原件 · ' + target : '选择允许修改的文本文件 · 最多 8 个，合计 64 KiB',
      properties: target ? ['openFile'] : ['openFile','multiSelections']
    })
    return reply.canceled ? [] : reply.filePaths
  },
  async confirm(path, file) {
    const { dialog } = await import('electron')
    const reply = await dialog.showMessageBox({
      type:'warning', title:'应用已审核的修改', message:'确认替换这份本机文件？',
      detail:path + '\n\n基准 SHA-256\n' + file.base + '\n\n请先保存编辑器中未写入磁盘的更改。仅应用所选文件，不会执行其内容。',
      buttons:['取消','应用修改'], defaultId:0, cancelId:0, noLink:true
    })
    return reply.response === 1
  }
}

export async function delegation(user: string, payload: unknown, call: Call, current: Current,
  picker: Picker = nativePicker): Promise<Envelope> {
  try {
    check(payload && typeof payload === 'object')
    const value = await handle(user, payload as Input, call, current, picker)
    check(current(), 'identity')
    return { ok:true, value }
  } catch (error) { return { error:publicCode(error) } }
}
