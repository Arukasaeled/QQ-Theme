import { useEffect, useRef, useState } from 'react'
import { Images, MessageCircle, Send } from 'lucide-react'
import type { Feed, Source } from './social-client'
import type { SessionSnapshot } from './community-types'
import type { Run } from './SocialDialog'

export function ShareSession({ feed, source, run, chat, space, advanced }: {
  feed: Feed
  source: Source
  run: Run
  chat: (thread: string) => void
  space: () => void
  advanced: () => void
}) {
  const [destination,setDestination] = useState<'chat'|'space'>('chat')
  const [peer,setPeer] = useState('')
  const [visibility,setVisibility] = useState<'friends'|'private'>('friends')
  const [title,setTitle] = useState('会话分享')
  const [body,setBody] = useState('')
  const [selected,setSelected] = useState<number[]>([])
  const pending = useRef({ key:'', request:'' })
  useEffect(() => {
    setDestination('chat')
    setPeer('')
    setVisibility('friends')
    setTitle('会话分享')
    setBody('')
    setSelected([])
    pending.current = { key:'', request:'' }
  }, [source])
  const choices = source.rows.flatMap(row => row.kind === 'status' ? [] : [{ kind:row.kind,body:row.body }])
  const rows = choices.filter((_,i) => selected.includes(i))
  const units = rows.reduce((n,row) => n + row.body.length,0)
  const snapshot: SessionSnapshot = { title:title.trim(),rows }
  const tooLarge = units > 8000 || new TextEncoder().encode(JSON.stringify(snapshot)).length > 32768
  const canSend = !!feed.sessionSnapshots && !!snapshot.title && rows.length > 0 && !tooLarge &&
    (destination === 'space' || feed.friends.some(friend => friend.id === peer))
  const submit = () => {
    if (!canSend) return
    const target = destination === 'chat' ? { peer } : { visibility }
    const data = { ...target, body:body.trim(),snapshot }
    const key = JSON.stringify([destination,data])
    if (pending.current.key !== key) pending.current = { key, request:crypto.randomUUID() }
    const payload = { ...data,request:pending.current.request }
    if (destination === 'chat') {
      void run('sharechat',payload,'会话已发送',result => chat((result as {thread:string}).thread))
    } else {
      void run('sharepost',payload,'会话已发布到动态',space)
    }
  }

  return <>
    <div className="qq-line qq-share-destinations" role="group" aria-label="分享方式">
      <button aria-pressed={destination === 'chat'} onClick={() => setDestination('chat')}><MessageCircle />发给好友</button>
      <button aria-pressed={destination === 'space'} onClick={() => setDestination('space')}><Images />发到动态</button>
    </div>
    <div className="qq-meta qq-share-source">
      <strong>来源 · {source.title}</strong>
      <p>勾选对方可以看的文字。文件、工具、后续消息和执行权限都不会随卡片发送。</p>
    </div>
    {!feed.sessionSnapshots && <p role="status">好友服务版本较旧。升级到配套版本后即可发送会话卡片，也可以先用限时协作共享。</p>}
    <div className="qq-share-fields">
      <label>卡片标题<input value={title} onChange={e => setTitle(e.target.value)} maxLength={80} /></label>
      {destination === 'chat' ? <label>收件人<select value={peer} onChange={e => setPeer(e.target.value)}>
        <option value="">{feed.friends.length ? '选择好友' : '请先添加好友'}</option>
        {feed.friends.map(friend => <option key={friend.id} value={friend.id}>{friend.note || friend.name} · {friend.id.slice(-5)}</option>)}
      </select></label> : <label>可见范围<select value={visibility} onChange={e => setVisibility(e.target.value === 'private' ? 'private' : 'friends')}>
        <option value="friends">仅好友</option>
        <option value="private">仅自己</option>
      </select></label>}
    </div>
    <label>配文（可选）<textarea rows={2} maxLength={2000} value={body} onChange={e => setBody(e.target.value)}
      placeholder={destination === 'chat' ? '给好友留句话…' : '说说这段会话值得分享的地方…'} /></label>
    <div className="qq-line">
      <strong>选择要分享的消息</strong>
      {!!choices.length && <>
        <button onClick={() => setSelected(choices.map((_,i) => i).slice(-2))}>选最近 2 条</button>
        {!!selected.length && <button onClick={() => setSelected([])}>清空选择</button>}
      </>}
    </div>
    <div className="qq-scroll qq-preview-share qq-share-choices">
      {!choices.length && <p className="qq-empty">当前没有可分享的已加载文字。等会话回复完成后再试。</p>}
      {choices.map((row,i) => <label key={i}>
        <input type="checkbox" checked={selected.includes(i)} onChange={e => {
          const checked = e.target.checked
          setSelected(prev => checked ? [...prev,i] : prev.filter(n => n !== i))
        }} />
        <span><small>{row.kind === 'agent' ? 'Agent' : '用户'}</small><p>{row.body}</p></span>
      </label>)}
    </div>
    {tooLarge && <small role="alert">选中的文字太长，请减少选择。每张卡片最多 8,000 字。</small>}
    <div className="qq-line qq-share-actions">
      <button onClick={advanced}>限时协作共享…</button>
      <small className="ml-auto" aria-live="polite">已选 {rows.length} 条</small>
      <button className="primary" disabled={!canSend} onClick={submit}>
        <Send />{destination === 'chat' ? '发送会话卡片' : visibility === 'friends' ? '发布到好友动态' : '发布到我的空间'}
      </button>
    </div>
  </>
}
