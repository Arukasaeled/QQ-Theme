import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, History, Play, Plus, Send, Square } from 'lucide-react'
import { SessionJump } from './SessionJump'
import { failure, send, type Feed, type Source } from './social-client'
import { agents, DelegationForm, TemplatePicker, type Perform } from './DelegationForm'
import { checks, FilePreview, Review } from './DelegationReview'
import type { Agent, Report, TaskDetail, TaskStatus, TaskSummary } from './delegation-types'
import './delegation.css'

type Props = {
  feed: Feed; source?: Source; revision: number; refresh: () => Promise<void>; close?: () => void
}
const states: Record<TaskStatus,string> = {
  offered:'待接受', accepted:'已接受', running:'执行中', ready:'待回传', submitted:'待审核', done:'审核完成',
  declined:'已婉拒', rejected:'已拒绝成果', cancelled:'已取消', revoked:'已撤销', expired:'已到期'
}
const events: Record<string,string> = {
  ...states, offered:'发出委托', ready:'副本修改完成', submitted:'已回传', revise:'请求修改', reset:'已停止或丢弃候选',
  pending:'批准一次写入', applied:'已应用', observed:'核对内容一致', conflict:'发现基准冲突', error:'未写入'
}
const problems: Record<string,string> = {
  task_name:'请使用名称不同的普通文本文件，如 .md、.txt、.json 或 .ts。写入前须选择原名文件。',
  task_sensitive:'检测到可能的路径或凭据。请检查内容，移除敏感信息。',
  task_scope:'仅允许已核准的普通文件与操作。请检查文件数量、大小、链接和任务状态。',
  task_base:'文件与授权基准不一致，未写入。请用最新原件另发委托。',
  task_disk:'本机文件操作失败。请检查授权、可用空间与临时目录。',
  task_json:'JSON 格式错误或嵌套过深，未生成修改。',
  task_text:'请选择有效 UTF-8 文本，不能包含二进制或隐藏控制字符。',
  task_find:'在所有文件中，查找内容必须恰好出现一次。',
  task_unchanged:'此次执行没有产生改动。请核对工具和输入。',
  task_tests:'检查未通过或与结果不符，不能应用。',
  task_stopped:'已停止等待执行。可重新运行或取消委托。',
  task_model:'请检查本机 llama.cpp 服务、端口和模型别名。',
  task_response:'本机模型未返回有效内容或用量，已丢弃候选。',
  task_uncertain:'写入结果未知。请刷新后核对本机原件，避免重复应用。',
  task_reset:'已停止执行。请刷新状态，必要时重置或取消。',
  task_wsl_config:'未配置可信 WSL 发行版。请检查 QQ_TASK_WSL，未改用 Windows 执行。',
  task_wsl:'WSL 执行失败。请核对发行版、Python 3、输入格式及文件大小。未改用 Windows 执行。',
  task_wsl_response:'WSL 的回传与预期不符，已丢弃结果。',
  too_large:'文本过大。请减少文件或上下文，文件总计上限为 64 KiB。'
}
const when = (at: number) => new Date(at).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})
const problem = (error: unknown) => error instanceof Error && problems[error.message] || failure(error)
function who(feed: Feed, id: string) {
  const peer = feed.friends.find(f=>f.id===id)
  return id===feed.me.id ? '我' : (peer?.note || peer?.name || '原好友') + ' · ' + id.slice(-5)
}
function linkedTask(user: string, id: string) {
  try { return localStorage.getItem('qq-task-source-v1-' + user + '-' + id) }
  catch { return null }
}
function TaskList({ feed, source, enter }: Pick<Props,'feed'|'source'> & { enter: (id:string) => void }) {
  const [archive,setArchive] = useState(false)
  const groups = new Map<string,TaskSummary[]>()
  for (const task of feed.tasks ?? []) {
    const key = task.owner===feed.me.id ? task.batch : task.id
    if (!groups.has(key)) groups.set(key,[])
    groups.get(key)!.push(task)
  }
  const batches = [...groups].filter(([,tasks])=>tasks.every(t=>!['offered','accepted','running','ready','submitted'].includes(t.status))===archive)
  return <>
    <div className="qq-task-bar">
      <strong>{archive?'已结束的委托':'协作中的委托'}</strong>
      <button aria-pressed={archive} onClick={()=>setArchive(!archive)}>{archive?'进行中':'已结束'}</button>
      {source && !!feed.friends.length && <button className="primary" onClick={()=>enter('new')}><Plus />发起委托</button>}
    </div>
    {!source && <small>打开原生会话，点击标题栏的「协作」并选择「委托」，即可带上核准的正文和文件。</small>}
    {source && !feed.friends.length && <small>请先添加好友，再从会话发起委托。</small>}
    <div className="qq-task-scroll">
      {!batches.length && <p className="qq-empty">{archive?'还没有已结束的委托':'暂无进行中的委托'}</p>}
      {batches.map(([key,tasks])=><div className="qq-task-batch" key={key}>
        {tasks.length>1 && <small>并行委托 · {tasks.length} 人 · {tasks.filter(t=>t.status==='submitted').length} 份待审核 ·
          已应用 {tasks.reduce((sum,t)=>sum+t.applied,0)} 个文件</small>}
        <div className="qq-task-list">
          {tasks.map(t=>{
            const mine = t.owner===feed.me.id
            return <button key={t.id} data-mine={mine?t.status==='submitted':t.status==='offered'} onClick={()=>enter(t.id)}>
              <strong>{t.title || '已清理内容'} · {t.id.slice(-5)}</strong><span>{states[t.status]}</span>
              <small>{mine?'委托给':'来自'} {who(feed,mine?t.assignee:t.owner)} · 第 {t.revision} 轮</small>
              <time>{when(t.updated)}</time>
            </button>
          })}
        </div>
      </div>)}
    </div>
  </>
}

type TaskProps = {
  feed: Feed; task: TaskDetail; perform: Perform; busy: boolean; close?: () => void
}
function Assignee({ task, feed, perform, busy }: TaskProps) {
  const spec = task.spec!
  const [model,setModel] = useState<string | null>(null)
  const [wsl,setWsl] = useState<string | null>(null)
  const [runtime,setRuntime] = useState<'host'|'wsl'>('host')
  const [agent,setAgent] = useState<Agent>(spec.tools[0])
  const [tokens,setTokens] = useState(2048)
  const [seconds,setSeconds] = useState(60)
  const [find,setFind] = useState('')
  const [replacement,setReplacement] = useState('')
  const [proposal,setProposal] = useState<{execution:string; result:Report}>()
  const [summary,setSummary] = useState('')
  const [stop,setStop] = useState(false)
  const [running,setRunning] = useState(false)
  const scope = {id:task.id,revision:task.revision}
  const user = feed.me.id
  const act = (op:string, extra:object={}) => send('taskact',user,{...scope,op,...extra})
  useEffect(()=>{
    let cancelled=false
    void send<{model:string|null; wsl:string|null}>('tasklocal',user,{op:'config'}).then(({value})=>{
      if (!cancelled) { setModel(value.model); setWsl(value.wsl) }
    },()=>{ if (!cancelled) { setModel(null); setWsl(null) } })
    return ()=>{cancelled=true}
  },[user])
  useEffect(()=>{
    if (!running) return
    return ()=>{ void send('tasklocal',user,{...scope,op:'interrupt'}).catch(()=>{ /* The worker also observes remote authorization and timeout. */ }) }
  },[running,task.id,task.revision,user])
  const execute = () => perform('正在独立副本中执行…',async()=>{
    setRunning(true)
    try {
      const result = await send<{execution:string; result:Report}>('tasklocal',user,{...scope,op:'run',find,replacement,runtime})
      setProposal(result.value)
      setSummary(result.value.result.summary)
      return '执行已完成，请核对候选内容。'
    } finally { setRunning(false) }
  })
  const interrupted = () => {
    void send('tasklocal',user,{...scope,op:'interrupt'}).catch(()=>setStop(true))
  }
  if (task.status==='offered') return <section className="qq-stack">
    <TemplatePicker user={user} tools={spec.tools} pick={template=>{
      setAgent(template.agent)
      setSeconds(template.seconds)
      setTokens(template.tokens || 2048)
    }}/>
    <label>用我的 Agent 执行<select value={agent} onChange={e=>setAgent(e.target.value as Agent)}>
      {spec.tools.map(tool=><option key={tool} value={tool}>{agents[tool]}</option>)}
    </select></label>
    {agent==='llama' && (model ? <>
      <p>本机模型 · {model}。模型仅接收获准文字和副本。运行资源由你承担，费用未核验。</p>
      <label>单次输出 Token 上限<input type="number" min={32} max={8192} value={tokens} onChange={e=>setTokens(Number(e.target.value))} /></label>
    </> : <small>请先在本机配置 QQ_TASK_LLAMA_MODEL 和 QQ_TASK_LLAMA_PORT，然后重启桌面。</small>)}
    <label>停止条件<select value={seconds} onChange={e=>setSeconds(Number(e.target.value))}>
      {[15,60,120,180,300].map(n=><option key={n} value={n}>完成或达到 {n} 秒</option>)}
    </select></label>
    <small>接受后可查看文件和正文。运行需再次确认。{agent!=='llama' && '本机规则工具不调用模型。'}</small>
    <div className="qq-line">
      <button className="primary" disabled={busy || (agent==='llama' && (!model || tokens<32 || tokens>8192 || !Number.isInteger(tokens)))}
        onClick={()=>perform('正在接受…',async()=>{
          await act('accept',{plan:{agent,seconds,model:agent==='llama'?model:'',tokens:agent==='llama'?tokens:0}})
          return '已接受。请核对文件后再运行。'
        })}>接受委托</button>
      <button disabled={busy} onClick={()=>perform('正在拒绝…',async()=>{ await act('decline'); return '已拒绝委托' })}>拒绝委托</button>
    </div>
  </section>
  if (!['accepted','running','ready'].includes(task.status)) return null
  return <section className="qq-stack">
    {task.status==='accepted' && <>
      {task.plan?.agent!=='llama' && <div>
        <label>本次执行环境
          <select value={runtime} disabled={busy} onChange={e=>setRuntime(e.target.value==='wsl'?'wsl':'host')}>
            <option value="host">本机 Windows</option>
            <option disabled={!wsl} value="wsl">{wsl?'WSL · '+wsl:'WSL · 需配置 QQ_TASK_WSL'}</option>
          </select>
        </label>
        {runtime==='wsl' && <small>只将核准文本和替换文字交给本机 WSL 的固定处理器，不执行项目代码。</small>}
      </div>}
      {task.plan?.agent==='replace' && <>
        <label>精确查找<input maxLength={1024} value={find} onChange={e=>setFind(e.target.value)} /></label>
        <label>替换文本<textarea maxLength={4096} value={replacement} onChange={e=>setReplacement(e.target.value)} /></label>
        <small>只替换一处，找到多处时停止。留空将删除匹配的文字。</small>
      </>}
      <button className="primary" disabled={busy || (task.plan?.agent==='replace' && !find)} onClick={execute}><Play />运行独立副本</button>
    </>}
    {running && <button onClick={interrupted}><Square />停止执行</button>}
    {task.status==='ready' && proposal && proposal.execution===task.execution && <>
      <h3>本机候选 · 尚未发送</h3>
      <Review task={task} report={proposal.result} busy={busy} />
      <label>回传摘要<textarea rows={2} maxLength={1000} value={summary} onChange={e=>setSummary(e.target.value)} /></label>
      <small>只发送变更、检查结果、摘要和实际可用的模型用量。请再次核对隐私。</small>
      <button className="primary" disabled={busy || !summary.trim()} onClick={()=>perform('正在回传…',async()=>{
        await send('taskresult',user,{...scope,execution:proposal.execution,result:{...proposal.result,summary}})
        setProposal(undefined)
        return '已交给委托人审核'
      })}><Send />确认回传成果</button>
    </>}
    {['running','ready'].includes(task.status) && !running && <>
      <small>未回传的候选只保存在执行窗口。重置会中断当前授权，需再次手动运行。</small>
      <button disabled={busy} onClick={()=>perform('正在重置…',async()=>{
        await act('reset',{execution:task.execution})
        setProposal(undefined)
        return '已重置执行'
      })}>重置执行</button>
    </>}
    <div className="qq-line">
      <button className="danger" disabled={busy} onClick={()=>setStop(!stop)}>{stop?'继续保留':'取消委托'}</button>
      {stop && <button className="danger" disabled={busy} onClick={()=>perform('正在取消…',async()=>{
        await act('cancel')
        return '已取消执行并清除授权内容'
      })}>确认取消并清除内容</button>}
    </div>
  </section>
}

function Owner({ feed, task, perform, busy }: TaskProps) {
  const [feedback,setFeedback] = useState('')
  const [confirm,setConfirm] = useState('')
  const scope = { id:task.id, revision:task.revision }
  const act = (op:string,extra:object={})=>send('taskact',feed.me.id,{...scope,op,...extra})
  const pending = task.decisions.some(d=>d.outcome==='pending')
  const submitted = task.status==='submitted'
  const decide = (op:'apply'|'reconcile'|'rejectfile',item:number) => perform('正在核对文件授权…',async()=>{
    if (op==='rejectfile') {
      await act(op,{item,request:crypto.randomUUID()})
      return '已拒绝此文件'
    }
    const {value}=await send<{outcome:string}|null>('tasklocal',feed.me.id,{...scope,op,item})
    return value ? events[value.outcome] : '已取消，未改变文件。'
  })
  return <>
    {task.result && <Review task={task} report={task.result} busy={busy} decide={submitted?decide:undefined} />}
    {submitted && !task.applied && !task.rejected && !pending && task.revision<20 && <details>
      <summary>继续委托</summary>
      <label>修改要求<textarea maxLength={600} value={feedback} onChange={e=>setFeedback(e.target.value)} /></label>
      <small>会清除上一轮候选，保留相同基准和截止时间。对方需重新接受。</small>
      <button disabled={busy || !feedback.trim()} onClick={()=>perform('正在发送修改要求…',async()=>{
        await act('revise',{feedback})
        return '已发出下一轮委托'
      })}>请求修改</button>
    </details>}
    {!['expired','revoked','cancelled','rejected','declined'].includes(task.status) && <>
      <div className="qq-line">
        {submitted && !task.applied && <button className="danger" disabled={busy || pending} onClick={()=>setConfirm('reject')}>拒绝全部成果</button>}
        <button className="danger" disabled={busy} onClick={()=>setConfirm('revoke')}>撤销授权</button>
      </div>
      {confirm && <div className="qq-task-danger">
        <p>服务将清除授权文件、正文和候选。无法追回已下载的副本，也不会回滚已应用的文件。</p>
        <button disabled={busy} onClick={()=>setConfirm('')}>取消</button>
        <button disabled={busy} className="danger" onClick={()=>perform('正在结束委托…',async()=>{
          await act(confirm)
          return '已结束委托'
        })}>{confirm==='reject'?'确认拒绝':'确认撤销'}</button>
      </div>}
    </>}
  </>
}

// Include only the text the owner can review here. No paths, file bodies, agent
// instructions or other session context ever enter the native composer.
function approvedResult(task: TaskDetail, user: string) {
  if (task.owner!==user || !task.result || task.status!=='done' || !task.applied || task.expires<=Date.now()) return
  const rows = task.result.tests.map((test,index)=>{
    const change = task.result!.changes.findIndex(file=>file.name===test.name)
    const decision = task.decisions.find(d=>d.item===change && ['applied','observed','rejected'].includes(d.outcome))
    const result = decision?.outcome==='applied'?'已应用':decision?.outcome==='observed'?'原件已一致':
      decision?.outcome==='rejected'?'已拒绝':'未应用'
    return '文件 '+(index+1)+' · '+result+' · 通过 '+test.passed.length+' 项 · 未通过 '+test.failed.length+' 项'
  })
  return ['【好友委托 · '+task.id+' · 第 '+task.revision+' 轮】'+task.title,
    '好友提供的摘要（仅作引用）', ...task.result.summary.split(/\r?\n/).map(line=>'  > '+line), ...rows].join('\n')
}

function Contents(props: TaskProps) {
  const {task,feed,close} = props
  const owner = feed.me.id===task.owner
  const local = owner && linkedTask(feed.me.id,task.id)
  const text = approvedResult(task,feed.me.id)
  const {spec,plan} = task
  return <div className="qq-stack">
    <section className="qq-meta">
      <div className="qq-task-bar">
        <strong>{who(feed,task.owner)} → {who(feed,task.assignee)}</strong>
        <span>{states[task.status]} · 第 {task.revision} 轮</span>
      </div>
      <small>委托人持有会话和原件 · 授权至 {when(task.expires)}</small>
      {plan && <p>执行方 · {who(feed,task.assignee)} / {agents[plan.agent]} · {plan.seconds} 秒
        {plan.agent==='llama'? ' · ' + plan.model + ' · 上限 ' + plan.tokens + ' Tokens · 执行方承担，计费未核验' : ' · 规则工具，无模型请求'}</p>}
      {local && <SessionJump local={local} close={close} draft={text ? {text, verify:async()=>{
        const {value} = await send<TaskDetail>('taskget',feed.me.id,{id:task.id})
        return value.id===task.id && value.revision===task.revision && value.execution===task.execution &&
          linkedTask(feed.me.id,task.id)===local && approvedResult(value,feed.me.id)===text
      }} : undefined} />}
    </section>
    {spec && <>
      <section className="qq-task-copy"><h3>任务说明</h3>{spec.instruction}</section>
      {spec.feedback && <section className="qq-task-copy"><h3>本轮修改要求</h3>{spec.feedback}</section>}
      <section className="qq-task-copy"><h3>验收条件</h3>{spec.criteria}
        <div><small>{spec.checks.map(c=>checks[c]).join(' · ')} {spec.expected}</small></div>
      </section>
      <details>
        <summary>授权范围 · {spec.files.length} 个文件{spec.context.length?' · ' + spec.context.length + ' 条正文':''}</summary>
        <small>允许使用 · {spec.tools.map(tool=>agents[tool]).join('、')}</small>
        {task.status==='offered' && !owner ? <p>{spec.files.map(f=>f.name).join('、')}</p> :
          spec.files.map(file=><FilePreview file={file} key={file.name} />)}
        {spec.context.map((row,i)=><pre key={i}>{row.kind} · {row.body}</pre>)}
      </details>
      {task.result && <section className="qq-task-copy"><h3>成果摘要</h3>{task.result.summary}</section>}
      {owner ? <Owner {...props} /> : task.result ? <Review task={task} report={task.result} busy={props.busy} /> : <Assignee {...props} />}
    </>}
    <details className="qq-task-log">
      <summary><History size={15} /> 最近操作 · {task.audit.length}</summary>
      <ol>{task.audit.map(e=><li key={e.seq}>{when(e.at)} · {e.actor?who(feed,e.actor):'系统'} · 第 {e.revision} 轮 ·
        {events[e.op] || e.op}{e.item!==null?' · 文件 ' + (e.item+1):''}</li>)}</ol>
    </details>
  </div>
}

export function Delegation({ feed, source, revision, refresh, close }: Props) {
  const [id,setId] = useState('')
  const [detail,setDetail] = useState<TaskDetail>()
  const [busy,setBusy] = useState('')
  const [issue,setIssue] = useState('')
  const [notice,setNotice] = useState('')
  const lock = useRef(false)
  const summary = feed.tasks?.find(t=>t.id===id)
  const friend = summary && feed.friends.some(f=>f.id===(summary.owner===feed.me.id ? summary.assignee : summary.owner))
  const closed = summary && ['revoked','cancelled','rejected','expired','declined'].includes(summary.status)
  const enter = (next:string) => { setId(next); setDetail(undefined); setIssue(''); setNotice('') }
  const back = () => enter('')
  useEffect(()=>{
    if (!notice) return
    const timer=setTimeout(()=>setNotice(''),3000)
    return ()=>clearTimeout(timer)
  },[notice])
  const perform: Perform = (label,work)=>{
    if (lock.current) return
    lock.current = true
    setIssue('')
    setNotice('')
    setBusy(label)
    void (async()=>{
      try { setNotice(await work() || '') }
      catch (error) { setIssue(problem(error)) }
      finally {
        try { await refresh() } catch (error) { setIssue(problem(error)) }
        lock.current = false
        setBusy('')
      }
    })()
  }
  useEffect(()=>{
    if (!summary || !friend) { setDetail(undefined); return }
    let cancelled = false
    const remaining=summary.expires-Date.now()
    const timer = remaining>0 ? setTimeout(()=>{
      cancelled=true
      setDetail(undefined)
      setIssue('授权已到期')
      void refresh()
    },remaining) : undefined
    void send<TaskDetail>('taskget',feed.me.id,{id}).then(({value})=>{
      if (!cancelled) {
        if (value.status!=='offered') setNotice(old=>old.startsWith('已发出 ')?'':old)
        setDetail(value)
      }
    },error=>{
      if (!cancelled) { setDetail(undefined); setIssue(problem(error)) }
    })
    return ()=>{cancelled=true;clearTimeout(timer)}
  },[id,feed.me.id,revision,summary?.status,summary?.revision,friend])
  return <div className="qq-delegation">
    {id==='new' && source ? <DelegationForm feed={feed} source={source} back={back} enter={enter} busy={!!busy} perform={perform} /> :
      !id ? <TaskList feed={feed} source={source} enter={enter} /> : <>
        <div className="qq-task-bar">
          <button disabled={!!busy} aria-label="返回委托列表" onClick={back}><ArrowLeft /></button>
          <strong>{summary?.title || '委托记录'}</strong><small>· {id.slice(-5)}</small>
        </div>
        <div className="qq-task-scroll" key={id}>
          {summary && friend && detail && detail.revision===summary.revision && (!closed || !detail.spec) ?
            <Contents key={detail.id+detail.revision} feed={feed} task={detail} perform={perform} busy={!!busy} close={close} /> :
            <p className="qq-empty">{!busy && (!summary || !friend)?'当前无法访问委托内容':issue || '正在核对授权…'}</p>}
        </div>
      </>}
    {(busy || issue || notice) && <div className="qq-receipt" aria-busy={!!busy} role={issue?'alert':'status'}>
      {busy || issue || notice}
    </div>}
  </div>
}
