import type { AgentTurnOutcome } from '../../../shared/agent-status/lifecycle/agent-turn-outcome'
import type { AgentRowState } from '../../../shared/agent-status/presentation/agent-row-decay-state'
import type { ConversationItem } from './conversation-service'

export function qqTurnOutcome(outcome?: AgentTurnOutcome) {
  switch (outcome) {
    case 'success': return '已完成'
    case 'failure': return '执行失败'
    case 'cancellation': return '已取消'
    case 'superseded': return '已被替换'
    case 'interruption': return '已中断'
    default: return '结果未确认'
  }
}

export function qqTaskStatus(state?: AgentRowState, outcome?: AgentTurnOutcome) {
  switch (state) {
    case 'working': return '执行中'
    case 'blocked': return '待处理'
    case 'waiting': return '等待输入'
    case 'done': return qqTurnOutcome(outcome)
    case 'idle': return '空闲'
    default: return '状态未知'
  }
}

export function conversationStatus(row: ConversationItem) {
  if (row.sleeping) return '休眠'
  if (row.stopping && row.status === 'working') return '正在停止'
  return qqTaskStatus(row.status, row.outcome)
}
