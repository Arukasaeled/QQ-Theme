import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Heart, MessageSquare, Plus, Trash2, UserRound } from 'lucide-react'
import { community, failure, type Feed } from './social-client'
import { Face, time, type Run } from './SocialDialog'
import { SessionShareCard } from './SessionShareCard'
import type { Ability, Entry, Space, Visibility } from './community-types'

const kinds = { status:'动态', result:'项目成果', ability:'Agent 能力' }
const scopes = { private:'仅自己', friends:'仅好友', public:'全站可见' }
const tools = { read:'读取', edit:'编辑', test:'测试' }
function Scope({value,change,friendsOnly=false}:{value:Visibility; change:(v:Visibility)=>void; friendsOnly?:boolean}) {
  return <select aria-label="可见范围" value={value} onChange={e=>change(e.target.value as Visibility)}>
    {Object.entries(scopes).filter(([id])=>!friendsOnly || id!=='public').map(([id,title])=><option value={id} key={id}>{title}</option>)}
  </select>
}
function Compose({run,close}:{run:Run;close:()=>void}) {
  const [kind,setKind]=useState<Entry['kind']>('status')
  const [body,setBody]=useState('')
  const [visibility,setVisibility]=useState<Visibility>('friends')
  const [ability,setAbility]=useState<Ability>({tools:[],version:'1.0',source:'',workflow:''})
  const ref=useRef({key:'',request:''})
  const publish=()=>{
    const data={kind,body,visibility,ability:kind==='ability'?ability:undefined}
    const key=JSON.stringify(data)
    if (ref.current.key!==key) ref.current={key,request:crypto.randomUUID()}
    void run('publish',{...data,request:ref.current.request},'已发布',close)
  }
  return <div className="qq-stack qq-meta">
    <div className="qq-line">
      {Object.entries(kinds).map(([id,label])=><button key={id} aria-pressed={id===kind} onClick={()=>setKind(id as Entry['kind'])}>{label}</button>)}
    </div>
    <textarea autoFocus aria-label="发布内容" rows={4} placeholder="写下近况或展示成果…" value={body} maxLength={2000} onChange={e=>setBody(e.target.value)}/>
    {kind==='ability' && <>
      <div className="qq-line">
        <label className="flex-1">来源<input value={ability.source} maxLength={100} onChange={e=>setAbility({...ability,source:e.target.value})}/></label>
        <label>版本<input className="w-24" maxLength={32} value={ability.version} onChange={e=>setAbility({...ability,version:e.target.value})}/></label>
      </div>
      <div className="qq-line">所需权限
        {(Object.keys(tools) as Ability['tools']).map(tool=><button key={tool} aria-pressed={ability.tools.includes(tool)}
          onClick={()=>setAbility({...ability,tools:ability.tools.includes(tool)?ability.tools.filter(t=>t!==tool):[...ability.tools,tool]})}>{tools[tool]}</button>)}
      </div>
      <label>工作流说明<textarea rows={3} value={ability.workflow} maxLength={1000} onChange={e=>setAbility({...ability,workflow:e.target.value})}/></label>
    </>}
    <small>请移除账号、密钥与敏感路径。公开内容不会授权他人访问文件或执行 Agent。</small>
    <div className="qq-line">
      <Scope value={visibility} change={setVisibility}/>
      <button className="ml-auto" onClick={close}>取消</button>
      <button className="primary" disabled={!body.trim() || (kind==='ability' && (!ability.source.trim()||!ability.workflow.trim()||!ability.version.trim()))}
        onClick={publish}>{visibility==='public'?'向全站发布':'发布'}</button>
    </div>
  </div>
}

function Post({entry:e,feed,run,visit}:{entry:Entry;feed:Feed;run:Run;visit:(peer:string)=>void}) {
  const [writing,setWriting]=useState(false)
  const [comment,setComment]=useState('')
  const [request,setRequest]=useState(()=>crypto.randomUUID())
  const [confirm,setConfirm]=useState(false)
  const [saved,setSaved]=useState('')
  const own=e.actor===feed.me.id
  const id=e.id
  return <article className="qq-post">
    <div className="qq-line">
      <button onClick={()=>visit(e.actor)}><strong>{e.name}</strong></button>
      <small>{time(e.at)} · {e.snapshot ? '会话分享' : kinds[e.kind]}</small>
      {own ? <><Scope value={e.visibility} friendsOnly={!!e.snapshot} change={visibility=>run('visibility',{id,visibility},'已更新可见范围')}/>
        <button aria-label="删除动态" className="danger ml-auto" onClick={()=>setConfirm(!confirm)}><Trash2/></button>
        {confirm && <button className="danger" onClick={()=>run('unpublish',{id},'已删除')}>确认删除</button>}</>
        : <small>{scopes[e.visibility]}</small>}
    </div>
    {e.body && <p>{e.body}</p>}
    {e.snapshot && <SessionShareCard snapshot={e.snapshot}/>}
    {e.ability && <details className="qq-meta">
      <summary>查看能力 · {e.ability.source} · {e.ability.version}</summary>
      <small>作者声明 · {e.ability.tools.map(t=>tools[t]).join('、')||'无工具'} · 请自行核对来源</small>
      <p>{e.ability.workflow}</p>
      <button onClick={async()=>{
        try {await navigator.clipboard.writeText(JSON.stringify({author:e.actor,description:e.body,...e.ability},null,2));setSaved('已复制说明，不会执行')}
        catch {setSaved('无法复制，请手动选择说明')}
      }}>复制工作流说明</button><small role="status">{saved}</small>
    </details>}
    <div className="qq-line">
      <button aria-label="点赞" aria-pressed={e.liked} onClick={()=>run('like',{id,liked:!e.liked},e.liked?'已取消点赞':'已点赞')}><Heart fill={e.liked?'currentColor':'none'}/>{e.likes}</button>
      <button aria-expanded={writing} onClick={()=>setWriting(!writing)}><MessageSquare/>评论 {e.comments.length}</button>
    </div>
    {e.comments.map(c=><div key={c.id} className="qq-line qq-comment">
      <span className="flex-1"><strong>{c.name}</strong>　{c.body}</span>
      {(own||c.actor===feed.me.id) && <button onClick={()=>run('uncomment',{id:c.id},'已删除评论')}>删除</button>}
    </div>)}
    {writing && <form className="qq-line" onSubmit={event=>{
      event.preventDefault()
      if(comment.trim()) void run('comment',{id,body:comment,request},'已评论',()=>{setWriting(false);setComment('');setRequest(crypto.randomUUID())})
    }}>
      <input autoFocus className="flex-1" aria-label="评论内容" value={comment} maxLength={500} onChange={ev=>{setComment(ev.target.value);setRequest(crypto.randomUUID())}}/>
      <button className="primary" disabled={!comment.trim()}>发送评论</button>
    </form>}
  </article>
}

export function FriendSpace({feed,run,revision,initial}:{feed:Feed;run:Run;revision:number;initial?:string}) {
  const [peer,setPeer]=useState(initial)
  const [kind,setKind]=useState<Entry['kind']>()
  const [compose,setCompose]=useState(false)
  const [space,setSpace]=useState<Space>()
  const [bio,setBio]=useState<string>()
  const [error,setError]=useState('')
  const [page,setPage]=useState(1)
  const [query,setQuery]=useState('')
  const view=(target?:string,filter?:Entry['kind'])=>{
    if (peer!==target || kind!==filter || page!==1) setSpace(undefined)
    setPeer(target);setKind(filter);setBio(undefined);setPage(1);setQuery('');setCompose(false)
  }
  useEffect(()=>{
    let stop=false
    async function load() {
      let data=await community(feed,'space',{peer,kind})
      for(let i=1;i<page&&data.more&&!stop;i++){
        const next=await community(feed,'space',{peer,kind,before:data.rows.at(-1)?.id})
        data={...data,more:next.more,rows:[...data.rows,...next.rows]}
      }
      if(!stop){setSpace(data);setError('')}
    }
    void load().catch(reason=>{if(!stop){setSpace(undefined);setError(failure(reason))}})
    return ()=>{stop=true}
  },[revision,peer,page,kind])
  const profile=space?.profile
  const hidden=!!peer && space?.hidden.includes(peer)
  const rows=space?.rows.filter(r=>[r.name,r.body,r.ability?.source,r.ability?.workflow].join(' ').toLowerCase().includes(query.toLowerCase()))
  return <>
    <div className="qq-line">
      {peer ? <button onClick={()=>view()}><ArrowLeft/>返回动态</button> :
        <button aria-pressed={!kind} onClick={()=>view()}>全部动态</button>}
      <button aria-pressed={kind==='result'} onClick={()=>view(peer,'result')}>成果</button>
      <button aria-pressed={kind==='ability'} onClick={()=>view(peer,'ability')}>能力发现</button>
      <button aria-pressed={peer===feed.me.id} onClick={()=>view(feed.me.id)}><UserRound/>我的空间</button>
      <button className="ml-auto primary" aria-expanded={compose} onClick={()=>setCompose(!compose)}><Plus/>发动态</button>
    </div>
    <div className="qq-scroll scrollbar-sleek" key={peer+':'+kind}>
      {compose && <Compose run={run} close={()=>{setCompose(false);view(feed.me.id)}}/>}
      {profile && <div className="qq-meta">
        <div className="qq-line"><Face person={profile}><small>{profile.bio||'还没有个人简介'}</small></Face>
          {peer===feed.me.id ? <button onClick={()=>setBio(profile.bio)}>编辑简介</button>
            : <button onClick={()=>run('hideposts',{peer,hidden:!hidden},hidden?'已恢复':'已从动态隐藏')}>{hidden?'恢复动态':'隐藏动态'}</button>}
        </div>
        {bio!==undefined && <div className="qq-line">
          <input className="flex-1" aria-label="个人简介" maxLength={160} value={bio} onChange={e=>setBio(e.target.value)}/>
          <button onClick={()=>run('bio',{bio},'已保存',()=>setBio(undefined))}>保存</button>
        </div>}
      </div>}
      {kind==='ability' && <input className="w-full" aria-label="查找能力" placeholder="筛选已加载的能力、工作流和来源" value={query} onChange={e=>setQuery(e.target.value)}/>}
      {error && <p role="alert">{error}</p>}
      {!error && !rows?.length && <p className="qq-empty">{space?'还没有可见内容':'加载中…'}</p>}
      {rows?.map(e=><Post key={e.id} entry={e} feed={feed} run={run} visit={view}/>)}
      {space?.more && <button onClick={()=>setPage(n=>n+1)}>更早的动态</button>}
    </div>
  </>
}
