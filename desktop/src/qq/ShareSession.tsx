import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Images, MessageCircle, Send } from 'lucide-react'
import type { Feed, Source } from './social-client'
import type { SessionSnapshot } from './community-types'
import type { Run } from './SocialDialog'

type Destination = 'chat' | 'space'
type Choice = { kind: 'human' | 'agent'; body: string }
type SharePayload = {
  body: string
  snapshot: SessionSnapshot
  request: string
} & ({ peer: string; visibility?: never } | { visibility: 'friends' | 'private'; peer?: never })
type ShareAttempt = {
  key: string
  request: string
  destination: Destination
  peer: string
  visibility: 'friends' | 'private'
  title: string
  body: string
  selected: number[]
  payload: SharePayload
  state: 'sending' | 'unknown'
}

const attempts = new Map<string, ShareAttempt>()
const attemptListeners = new Set<() => void>()

function subscribeAttempts(listener: () => void) {
  attemptListeners.add(listener)
  return () => attemptListeners.delete(listener)
}

function readAttempt(source: string) {
  return attempts.get(source)
}

function writeAttempt(source: string, attempt?: ShareAttempt) {
  if (attempt) attempts.set(source, attempt)
  else attempts.delete(source)
  attemptListeners.forEach((listener) => listener())
}

export function ShareSession({ feed, source, run, chat, space, advanced }: {
  feed: Feed
  source: Source
  run: Run
  chat: (thread: string) => void
  space: () => void
  advanced: () => void
}) {
  const scope = JSON.stringify([feed.me.id, source.local])
  const attempt = useSyncExternalStore(
    subscribeAttempts,
    () => readAttempt(scope),
    () => undefined
  )
  const [destination,setDestination] = useState<Destination>(() => attempt?.destination ?? 'chat')
  const [peer,setPeer] = useState(() => attempt?.peer ?? '')
  const [visibility,setVisibility] = useState<'friends'|'private'>(() => attempt?.visibility ?? 'friends')
  const [title,setTitle] = useState(() => attempt?.title ?? '会话分享')
  const [body,setBody] = useState(() => attempt?.body ?? '')
  const [selected,setSelected] = useState<number[]>(() => attempt?.selected ?? [])
  const [endingRetry,setEndingRetry] = useState(false)
  const pending = useRef({ key: attempt?.key ?? '', request: attempt?.request ?? '' })

  useEffect(() => {
    const saved = readAttempt(scope)
    setDestination(saved?.destination ?? 'chat')
    setPeer(saved?.peer ?? '')
    setVisibility(saved?.visibility ?? 'friends')
    setTitle(saved?.title ?? '会话分享')
    setBody(saved?.body ?? '')
    setSelected(saved?.selected ?? [])
    setEndingRetry(false)
    pending.current = saved ? { key: saved.key, request: saved.request } : { key:'', request:'' }
  }, [source, scope])

  const choices: Choice[] = attempt
    ? attempt.payload.snapshot.rows
    : source.rows.flatMap(row => row.kind === 'status' ? [] : [{ kind:row.kind,body:row.body }])
  const rows = attempt
    ? attempt.payload.snapshot.rows
    : choices.filter((_,i) => selected.includes(i))
  const units = rows.reduce((n,row) => n + row.body.length,0)
  const snapshot: SessionSnapshot = attempt?.payload.snapshot ?? { title:title.trim(),rows }
  const tooLarge = units > 8000 || new TextEncoder().encode(JSON.stringify(snapshot)).length > 32768
  const canSend = attempt
    ? attempt.state === 'unknown'
    : !!feed.sessionSnapshots && !!snapshot.title && rows.length > 0 && !tooLarge &&
      (destination === 'space' || feed.friends.some(friend => friend.id === peer))

  const sendAttempt = (next: ShareAttempt, retrying: boolean) => {
    const action = next.destination === 'chat' ? 'sharechat' : 'sharepost'
    const text = next.destination === 'chat' ? '会话已发送' : '会话已发布到动态'
    const markUnknown = () => {
      if (readAttempt(scope)?.request === next.request) writeAttempt(scope,{...next,state:'unknown'})
    }
    void run(action,next.payload,text,result => {
      if (readAttempt(scope)?.request === next.request) writeAttempt(scope)
      pending.current = { key:'',request:'' }
      if (next.destination === 'chat') chat((result as {thread:string}).thread)
      else space()
    },markUnknown,() => {
      // A rejected retry still leaves the first write unconfirmed.
      if (retrying) markUnknown()
      else if (readAttempt(scope)?.request === next.request) writeAttempt(scope)
    })
  }

  const submit = () => {
    if (readAttempt(scope) !== attempt || endingRetry) return
    if (attempt?.state === 'unknown') {
      const next = {...attempt,state:'sending'} as const
      writeAttempt(scope,next)
      sendAttempt(next,true)
      return
    }
    if (!canSend || attempt) return
    const target = destination === 'chat' ? { peer } : { visibility }
    const data = { ...target,body:body.trim(),snapshot }
    const key = JSON.stringify([destination,data])
    if (pending.current.key !== key) pending.current = { key, request:crypto.randomUUID() }
    const next: ShareAttempt = {
      key,
      request:pending.current.request,
      destination,
      peer,
      visibility,
      title:snapshot.title,
      body:body.trim(),
      selected:[...selected],
      payload:{ ...data,request:pending.current.request },
      state:'sending'
    }
    writeAttempt(scope,next)
    sendAttempt(next,false)
  }

  const locked = !!attempt
  return <>
    <div className="qq-line qq-share-destinations" role="group" aria-label="分享方式">
      <button disabled={locked} aria-pressed={destination === 'chat'} onClick={() => setDestination('chat')}><MessageCircle />发给好友</button>
      <button disabled={locked} aria-pressed={destination === 'space'} onClick={() => setDestination('space')}><Images />发到动态</button>
    </div>
    <div className="qq-meta qq-share-source">
      <strong>来源 · {source.title}</strong>
      <p>勾选对方可以看的文字。文件、工具、后续消息和执行权限都不会随卡片发送。</p>
    </div>
    {!feed.sessionSnapshots && !attempt && <p role="status">好友服务版本较旧。升级到配套版本后即可发送会话卡片，也可以先用限时协作共享。</p>}
    {attempt?.state === 'sending' && <p role="status">正在确认原分享请求。请保持此目标与内容，收到结果后再继续。</p>}
    {attempt?.state === 'unknown' && <div className="qq-stack">
      <p role="status">发送结果未知，原目标和内容已锁定。重试会沿用同一个请求编号，避免重复创建卡片。</p>
      <div className="qq-line">
        {!endingRetry ? <button onClick={()=>setEndingRetry(true)}>结束重试…</button> : <>
          <small>请先在好友对话或动态核对投递结果。结束重试不会撤回已发送的内容。</small>
          <button onClick={()=>setEndingRetry(false)}>继续保留</button>
          <button onClick={()=>{
            if (readAttempt(scope) !== attempt) return
            writeAttempt(scope)
            pending.current = { key:'',request:'' }
            setSelected([])
            setEndingRetry(false)
          }}>确认结束重试</button>
        </>}
      </div>
    </div>}
    <div className="qq-share-fields">
      <label>卡片标题<input value={title} onChange={e => setTitle(e.target.value)} maxLength={80} disabled={locked} /></label>
      {destination === 'chat' ? <label>收件人<select value={peer} onChange={e => setPeer(e.target.value)} disabled={locked}>
        <option value="">{feed.friends.length ? '选择好友' : '请先添加好友'}</option>
        {feed.friends.map(friend => <option key={friend.id} value={friend.id}>{friend.note || friend.name} · {friend.id.slice(-5)}</option>)}
      </select></label> : <label>可见范围<select value={visibility} onChange={e => setVisibility(e.target.value === 'private' ? 'private' : 'friends')} disabled={locked}>
        <option value="friends">仅好友</option>
        <option value="private">仅自己</option>
      </select></label>}
    </div>
    <label>配文（可选）<textarea rows={2} maxLength={2000} value={body} onChange={e => setBody(e.target.value)} disabled={locked}
      placeholder={destination === 'chat' ? '给好友留句话…' : '说说这段会话值得分享的地方…'} /></label>
    <div className="qq-line">
      <strong>选择要分享的消息</strong>
      {!!choices.length && !attempt && <>
        <button onClick={() => setSelected(choices.map((_,i) => i).slice(-2))}>选最近 2 条</button>
        {!!selected.length && <button onClick={() => setSelected([])}>清空选择</button>}
      </>}
    </div>
    <div className="qq-scroll qq-preview-share qq-share-choices">
      {!choices.length && <p className="qq-empty">当前没有可分享的已加载文字。等会话回复完成后再试。</p>}
      {choices.map((row,i) => <label key={i}>
        <input type="checkbox" checked={attempt ? true : selected.includes(i)} disabled={locked} onChange={e => {
          const checked = e.target.checked
          setSelected(prev => checked ? [...prev,i] : prev.filter(n => n !== i))
        }} />
        <span><small>{row.kind === 'agent' ? 'Agent' : '用户'}</small><p>{row.body}</p></span>
      </label>)}
    </div>
    {tooLarge && !attempt && <small role="alert">选中的文字太长，请减少选择。每张卡片最多 8,000 字。</small>}
    <div className="qq-line qq-share-actions">
      <button disabled={locked} onClick={advanced}>限时协作共享…</button>
      <small className="ml-auto" aria-live="polite">已选 {rows.length} 条</small>
      <button className="primary" disabled={!canSend || endingRetry} onClick={submit}>
        <Send />{attempt?.state === 'sending' ? '正在确认原请求…' : attempt?.state === 'unknown' ? '重试原请求' : destination === 'chat' ? '发送会话卡片' : visibility === 'friends' ? '发布到好友动态' : '发布到我的空间'}
      </button>
    </div>
  </>
}
