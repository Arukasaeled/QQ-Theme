import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, FilePenLine } from 'lucide-react'
import { useAppStore } from '@/store'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { insertNativeChatComposerDraftText } from '@/store/native-chat/drafts/native-chat-composer-draft-insertion'
import { readNativeChatComposerDraft } from '@/store/native-chat/drafts/native-chat-composer-draft-store'
import { structuredAgentSessionDraftScopeKey } from '@/store/native-chat/drafts/native-chat-draft-scope'
import { LOCAL_EXECUTION_HOST_ID } from '../../../shared/execution-host/execution-host'
import { hasWindowOwnershipSnapshotHydrated, useWindowOwnershipSnapshot } from './host/ownership'
import { bindConversation, currentTab } from './conversation-actions'
import type { ConversationItem } from './conversation-service'

type Draft = { text: string; verify: () => Promise<boolean> }

function sourceTab(item: ConversationItem) {
  const state = useAppStore.getState()
  if (!state.activeOrcaProfileId || !hasWindowOwnershipSnapshotHydrated() ||
      JSON.stringify([state.activeOrcaProfileId,item.workspaceId,item.entityId]) !== item.key) return
  return currentTab(item,true)
}

function AppendResult({ item, draft }: { item: ConversationItem; draft: Draft }) {
  const [review, setReview] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [added, setAdded] = useState(false)
  const active = useRef(false)
  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])
  const append = async () => {
    if (busy || added || !review) return
    setBusy(true)
    setMessage('')
    try {
      const valid = await draft.verify()
      if (!active.current) return
      const tab = sourceTab(item)
      if (!valid || !tab) {
        setMessage('授权或来源会话已变化，请刷新后重新核对。')
        return
      }
      const scope = structuredAgentSessionDraftScopeKey(tab.entityId)
      const before = readNativeChatComposerDraft(scope)
      if (before.owner && (before.owner.executionHostId !== LOCAL_EXECUTION_HOST_ID ||
          before.owner.workspaceId !== tab.worktreeId)) {
        setMessage('草稿的工作区或执行主机已变化，未追加。')
        return
      }
      // Match a whole preview on line boundaries so quoted fragments cannot
      // suppress a different approved result. The header includes task + round.
      const contains = (text: string) => ('\n'+text+'\n').includes('\n'+draft.text+'\n')
      if (!contains(before.text)) {
        // A draft-only append keeps selection, images and attachments intact. Never call send or queue.
        insertNativeChatComposerDraftText(scope, (before.text ? '\n\n' : '') + draft.text, {
          draftOnly: true, owner: { workspaceId: tab.worktreeId, executionHostId: LOCAL_EXECUTION_HOST_ID }
        })
      }
      if (!contains(readNativeChatComposerDraft(scope).text)) {
        setMessage('草稿暂不可用，请返回来源会话检查。')
        return
      }
      setAdded(true)
      setMessage('来源草稿中已有此摘要，尚未发送。')
    } catch {
      setMessage('无法确认授权或写入状态，请先查看来源草稿。')
    } finally { if (active.current) setBusy(false) }
  }
  return <div className="qq-stack">
    {!review && !added && <button onClick={() => setReview(true)}><FilePenLine />预览回填摘要</button>}
    {review && !added && <>
      <small>将追加到「{item.title}」的现有草稿。请核对好友提供的文字，之后由你决定是否发送给 Agent。</small>
      <pre tabIndex={0}>{draft.text}</pre>
      <div className="qq-line">
        <button disabled={busy} onClick={() => { setReview(false); setMessage('') }}>取消</button>
        <button className="primary" disabled={busy} onClick={append}>{busy?'正在核对授权…':'确认追加到来源草稿'}</button>
      </div>
    </>}
    {message && <small role={added?'status':'alert'}>{message}</small>}
  </div>
}

export function SessionJump({ local, close, draft }: { local: string; close?: () => void; draft?: Draft }) {
  useWindowOwnershipSnapshot()
  const profile = useAppStoreKey('activeOrcaProfileId')
  const tab = useAppStoreKey('unifiedTabsByWorktree',tabs=>{
    for (const group of Object.values(tabs)) {
      const match = group.find(row=>row.contentType==='agent-session' &&
        JSON.stringify([profile,row.worktreeId,row.entityId])===local)
      if (match) return match
    }
    return undefined
  })
  const item: ConversationItem | undefined = tab && {
    key:local, kind:'chat', name:tab.label, title:tab.label, root:'', updatedAt:0, active:false, pinned:!!tab.isPinned,
    hostId:LOCAL_EXECUTION_HOST_ID, workspaceId:tab.worktreeId, tabId:tab.id, entityId:tab.entityId
  }
  const [stale,setStale] = useState(false)
  if (!item || !sourceTab(item)) return <small>来源会话未在此窗口打开</small>
  return <>
    <button onClick={()=>{
      if (!sourceTab(item)) { setStale(true); return }
      bindConversation(item,new Map()).open()
      close?.()
    }}><ArrowUpRight />返回来源会话</button>
    {stale && <small role="alert">会话位置已变化，请重新打开。</small>}
    {draft && <AppendResult key={JSON.stringify([local,item.tabId,draft.text])} item={item} draft={draft} />}
  </>
}
