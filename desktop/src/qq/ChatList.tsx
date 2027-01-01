import { useState } from 'react'
import { BellOff, ChevronRight, UsersRound, Search, Plus, Archive } from 'lucide-react'
import type { Chat } from './community-types'
import { openChat, type Feed } from './social-client'
import type { Run } from './SocialDialog'

const shortTime = (at: number) => new Date(at).toLocaleString('zh-CN',
  new Date().toDateString() === new Date(at).toDateString()
    ? { hour:'2-digit', minute:'2-digit' } : { month:'numeric', day:'numeric' })

export function chatTitle(feed: Feed, chat: Chat) {
  return feed.friends.find(f => f.id === chat.peer)?.note || chat.title
}

export function ChatFace({ chat }: { chat: Chat }) {
  return <span aria-hidden className="qq-chat-face" data-kind={chat.kind}>
    {chat.kind === 'group' ? <UsersRound size={18}/> : Array.from(chat.title)[0]}
  </span>
}

function Row({ feed, chat, enter }: { feed: Feed; chat: Chat; enter:(id:string)=>void }) {
  const title = chatTitle(feed,chat)
  return <button type="button" className="qq-chat-link" onClick={() => enter(chat.thread)}
    aria-label={[(chat.peer ? '私聊' : '群聊'),title,chat.muted ? '免打扰' : '',chat.unread ? chat.unread+' 条未读' : ''].filter(Boolean).join(' · ')}>
    <ChatFace chat={chat} />
    <span className="qq-chat-snippet">
      <span><strong>{title}</strong>{chat.muted && <BellOff size={12}/>}<time>{shortTime(chat.at)}</time></span>
      <span><span>{chat.preview || (chat.peer ? '发送第一条消息' : '群聊')}</span>
        {!!chat.unread && <b data-muted={chat.muted}>{chat.unread > 99 ? '99+' : chat.unread}</b>}</span>
    </span>
  </button>
}

function filtered(feed: Feed, query: string, archived: boolean) {
  const needle = query.trim().toLowerCase()
  return feed.chats.filter(c => c.archived === archived &&
    [chatTitle(feed,c),c.title,c.peer].join(' ').toLowerCase().includes(needle))
}

export function RecentChats({ feed, query, unread }: { feed: Feed; query:string; unread:boolean }) {
  const chats = filtered(feed,query,false).filter(chat => !unread || chat.unread)
  if (!chats.length) return null
  return <section className="qq-social-recent scrollbar-sleek" aria-label="好友与群聊">
    <button className="qq-chat-more" onClick={() => openChat('')}>
      好友与群聊 <span>{chats.length}</span><ChevronRight size={14}/>
    </button>
    {chats.slice(0,3).map(chat => <Row key={chat.thread} chat={chat} feed={feed} enter={openChat}/>)}
  </section>
}

export function ChatList({ feed, enter, run, people }: {
  feed: Feed; enter:(id:string)=>void; run:Run; people:()=>void
}) {
  const [archived, setArchived] = useState(false)
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState<{ title:string; request:string }>()
  const list = filtered(feed,query,archived)
  return <>
    <div className="qq-line">
      <Search size={16} aria-hidden/>
      <input className="flex-1" aria-label="查找私聊和群聊" placeholder="搜索好友或群名" value={query} onChange={e=>setQuery(e.target.value)} />
      <button aria-pressed={archived} onClick={()=>setArchived(!archived)}><Archive/>归档</button>
      <button onClick={()=>setGroup(group ? undefined : {title:'',request:crypto.randomUUID()})}><Plus/>建群</button>
    </div>
    {group && <form className="qq-line" onSubmit={e=>{
      e.preventDefault()
      if (group.title.trim()) void run('group',group,'已建群，可在成员面板邀请好友',result=>enter((result as Chat).thread))
    }}>
      <input className="flex-1" autoFocus aria-label="群名" placeholder="输入群名" maxLength={48} value={group.title}
        onChange={e=>setGroup({title:e.target.value,request:crypto.randomUUID()})}/>
      <button type="button" onClick={()=>setGroup(undefined)}>取消</button>
      <button className="primary" disabled={!group.title.trim()}>创建群聊</button>
    </form>}
    <div className="qq-scroll">
      {list.map(chat => <Row key={chat.thread} chat={chat} feed={feed} enter={enter}/>)}
      {!list.length && <p className="qq-empty">{query ? '没有匹配的对话' : archived ? '暂无归档对话' : '还没有对话，从好友列表开始私聊。'}</p>}
    </div>
    <div className="qq-line"><button onClick={people}>查看好友</button></div>
  </>
}
