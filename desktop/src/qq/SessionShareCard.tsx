import { MessagesSquare } from 'lucide-react'
import type { SessionSnapshot } from './community-types'

export function SessionShareCard({ snapshot }: { snapshot: SessionSnapshot }) {
  return <details className="qq-session-card">
    <summary>
      <span className="qq-session-card-icon"><MessagesSquare aria-hidden /></span>
      <span className="qq-session-card-title">
        <small>会话快照 · {snapshot.rows.length} 条文字</small>
        <strong>{snapshot.title}</strong>
      </span>
    </summary>
    <div className="qq-session-card-rows scrollbar-sleek" tabIndex={0} role="region" aria-label="会话快照内容">
      {snapshot.rows.map((row,i) => <div key={i}>
        <small>{row.kind === 'agent' ? 'Agent' : '用户'}</small>
        <p>{row.body}</p>
      </div>)}
    </div>
  </details>
}
