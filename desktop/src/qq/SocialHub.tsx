import { createContext, lazy, Suspense, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { ContactRound } from 'lucide-react'
import { toast } from 'sonner'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { Button } from '@/components/ui/button'
import { send, socialEvent, openSocial, failure, type Feed, type Source } from './social-client'

const Dialog = lazy(() => import('./SocialDialog'))
const Count = createContext(0)
export function FriendsButton() {
  const count = useContext(Count)
  return <Button variant="ghost" size="icon-sm" className="relative" aria-label="好友" title="好友与共享会话"
    aria-haspopup="dialog" onClick={() => openSocial()}>
    <ContactRound />
    {!!count && <span className="qq-unread-count">{count}</span>}
  </Button>
}

export function SocialHub({ children, profile, enabledHere }: { children: ReactNode; profile: string; enabledHere: boolean }) {
  const subject = useAppStoreKey('orcaProfileAuthStatus', auth =>
    auth?.state === 'connected' && auth.cloud ? JSON.stringify([auth.cloud.userId,auth.cloud.cloudProfileId]) : '')
  const [open, setOpen] = useState<{ source?: Source }>()
  const [feed, setFeed] = useState<Feed>()
  const [error, setError] = useState('')
  const [live, setLive] = useState(false)
  const [revision, tick] = useState(0)
  const [connecting, setConnecting] = useState(false)
  const generation = useRef(0)
  const seen = useRef(new Set<string>())
  const active = useRef(false)
  const enabled = useRef(false)
  const serial = useRef(0)
  const refresh = async (connect = false) => {
    if (!active.current) return
    const id = ++serial.current
    const epoch = generation.current
    if (connect) { setConnecting(true); enabled.current = true }
    try {
      const result = await send<Feed>(connect ? 'connect' : 'state')
      if (serial.current !== id || generation.current !== epoch) return
      const data = result.value
      const notifications = [...data.invitations, ...data.requests.filter(q => q.recipient === data.me.id)]
      if (notifications.some(q => !seen.current.has(q.id))) {
        toast('有新的好友申请或会话邀请', { action: { label: '查看', onClick: () => openSocial() } })
      }
      seen.current = new Set(notifications.map(q => q.id))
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
      setFeed(data)
      setLive(result.live)
      setError('')
      tick(n => n + 1)
    } catch (reason) {
      if (serial.current !== id || generation.current !== epoch) return
      if (reason instanceof Error && ['identity','config','inactive','invalid_proof'].includes(reason.message)) enabled.current = false
      setFeed(undefined)
      setLive(false)
      setError(failure(reason))
    } finally {
      if (serial.current === id && generation.current === epoch) setConnecting(false)
    }
  }

  useEffect(() => {
    setOpen(undefined)
    setFeed(undefined)
    setConnecting(false)
    seen.current.clear()
    enabled.current = false
    setError('')
    if (!enabledHere) return
    active.current = true
    const show = (e: Event) => {
      setOpen({ source: (e as CustomEvent<Source>).detail })
      void refresh()
    }
    const clear = () => {
      generation.current++
      enabled.current = false
      setFeed(undefined)
      setOpen(undefined)
      setConnecting(false)
      seen.current.clear()
      void send('disconnect').catch(() => setError('无法确认服务端退出，已清除本机显示。'))
    }
    window.addEventListener(socialEvent, show)
    let timer: ReturnType<typeof setTimeout> | undefined
    const off = window.api?.qq?.listen(() => {
      if (!timer) timer = setTimeout(() => { timer = undefined; void refresh() }, 120)
    })
    const auth = window.api?.orcaProfiles?.onAuthStatusChanged?.(() => { void refresh() })
    window.addEventListener('qq:disconnect',clear)
    const interval = setInterval(() => { if (enabled.current) void refresh() }, 15000)
    return () => {
      active.current = false
      generation.current++
      window.removeEventListener(socialEvent, show)
      window.removeEventListener('qq:disconnect',clear)
      clearInterval(interval)
      clearTimeout(timer)
      off?.()
      auth?.()
    }
  }, [profile, enabledHere, subject])
  const count = feed ? feed.requests.filter(q => q.recipient === feed.me.id).length + feed.invitations.length : 0
  return <Count value={count}>
    {children}
    {open && <Suspense fallback={null}>
      <Dialog key={feed?.me.id ?? 'disconnected'} source={open.source} feed={feed} live={live} revision={revision}
        connect={() => refresh(true)} busy={connecting} error={error} close={() => setOpen(undefined)}
        refresh={() => refresh()} />
    </Suspense>}
  </Count>
}
