import { FileBox, GitCommitHorizontal, ListChecks } from 'lucide-react'
import type { QQTurnEvidence } from './qq-turn-summary'

const labels = {
  test: { icon: ListChecks, label: '测试' },
  commit: { icon: GitCommitHorizontal, label: 'Commit' },
  artifact: { icon: FileBox, label: '产物' }
}

export function QQTurnResults({ evidence }: { evidence: readonly QQTurnEvidence[] }) {
  return (
    <ul
      aria-label="本轮工具结果"
      data-qq-turn-results=""
      data-native-chat-find-skip
      className="grid min-w-0 gap-1.5 rounded-lg border border-chat-code-border px-3 py-2 text-xs"
    >
      {evidence.map(({ kind, value, failed }, index) => {
        const { icon: Icon, label } = labels[kind]
        return (
          <li key={index} data-failed={failed || undefined} className="flex min-w-0 items-center gap-2 text-chat-foreground-faint">
            <Icon aria-hidden className="size-3.5 shrink-0" />
            <span className="shrink-0">{label}</span>
            <span className={'min-w-0 wrap-anywhere ' + (failed ? 'text-chat-warning' : 'text-chat-foreground')}>
              {value}
            </span>
          </li>
        )
      })}
    </ul>
  )
}
