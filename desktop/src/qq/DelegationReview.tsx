import { useEffect, useMemo, useState } from 'react'
import { diffLines } from 'diff'
import { CheckCircle2, CircleAlert } from 'lucide-react'
import type { Check, Report, TaskDetail, TaskFile } from './delegation-types'

export const checks: Record<Check,string> = {
  nonempty:'非空', trim:'无行尾空白', json:'JSON 语法', contains:'包含指定内容'
}

export function FilePreview({ file }: { file: TaskFile }) {
  return <details>
    <summary>{file.name} · {new TextEncoder().encode(file.text).length.toLocaleString()} 字节</summary>
    <small className="qq-task-copy">基准 SHA-256 · {file.base}</small>
    <pre tabIndex={0}>{file.text}</pre>
  </details>
}

function Diff({ before, after }: { before: string; after: string }) {
  const [visible, setVisible] = useState(true)
  const pieces = useMemo(() => diffLines(before, after, { timeout: 25, maxEditLength: 400 }) ??
    [{ removed:true, added:false, value:before }, { added:true, removed:false, value:after }], [before,after])
  const changed = pieces.map(piece => {
    const mode = piece.added ? '+' : piece.removed ? '−' : ' '
    const body = visible ? piece.value.replace(/(?<![ \t])[ \t]+$/gm,spaces=>spaces.replaceAll(' ','·'))
      .replace(/\t/g,'⇥').replace(/\r\n/g,'↵\n') : piece.value
    const lines = body.split('\n')
    if (lines.at(-1) === '') lines.pop()
    return { mode, body:lines.map(line => mode + ' ' + line).join('\n') }
  })
  return <>
    <label className="qq-line"><input type="checkbox" checked={visible} onChange={e=>setVisible(e.target.checked)} />
      标记行尾空格、制表符和 CRLF</label>
    <pre tabIndex={0} aria-label="文件差异">{changed.map(({mode,body},i)=>
      <span className="qq-task-diff" key={i} data-mode={mode}>{body}</span>)}</pre>
    <small>末尾换行 · {before.endsWith('\n')?'有':'无'} → {after.endsWith('\n')?'有':'无'}</small>
  </>
}

type DecisionOp = 'apply' | 'reconcile' | 'rejectfile'
export function Review({ task, report, decide, busy }: {
  task: TaskDetail; report: Report; decide?: (op: DecisionOp,item: number) => void; busy: boolean
}) {
  const [confirm,setConfirm] = useState(-1)
  const [,refreshDeadline] = useState(0)
  const nextDeadline = task.decisions.reduce((next,decision)=>
    decision.outcome==='pending' && decision.deadline>Date.now() ? Math.min(next,decision.deadline) : next,Infinity)
  useEffect(()=>{
    if (!Number.isFinite(nextDeadline)) return
    const timer=setTimeout(()=>refreshDeadline(value=>value+1),Math.max(0,nextDeadline-Date.now())+1)
    return ()=>clearTimeout(timer)
  },[nextDeadline])
  const failed = report.tests.some(t=>t.failed.length)
  return <div className="qq-stack">
    <div className="qq-meta">
      <strong>检查结果</strong>
      {report.tests.map(test => <div key={test.name} className={'qq-task-check ' + (test.failed.length ? 'danger' : 'qq-task-ok')}>
        {test.failed.length ? <CircleAlert /> : <CheckCircle2 />}{test.name} ·
        {!!test.passed.length && <span>通过 {test.passed.map(c=>checks[c]).join('、')}</span>}
        {!!test.failed.length && <span>未通过 {test.failed.map(c=>checks[c]).join('、')}</span>}
      </div>)}
      <small>仅检查授权文本。未运行项目脚本。{failed && '有检查未通过，不能应用。'}</small>
      {report.usage && <p>执行方报告输入 {report.usage.input}、输出 {report.usage.output} Tokens。计费未核验。</p>}
    </div>
    {report.changes.map((file,item)=>{
      const original = task.spec?.files.find(f=>f.name===file.name)
      const decision = task.decisions.filter(d=>d.item===item).at(-1)
      const locked = decision && ['pending','rejected','applied','observed'].includes(decision.outcome)
      return <section key={file.name}>
        <div className="qq-task-bar">
          <strong>{file.name}</strong>
          <small>{decision ? ({
            pending:'写入结果待核对', applied:'已应用', observed:'已核对文件内容', rejected:'已拒绝', conflict:'基准冲突', error:'未写入'
          })[decision.outcome] : task.status==='ready'?'仅本机可见':'等待审核'}</small>
        </div>
        <small className="qq-task-copy">基准 SHA-256 · {file.base}</small>
        {original && <Diff before={original.text} after={file.text} />}
        <details><summary>完整候选内容</summary><pre tabIndex={0}>{file.text}</pre></details>
        {decide && !locked && <div className="qq-line">
          <button disabled={busy || failed} className="primary" onClick={()=>decide('apply',item)}>选择原件并应用</button>
          {confirm!==item ? <button className="danger" disabled={busy} onClick={()=>setConfirm(item)}>拒绝此文件</button> :
            <><button disabled={busy} onClick={()=>setConfirm(-1)}>取消</button>
              <button className="danger" disabled={busy} onClick={()=>decide('rejectfile',item)}>确认拒绝</button></>}
        </div>}
        {decide && decision?.outcome==='pending' && <div className="qq-line">
          <small>授权后 15 秒内禁止重复写入。请稍后核对本机文件。</small>
          <button disabled={busy || decision.deadline>Date.now()} onClick={()=>decide('reconcile',item)}>只读核对</button>
        </div>}
      </section>
    })}
  </div>
}
