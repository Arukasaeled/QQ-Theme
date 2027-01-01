import { useRef, useState } from 'react'
import { ArrowLeft, FilePlus2, Send } from 'lucide-react'
import { send, type Feed, type Source } from './social-client'
import { checks, FilePreview } from './DelegationReview'
import { readCatalog, checks as templateChecks, agents, type Capability } from './capability'
import type { Agent, Check, TaskFile } from './delegation-types'

export { agents }

// A local snapshot can only prefill enumerated options. Review and execution
// are still separate gestures, and the owner controls the allowed tools.
export function TemplatePicker({user,tools,pick}:{
  user:string; tools?:Agent[]; pick:(spec:Capability)=>void
}) {
  const [catalog]=useState(()=>{
    try { return readCatalog(localStorage,user).filter(item=>!tools || tools.includes(item.spec.agent)) }
    catch { return null }
  })
  const [index,setIndex]=useState('')
  if (!catalog) return <small role="alert">无法读取本地能力目录，请手动选择。</small>
  if (!catalog.length) return null
  const item=catalog[Number(index)]
  return <details className="qq-meta">
    <summary>从本地能力目录填入选项</summary>
    <div className="qq-stack">
      <select aria-label="本地能力模板" value={index} onChange={e=>setIndex(e.target.value)}>
        <option value="">选择已审阅的模板</option>
        {catalog.map(({spec,actor},i)=><option key={i} value={i}>
          {agents[spec.agent]} · v{spec.version} · {actor?actor.slice(-5):'文件导入'}
        </option>)}
      </select>
      {index && item && <>
        <small>{tools?'填入执行工具与停止条件，验收要求仍由委托人指定。':'替换允许的工具与检查项，执行方自行设定停止条件。'}</small>
        <span>{agents[item.spec.agent]} · {tools?item.spec.seconds+' 秒'+(item.spec.tokens?' · '+item.spec.tokens+' Tokens':''):templateChecks[item.spec.check]}</span>
        <button type="button" onClick={()=>{pick(item.spec);setIndex('')}}>填入并继续核对</button>
      </>}
    </div>
  </details>
}

export type Perform = (label: string, work: () => Promise<string | void>) => void

function toggle<T>(list: T[], value: T) {
  return list.includes(value) ? list.filter(item=>item!==value) : [...list,value]
}

export function DelegationForm({ feed, source, back, perform, enter, busy }: {
  feed: Feed; source: Source; back: () => void; perform: Perform; enter: (id: string) => void; busy: boolean
}) {
  const [peers,setPeers] = useState<string[]>([])
  const [title,setTitle] = useState('')
  const [instruction,setInstruction] = useState('')
  const [criteria,setCriteria] = useState('')
  const [files,setFiles] = useState<TaskFile[]>([])
  const [tools,setTools] = useState<Agent[]>(['trim'])
  const [tests,setTests] = useState<Check[]>(['nonempty','trim'])
  const [expected,setExpected] = useState('')
  const [selected,setSelected] = useState<number[]>([])
  const [seconds,setSeconds] = useState(86400)
  const [approved,setApproved] = useState(false)
  const previous = useRef({ key:'', request:crypto.randomUUID() })
  const context = source.rows.filter((_,i)=>selected.includes(i))
  const ready = title.trim() && instruction.trim() && criteria.trim() && tools.length && files.length &&
    peers.length && peers.every(id=>feed.friends.some(f=>f.id===id)) && (!tests.includes('contains') || expected.trim())
  const pick = () => perform('选择文本文件…',async()=>{
    const result = await send<TaskFile[] | null>('tasklocal',feed.me.id,{op:'pick'})
    if (result.value) {
      setFiles(result.value)
      setApproved(false)
    }
  })
  const submit = () => perform('发送委托…',async()=>{
    const payload = { peers, title, instruction, criteria, files, tools, checks:tests, expected:tests.includes('contains')?expected:'', context, seconds }
    const key = JSON.stringify(payload)
    if (key !== previous.current.key) previous.current = { key, request:crypto.randomUUID() }
    const { value } = await send<{ids:string[]}>('taskoffer',feed.me.id,{...payload,request:previous.current.request})
    let saved = true
    try {
      for (const id of value.ids) localStorage.setItem('qq-task-source-v1-' + feed.me.id + '-' + id,source.local)
    } catch { saved = false }
    enter(value.ids[0])
    return saved ? '已发出 ' + value.ids.length + ' 份委托' : '已送出，本机未能保存来源关联。'
  })
  return <>
    <div className="qq-task-bar">
      <button disabled={busy} aria-label="返回委托列表" onClick={back}><ArrowLeft /></button>
      <strong>发起委托</strong><small>来源 · {source.title}</small>
    </div>
    <div className="qq-task-scroll">
      <div className="qq-stack" onChangeCapture={event=>{
        if (!(event.target as HTMLElement).hasAttribute('data-confirm-scope')) setApproved(false)
      }}>
        <section>
          <h3>选择好友 · 最多 8 人</h3>
          <div className="qq-task-options">
            {feed.friends.map(f=><label key={f.id} className="qq-line">
              <input type="checkbox" checked={peers.includes(f.id)} disabled={!peers.includes(f.id) && peers.length>=8}
                onChange={()=>setPeers(toggle(peers,f.id))} />
              {f.note || f.name}<small>· {f.id.slice(-5)}</small>
            </label>)}
          </div>
          {peers.length>1 && <small>每人收到同一份授权，可各自选择 Agent 并行执行。你可以逐项比较和审核。</small>}
        </section>
        <label>任务标题<input value={title} maxLength={80} placeholder="例如，清理发布说明" onChange={e=>setTitle(e.target.value)} /></label>
        <label>任务说明<textarea rows={3} value={instruction} maxLength={1600}
          placeholder="描述希望完成的修改。不会自动执行命令。" onChange={e=>setInstruction(e.target.value)} /></label>
        <label>验收条件<textarea rows={2} value={criteria} maxLength={600} placeholder="写明需要人工核对的结果"
          onChange={e=>setCriteria(e.target.value)} /></label>
        <details>
          <summary>选取当前会话正文 · 已选 {selected.length} / 8</summary>
          {!source.rows.length && <small>没有可选正文。可仅发送任务说明和文件。</small>}
          <div className="qq-task-preview">
            {source.rows.map((row,i)=><label key={i} className="qq-line">
              <input type="checkbox" checked={selected.includes(i)} disabled={!selected.includes(i) && selected.length>=8}
                onChange={()=>setSelected(toggle(selected,i))}/>
              <small>{row.kind==='agent'?'Agent':'真人'}</small><span className="qq-task-copy">{row.body}</span>
            </label>)}
          </div>
        </details>
        <section className="qq-meta">
          <div className="qq-task-bar"><strong>允许修改的文件</strong>
            <button disabled={busy} onClick={pick}><FilePlus2 />{files.length?'重新选择':'选择文件'}</button>
          </div>
          <small>仅限 1–8 个 UTF-8 文本，合计 64 KiB。发送文件名和内容，不授权目录。</small>
          {files.map(file=><FilePreview key={file.name} file={file} />)}
        </section>
        <TemplatePicker user={feed.me.id} pick={spec=>{
          setTools([spec.agent])
          setTests(spec.check==='nonempty'?['nonempty']:['nonempty',spec.check])
          setExpected('')
          setApproved(false)
        }}/>
        <section>
          <h3>允许对方使用的工具</h3>
          <div className="qq-task-options">{(Object.keys(agents) as Agent[]).map(key=>
            <label className="qq-line" key={key}><input type="checkbox" checked={tools.includes(key)}
              onChange={()=>setTools(toggle(tools,key))} />{agents[key]}</label>)}</div>
          <small>内置工具按规则修改，不调用模型。对方接受后才能读取文件和所选正文。</small>
        </section>
        <section>
          <h3>逐文件检查</h3>
          <div className="qq-task-options">{(Object.keys(checks) as Check[]).map(key=>
            <label className="qq-line" key={key}><input type="checkbox" checked={tests.includes(key)} disabled={key==='nonempty'}
              onChange={()=>setTests(toggle(tests,key))} />{checks[key]}</label>)}</div>
          {tests.includes('contains') && <label>每个文件都须包含<input value={expected} maxLength={200} onChange={e=>setExpected(e.target.value)} /></label>}
        </section>
        <label>授权期限<select value={seconds} onChange={e=>setSeconds(Number(e.target.value))}>
          <option value={3600}>1 小时</option><option value={86400}>1 天</option><option value={604800}>7 天</option>
        </select></label>
        <label className="qq-line">
          <input type="checkbox" data-confirm-scope="" checked={approved} onChange={e=>setApproved(e.target.checked)} />
          已核对内容和收件人，不含凭据与隐私。已下载的副本无法追回。
        </label>
      </div>
    </div>
    <div className="qq-task-submit">
      <small>{peers.length} 人 · {files.length} 个文件 · {context.length} 条正文</small>
      <button className="primary" disabled={busy || !ready || !approved} onClick={submit}><Send />发送委托</button>
    </div>
  </>
}
