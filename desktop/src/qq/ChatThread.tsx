import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Archive, ArrowDown, ArrowLeft, Bell, BellOff, CheckCheck, Download, Ellipsis, LockKeyhole, Paperclip, Reply, Send, X } from 'lucide-react'
import { toast } from 'sonner'
import { community, cursor, failure, send, type Feed } from './social-client'
import { chatTitle, ChatFace } from './ChatList'
import { time, type Run } from './SocialDialog'
import type { Chat, ChatMessage, ChatPage } from './community-types'
import { SessionShareCard } from './SessionShareCard'

import { drafts, type Draft } from './chat-drafts'
const Letter = lazy(()=>import('./SealedLetter').then(m=>({ default:m.SealedLetter })))

type Props = {
  feed:Feed; chat:Chat; run:Run; back:()=>void; revision:number; refresh:()=>Promise<void>
}
const blank = ():Draft => ({ body:'', request:crypto.randomUUID() })

function GroupSettings({ feed, chat, run, page, back }: Props & {page:ChatPage}) {
  const [title,setTitle] = useState(chat.title)
  const [peer,setPeer] = useState('')
  const [history,setHistory] = useState(false)
  const [confirm,setConfirm] = useState('')
  const owner = chat.owner === feed.me.id
  const scope = cursor(chat)
  const possible = feed.friends.filter(f=>![...page.members,...page.pending].some(m=>m.id===f.id))
  return <div className="qq-stack qq-meta qq-share-members">
    <div className="qq-line">
      <button onClick={()=>run('chatprefs',{...scope,archived:!chat.archived},chat.archived?'已移回会话列表':'已归档',back)}>
        <Archive/>{chat.archived?'移出归档':'归档对话'}</button>
      <small>免打扰保留未读数，归档可从消息列表找回。</small>
    </div>
    {chat.kind==='group' && <>
      {owner && <><div className="qq-line">
        <input className="flex-1" aria-label="编辑群名" value={title} maxLength={80} onChange={e=>setTitle(e.target.value)}/>
        <button disabled={!title.trim() || title===chat.title} onClick={()=>run('renamegroup',{...scope,title},'已更新群名')}>修改群名</button>
      </div>
      {!!possible.length && <div className="qq-line">
        <select aria-label="邀请入群" value={peer} onChange={e=>setPeer(e.target.value)}>
          <option value="">选择好友</option>
          {possible.map(p=><option key={p.id} value={p.id}>{p.note||p.name} · {p.id.slice(-5)}</option>)}
        </select>
        <label className="qq-line"><input type="checkbox" checked={history} onChange={e=>setHistory(e.target.checked)}/>允许查看入群前记录</label>
        <button disabled={!possible.some(p=>p.id===peer)} onClick={()=>run('groupinvite',{...scope,peer,history,request:crypto.randomUUID()},'已邀请',()=>{setPeer('');setHistory(false)})}>邀请入群</button>
      </div>}</>}
      {[...page.members,...page.pending].map(p=><div key={p.id} className="qq-line">
        <strong>{p.name}</strong><small>{p.id.slice(-5)} · {p.id===chat.owner?'群主':'read' in p?'成员':'待接受'}</small>
        {owner && p.id!==chat.owner && <button className="danger" onClick={()=>setConfirm(p.id)}>{'read' in p?'移出':'撤销邀请'}</button>}
      </div>)}
      <div className="qq-line">
        <button className="danger" onClick={()=>setConfirm('exit')}>{owner?'解散群聊':'退出群聊'}</button>
        {confirm && <><button onClick={()=>setConfirm('')}>取消</button>
          <button className="danger" onClick={()=>confirm==='exit'
            ? run(owner?'groupclose':'groupleave',scope,owner?'已解散':'已退出',back)
            : run('groupremove',{...scope,peer:confirm},'已移除',()=>setConfirm(''))}>
            {confirm==='exit' ? (owner?'确认解散并删除群历史':'确认退出并失去访问') : '确认移除 '+[...page.members,...page.pending].find(p=>p.id===confirm)?.name}</button></>}
      </div>
    </>}
  </div>
}

function receipt(page:ChatPage, message:ChatMessage) {
  const peers = page.members.filter(p=>p.id!==message.actor && p.first<=message.seq)
  const read = peers.filter(p=>p.read>=message.seq).length
  const delivered = peers.filter(p=>p.delivered>=message.seq).length
  if (read) return peers.length===1?'已读':read+' 人已读'
  return delivered ? (peers.length===1?'已送达':delivered+' 人已送达') : '已发送'
}

export function ChatThread(props: Props) {
  const {feed,chat,revision,run,back,refresh} = props
  const [page,setPage] = useState<ChatPage>()
  const [limit,setLimit] = useState(1)
  const [letter,setLetter] = useState<{seq?:number}>()
  const [settings,setSettings] = useState(false)
  const [problem,setProblem] = useState('')
  const [busy,setBusy] = useState(false)
  const [atEnd,setAtEnd] = useState(true)
  const [loading,setLoading] = useState(true)
  const [confirm,setConfirm] = useState<number>()
  const [draft,setDraft] = useState<Draft>(()=>drafts.get(chat.membership) ?? blank())
  const input = useRef<HTMLTextAreaElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  const anchor = useRef<{seq:string;offset:number} | null>(null)
  const rememberPosition = () => {
    const list=scroller.current
    if (!list || pinned.current) return null
    const top=list.getBoundingClientRect().top
    for (const row of list.querySelectorAll<HTMLElement>('article[data-seq]')) {
      const bounds=row.getBoundingClientRect()
      if (bounds.bottom>top && row.dataset.seq) return {seq:row.dataset.seq,offset:bounds.top-top}
    }
    return null
  }
  const ack = useRef(chat.read)
  const lock = useRef(false)
  const composing = useRef(false)
  const alive = useRef(true)
  const friend = feed.friends.find(f=>f.id===chat.peer)
  const edit = (patch: Partial<Draft>) => {
    // Keep an ambiguous write's payload and idempotency key stable for retries.
    if (draft.uncertain) return
    const next = {...draft,...patch,request:crypto.randomUUID(),uncertain:false}
    drafts.set(chat.membership,next)
    setDraft(next)
    setProblem('')
  }
  useEffect(()=>{
    alive.current=true
    return ()=>{alive.current=false}
  },[])
  useEffect(()=>{
    let stop = false
    async function read() {
      try {
        let result = await community(feed,'history',cursor(chat))
        // Refresh grants, withdrawals and replies even on earlier pages. Keep the
        // first visible message when an arrival pushes it out of the newest page.
        const first=Number(rememberPosition()?.seq)
        for(let n=1; result.more && !stop && (n<limit || first<result.rows[0].seq); n++) {
          const earlier = await community(feed,'history',{...cursor(chat),before:result.rows[0].seq})
          result = {...result,more:earlier.more,rows:[...earlier.rows,...result.rows]}
        }
        if (stop) return
        anchor.current=rememberPosition()
        setPage(result)
        const pending = drafts.get(chat.membership)
        if (pending?.uncertain && result.rows.some(m=>m.request===pending.request)) {
          drafts.delete(chat.membership)
          setDraft(blank())
          setProblem('')
        }
      } catch(reason) {
        if (!stop) { setPage(undefined);setProblem(failure(reason)) }
      } finally { if (!stop) setLoading(false) }
    }
    void read()
    return ()=>{stop=true}
  },[revision,limit,chat.membership])
  useLayoutEffect(()=>{
    const list=scroller.current
    if (!list) return
    if (pinned.current) list.scrollTop=list.scrollHeight
    else if (anchor.current) {
      const { seq,offset }=anchor.current
      const row=list.querySelector<HTMLElement>('article[data-seq="'+seq+'"]')
      if (row) list.scrollTop+=row.getBoundingClientRect().top-list.getBoundingClientRect().top-offset
    }
    anchor.current=null
  },[page,settings,draft.reply,draft.file,problem])
  const latest = page?.rows.at(-1)?.seq
  useEffect(()=>{
    if (settings || letter || !latest || !atEnd || latest<=Math.max(chat.read,ack.current)) return
    let timer:ReturnType<typeof setTimeout>
    const mark = () => {
      clearTimeout(timer)
      if (document.hidden || !document.hasFocus()) return
      timer = setTimeout(()=>{
        if (!pinned.current || !document.hasFocus() || document.hidden || latest<=ack.current) return
        ack.current=latest
        void community(feed,'receipt',{...cursor(chat),seq:latest}).catch(reason=>{
          ack.current=chat.read
          if (alive.current) setProblem(failure(reason))
        })
      },450)
    }
    mark()
    window.addEventListener('focus',mark)
    document.addEventListener('visibilitychange',mark)
    return ()=>{clearTimeout(timer);window.removeEventListener('focus',mark);document.removeEventListener('visibilitychange',mark)}
  },[latest,atEnd,chat.read,revision,letter,settings])
  const submit = async () => {
    if (lock.current || !page || (!draft.body.trim() && !draft.file)) return
    lock.current=true
    setBusy(true)
    setProblem('')
    const {body,reply,file,request}=draft
    const attempt = {...draft,uncertain:true}
    drafts.set(chat.membership,attempt)
    try {
      await community(feed,'message',{...cursor(chat),body,reply,file,request})
      if (drafts.get(chat.membership)?.request===request) drafts.delete(chat.membership)
      if (!alive.current) return
      setDraft(blank())
      pinned.current=true
      setAtEnd(true)
      await refresh()
    } catch(reason) {
      // History, account changes or a newer attempt may have settled this draft already.
      if (drafts.get(chat.membership) !== attempt) return
      const next = {...draft,uncertain:!!draft.uncertain || (reason instanceof Error && reason.message==='unknown')}
      drafts.set(chat.membership,next)
      if (alive.current) {
        setDraft(next)
        setProblem(failure(reason))
      }
    } finally {
      lock.current=false
      if (alive.current) { setBusy(false); input.current?.focus() }
    }
  }
  async function attach(file:File) {
    if (!file.size || file.size>300*1024) {setProblem('请选择不超过 300 KiB 的非空文件。');return}
    lock.current=true
    setBusy(true)
    try {
      const buffer=new Uint8Array(await file.arrayBuffer())
      let raw=''
      for (let i=0;i<buffer.length;i+=8192) raw+=String.fromCharCode(...buffer.subarray(i,i+8192))
      if (alive.current) edit({file:{name:file.name,base64:btoa(raw),seconds:86400}})
    } catch { if(alive.current)setProblem('无法读取选中的文件。') }
    finally { lock.current=false;if(alive.current)setBusy(false) }
  }
  const quoting = draft.reply && page?.rows.find(m=>m.seq===draft.reply)
  if (letter) return <Suspense fallback={<p role="status">正在打开加密信件…</p>}>
    <Letter feed={feed} chat={chat} seq={letter.seq} close={()=>setLetter(undefined)} refresh={refresh}/>
  </Suspense>
  const title = chatTitle(feed,chat)
  return <>
    <div className="qq-line qq-thread-head">
      <button aria-label="返回消息列表" onClick={back}><ArrowLeft/></button>
      <ChatFace chat={chat}/>
      <div className="min-w-0 flex-1"><h3 className="truncate">{title}</h3>
        <small>{friend ? ({online:'在线',away:'离开',offline:'离线'})[friend.presence]+' · '+friend.id.slice(-5)
          : '群聊 · '+(page?.members.length??'…')+' 人'}</small></div>
      <button aria-label="消息免打扰" title={chat.muted?'开启提醒':'免打扰'} aria-pressed={chat.muted}
        onClick={()=>run('chatprefs',{...cursor(chat),muted:!chat.muted},chat.muted?'已开启提醒':'已免打扰')}>
        {chat.muted?<BellOff/>:<Bell/>}</button>
      <button aria-label="对话设置与成员" aria-expanded={settings} onClick={()=>setSettings(!settings)}><Ellipsis/></button>
    </div>
    {settings && page && <GroupSettings {...props} page={page}/>}
    <div className="qq-chat-log qq-scroll scrollbar-sleek" role="log" tabIndex={0} aria-label={title+' 的消息'}
      ref={scroller} onScroll={e=>{
        const el=e.currentTarget
        pinned.current=el.scrollHeight-el.clientHeight-el.scrollTop<20
        setAtEnd(pinned.current)
      }}>
      {page?.more && <button className="qq-older" disabled={loading} onClick={()=>{
        pinned.current=false
        setAtEnd(false)
        setLoading(true)
        setLimit(n=>n+1)
      }}>{loading?'加载中…':'查看更早消息'}</button>}
      {!page?.rows.length && <p className="qq-empty">{loading?'读取消息…':page?'从这里开始对话。仅分享你发送的内容。':'刷新后重试'}</p>}
      {page?.rows.map((m,i)=>{
        const mine=m.actor===feed.me.id
        const prior=page.rows[i-1]
        return <article key={m.seq} data-mine={mine} data-seq={m.seq}>
          {(!prior || m.at-prior.at>300000) && <time>{time(m.at)}</time>}
          {m.removed ? <small>消息已撤回</small> : <>
            {!mine && chat.owner && <small>{m.name}</small>}
            <div className="qq-bubble">
              {m.reply && <blockquote>{m.reply.name}　{m.reply.body}</blockquote>}
              {m.body && <p>{m.body}</p>}
              {m.snapshot && <SessionShareCard snapshot={m.snapshot}/>}
              {m.file && (m.file.available && m.file.expires>Date.now()
                ? <div>{m.file.name==='orca-letter.jwe' && m.body==='🔒 加密信件'
                  ? <button onClick={()=>setLetter({seq:m.seq})}><LockKeyhole/>打开加密信件</button>
                  : <button title={'有效至 '+time(m.file.expires)} onClick={async()=>{
                    try { const r=await send<boolean>('savefile',feed.me.id,{...cursor(chat),seq:m.seq})
                      if(r.value) toast.success('附件已保存') }
                    catch(reason) {setProblem(failure(reason))}
                  }}><Download/>{m.file.name} · {Math.ceil(m.file.bytes/1024)} KiB</button>}
                  {mine && <button onClick={()=>run('withdraw',{...cursor(chat),seq:m.seq},'已撤销下载')}>撤销附件</button>}</div>
                : <small>附件已失效</small>)}
            </div>
            <div className="qq-msg-actions">
              {mine && <small><CheckCheck size={13}/>{receipt(page,m)}</small>}
              <button disabled={busy || draft.uncertain} aria-label="引用回复" title="引用回复" onClick={()=>{edit({reply:m.seq});input.current?.focus()}}><Reply/></button>
              {mine && (confirm===m.seq ? <>
                <button onClick={()=>setConfirm(undefined)}>取消</button>
                <button className="danger" onClick={()=>run('unsend',{...cursor(chat),seq:m.seq},'已撤回',()=>setConfirm(undefined))}>确认撤回</button>
              </> : <button onClick={()=>setConfirm(m.seq)}>撤回</button>)}
            </div>
          </>}
        </article>
      })}
    </div>
    {!atEnd && <button className="qq-latest" onClick={()=>{
      setLimit(1)
      if (scroller.current) scroller.current.scrollTop=scroller.current.scrollHeight
      pinned.current=true
      setAtEnd(true)
      input.current?.focus()
    }}><ArrowDown/>回到最新{chat.unread ? ' · '+chat.unread+' 条未读':''}</button>}
    <div className="qq-chat-compose">
      {draft.reply && <div className="qq-line"><span className="flex-1 truncate">引用 · {quoting ? quoting.snapshot ? '会话快照' : quoting.body || '附件' : '较早消息'}</span>
        <button aria-label="取消引用" disabled={busy || draft.uncertain} onClick={()=>edit({reply:undefined})}><X/></button></div>}
      {draft.file && <div className="qq-line"><span className="flex-1 truncate">{draft.file.name}</span>
        <select aria-label="附件有效期" disabled={busy || draft.uncertain} value={draft.file.seconds}
          onChange={e=>draft.file && edit({file:{...draft.file,seconds:Number(e.target.value)}})}>
          <option value={3600}>1 小时</option><option value={86400}>1 天</option><option value={604800}>7 天</option>
        </select>
        <button disabled={busy || draft.uncertain} aria-label="移除附件" onClick={()=>edit({file:undefined})}><X/></button></div>}
      <textarea rows={2} ref={input} autoFocus aria-label="输入消息" aria-describedby="qq-chat-send-status"
        value={draft.body} readOnly={busy || draft.uncertain} maxLength={8000}
        onChange={e=>edit({body:e.target.value})} placeholder={'发给 '+title}
        onCompositionStart={()=>{composing.current=true}} onCompositionEnd={()=>{composing.current=false}}
        onKeyDown={e=>{
          if (e.key!=='Enter' || e.shiftKey || e.nativeEvent.isComposing || composing.current || e.nativeEvent.keyCode===229) return
          e.preventDefault()
          if (!e.repeat) void submit()
        }}/>
      <div className="qq-line">
        <button disabled={busy || draft.uncertain} title="添加图片或文件，最多 300 KiB" aria-label="添加附件" onClick={e=>(e.currentTarget.nextElementSibling as HTMLInputElement).click()}><Paperclip/></button>
        <input type="file" hidden disabled={busy || draft.uncertain} aria-label="选择附件" onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void attach(file)}}/>
        <button disabled={busy || draft.uncertain} aria-label="写加密信件" title="写加密信件或管理密钥" onClick={()=>setLetter({})}><LockKeyhole/></button>
        <small id="qq-chat-send-status" role="status" className="flex-1">{busy?'处理中…':draft.uncertain?'结果未知，内容已锁定。重试会沿用原请求。':<span className="qq-chat-hint">Enter 发送<span> · Shift + Enter 换行</span></span>}</small>
        <button className="primary" disabled={busy || !page || !(draft.body.trim() || draft.file)} onClick={submit}><Send/>{draft.uncertain?'重试':'发送'}</button>
      </div>
      {problem && <p role="alert">{problem}</p>}
    </div>
  </>
}
