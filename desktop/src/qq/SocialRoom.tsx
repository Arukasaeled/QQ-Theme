import { useEffect, useRef, useState } from 'react'
import { Archive, ArrowLeft, Star, Users } from 'lucide-react'
import { failure, labels, roles, send, type Detail, type Feed, type RoomEvent } from './social-client'
import { SessionDraft, SessionJump } from './SessionJump'
import { GrantFields, time, type Run } from './SocialDialog'

type Props = { close:()=>void; room: string; feed: Feed; enter: (id: string) => void; revision: number; run: Run }
type Shelf = Record<string, { favorite?: boolean; archived?: boolean; at?: number }>
const sources: Record<string,string> = {
  agent: 'Agent · 快照', human: '真人 · 快照', status: '系统 · 状态快照', task: '协作任务', comment: '评论', message: '发言'
}
const canQuote = (row: RoomEvent) => row.kind==='comment' || row.kind==='message'
const quote = (row: RoomEvent) => `【共享协作 · ${sources[row.kind]} #${row.seq}】\n` +
  `${row.name}：${row.body}`.split(/\r\n?|\n/).map(line=>`> ${line}`).join('\n')

function RoomList({ feed, enter }: Pick<Props,'feed'|'enter'>) {
  const key = 'qq-room-shelf-v1-' + feed.me.id
  const [shelf,setShelf] = useState<Shelf>(() => {
    try { return JSON.parse(localStorage.getItem(key) || '{}') ?? {} } catch { return {} }
  })
  const [archive,setArchive] = useState(false)
  const [failed,setFailed] = useState(false)
  function save(id: string, patch: Shelf[string]) {
    const next = { ...shelf, [id]: { ...shelf[id], ...patch } }
    try {
      localStorage.setItem(key,JSON.stringify(next))
      setShelf(next)
    } catch { setFailed(true) }
  }
  const rooms = feed.rooms.filter(r=>!!shelf[r.id]?.archived===archive).sort((a,b)=>
    Number(!!shelf[b.id]?.favorite)-Number(!!shelf[a.id]?.favorite) || (shelf[b.id]?.at || 0)-(shelf[a.id]?.at || 0))
  return <>
    <div className="qq-line justify-between"><h3>{archive ? '已归档' : '收藏与最近访问'}</h3>
      <button aria-pressed={archive} onClick={()=>setArchive(!archive)}>{archive?'显示最近':'查看归档'}</button></div>
    {failed && <p role="alert">本地偏好保存失败</p>}
    <div className="qq-scroll">
      {!rooms.length && <p className="qq-empty">{archive ? '暂无归档' : '在会话顶部点击「分享」，再选择「限时协作共享」。'}</p>}
      {rooms.map(r=><div className="qq-person-row" key={r.id}>
        <button className="qq-room-link" onClick={()=>{save(r.id,{at:Date.now()});enter(r.id)}}>
          <strong>{r.title}</strong><small>{labels[r.role]} · {r.name} · 至 {time(r.expires)}</small></button>
        <button aria-label="收藏共享会话" aria-pressed={!!shelf[r.id]?.favorite}
          onClick={()=>save(r.id,{favorite:!shelf[r.id]?.favorite})}><Star /></button>
        <button aria-label={archive?'移出归档':'归档'} onClick={()=>save(r.id,{archived:!archive})}><Archive /></button>
      </div>)}
    </div>
  </>
}

export function SocialRoom(props: Props) {
  const access=props.feed.rooms.find(r=>r.id===props.room)
  return props.room ? <Timeline key={access?.membership ?? props.room} {...props} /> : <RoomList feed={props.feed} enter={props.enter} />
}

function Timeline({ room, feed, enter, revision, run, close }: Props) {
  const [detail,setDetail] = useState<Detail>()
  const [problem,setProblem] = useState('')
  const [draft,setDraft] = useState('')
  const [history,setHistory] = useState(false)
  const [comment,setComment] = useState(true)
  const [quoted,setQuoted] = useState<number>()
  const [confirm,setConfirm] = useState(false)
  const [loading,setLoading] = useState(true)
  const scroller = useRef<HTMLDivElement>(null)
  const quoteTrigger = useRef<HTMLButtonElement | null>(null)
  const recent = useRef<RoomEvent[]>([])
  const bottom = useRef(true)
  const pending = useRef({ request:crypto.randomUUID(), body:'' })
  const access = feed.rooms.find(r=>r.id===room)
  useEffect(()=>{
    let cancelled = false
    if (!access) return
    const membership = access.membership
    const clear = (message: string) => {
      recent.current=[]
      setDetail(undefined)
      setProblem(message)
      setDraft('')
      setQuoted(undefined)
    }
    async function load() {
      try {
        let rows = recent.current
        let data: Detail
        do {
          const response = await send<Detail>('read',feed.me.id,{room,membership,after:rows.at(-1)?.seq ?? 0})
          if (cancelled) return
          data = response.value
          rows = rows.concat(data.rows)
        } while (data.more)
        const remaining = data.grant.expires-Date.now()
        if (remaining<=0) return clear('共享已到期')
        if (data.grant.membership !== membership) return clear('授权已变更，请重新打开')
        recent.current = rows
        setProblem('')
        setDetail({...data,rows})
      } catch (error) {
        if (!cancelled) clear(failure(error))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    const expiry = setTimeout(()=>{ cancelled=true; clear('共享已到期') },Math.max(0,access.expires-Date.now()))
    void load()
    return ()=>{ cancelled=true; clearTimeout(expiry) }
  },[room,feed.me.id,revision,access])
  useEffect(()=>{
    const list=scroller.current
    if (list && bottom.current) list.scrollTop=list.scrollHeight
  },[detail?.rows.length])
  if (!access) return null
  const role = detail?.grant.role ?? 'Viewer'
  const user = feed.me.id
  const owner = role==='Owner' && detail?.grant.owner===user
  const sourceKey = 'qq-source-v1-' + user + '-' + room
  let local: string | null = null
  if (owner) {
    try { local=localStorage.getItem(sourceKey) }
    catch { local=null }
  }
  const quoteDraft = (row: RoomEvent, source: string) => ({
    text: quote(row),
    verify: async () => {
      const {value} = await send<Detail>('read',user,{room,membership:access.membership,after:row.seq-1})
      const current = value.rows.find(event=>event.seq===row.seq)
      return value.grant.id===room && value.grant.membership===access.membership &&
        value.grant.role==='Owner' && value.grant.owner===user && value.grant.expires>Date.now() &&
        current?.actor===row.actor && current.kind===row.kind && current.name===row.name && current.body===row.body &&
        localStorage.getItem(sourceKey)===source
    }
  })
  const submit = () => {
    const body = draft.trim()
    if (!body) return
    const kind = role==='Commenter' || comment ? 'comment' : 'message'
    if (pending.current.body !== kind+body) pending.current = { request:crypto.randomUUID(),body:kind+body }
    void run('post',{room,kind,body,request:pending.current.request},'已发送',()=>{
      setDraft('')
      pending.current.body=''
    })
  }
  return <>
    <div className="qq-line">
      <button aria-label="返回共享列表" onClick={()=>enter('')}><ArrowLeft /></button>
      <strong>{access.title}</strong>{local && <SessionJump local={local} close={close}/>}<small>{labels[access.role]} · 截至 {time(access.expires)}</small>
    </div>
    {problem && <p role="alert">{problem}</p>}
    {loading && <p role="status">正在核对权限并读取…</p>}
    {detail && <>
      <details className="qq-meta qq-share-members"><summary><Users size={14} />成员 {detail.members.length} · 权限与邀请</summary>
        {detail.members.concat(detail.pending).map(m=><div className="qq-line" key={m.id}>
          <span className="flex-1">{m.name} · {m.id.slice(-5)}</span>
          {detail.pending.includes(m) ? <small>等待接受</small> :
            owner && m.role!=='Owner' ? <select aria-label="成员权限" value={m.role}
              onChange={e=>run('role',{room,peer:m.id,role:e.target.value},'权限已更新')}>
              {roles.map(r=><option key={r} value={r}>{labels[r]}</option>)}
            </select> : <small>{labels[m.role]}</small>}
          {owner && m.role!=='Owner' &&
            <button className="danger" onClick={()=>run('revoke',{room,peer:m.id},'已撤销服务端访问')}>撤销</button>}
        </div>)}
        {owner && <>
          <label className="qq-line"><input type="checkbox" checked={history} onChange={()=>setHistory(!history)} />
            新成员可查看全部已共享历史（含其他成员发言）</label>
          <GrantFields friends={feed.friends.filter(f=>!detail.members.concat(detail.pending).some(m=>m.id===f.id))}
            submit={grant=>run('invite',{...grant,room,history,request:crypto.randomUUID()},'邀请已发出')} />
          <small>邀请不超过原共享到期时间。已下载内容无法追回。</small>
        </>}
        <div className="qq-line">
          <button className="danger" onClick={()=>setConfirm(!confirm)}>{owner?'结束共享':'退出共享'}</button>
          {confirm && <button onClick={()=>run(owner?'close':'leave',{room},'已结束访问',()=>enter(''))}>
            {owner?'确认删除全部共享内容':'确认退出'}</button>}
        </div>
      </details>
      <div ref={scroller} className="qq-scroll qq-room-log" role="log" onScroll={e=>{
        const el=e.currentTarget
        bottom.current=el.scrollHeight-el.scrollTop-el.clientHeight<30
      }}>
        {!detail.rows.length && <p className="qq-empty">尚无获准查看的消息</p>}
        {detail.rows.map(row=><article key={row.seq} data-kind={row.kind}>
          <small>{sources[row.kind]} · {row.name} · {time(row.at)}</small><p>{row.body}</p>
          {local && canQuote(row) && <>
            <button aria-expanded={quoted===row.seq} onClick={e=>{
              quoteTrigger.current = e.currentTarget
              setQuoted(quoted===row.seq ? undefined : row.seq)
            }}>引用到来源草稿</button>
            {quoted===row.seq && <SessionDraft local={local} draft={quoteDraft(row,local)} cancel={()=>{
              setQuoted(undefined)
              quoteTrigger.current?.focus()
            }} />}
          </>}
        </article>)}
      </div>
      {role==='Viewer' ? <small>只读 · 仅显示已授权内容，无法操作对方的 Agent。</small> :
        <div className="qq-stack">
          <div className="qq-line">
            {role!=='Commenter' && <>
              <button aria-pressed={comment} onClick={()=>setComment(true)}>评论</button>
              <button aria-pressed={!comment} onClick={()=>setComment(false)}>发言</button>
            </>}
            {(owner || role==='Operator') && <select aria-label="协作任务状态" value="" onChange={e=>
              run('post',{room,kind:'task',body:e.target.value,request:crypto.randomUUID()},'协作任务状态已更新')}>
              <option disabled value="">更新协作任务</option>
              {['待处理','进行中','已完成','已搁置'].map(t=><option key={t}>{t}</option>)}
            </select>}
            <small>仅在共享区生效，不控制原生执行</small>
          </div>
          <div className="qq-line">
            <textarea rows={2} className="flex-1" value={draft} maxLength={8000}
              placeholder="仅发送给当前共享成员 · Ctrl + Enter" onChange={e=>setDraft(e.target.value)}
              onKeyDown={e=>{ if (e.ctrlKey && e.key==='Enter' && !e.nativeEvent.isComposing && !e.repeat) {
                e.preventDefault(); submit()
              } }} />
            <button className="primary" disabled={!draft.trim()} onClick={submit}>发送</button>
          </div>
        </div>}
    </>}
  </>
}
