import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, Bell, Blocks, Handshake, Images, Laptop, MessageCircle, MessagesSquare, Share2, Check, Clipboard, Link, RefreshCw, Search, UserPlus, Users } from 'lucide-react'
import { toast } from 'sonner'
import { appStoreActions } from '@/store/actions'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  pendingTasks, inboxCount, send, failure, invitationId, labels, roles, type Role, type Feed, type Friend, type Source, type Person, type SocialPage
} from './social-client'
import { Pairing, SocialDevices } from './SocialDevices'
import { ChatList } from './ChatList'
import { ChatThread } from './ChatThread'
import { FriendSpace } from './FriendSpace'
import { CapabilityDirectory } from './CapabilityDirectory'
import { Delegation } from './Delegation'
import { SocialRoom } from './SocialRoom'
import { ShareSession } from './ShareSession'

type Props = {
  close: () => void; rememberThread?: (id?:string) => void; thread?: string; feed?: Feed; source?: Source; initialPage?: SocialPage; live: boolean; revision: number
  error: string; busy: boolean; connect: () => void; refresh: () => Promise<void>
}
export type Run = (
  action: string,
  payload: object,
  text: string,
  success?: (result: unknown) => void,
  onUnknown?: () => void,
  onFailure?: () => void
) => Promise<void>
const presence = { online: '在线', offline: '离线', away: '离开' }
const tabs = { chats:'消息', people:'好友', inbox:'通知', space:'空间', rooms:'共享会话', tasks:'委托', capabilities:'能力目录', send:'发送会话快照', devices:'设备' }
const icons = {chats:MessageCircle,people:Users,inbox:Bell,space:Images,rooms:MessagesSquare,tasks:Handshake,capabilities:Blocks,send:Share2,devices:Laptop}
type Navigate = { chat:(id:string)=>void; visit:(peer:string)=>void }
type Page = keyof typeof tabs
export const time = (at: number) => new Date(at).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })

export function Face({ person, children }: { person: Person; children?: ReactNode }) {
  return <div className="qq-person">
    <span className="qq-face" aria-hidden>{Array.from(person.name)[0]}</span>
    <div><strong>{person.name}</strong>{children}</div>
  </div>
}

async function copy(value: string) {
  try { await navigator.clipboard.writeText(value); toast.success('已复制') }
  catch { toast.error('无法写入剪贴板，请手动复制') }
}

function FriendCard({ friend, run, close, chat, visit }: Navigate & { friend: Friend; run: Run; close: () => void }) {
  const [note, setNote] = useState(friend.note)
  const [category, setCategory] = useState(friend.category)
  const [confirm, setConfirm] = useState('')
  return <section className="qq-stack">
    <div className="qq-line"><button onClick={close} aria-label="返回好友"><ArrowLeft /></button>
      <Face person={friend}><small>{friend.id} · {presence[friend.presence]}</small></Face></div>
    <div className="qq-line">
      <button className="primary" onClick={()=>run('direct',{peer:friend.id},'',result=>chat((result as {thread:string}).thread))}><MessageCircle/>发消息</button>
      <button onClick={()=>visit(friend.id)}><Images/>好友空间</button>
    </div>
    <label>备注<input value={note} maxLength={40} onChange={e => setNote(e.target.value)} /></label>
    <label>分组<input value={category} maxLength={24} onChange={e => setCategory(e.target.value)} /></label>
    <div className="qq-line"><button className="primary" onClick={() => run('note', { peer: friend.id, note, category }, '已保存', close)}>保存</button>
      <button className="danger" onClick={() => setConfirm('delete')}>删除好友</button>
      <button className="danger" onClick={() => setConfirm('block')}>拉黑</button></div>
    {confirm && <div className="qq-meta"><p>双方私聊和附件会从服务删除，互发的邀请和授权也会撤销。{confirm==='block' && '你还会退出双方共处的第三方群。'}已下载的内容无法追回。</p>
      <button onClick={() => setConfirm('')}>取消</button>
      <button className="danger" onClick={() => run(confirm, { peer: friend.id }, '已解除好友关系', close)}>
        确认{confirm === 'block' ? '拉黑' : '删除'}</button></div>}
  </section>
}

function People({ feed, run, chat, visit }: Navigate & { feed: Feed; run: Run }) {
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<Person>()
  const [card, setCard] = useState('')
  const [name, setName] = useState(feed.me.name)
  const friend = feed.friends.find(f => f.id === card)
  if (friend) return <FriendCard chat={chat} visit={visit} friend={friend} run={run} close={() => setCard('')} />
  const peer = invitationId(query)
  const pending = feed.requests.some(r => r.recipient === found?.id)
  const list = feed.friends.filter(f => [f.name, f.note, f.category, f.id].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  const find = () => peer && run('search', { peer }, '已找到用户', result => setFound(result as Person))
  return <>
    <div className="qq-meta">
      <div className="qq-line"><Face person={feed.me}><small className="select-text">我的 ID · {feed.me.id}</small></Face>
        <button aria-label="复制好友 ID" title="复制好友 ID" onClick={() => copy(feed.me.id)}><Clipboard /></button>
        <button title="复制好友链接，在好友搜索框中粘贴" onClick={() => copy('orca-qq://friend/' + feed.me.id)}><Link />邀请链接</button></div>
      <details><summary>编辑公开名称与黑名单</summary>
        <div className="qq-line"><input aria-label="公开名称" value={name} maxLength={32} onChange={e => setName(e.target.value)} />
          <button disabled={!name.trim()} onClick={() => run('profile',{name},'已更改公开名称')}>更新</button></div>
        {feed.blocked.map(f => <div className="qq-line" key={f.id}>{f.name}
          <button onClick={() => run('unblock',{peer:f.id},'已解除拉黑')}>解除拉黑</button></div>)}
        <button onClick={() => window.dispatchEvent(new CustomEvent('qq:disconnect',{detail:{user:feed.me.id}}))}>断开好友服务</button>
      </details>
    </div>
    <div className="qq-line">
      <input className="min-w-0 flex-1" placeholder="筛选好友，或粘贴好友 ID / 邀请链接" aria-label="搜索好友"
        value={query} maxLength={150} onKeyDown={e => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing && !e.repeat) void find()
        }} onChange={e => { setQuery(e.target.value); setFound(undefined) }} />
      <button disabled={!peer} onClick={find}><Search />查找</button>
    </div>
    {found && found.id === peer && !feed.friends.some(f => f.id === peer) && <div className="qq-line">
      <Face person={found}><small>{found.id}</small></Face>
      <button className="primary" disabled={pending} onClick={() => run('request',{ peer },'好友申请已发出')}>
        <UserPlus />{pending ? '等待对方接受' : '添加好友'}</button></div>}
    <div className="qq-scroll">
      {!list.length && !found && <p className="qq-empty">{query ? '没有匹配的好友' : '还没有好友。复制自己的 ID 或链接发给对方。'}</p>}
      {list.map((f,i) => <div key={f.id}>
        {list[i-1]?.category !== f.category && <h3>{f.category || '我的好友'}</h3>}
        <div className="qq-person-row"><button className="qq-name" onClick={() => setCard(f.id)}>
          <Face person={{...f, name: f.note || f.name}}><small>{f.note ? f.name + ' · ' : ''}{f.id}</small></Face>
          <small data-presence={f.presence}>{presence[f.presence]}</small>
        </button>
        <button aria-label={'发消息给 '+(f.note||f.name)} title="发消息"
          onClick={()=>run('direct',{peer:f.id},'',r=>chat((r as {thread:string}).thread))}><MessageCircle/></button></div>
      </div>)}
    </div>
  </>
}

function Inbox({ feed, run, enter, chat }: Pick<Navigate,'chat'> & { feed: Feed; run: Run; enter: (room: string) => void }) {
  return <div className="qq-scroll">
    {!feed.requests.length && !feed.invitations.length && !feed.groupInvites.length && <p className="qq-empty">没有待处理的申请或邀请</p>}
    {feed.requests.map(r => <section className="qq-person-row" key={r.id}>
      <Face person={r}><small>{r.sender === feed.me.id ? '已发出好友申请' : '请求添加你为好友'} · {r.sender === feed.me.id ? r.recipient : r.sender}</small></Face>
      {r.recipient === feed.me.id && <><button onClick={() => run('block',{peer:r.sender},'已拉黑')}>拉黑</button>
        <button onClick={() => run('answer',{id:r.id,accept:false},'已拒绝')}>拒绝</button>
        <button className="primary" onClick={() => run('answer',{id:r.id,accept:true},'已成为好友')}>接受</button></>}
    </section>)}
    {feed.groupInvites.map(g=><section key={g.id} className="qq-meta">
      <strong>{g.name} 邀请你加入群聊「{g.title}」</strong>
      <p>{g.history?'包含入群前的历史':'仅入群后消息'} · 至 {time(g.expires)}</p>
      <div className="qq-line justify-end">
        <button onClick={()=>run('groupanswer',{id:g.id,accept:false},'已拒绝')}>拒绝</button>
        <button className="primary" onClick={()=>run('groupanswer',{id:g.id,accept:true},'已加入',()=>chat(g.thread))}>接受入群</button>
      </div>
    </section>)}
    {feed.invitations.map(a => <section key={a.id} className="qq-meta">
      <strong>{a.name} 邀请你加入「{a.title}」</strong>
      <p>{labels[a.role]} · {a.first ? '邀请后内容' : '已核准历史'} · 截至 {time(a.expires)}</p>
      <div className="qq-line justify-end">
        <button onClick={() => run('respond',{id:a.id,accept:false},'已拒绝')}>拒绝</button>
        <button className="primary" onClick={() => run('respond',{id:a.id,accept:true},'已加入',() => enter(a.room))}>接受邀请</button>
      </div>
    </section>)}
  </div>
}

export function GrantFields({ friends, submit }: {
  friends: Friend[]; submit: (data: { peer: string; role: Role; seconds: number }) => void
}) {
  const [peer, setPeer] = useState('')
  const [role, setRole] = useState<Role>('Viewer')
  const [seconds, setSeconds] = useState(3600)
  return <div className="qq-grant">
    <select value={peer} aria-label="选择好友" onChange={e=>setPeer(e.target.value)}>
      <option value="">选择好友</option>
      {friends.map(f=><option value={f.id} key={f.id}>{f.note || f.name} · {f.id.slice(-5)}</option>)}
    </select>
    <select aria-label="共享权限" value={role} onChange={e => setRole(e.target.value as Role)}>
      {roles.map(r=><option key={r} value={r}>{labels[r]}</option>)}
    </select>
    <select aria-label="有效期" value={seconds} onChange={e => setSeconds(Number(e.target.value))}>
      <option value="60">1 分钟</option><option value="3600">1 小时</option>
      <option value="86400">1 天</option><option value="604800">7 天</option>
    </select>
    <button className="primary" disabled={!friends.some(f=>f.id===peer)} onClick={() => submit({peer,role,seconds})}>发出邀请</button>
  </div>
}

function ShareRoomCompose({ feed, source, run, enter }: { feed: Feed; source: Source; run: Run; enter: (id: string) => void }) {
  const [title, setTitle] = useState('共享会话')
  const [target, setTarget] = useState('')
  const link = (room: string) => 'qq-source-v1-' + feed.me.id + '-' + room
  const matches = feed.rooms.filter(r => {
    if (r.role !== 'Owner') return false
    try { return localStorage.getItem(link(r.id)) === source.local } catch { return false }
  })
  const current = matches.find(r=>r.id===target)
  const [selected, setSelected] = useState<number[]>([])
  const [status, setStatus] = useState(false)
  const request = useRef({ key:'', id:crypto.randomUUID() })
  const rows = source.rows.filter((_,i) => selected.includes(i))
  if (status) rows.push({ kind:'status', body:source.status })
  return <>
    <div className="qq-meta"><strong>来源 · {source.title}</strong>
      <p>只发送下方勾选的文字快照。请先检查隐私。附件、工具、后续消息和执行权限均不共享。撤销后无法收回已下载内容。</p></div>
    {!!matches.length && <label>共享到<select value={target} onChange={e=>setTarget(e.target.value)}>
      <option value="">新建共享会话</option>
      {matches.map(r=><option key={r.id} value={r.id}>{r.title} · 至 {time(r.expires)} · {r.id.slice(-5)}</option>)}
    </select></label>}
    {!target && <label>对外显示的标题<input maxLength={80} value={title} onChange={e=>setTitle(e.target.value)} /></label>}
    <div className="qq-line">已选 {rows.length} 条
      <button onClick={() => setSelected([])}>不含历史</button>
      {[2,10,40].map(n => <button key={n} onClick={() => setSelected(source.rows.map((_,i)=>i).slice(-n))}>最近 {n} 条</button>)}
    </div>
    <div className="qq-scroll qq-preview-share">
      <label className="qq-line"><input type="checkbox" checked={status} onChange={() => setStatus(!status)} />执行状态 · {source.status}</label>
      {!source.rows.length && <p>没有可用的已加载正文。可仅共享状态或创建空白协作区。</p>}
      {source.rows.map((row,i) => <label key={i}>
        <input type="checkbox" checked={selected.includes(i)} onChange={() => setSelected(prev => prev.includes(i) ? prev.filter(n=>n!==i) : [...prev,i])} />
        <span><small>{row.kind==='agent' ? 'Agent' : '真人'}</small><p>{row.body}</p></span>
      </label>)}
    </div>
    {target ? <div className="qq-line">
      {current ? <>
        <small>仅追加一条，所有获准成员可见。请核对目标与内容。</small>
        <button className="primary" disabled={rows.length!==1} onClick={()=>{
          const key = JSON.stringify([target,selected,status])
          if (key !== request.current.key) request.current = { key,id:crypto.randomUUID() }
          void run('post',{room:target,...rows[0],request:request.current.id},'已追加至共享会话',()=>enter(target))
        }}>追加到「{current.title}」</button>
      </> : <><small>目标已失效。</small><button onClick={()=>setTarget('')}>新建共享会话</button></>}
    </div> : !feed.friends.length ? <small>请先添加好友，再返回发出邀请。</small> :
      <GrantFields friends={feed.friends} submit={grant => {
        if (!title.trim()) { toast.error('请填写对外标题'); return }
        const key = JSON.stringify([grant,title,selected,status])
        if (key !== request.current.key) request.current = { key,id:crypto.randomUUID() }
        void run('create', { ...grant, title, rows, request: request.current.id },'已发出邀请',result => {
          const { room } = result as {room:string}
          try { localStorage.setItem(link(room),source.local) }
          catch { toast.error('邀请已创建，本机未能保存来源。请从共享列表进入。') }
          enter(room)
        })
      }} />}
  </>
}

export default function SocialDialog({ feed, rememberThread, thread, source, initialPage, live, busy, error, connect, close, refresh, revision }: Props) {
  const count = feed ? inboxCount(feed) : 0
  const taskCount = feed ? pendingTasks(feed).length : 0
  const unread = feed?.chats.reduce((n,c)=>n+(c.muted?0:c.unread),0) ?? 0
  const [peer,setPeer]=useState<string>()
  const [selected,setSelected]=useState(thread ?? '')
  const current=feed?.chats.find(c=>c.thread===selected)
  const chat=(id:string)=>{rememberThread?.(id);setPage('chats');setSelected(id);setNotice('');setProblem('')}
  const visit=(id:string)=>{setPeer(id);setPage('space')}
  const [page, setPage] = useState<Page>(thread !== undefined ? 'chats' : initialPage ?? (source ? 'send' : 'chats'))
  const [advancedShare, setAdvancedShare] = useState(false)
  const [room, setRoom] = useState('')
  const [working, setWorking] = useState('')
  const [notice, setNotice] = useState('')
  const [problem, setProblem] = useState('')
  const lock = useRef(false)
  const showPublished = () => { rememberThread?.(); setPeer(feed?.me.id); setPage('space') }
  const enter = (id: string) => { setPage('rooms'); setRoom(id) }
  const run: Run = async (action, payload, text, success, onUnknown, onFailure) => {
    if (!feed || lock.current) { onFailure?.(); return }
    const sharesSession = action === 'sharechat' || action === 'sharepost'
    lock.current = true
    setProblem('')
    setNotice('')
    setWorking('已发起')
    const timer = setTimeout(() => setWorking('等待服务端确认…'),180)
    try {
      let result: Awaited<ReturnType<typeof send>>
      try {
        result = await send(action,feed.me.id,payload)
      } catch (reason) {
        if (reason instanceof Error && reason.message === 'unknown') onUnknown?.()
        else onFailure?.()
        setProblem(sharesSession && reason instanceof Error && reason.message === 'invalid'
          ? '无法分享这段文字。请核对卡片标题、配文和所选内容是否包含凭据、路径或不支持的字符。' : failure(reason))
        try {
          await refresh()
        } catch {
          // Keep the original operation error visible if refresh is also unavailable.
        }
        return
      }
      // Refresh may replace the connected dialog. Keep a confirmed share receipt visible outside it.
      if (sharesSession) toast.success(text)
      else setNotice(text)
      try {
        await refresh()
      } catch (reason) {
        setProblem('服务端已确认操作，但界面状态刷新失败。' + failure(reason))
      }
      try {
        success?.(result.value)
      } catch (reason) {
        setProblem('服务端已确认操作，但结果无法在界面显示。' + failure(reason))
      }
    } finally {
      clearTimeout(timer)
      setWorking('')
      lock.current = false
    }
  }
  useEffect(() => {
    if (room && feed && !feed.rooms.some(r=>r.id===room)) {
      setProblem('共享已结束、已撤销或已过期。')
      setRoom('')
    }
  }, [feed, room, revision])
  return <Dialog open onOpenChange={value=>{ if (!value) close() }}>
    <DialogContent className="qq-panel qq-social" data-live={live} data-connected={!!feed} data-page={page}>
      <DialogHeader>
        <DialogTitle><Users size={19} />{page === 'send' ? '分享会话' : page === 'space' ? '好友动态' : '好友与消息'}</DialogTitle>
        <DialogDescription>{feed ? live ? '已连接 · 实时同步' : '实时连接恢复中 · 定时刷新' : '通过 Orca 账号连接独立好友服务'}</DialogDescription>
      </DialogHeader>
      {!feed ? <div className="qq-stack">
        {source && <details className="qq-meta">
          <summary>本地预览 · {source.rows.length} 条可选文字 · 尚未发送</summary>
          <div className="qq-preview-share qq-scroll">
            <small>执行状态 · {source.status}</small>
            {source.rows.map((row,i) => <article data-kind={row.kind} key={i}>
              <small>{row.kind==='agent' ? 'Agent' : '真人'}</small><p>{row.body}</p>
            </article>)}
          </div>
          <small>连接后逐条核准。文件、工具及后续消息均不共享。</small>
        </details>}
        <Pairing/>
        <p role="status" className="qq-meta">{busy ? '正在验证账号并连接…' : error || '正在检查服务…'}</p>
        <div className="qq-line"><button className="primary" disabled={busy} aria-busy={busy} onClick={connect}>连接好友服务</button>
          <button onClick={() => { close(); appStoreActions.openSettingsTarget({pane:'orca-account',repoId:null}); appStoreActions.openSettingsPage() }}>Orca 账号</button>
        </div>
      </div> : <>
        <nav className="qq-social-tabs" aria-label="好友与协作" onKeyDown={e=>{
          if (e.altKey || e.ctrlKey || e.metaKey || !['ArrowUp','ArrowDown','Home','End'].includes(e.key)) return
          const choices=Array.from(e.currentTarget.querySelectorAll('button'))
          const i=choices.indexOf(e.target as HTMLButtonElement)
          if(i<0) return
          e.preventDefault()
          const target=e.key==='Home'?0:e.key==='End'?choices.length-1:(i+(e.key==='ArrowDown'?1:-1)+choices.length)%choices.length
          choices[target]?.focus()
        }}>
          {(Object.keys(tabs) as Page[]).filter(t=>t!=='send' || source).map(t=>{
            const Icon=icons[t]
            const n=t==='inbox'?count:t==='tasks'?taskCount:t==='chats'?unread:0
            return <button key={t} title={tabs[t]} aria-label={tabs[t]} aria-pressed={page===t} onClick={()=>{
              rememberThread?.(t==='chats'?'':undefined);setPage(t);setRoom('');setSelected('');setPeer(undefined);setProblem('');setNotice('');setAdvancedShare(false)
            }}>
              <Icon/><span>{tabs[t]}</span>{!!n && <b>{n>99?'99+':n}</b>}
            </button>
          })}
          <button aria-label="刷新好友与会话" title="刷新好友与会话" onClick={refresh}><RefreshCw/><span>刷新</span></button>
        </nav>
        <fieldset disabled={!!working} className="qq-social-body" key={page} data-thread={!!current && page==='chats'}>
          {page==='people' ? <People feed={feed} run={run} chat={chat} visit={visit}/> :
            page==='inbox' ? <Inbox feed={feed} run={run} enter={enter} chat={chat}/> :
            page==='chats' ? current ? <ChatThread key={current.membership} chat={current} feed={feed} run={run} back={()=>chat('')} revision={revision} refresh={refresh}/> :
              <ChatList feed={feed} run={run} enter={chat} people={()=>setPage('people')}/> :
            page==='devices' ? <SocialDevices feed={feed} run={run} revision={revision}/> :
            page==='space' ? <FriendSpace feed={feed} run={run} revision={revision} initial={peer}/> :
            page==='capabilities' ? <CapabilityDirectory feed={feed} run={run} revision={revision}/> :
            page==='tasks' ? <Delegation feed={feed} source={source} revision={revision} refresh={refresh} close={close}/> :
            page==='send' && source ? advancedShare ? <>
              <div className="qq-line"><button onClick={()=>setAdvancedShare(false)}><ArrowLeft/>返回发送会话卡片</button></div>
              <ShareRoomCompose source={source} feed={feed} run={run} enter={enter} />
            </> : <ShareSession source={source} feed={feed} run={run} chat={thread => { rememberThread?.(thread); setSelected(thread); setPage('chats') }}
              space={showPublished} advanced={() => setAdvancedShare(true)} /> :
            <SocialRoom close={close} key={room} room={room} feed={feed} enter={enter} revision={revision} run={run} />}
        </fieldset>
        <div className="qq-receipt" role={problem ? 'alert' : 'status'} aria-busy={!!working}>
          {working || problem || (notice && <><Check size={14} />{notice}</>)}
        </div>
      </>}
    </DialogContent>
  </Dialog>
}
