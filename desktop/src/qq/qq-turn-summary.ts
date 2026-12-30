import type {
  NativeChatMessage,
  NativeChatToolCallBlock,
  NativeChatToolResultBlock
} from '../../../shared/native-chat/native-chat-types'
import { companionDiffCallId } from '../../../shared/native-chat/tools/native-chat-companion-diff'
import { isCommandToolName } from '../../../shared/native-chat/tools/native-chat-tool-activity'
import { nativeChatToolCallScript } from '../../../shared/native-chat/tools/native-chat-tool-call-script'
import { pairToolBlocks } from '../../../shared/native-chat/tools/native-chat-tool-pairs'

export type QQTurnEvidence = {
  kind: 'test' | 'commit' | 'artifact'
  value: string
  failed?: boolean
}

export type QQTurnSummary = {
  steps: number
  tools: number
  evidence: QQTurnEvidence[]
}

// Accept only one recognized command paired with its own complete result. Never mine chat prose.
function recordedResult(
  call: NativeChatToolCallBlock,
  result: NativeChatToolResultBlock
): QQTurnEvidence | undefined {
  if (
    !isCommandToolName(call.name) || call.endedAs || call.state === 'running' ||
    result.fullOutputItemId || result.incompletePrEvidence || !result.output || result.output.length > 256_000
  ) return
  const script = nativeChatToolCallScript(call.name, call.input)
  if (!script || /[\r\n;&|\x60<>$]/u.test(script) || /(?:^|\s)--dry-run\b/u.test(script)) return
  const output = result.output.replace(/\u001b\[[0-9;]*m/gu, '').trim()
  const failed = call.state === 'failed' || result.isError === true
  if (/^git\s+commit(?:\s|$)/u.test(script)) {
    const commit = /^\[[^\]\r\n]+ ([a-f0-9]{7,64})\] .+/mu.exec(output)
    if (commit && !failed) return { kind: 'commit', value: commit[1]! }
  }
  if (/^(?:pnpm|npm|yarn)\s+pack(?:\s|$)/u.test(script) && !failed) {
    const file = /^([\w@.+-]+\.tgz)$/u.exec(output.split(/\r?\n/u).at(-1) ?? '')
    if (file) return { kind: 'artifact', value: file[1]! }
  }
  if (!/^(?:(?:pnpm|npm|yarn|bun)\s+(?:run\s+)?test|node\s+--test|(?:npx\s+)?(?:vitest|jest)|(?:python(?:3)?\s+-m\s+)?pytest|cargo\s+test)(?:\s|$)/u.test(script)) return
  // Multiple suites can include retries or nested reports. A partial total would be misleading.
  const reports = [
    ...output.matchAll(/^# pass (\d+)\r?\n# fail (\d+)$/gmu),
    ...output.matchAll(/^test result: (?:ok|FAILED)\. (\d+) passed; (\d+) failed;/gmu),
    ...Array.from(
      output.matchAll(/^[ \t]*(?:Tests:?[ \t]+|=+[ \t]*)(?:(\d+) failed[, |]+)?(\d+) passed(?:[ ,(=]|$)/gmu),
      ([line, failures, passed]) => [line, passed, failures ?? '0']
    )
  ]
  if (reports.length !== 1) return
  const [, passed, failures] = reports[0]!
  if (!passed || !failures || (failures === '0' && (failed || passed === '0'))) return
  return {
    kind: 'test',
    value: failures === '0' ? passed + ' 项通过' : passed + ' 项通过 · ' + failures + ' 项失败',
    failed: failures !== '0'
  }
}

type Accumulator = QQTurnSummary & { calls: Map<string, boolean> }

// Transcript rows are immutable. Streaming the next answer must not parse every old shell log.
const cachedCalls = new WeakMap<NativeChatMessage, { id?: string; record?: QQTurnEvidence }[]>()

function rowCalls(message: NativeChatMessage) {
  const cached = cachedCalls.get(message)
  if (cached) return cached
  const calls = pairToolBlocks(message.blocks).flatMap(({ call, result }) =>
    !call || companionDiffCallId(call) !== null
      ? []
      : [{ id: call.callId, record: result && recordedResult(call, result) }]
  )
  cachedCalls.set(message, calls)
  return calls
}

// A step is a reasoning or tool-bearing event. A parallel group can contain several calls.
export function qqTurnSummaries(
  rows: readonly NativeChatMessage[],
  keys: readonly (string | undefined)[],
  partial?: string
): ReadonlyMap<string, QQTurnSummary> {
  const turns = new Map<string, Accumulator>()
  for (const [index, message] of rows.entries()) {
    const key = keys[index]
    if (!key || key === partial || message.unsent || message.mergedInto || message.role === 'user') continue
    let turn = turns.get(key)
    if (!turn) {
      turn = { steps: 0, tools: 0, evidence: [], calls: new Map() }
      turns.set(key, turn)
    }
    let step = message.role === 'reasoning' && message.blocks.some(
      (block) => block.type === 'text' && block.text.trim()
    )
    for (const { id, record } of rowCalls(message)) {
      // A later snapshot of a running call may carry its first complete result.
      if (id && turn.calls.get(id)) continue
      if (!id || !turn.calls.has(id)) {
        turn.tools++
        step = true
      }
      if (id) turn.calls.set(id, Boolean(record))
      if (record) turn.evidence.push(record)
    }
    if (step) turn.steps++
  }
  return turns
}
