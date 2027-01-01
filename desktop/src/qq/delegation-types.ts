export type Agent = 'json' | 'trim' | 'replace' | 'llama'
export type Check = 'nonempty' | 'json' | 'trim' | 'contains'
export type TaskFile = { name: string; text: string; base: string }
export type Plan = { agent: Agent; seconds: number; model: string; tokens: number }
export type TaskSpec = {
  instruction: string
  criteria: string
  tools: Agent[]
  checks: Check[]
  expected: string
  context: { kind: 'human' | 'agent' | 'status'; body: string }[]
  files: TaskFile[]
  feedback: string
}
export type Report = {
  changes: TaskFile[]
  tests: { name: string; passed: Check[]; failed: Check[] }[]
  usage: { input: number; output: number } | null
  summary: string
}
export type TaskStatus = 'offered' | 'accepted' | 'running' | 'ready' | 'submitted' | 'done' |
  'declined' | 'rejected' | 'cancelled' | 'revoked' | 'expired'
export type TaskSummary = {
  id: string; batch: string; owner: string; assignee: string; title: string
  status: TaskStatus; revision: number; created: number; updated: number; expires: number
  applied: number; rejected: number
}
export type Decision = {
  item: number; outcome: 'pending' | 'applied' | 'observed' | 'rejected' | 'conflict' | 'error'
  request: string; deadline: number
}
export type TaskDetail = TaskSummary & {
  spec: TaskSpec | null; plan: Plan | null; execution: string | null
  runUntil: number | null; result: Report | null; decisions: Decision[]
  audit: { seq: number; revision: number; actor: string | null; op: string; item: number | null; at: number }[]
}
