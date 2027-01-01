import type { Ability, Entry } from './community-types'
import type { Agent, Check } from './delegation-types'

// All text in a transferable declaration comes from this renderer. No model
// address, prompt, path, command, user nickname or auth field is serializable.
export const agents = {
  trim:'清理行尾空白', json:'格式化 JSON', replace:'单次精确替换', llama:'本机 llama.cpp'
} satisfies Record<Agent,string>
export const checks = {
  nonempty:'非空', json:'非空及 JSON 语法', trim:'非空且行尾无空白'
} satisfies Partial<Record<Check,string>>
export const seconds = [15,60,120,300] as const
export const budgets = [512,2048,4096,8192] as const
export type Capability = {
  format:'orca-qq-capability/1'
  version:string
  agent:Agent
  check:keyof typeof checks
  seconds:typeof seconds[number]
  tokens:0 | typeof budgets[number]
}
export type Snapshot = { spec:Capability; actor:string | null; post:number | null }
export const initial:Capability = {
  format:'orca-qq-capability/1',version:'1.0.0',agent:'trim',check:'trim',seconds:60,tokens:0
}
export const versions = /^(?:0|[1-9][0-9]{0,3})(?:\.(?:0|[1-9][0-9]{0,3})){2}$/u

function exact(value:unknown,fields:string[]) {
  return value !== null && typeof value==='object' && !Array.isArray(value) &&
    Object.keys(value).length===fields.length && fields.every(field=>Object.hasOwn(value,field))
}
export function parseCapability(value:unknown):Capability {
  const spec = value as Capability
  if (!exact(spec,Object.keys(initial)) || spec.format!==initial.format ||
      typeof spec.version!=='string' || !versions.test(spec.version) ||
      typeof spec.agent!=='string' || !Object.hasOwn(agents,spec.agent) ||
      typeof spec.check!=='string' || !Object.hasOwn(checks,spec.check) ||
      !seconds.includes(spec.seconds) ||
      (spec.agent==='llama' ? !spec.tokens || !budgets.includes(spec.tokens) : spec.tokens!==0)) {
    throw Error('invalid_capability')
  }
  const { format,version,agent,check,seconds:limit,tokens } = spec
  return { format,version,agent,check,seconds:limit,tokens }
}

// Existing space protocol. The stable code identifies the template, while
// ordinary space clients can still display its Chinese description.
export function declaration(value:Capability) {
  const { version,agent,check,seconds,tokens } = parseCapability(value)
  const source = ['QQ 委托模板 1',agent,check,seconds,tokens].join(' · ')
  const execution = agent==='llama' ? '由执行方配置本机模型，单次输出上限 '+tokens+' Token' :
    agent==='replace' ? '执行方手填要替换的唯一文本，不调用模型' : '规则工具，不调用模型'
  const workflow = [
    '接受委托后读取授权文本，在独立副本中执行「'+agents[agent]+'」。',
    execution+'，建议限时 '+seconds+' 秒。',
    '逐文件检查「'+checks[check]+'」，执行方确认回传，委托人审核差异后决定是否应用。'
  ].join('\n')
  const tools:Ability['tools'] = ['read','edit','test']
  return { body:agents[agent],ability:{ version,source,tools,workflow } }
}

// Never convert a free-form post or an incomplete declaration into a recipe.
export function fromEntry(row:Entry):Snapshot | null {
  const a = row.ability
  if (row.kind!=='ability' || !a || typeof a.source!=='string' || !Array.isArray(a.tools) ||
      !/^[a-f0-9]{18}$/u.test(row.actor) || !Number.isSafeInteger(row.id) || row.id<1) return null
  const [,agent,check,limit,tokens] = a.source.split(' · ')
  let spec:Capability
  try {
    spec = parseCapability({ format:initial.format,version:a.version,agent,check,seconds:Number(limit),tokens:Number(tokens) })
  } catch { return null }
  const { body,ability } = declaration(spec)
  if (row.body!==body || a.source!==ability.source || a.workflow!==ability.workflow ||
      JSON.stringify(a.tools)!==JSON.stringify(ability.tools) || !exact(a,Object.keys(ability))) return null
  return { spec,actor:row.actor,post:row.id }
}

export function snapshotId({spec,actor,post}:Snapshot) {
  return JSON.stringify([actor,post,parseCapability(spec)])
}

export function catalogKey(actor:string) {
  return 'qq-capabilities-v1-' + actor
}

export function readCatalog(storage:Storage,actor:string):Snapshot[] {
  const raw = storage.getItem(catalogKey(actor))
  if (raw===null) return []
  const records:unknown = JSON.parse(raw)
  if (!Array.isArray(records) || records.length>100) throw Error('catalog')
  return records.map(record=>{
    if (!exact(record,['actor','post','spec']) ||
        !(record.actor===null && record.post===null ||
          typeof record.actor==='string' && /^[a-f0-9]{18}$/u.test(record.actor) &&
          Number.isSafeInteger(record.post) && record.post>0)) throw Error('catalog')
    return { spec:parseCapability(record.spec),actor:record.actor,post:record.post }
  })
}

export function updateCatalog(storage:Storage,actor:string,item:Snapshot,remove=false) {
  const current = readCatalog(storage,actor)
  const key = snapshotId(item)
  const next = current.filter(row=>snapshotId(row)!==key)
  if (!remove) next.unshift({ spec:parseCapability(item.spec),actor:item.actor,post:item.post })
  if (next.length>100) throw Error('catalog_full')
  const id = catalogKey(actor)
  if (next.length) storage.setItem(id,JSON.stringify(next))
  else storage.removeItem(id)
  return next
}
