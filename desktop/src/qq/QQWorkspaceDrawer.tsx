import { useEffect, useMemo, useState } from 'react'
import { AtSign, ChevronRight, GitBranch, Megaphone, Pin, Plug, RefreshCw, Settings2, Terminal, Users, X } from 'lucide-react'
import { useMediaQuery } from '@/hooks/use-media-query'
import { toast } from 'sonner'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '@/components/ui/context-menu'
import { useMcpServers } from '@/components/settings/mcp-servers/use-mcp-servers'
import { openMcpServersSettings } from '@/components/settings/navigation/open-mcp-servers-settings'
import { agentChildRowName } from '@/lib/agent-status/presentation/agent-child-row-text'
import { openNativeChatSubagent } from '@/lib/agent-session/navigation/native-chat-open-subagent'
import { isTabClosePending, useWindowOwnershipSnapshot } from './host/ownership'
import { activateTabAndFocusPane } from '@/lib/workspace/tabs/activate-tab-and-focus-pane'
import { activateTerminalTabOnOwner } from '@/lib/workspace/tabs/terminal-tab-owner-activation'
import { useAppStore } from '@/store'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import { useShallow } from '@/store/shallow'
import { chatPaneKey } from '../../../shared/agent-session/view/chat-pane-address'
import { agentChildRowContextForParent } from '../../../shared/agent-status/presentation/agent-child-row-model'
import { buildRunningAgentChildRowModels } from '../../../shared/agent-status/presentation/running-agent-child-rows'
import { isMcpServerOnInWorkspace, mcpServerWorkspaceKeyOf } from '../../../shared/mcp-servers/mcp-servers'
import type { RuntimeClientTarget } from '../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { useQQProfileId } from './appearance'
import { needsAttention } from './use-conversation-list'
import { conversationHost, ownsTab } from './conversation-model'
import { currentTab } from './conversation-actions'
import { useConversationDisplays } from './conversation-displays'
import type { Conversation } from './conversation-service'
import { sessionDisplays } from './qq-contacts'
import { useNativeConversations } from './conversations'
import { profilePreference } from './profile-preferences'
import { insertQQChatDraft, qqActiveChatTarget } from './qq-composer-target'
import { drawerWorkspace, readWorkspaceAnnouncements, workspaceDrawerTarget, type DrawerWorkspace } from './qq-workspace-drawer-data'

const wideDrawer = '(min-width: 1180px)'
const sections = [
  ['announcements', Megaphone, '群公告'],
  ['members', Users, '群成员'],
  ['tools', Settings2, '工具']
] as const
export type QQDrawerSection = typeof sections[number][0]

export function QQDrawerNavigation({ section, select }: { section: QQDrawerSection; select: (next: QQDrawerSection) => void }) {
  const wide = useMediaQuery(wideDrawer)
  const items = wide ? [sections[0], sections[2]] : sections
  return <nav className="qq-drawer-navigation" aria-label="群聊抽屉">
    {items.map(([value, Icon, label]) => {
      const title = wide && value === 'announcements' ? '公告与成员' : label
      const selected = section === value || (wide && section === 'members' && value === 'announcements')
      return (
        <button key={value} type="button" aria-pressed={selected} onClick={() => select(value)} title={title}>
          <Icon size={14} aria-hidden /> <span>{title}</span>
        </button>
      )
    })}
  </nav>
}

const MAX_RULES = 8
const MAX_RULE_LENGTH = 280
const noConstraints: string[] = []
function readConstraints(key: string): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? 'null')
    return Array.isArray(value) ? value.slice(0, MAX_RULES)
      .filter((text): text is string => typeof text === 'string' && text.length <= MAX_RULE_LENGTH && !!text.trim()) : noConstraints
  } catch { return noConstraints }
}
const useConstraints = profilePreference(readConstraints)

function setConstraints(key: string, update: (current: string[]) => string[]) {
  try {
    const newValue = JSON.stringify(update(readConstraints(key)))
    localStorage.setItem(key, newValue)
    window.dispatchEvent(new StorageEvent('storage', { key, newValue }))
    toast.success('项目约束已更新', { id: 'qq-constraints', duration: 1200 })
    return true
  } catch {
    toast.error('无法保存项目约束')
    return false
  }
}

function Constraints({ storageKey }: { storageKey: string }) {
  const rules = useConstraints(storageKey)
  const [text, setText] = useState('')
  return <section className="qq-drawer-card">
    <h3><Pin size={14} /> 置顶约束</h3>
    {rules.map((value, index) => <div className="qq-drawer-constraint" key={value}>
      <span>{value}</span>
      <button type="button" aria-label={'移除约束 ' + (index + 1)} onClick={() => setConstraints(storageKey, (old) => old.filter((rule) => rule !== value))}><X size={14} /></button>
    </div>)}
    <form className="qq-drawer-rule" onSubmit={(event) => {
      event.preventDefault()
      const next = text.trim()
      if (rules.includes(next)) {
        toast('该约束已置顶', { id: 'qq-constraints', duration: 1200 })
        return
      }
      if (next && setConstraints(storageKey, (old) =>
        old.includes(next) || old.length >= MAX_RULES ? old : [...old, next])) setText('')
    }}>
      <input aria-label="项目约束" placeholder="记录一条项目约束" maxLength={MAX_RULE_LENGTH} value={text}
        onChange={(event) => setText(event.target.value)} disabled={rules.length >= MAX_RULES} />
      <button type="submit" disabled={!text.trim() || rules.length >= MAX_RULES}>置顶</button>
    </form>
    {rules.length >= MAX_RULES && <p>最多置顶 {MAX_RULES} 条约束。</p>}
  </section>
}

function Announcements({ workspace, identity }: { workspace: DrawerWorkspace; identity: string }) {
  const [request, refresh] = useState(0)
  const [result, setResult] = useState<{ request: number; data: Awaited<ReturnType<typeof readWorkspaceAnnouncements>> }>()
  const { id, host, path, name } = workspace
  useEffect(() => {
    const controller = new AbortController()
    const finish = (data: Awaited<ReturnType<typeof readWorkspaceAnnouncements>>) => {
      if (!controller.signal.aborted) setResult({ request, data })
    }
    void readWorkspaceAnnouncements({ id, host, path, name }, controller.signal).then(finish).catch(() => finish(null))
    return () => controller.abort()
  }, [request, id, host, path, name])
  const loading = result?.request !== request
  // The parent remounts this panel for each profile, host, workspace and path.
  const data = result?.data
  const git = data?.git
  const branch = git?.branch?.replace(/^refs\/heads\//, '')
  const files = git && !git.readError ? Array.from(new Set(git.entries.map(({ path }) => path))) : []
  const staged = git?.entries.filter((entry) => entry.area === 'staged').length ?? 0

  return <>
    <div className="qq-drawer-heading">
      <strong title={path}>{path.split(/[\\/]/).filter(Boolean).at(-1) || name}</strong>
      <button type="button" aria-label="刷新群公告" title="刷新群公告"
        disabled={loading} aria-busy={loading} onClick={() => refresh(request + 1)}>
        <RefreshCw size={15} aria-hidden />
      </button>
    </div>
    <Constraints storageKey={'orca-qq-workspace-constraints-v1-' + identity} />
    {data === undefined || (loading && data === null) ? <p role="status">正在读取工作区公告…</p>
      : data === null ? <p role="status" data-error="">当前主机的工作区资料不可用。请检查连接后刷新群公告。</p> : <>
        <section className="qq-drawer-card">
          <h3><GitBranch size={14} /> 工作区变更</h3>
          {git && !git.readError ? <>
            <strong className="qq-drawer-branch" title={git.branch || git.head}>{branch || (git.head ? git.head.slice(0, 8) : '分支未知')}</strong>
            <p>{files.length ? `${files.length}${git.didHitLimit ? '+' : ''} 个文件有变更 · ${staged} 条已暂存` : '工作区干净'}</p>
            {files.length > 0 && <ul className="qq-drawer-paths">{files.slice(0, 6).map((file) => <li title={file} key={file}>{file}</li>)}</ul>}
            {files.length > 6 && <p>其余变更可在源代码管理查看。</p>}
          </> : <p>当前 Git 状态不可用。</p>}
        </section>
        {data.docs.length ? data.docs.map((doc) => (
          <details key={doc.name} className="qq-drawer-card qq-drawer-doc">
            <summary><ChevronRight size={14} /> <span>{doc.name}</span>{doc.clipped && <small>摘录</small>}</summary>
            <pre tabIndex={0}>{doc.text || '空文档'}</pre>
          </details>
        )) : <p>当前工作区没有可读取的 AGENTS.md 或 HANDOFF.md。</p>}
      </>}
  </>
}

function memberStatus(row: Conversation) {
  if (row.sleeping) return ['idle', '休眠']
  if (needsAttention(row)) return ['waiting', '待处理']
  if (row.status === 'working') return ['busy', '忙碌']
  if (row.status === 'unverifiable') return ['idle', '状态未知']
  if (row.kind === 'terminal' && !row.status) return ['idle', '状态未知']
  return row.status || row.tabId ? ['online', '在线'] : ['idle', '未打开']
}

function statusDot(status: readonly string[]) {
  return <span className="qq-drawer-status" data-status={status[0]}>{status[1]}</span>
}

function sameWorkspace(workspace: DrawerWorkspace) {
  const live = drawerWorkspace(useAppStore.getState())
  return live?.id === workspace.id && live.host === workspace.host && live.path === workspace.path
}

function mention(row: Conversation, workspace: DrawerWorkspace, name: string) {
  const tab = sameWorkspace(workspace) && currentTab(row, true)
  if (!tab || tab.contentType !== 'agent-session') return toast.error('当前会话无法接收草稿')
  row.open()
  const active = qqActiveChatTarget()
  if (!active || active.tabId !== tab.id || active.hostId !== row.hostId || active.sessionId !== row.sessionId) {
    return toast.error('会话已变化，请重新选择派活对象')
  }
  if (row.sessionId) openNativeChatSubagent(chatPaneKey(row.sessionId), null)
  insertQQChatDraft(active, '@' + name.trim().replace(/\s+/g, ' ') + ' ', () => toast.error('当前输入框无法接收草稿'))
  return undefined
}

function McpMembers({ workspace, target }: { workspace: DrawerWorkspace; target: RuntimeClientTarget }) {
  const { list, error } = useMcpServers(target)
  const key = mcpServerWorkspaceKeyOf(workspace.id)
  const servers = key && list ? list.servers.filter((server) => isMcpServerOnInWorkspace(server.workspaces, key)) : []
  return <section className="qq-drawer-card">
    <h3><Plug size={14} /> MCP 服务</h3>
    {error ? <p>无法读取当前主机的服务配置。</p>
      : !list ? <p role="status">正在读取服务配置…</p>
        : servers.length === 0 ? <p>当前工作区无已启用的服务。</p>
          : servers.map((server) => <div className="qq-drawer-member" key={server.id}>
            <span title={server.name}>{server.name}</span>
            {statusDot(server.keyMissing ? ['waiting', '缺少凭据']
              : server.signIn?.state === 'signed-in' ? ['online', '已登录']
                : server.signIn ? ['waiting', '待登录'] : ['idle', '已配置'])}
          </div>)}
    <button className="qq-drawer-link" type="button" onClick={() => openMcpServersSettings(target)}>管理 MCP 服务</button>
  </section>
}

// Plain shells have no agent identity and are deliberately absent from the conversation index.
function plainTerminals(workspace: DrawerWorkspace, agents: readonly Conversation[]) {
  const state = useAppStore.getState()
  const represented = new Set(agents.map((row) => row.entityId))
  const terminals = new Map(state.tabsByWorktree[workspace.id]?.map((tab) => [tab.id, tab]))
  return (state.unifiedTabsByWorktree[workspace.id] ?? []).flatMap((tab) => {
    if (tab.contentType !== 'terminal' || represented.has(tab.entityId) ||
      !ownsTab(tab, workspace.host) || isTabClosePending(tab.id)) return []
    const shell = terminals.get(tab.entityId)
    if (!shell || shell.worktreeId !== workspace.id || conversationHost(state, tab, shell.ptyId) !== workspace.host) return []
    const online = !!(shell.ptyId || state.ptyIdsByTabId[shell.id]?.length)
    return [{ id: shell.id, label: tab.customLabel || shell.title || tab.label, online }]
  })
}

function Members({ workspace, profile }: { workspace: DrawerWorkspace; profile: string }) {
  const [search, setSearch] = useState('')
  const query = search.trim().toLocaleLowerCase()
  const matches = (name: string) => name.toLocaleLowerCase().includes(query)
  const snapshot = useNativeConversations()
  const { displays: saved } = useConversationDisplays(profile)
  const displays = useMemo(() => sessionDisplays(snapshot.rows, saved), [snapshot.rows, saved])
  const { statuses, terminalState } = useAppStoreFields(['agentStatusByPaneKey', 'agentStatusEpoch', 'tabsByWorktree', 'unifiedTabsByWorktree', 'ptyIdsByTabId'], useShallow((state) => ({
    terminalState: state.tabsByWorktree[workspace.id], tabs: state.unifiedTabsByWorktree[workspace.id],
    connections: state.ptyIdsByTabId,
    statuses: state.agentStatusByPaneKey, revision: state.agentStatusEpoch
  })))
  const rows = snapshot.rows.filter((row) => row.workspaceId === workspace.id && row.hostId === workspace.host && !row.room)
  const agentTerminals = rows.filter((row) => row.kind === 'terminal')
  const shells = terminalState?.length ? plainTerminals(workspace, agentTerminals) : []
  const target = useMemo(() => workspaceDrawerTarget(workspace.host), [workspace.host])
  const open = (row: Conversation) => {
    if (sameWorkspace(workspace) && (!row.tabId || currentTab(row, true) || row.kind === 'bot')) row.open()
  }

  return <>
    <div className="qq-drawer-heading"><strong title={workspace.path}>群成员 · {workspace.name}</strong></div>
    <input type="search" className="qq-member-search" aria-label="搜索群成员" placeholder="搜索群成员"
      value={search} onChange={(event) => setSearch(event.target.value)} />
    <section className="qq-drawer-card">
      <h3><Users size={14} /> 主控与子代理</h3>
      {!snapshot.ready && <p role="status">正在读取群成员…</p>}
      {rows.filter((row) => row.kind !== 'terminal').map((row) => {
        const name = displays[row.key]?.name || row.name
        const title = row.title && row.title !== name ? name + ' · ' + row.title : name
        const paneKey = row.sessionId ? chatPaneKey(row.sessionId) : undefined
        const parent = paneKey && statuses.get(paneKey)
        const children = parent && parent.worktreeId === workspace.id && row.sessionId
          ? buildRunningAgentChildRowModels(parent, agentChildRowContextForParent(parent,
            row.status === 'working' || needsAttention(row) || row.status === 'done')) : []
        const visibleChildren = children.filter((child) => child.kind === 'agent' &&
          (matches(title) || matches(agentChildRowName(child))))
        if (!matches(title) && !visibleChildren.length) return null
        const activateChild = (providerId: string) => {
          if (!paneKey || !currentTab(row, true) || !sameWorkspace(workspace)) return
          open(row)
          const active = qqActiveChatTarget()
          if (active?.tabId === row.tabId && active?.sessionId === row.sessionId && active?.hostId === row.hostId) {
            openNativeChatSubagent(paneKey, providerId)
          }
        }
        const canMention = row.kind === 'chat' && !!row.tabId
        const button = <button className="qq-drawer-member" type="button" onClick={() => open(row)}>
          <span title={title}>{title}</span>{statusDot(memberStatus(row))}
        </button>
        return <div key={row.key}>
          {canMention ? <ContextMenu>
            <ContextMenuTrigger asChild>{button}</ContextMenuTrigger>
            <ContextMenuContent>
              <ContextMenuItem onSelect={() => mention(row, workspace, name)}><AtSign /> 派活到草稿</ContextMenuItem>
            </ContextMenuContent>
          </ContextMenu> : button}
          {visibleChildren.map((child) => {
            const childName = agentChildRowName(child)
            const childButton = <button className="qq-drawer-member qq-drawer-child" type="button" key={child.id}
              disabled={!child.providerId || !row.tabId}
              onClick={() => child.providerId && activateChild(child.providerId)}>
              <span title={childName}>子代理 · {childName}</span>
              {statusDot(child.displayState === 'working' || child.displayState === 'monitoring' ? ['busy', '忙碌']
                : child.displayState === 'waiting' || child.displayState === 'blocked' ? ['waiting', '待处理']
                  : child.settled ? ['idle', '已结束'] : ['idle', '状态未知'])}
            </button>
            return canMention && child.providerId && !child.settled ? (
              <ContextMenu key={child.id}>
                <ContextMenuTrigger asChild>{childButton}</ContextMenuTrigger>
                <ContextMenuContent>
                  <ContextMenuItem onSelect={() => mention(row, workspace, childName)}>
                    <AtSign /> 在主控草稿中提及子代理
                  </ContextMenuItem>
                </ContextMenuContent>
              </ContextMenu>
            ) : childButton
          })}
        </div>
      })}
      {snapshot.ready && !rows.some((row) => row.kind !== 'terminal') && <p>当前工作区还没有智能体会话。</p>}
    </section>
    <section className="qq-drawer-card">
      <h3><Terminal size={14} /> 后台终端</h3>
      {agentTerminals.filter((row) => matches(displays[row.key]?.name || row.name)).map((row) => (
        <button className="qq-drawer-member" key={row.key} type="button" onClick={() => open(row)}>
          <span title={row.name}>{displays[row.key]?.name || row.name}</span>{statusDot(memberStatus(row))}
        </button>
      ))}
      {shells.filter((shell) => matches(shell.label)).map(({ id, label, online }) => (
        <button className="qq-drawer-member" key={id} type="button" onClick={() => {
          if (!sameWorkspace(workspace) || !plainTerminals(workspace, agentTerminals).some((shell) => shell.id === id)) return
          activateTabAndFocusPane(id, null)
          activateTerminalTabOnOwner(workspace.id, id, null)
        }}>
          <span title={label}>{label}</span>
          {statusDot(online ? ['online', '在线'] : ['idle', '未连接'])}
        </button>
      ))}
      {!agentTerminals.length && !shells.length && <p>暂无终端。</p>}
    </section>
    {query && <p className="qq-member-empty" role="status">没有匹配的群成员。</p>}
    {target && !query && <McpMembers workspace={workspace} target={target} />}
  </>
}

export function QQWorkspaceDrawer({ section }: { section: Exclude<QQDrawerSection, 'tools'> }) {
  const wide = useMediaQuery(wideDrawer)
  useWindowOwnershipSnapshot()
  const workspace = useAppStore(useShallow(drawerWorkspace))
  const profile = useQQProfileId()
  const identity = workspace && JSON.stringify([profile, workspace.host, workspace.id])
  const announcements = workspace && identity && (
    <Announcements key={identity + workspace.path} workspace={workspace} identity={identity} />
  )
  const members = workspace && identity && <Members key={identity} workspace={workspace} profile={profile} />
  const title = wide ? '公告与成员' : section === 'announcements' ? '群公告' : '群成员'
  return <aside className="qq-workspace-drawer scrollbar-sleek" aria-label={title}>
    {!workspace ? <p>打开工作区即可查看群公告和成员。</p> : wide ? (
      <>
        <section className="qq-announcement-summary scrollbar-sleek" aria-label="群公告">
          <strong>群公告</strong>
          {announcements}
        </section>
        {members}
      </>
    ) : section === 'announcements' ? announcements : members}
  </aside>
}
