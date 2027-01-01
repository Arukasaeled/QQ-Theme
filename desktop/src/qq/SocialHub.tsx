import { createContext, lazy, Suspense, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { ContactRound, Images } from 'lucide-react'
import { toast } from 'sonner'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { Button } from '@/components/ui/button'
import { clearChatDrafts } from './chat-drafts'
import { RecentChats } from './ChatList'
import { chatEvent, openChat, pendingTasks, inboxCount, community, cursor, send, socialEvent, openSocial, failure, type Feed, type SocialOpenRequest } from './social-client'

const Dialog = lazy(() => import('./SocialDialog'))
const Data = createContext<Feed | undefined>(undefined)
type OpenState = SocialOpenRequest & { requestId: number }
export function SocialRows({ query, unread }: {query:string; unread:boolean}) {
  const feed = useContext(Data)
  return feed ? <RecentChats feed={feed} query={query} unread={unread}/> : null
}
const Count = createContext(0)
export function FriendsButton() {
  const count = useContext(Count)
  return <Button variant="ghost" size="icon-sm" className="relative" aria-label="好友与消息" title={count ? '好友与消息 · '+count+' 条待查看' : '好友与消息'}
    aria-haspopup="dialog" onClick={() => openSocial({ page:'chats' })}>
    <ContactRound />
    {!!count && <span className="qq-unread-count">{count > 99 ? '99+' : count}</span>}
  </Button>
}

export function MomentsButton() {
  return <Button variant="ghost" size="icon-sm" aria-label="好友动态" title="好友动态，发布状态或成果"
    aria-haspopup="dialog" onClick={() => openSocial({ page: 'space' })}>
    <Images />
  </Button>
}

export function SocialHub({ children, profile, enabledHere }: { children: ReactNode; profile: string; enabledHere: boolean }) {
  const subject = useAppStoreKey('orcaProfileAuthStatus', auth =>
    auth?.state === 'connected' && auth.cloud ? JSON.stringify([auth.cloud.userId,auth.cloud.cloudProfileId]) : '')
  const [open, setOpen] = useState<OpenState>()
  const openSequence = useRef(0)
  const [feed, setFeed] = useState<Feed>()
  const [error, setError] = useState('')
  const [live, setLive] = useState(false)
  const [revision, tick] = useState(0)
  const [connecting, setConnecting] = useState(false)
  const generation = useRef(0)
  const seen = useRef(new Set<string>())
  const lastLive = useRef(0)
  const active = useRef(false)
  const enabled = useRef(false)
  const serial = useRef(0)
  const visibleUser = useRef<string | undefined>(undefined)
  const refresh = async (connect: boolean | 'resume' = false) => {
    if (!active.current) return
    const id = ++serial.current
    const epoch = generation.current
    if (connect) { setConnecting(true); enabled.current = true }
    try {
      const result = await send<Feed>(connect === 'resume' ? 'resume' : connect ? 'connect' : 'state')
      if (serial.current !== id || generation.current !== epoch) return
      const data = result.value
      if (!Array.isArray(data.chats) || !Array.isArray(data.groupInvites) || !Array.isArray(data.tasks)) throw Error('protocol')
      const notifications = [...data.groupInvites, ...data.invitations, ...data.requests.filter(q => q.recipient === data.me.id)]
      if (notifications.some(q => !seen.current.has(q.id))) {
        toast('有新的好友申请或会话邀请', { action: { label: '查看', onClick: () => openSocial({page:'inbox'}) } })
      }
      const tasks = pendingTasks(data)
      if (tasks.some(t=>!seen.current.has(t.id+t.status))) toast('有待处理的好友委托', { action: { label:'查看', onClick:()=>openSocial({page:'tasks'}) } })
      const incoming = data.chats.filter(c => c.unread && !seen.current.has(c.thread+':'+c.latest))
      if (incoming.some(c => !c.muted) && document.hasFocus() && !document.querySelector('.qq-chat-log')) {
        toast('有新消息', { action: { label:'查看', onClick:()=>openChat(incoming.find(c=>!c.muted)?.thread ?? '') } })
      }
      seen.current = new Set([...notifications.map(q => q.id),...tasks.map(t=>t.id+t.status),
        ...data.chats.map(c=>c.thread+':'+c.latest)])
      // Confirm arrival of the authorized inbox update, independently of the read cursor.
      for (const chat of incoming) {
        void community(data,'delivered',{...cursor(chat),seq:chat.latest})
          .catch(() => seen.current.delete(chat.thread+':'+chat.latest))
      }
      enabled.current = true
      // Drop local source associations when the server no longer lists a room.
      const prefix = 'qq-source-v1-' + data.me.id + '-'
      const rooms = new Set(data.rooms.map(r=>r.id))
      try {
        for (let n=localStorage.length-1;n>=0;n--) {
          const key=localStorage.key(n)
          if (key?.startsWith(prefix) && !rooms.has(key.slice(prefix.length))) localStorage.removeItem(key)
        }
      } catch { toast.error('无法清理本机共享关联') }
      clearChatDrafts(new Set(data.chats.map(c=>c.membership)))
      visibleUser.current = data.me.id
      setFeed(data)
      lastLive.current = result.live ? Date.now() : 0
      setLive(result.live)
      setError('')
      tick(n => n + 1)
    } catch (reason) {
      if (serial.current !== id || generation.current !== epoch) return
      if (reason instanceof Error && reason.message === 'erasing') return
      if (reason instanceof Error && ['identity','identity_changed','config','inactive','invalid_proof','unpaired','protocol','preference'].includes(reason.message)) enabled.current = false
      if (!enabled.current) { clearChatDrafts(); visibleUser.current = undefined }
      setFeed(undefined)
      lastLive.current = 0
      setLive(false)
      setError(failure(reason))
    } finally {
      if (serial.current === id && generation.current === epoch) setConnecting(false)
    }
  }

  useEffect(() => {
    visibleUser.current = undefined
    setOpen(undefined)
    setFeed(undefined)
    setConnecting(false)
    seen.current.clear()
    enabled.current = false
    setError('')
    if (!enabledHere) return
    active.current = true
    // The main process checks the exact account, profile and origin before logging in.
    if (subject) void refresh('resume')
    const sync = () => { void refresh() }
    window.addEventListener('qq:refresh',sync)
    const show = (e: Event) => {
      setOpen({ ...((e as CustomEvent<SocialOpenRequest | undefined>).detail ?? {}), requestId: ++openSequence.current })
      void refresh()
    }
    const showChat = (event: Event) => {
      setOpen({ thread:(event as CustomEvent<string>).detail, page: 'chats', requestId: ++openSequence.current })
      void refresh()
    }
    const clear = (event: Event) => {
      const detail = (event as CustomEvent<{user:string;erased?:boolean}>).detail
      if (!detail?.user || visibleUser.current !== detail.user) return
      if (timer) { clearTimeout(timer); timer = undefined }
      visibleUser.current = undefined
      generation.current++
      enabled.current = false
      clearChatDrafts()
      setFeed(undefined)
      setOpen(undefined)
      setConnecting(false)
      seen.current.clear()
      if (!detail.erased) void send('disconnect',detail.user).catch(reason => toast.error(failure(reason)))
    }
    window.addEventListener(chatEvent, showChat)
    window.addEventListener(socialEvent, show)
    let timer: ReturnType<typeof setTimeout> | undefined
    const off = window.api?.qq?.listen(() => {
      if (!active.current || !enabled.current) return
      if (!timer) timer = setTimeout(() => {
        timer = undefined
        if (active.current && enabled.current) void refresh()
      }, 120)
    })
    const auth = window.api?.orcaProfiles?.onAuthStatusChanged?.(() => { void refresh() })
    window.addEventListener('qq:disconnect',clear)
    const interval = setInterval(() => { if (enabled.current && Date.now()-lastLive.current>55000) void refresh() }, 15000)
    return () => {
      active.current = false
      clearChatDrafts()
      generation.current++
      window.removeEventListener('qq:refresh',sync)
      window.removeEventListener(chatEvent, showChat)
      window.removeEventListener(socialEvent, show)
      window.removeEventListener('qq:disconnect',clear)
      clearInterval(interval)
      clearTimeout(timer)
      off?.()
      auth?.()
    }
  }, [profile, enabledHere, subject])
  const count = feed ? inboxCount(feed) + pendingTasks(feed).length +
    feed.chats.reduce((n,c)=>c.muted ? n : n+c.unread,0) : 0
  return <Count value={count}>
    <Data value={feed}>{children}</Data>
    {open && <Suspense fallback={null}>
      <Dialog key={`${feed?.me.id ?? 'disconnected'}:${open.requestId}`} thread={open.thread} source={open.source} initialPage={open.page} feed={feed} live={live} revision={revision}
        rememberThread={thread=>setOpen(prev=>prev?.requestId===open.requestId ? {...prev,thread} : prev)}
        connect={() => refresh(true)} busy={connecting} error={error} close={() => setOpen(undefined)}
        refresh={() => refresh()} />
    </Suspense>}
  </Count>
}
