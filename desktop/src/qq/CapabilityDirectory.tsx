import { useEffect, useRef, useState } from 'react'
import { Download, FileUp, Plus, ShieldCheck } from 'lucide-react'
import { community, failure, type Feed } from './social-client'
import type { Run } from './SocialDialog'
import type { Entry, Visibility } from './community-types'
import {
  agents,budgets,catalogKey,checks,declaration,fromEntry,initial,parseCapability,
  readCatalog,seconds,snapshotId,updateCatalog,versions,type Capability,type Snapshot
} from './capability'
import './capability.css'

type Props = { feed:Feed; run:Run; revision:number }
const tabs = { discover:'发现', mine:'我的发布', library:'本地目录' }
const visibility = { private:'仅自己', friends:'仅好友', public:'全站可见' }
const permissions = { read:'读取授权文本',edit:'编辑副本',test:'逐文件检查' }

function download(spec:Capability) {
  const bytes = JSON.stringify(parseCapability(spec),null,2)
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([bytes],{type:'application/json'}))
  link.download = 'orca-qq-'+spec.agent+'-'+spec.version+'.json'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),30000)
}

function Preview({spec}:{spec:Capability}) {
  const {ability} = declaration(spec)
  return <div className="qq-cap-preview">
    <strong className="qq-line"><ShieldCheck aria-hidden="true"/>所需权限</strong>
    <p>{ability.tools.map(p=>permissions[p]).join(' · ')}</p>
    <strong>建议流程 · {spec.agent}</strong>
    <p>{ability.workflow}</p>
    <small>{spec.agent==='llama'?'模型由执行方自行提供并承担用量。':''}模板不授予权限，不执行任务。实际操作需在委托中另行确认。</small>
  </div>
}

function Share({run,done,cancel}:{run:Run;done:()=>void;cancel:()=>void}) {
  const [draft,setDraft] = useState(initial)
  const [scope,setScope] = useState<Visibility>('friends')
  const request = useRef({key:'',id:''})
  const valid = versions.test(draft.version)
  function publish() {
    if (!valid) return
    const payload = {kind:'ability',visibility:scope,...declaration(draft)}
    const key = JSON.stringify(payload)
    if (key!==request.current.key) request.current = {key,id:crypto.randomUUID()}
    void run('publish',{...payload,request:request.current.id},'已发布到好友空间',done)
  }
  return <div className="qq-scroll scrollbar-sleek qq-cap">
    <section className="qq-stack">
      <div className="qq-line"><h3>分享委托模板</h3><button className="ml-auto" onClick={cancel}>取消</button></div>
      <div className="qq-cap-fields">
        <label>工具<select autoFocus value={draft.agent} onChange={e=>{
          const agent = e.target.value as Capability['agent']
          setDraft({...draft,agent,tokens:agent==='llama'?2048:0,
            check:agent==='json'||agent==='trim'?agent:'nonempty'})
        }}>{Object.entries(agents).map(([key,title])=><option key={key} value={key}>{title}</option>)}</select></label>
        <label>版本号<input value={draft.version} aria-invalid={!valid} maxLength={14}
          onChange={e=>setDraft({...draft,version:e.target.value})}/></label>
        <label>逐文件检查<select value={draft.check} onChange={e=>setDraft({...draft,check:e.target.value as Capability['check']})}>
          {Object.entries(checks).map(([key,title])=><option key={key} value={key}>{title}</option>)}
        </select></label>
        <label>单次时限<select value={draft.seconds} onChange={e=>setDraft({...draft,seconds:Number(e.target.value) as Capability['seconds']})}>
          {seconds.map(n=><option key={n} value={n}>{n} 秒</option>)}
        </select></label>
        {draft.agent==='llama' && <label>输出 Token 上限<select value={draft.tokens}
          onChange={e=>setDraft({...draft,tokens:Number(e.target.value) as Capability['tokens']})}>
          {budgets.map(n=><option key={n}>{n}</option>)}
        </select></label>}
        <label>可见范围<select value={scope} onChange={e=>setScope(e.target.value as Visibility)}>
          {Object.entries(visibility).map(([key,title])=><option key={key} value={key}>{title}</option>)}
        </select></label>
      </div>
      {!valid && <small role="alert">请用三段数字，例如 1.0.0。每段至多四位，不补前导零。</small>}
      <Preview spec={valid?draft:{...draft,version:initial.version}}/>
      <small>发布后会显示你的公开名称和好友 ID。导出的 JSON 只含模板参数，不含账号或凭据。</small>
      <div className="qq-line">
        <button disabled={!valid} onClick={()=>download(draft)}><Download/>导出 JSON</button>
        <button className="primary ml-auto" disabled={!valid} onClick={publish}>
          {scope==='public'?'向全站发布':scope==='private'?'仅自己可见':'分享给好友'}
        </button>
      </div>
    </section>
  </div>
}

function Confirm({local,act}:{local:boolean;act:()=>void}) {
  const [open,setOpen] = useState(false)
  const title = local?'移除':'撤下'
  if (!open) return <button className="danger" onClick={()=>setOpen(true)}>{title}</button>
  return <div className="qq-line">
    <small>{local?'仅从此账号的本机目录移除。':'将删除空间动态和互动，已导入的副本仍会保留。'}</small>
    <button onClick={()=>setOpen(false)}>取消</button>
    <button className="danger" onClick={act}>确认{title}</button>
  </div>
}

function Directory({feed,run,revision}:Props) {
  const actor = feed.me.id
  const [tab,setTab] = useState<keyof typeof tabs>('discover')
  const [share,setShare] = useState(false)
  const [query,setQuery] = useState('')
  const [filter,setFilter] = useState('')
  const [pages,setPages] = useState<number[]>([])
  const [remote,setRemote] = useState<{rows:Entry[];more:boolean}>()
  const [error,setError] = useState('')
  const [syncError,setSyncError] = useState('')
  const [unreadable,setUnreadable] = useState(false)
  const [notice,setNotice] = useState('')
  const [saved,setSaved] = useState<Snapshot[]>([])
  const [candidate,setCandidate] = useState<Snapshot>()
  const [checking,setChecking] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const current = useRef(true)
  const local = tab==='library'
  const reset = (target:keyof typeof tabs)=>{
    setTab(target);setQuery('');setFilter('');setPages([]);setCandidate(undefined);setSyncError('')
    setRemote(undefined);setError('');setNotice('');setShare(false)
  }
  const go = (next:number[])=>{
    setRemote(undefined);setPages(next);setSyncError('');setError('');setNotice('')
  }
  useEffect(()=>{
    current.current = true
    function sync(event?:StorageEvent) {
      if (event?.key && event.key!==catalogKey(actor)) return
      try { setSaved(readCatalog(localStorage,actor));setUnreadable(false) }
      catch { setSaved([]);setUnreadable(true) }
    }
    sync()
    window.addEventListener('storage',sync)
    return ()=>{ current.current=false;window.removeEventListener('storage',sync) }
  },[actor])

  useEffect(()=>{
    if (local || share) return
    let stopped = false
    void community(feed,'space',{kind:'ability',peer:tab==='mine'?actor:undefined,before:pages.at(-1)}).then(({rows,more})=>{
      if (!stopped) {setRemote({rows,more});setSyncError('')}
    }).catch(reason=>{
      if (!stopped) {setRemote(undefined);setSyncError(failure(reason))}
    })
    return ()=>{stopped=true}
  },[actor,revision,share,tab,pages])

  function change(item:Snapshot,remove=false) {
    setError('');setNotice('')
    try {
      setSaved(updateCatalog(localStorage,actor,item,remove))
      setCandidate(undefined)
      setNotice(remove?'已从本机移除':'已导入本地目录，未执行任务。')
    } catch (reason) {
      setError(reason instanceof Error && reason.message==='catalog_full'?
        '本地目录最多保存 100 份模板，请先移除旧版本。':'本地目录不可用，未更改原有数据。')
    }
  }
  async function save(item:Snapshot) {
    if (checking || !item.post) return
    setChecking(true);setNotice('');setError('')
    try {
      const latest = await community(feed,'space',{kind:'ability',before:item.post+1})
      if (!current.current) return
      const fresh = latest.rows.find(row=>row.id===item.post)
      const checked = fresh && fromEntry(fresh)
      if (!checked || snapshotId(checked)!==snapshotId(item)) {
        setError('模板已撤下、内容已变或不再可见，请刷新目录。')
        return
      }
      change(checked)
    } catch (reason) {setError(failure(reason))}
    finally {setChecking(false)}
  }
  async function inspect(file:File) {
    setChecking(true);setCandidate(undefined);setError('');setNotice('')
    try {
      if (file.size>2048 || !/\.json$/i.test(file.name)) throw Error('file')
      const spec = parseCapability(JSON.parse(await file.text()))
      setCandidate({spec,actor:null,post:null})
    } catch {setError('仅支持 2 KiB 以内的 QQ 委托模板 JSON。请核对版本、工具和参数。')}
    finally {setChecking(false)}
  }
  if (share) return <Share run={run} done={()=>reset('mine')} cancel={()=>setShare(false)}/>
  const ids = new Set(saved.map(snapshotId))
  const has = (item:Snapshot)=>ids.has(snapshotId(item))
  const matches = (item:Snapshot | null,text:string)=>
    (!filter || (filter==='legacy'?!item:item?.spec.agent===filter)) && text.toLowerCase().includes(query.trim().toLowerCase())
  const rows = remote?.rows.filter(row=>row.ability && matches(fromEntry(row),[
    row.name,row.actor,row.body,row.ability?.version,row.ability?.source,row.ability?.workflow
  ].join(' ')))
  const library = saved.filter(item=>matches(item,[item.actor||'本地文件',item.spec.version,item.spec.agent,
    agents[item.spec.agent],declaration(item.spec).ability.workflow].join(' ')))
  return <>
    <div className="qq-line">
      {(Object.keys(tabs) as (keyof typeof tabs)[]).map(id=>
        <button key={id} disabled={checking} aria-pressed={id===tab} onClick={()=>{if (id!==tab) reset(id)}}>
          {tabs[id]}{id==='library'?' '+saved.length:''}
        </button>)}
      <button disabled={checking} className="primary ml-auto" onClick={()=>{setCandidate(undefined);setShare(true)}}><Plus/>分享模板</button>
    </div>
    {unreadable && <p role="alert">无法读取本地目录，原有数据已保留。</p>}
    {(error || syncError) && <p role="alert">{error || syncError}</p>}
    {notice && !syncError && <p role="status" className="qq-cap-notice">{notice}</p>}
    <div className="qq-scroll scrollbar-sleek qq-cap" key={tab+':'+pages.length}>
      <div className="qq-line">
        <input aria-label="搜索能力" placeholder={local?'搜索工具、来源或版本':'搜索本页能力、作者和版本'}
          type="search" value={query} onChange={e=>setQuery(e.target.value)}/>
        <select aria-label="筛选工具" value={filter} onChange={e=>setFilter(e.target.value)}>
          <option value="">全部工具</option>
          {Object.entries(agents).map(([key,title])=><option key={key} value={key}>{title}</option>)}
          {!local && <option value="legacy">仅文字说明</option>}
        </select>
        {local && <>
          <input ref={picker} aria-label="选择模板文件" type="file" hidden accept=".json" onChange={e=>{
            const file=e.target.files?.[0]
            e.target.value=''
            if (file) void inspect(file)
          }}/>
          <button disabled={checking} onClick={()=>picker.current?.click()}><FileUp/>导入 JSON</button>
        </>}
      </div>
      {local ? <>
        <small>保存在本机当前账号下。作者更新或撤下模板后，本地副本保持不变。</small>
        {candidate && <section className="qq-stack qq-cap-import">
          <h3>{agents[candidate.spec.agent]} · {candidate.spec.version}</h3>
          <strong>本地文件 · 来源未认证</strong>
          <Preview spec={candidate.spec}/>
          <div className="qq-line">
            <button onClick={()=>setCandidate(undefined)}>取消</button>
            <button className="primary" disabled={has(candidate)} onClick={()=>change(candidate)}>
              {has(candidate)?'已导入':'确认导入本机'}
            </button>
          </div>
        </section>}
        {library.map(item=><details key={snapshotId(item)}>
          <summary>{agents[item.spec.agent]} · {item.spec.version}</summary>
          <small>{item.actor?'空间发布者 '+item.actor+' · 动态 #'+item.post:'本地文件 · 来源未认证'}</small>
          <Preview spec={item.spec}/>
          <div className="qq-line">
            <button onClick={()=>download(item.spec)}><Download/>导出 JSON</button>
            <Confirm local act={()=>change(item,true)}/>
          </div>
        </details>)}
        {!library.length && !candidate && !error && !unreadable && <p className="qq-empty">{saved.length?'没有符合条件的模板':'在「发现」中审阅模板，或从本机导入 JSON。'}</p>}
      </> : <>
        {!remote && !syncError && <p role="status">正在读取能力…</p>}
        {rows?.map(row=>{
          const item = fromEntry(row)
          const a = row.ability!
          const imported = item && has(item)
          return <details key={row.id}>
            <summary><span><strong>{row.body.length>80?Array.from(row.body).slice(0,80).join('')+'…':row.body}</strong>
              <small>{row.name} · {a.version} · {visibility[row.visibility]} · {item?imported?'已导入':'可审阅导入':'仅文字说明'}</small>
            </span></summary>
            <p>发布者 <bdi>{row.name}</bdi> · {row.actor}</p>
            <small>{item?'QQ 委托模板 1 · 动态 #'+row.id:'作者填写的来源 · '+a.source}</small>
            {item ? <Preview spec={item.spec}/> : <div className="qq-cap-preview">
              {row.body.length>80 && <p>{row.body}</p>}
              <strong>作者声明 · {a.tools.map(p=>permissions[p]).join('、')||'无工具'}</strong>
              <p>{a.workflow}</p><small>此内容不符合固定模板，仅供阅读，无法导入。</small>
            </div>}
            <div className="qq-line">
              {item && <button className="primary" disabled={!!imported || checking} onClick={()=>save(item)}>
                {imported?'已导入':'确认导入本机'}
              </button>}
              {row.actor===actor && <Confirm local={false} act={()=>run('unpublish',{id:row.id},'已撤下能力',
                ()=>setRemote(prev=>prev && {...prev,rows:prev.rows.filter(r=>r.id!==row.id)}))}/>}
            </div>
          </details>
        })}
        {rows && !rows.length && <p className="qq-empty">{query||filter?'当前结果中没有匹配的能力':'还没有可见的能力。分享一份委托模板吧。'}</p>}
        {(pages.length>0 || remote?.more) && <div className="qq-line">
          {pages.length>0 && <button onClick={()=>go(pages.slice(0,-1))}>上一页</button>}
          <small>第 {pages.length+1} 页</small>
          {remote?.more && <button onClick={()=>go([...pages,remote.rows.at(-1)!.id])}>下一页</button>}
        </div>}
      </>}
    </div>
  </>
}

export function CapabilityDirectory(props:Props) {
  return <Directory key={props.feed.me.id} {...props}/>
}
