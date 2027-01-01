// Loaded by the upstream component explorer only. No real account, workspace or model calls.
import { useState } from 'react'
import { Toaster } from 'sonner'
import { defineFixture } from '@/component-fixtures/component-fixture'
import { setRendererUiLanguage } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import { SettingsGroup } from '@/components/settings/section-layout/SettingsGroup'
import { QQChatLayoutContext } from '@/qq/qq-chat-layout'
import { QQNavigationProvider, QQNavigationRail } from '@/qq/QQNavigation'
import { QQConversationSidebar } from '@/qq/QQConversationSidebar'
import { qqContactId } from '@/qq/qq-contacts'
import { useConversationDisplays } from '@/qq/conversation-displays'
import { QQProfileMenu } from '@/qq/QQProfileMenu'
import { QQUpdateRows, notifyQQUpdates } from '@/qq/QQUpdates'
import { QQMobileHelp } from '@/qq/QQMobileHelp'
import { useQQTurnDisclosure } from '@/qq/use-qq-turn-disclosure'
import { qqTurnSummaries } from '@/qq/qq-turn-summary'
import { buildNativeChatTranscript } from '@/components/native-chat/conversation/slots/native-chat-transcript-slots'
import { NativeChatTranscriptRowStack } from '@/components/native-chat/viewport/virtualization/NativeChatTranscriptItems'
import '@/qq/layout.css'

const messages = ['检查联系人列表', '正在核对搜索结果', '检查完毕'].map((text, i) => ({
  id: 'm' + i, role: i ? 'assistant' : 'user', source: 'transcript',
  timestamp: 1800000000000 + i * 1000, blocks: [{ type: 'text', text }]
}))
messages.splice(2, 0, {
  id: 'read', role: 'assistant', source: 'transcript', timestamp: 1800000001500,
  blocks: [
    { type: 'tool-call', name: 'Read', input: { file_path: 'contacts.ts' }, state: 'completed', callId: 'read' },
    { type: 'tool-result', callId: 'read', output: 'test fixture' }
  ]
})
const turnKeys = messages.map(() => 'm0')

function Transcript() {
  const completedByTurn = { m0: { startedAt: messages[0].timestamp, workedSeconds: 2, verdict: 'success' } }
  const [expanded, toggle, reveal] = useQQTurnDisclosure('fixture', completedByTurn)
  const transcript = buildNativeChatTranscript({
    messages, turnKeys, receipts: new Map(), turnStatuses: { active: null, completedByTurn },
    turnDiffs: new Map(), expandedTurnKeys: expanded, isWorking: false, lifecycleWorking: false,
    qqTurns: qqTurnSummaries(messages, turnKeys)
  })
  return <div data-qq-chat=""><div className="native-chat-appearance bg-chat-pane" data-native-chat-root="true">
    <button onClick={() => {
      const key = transcript.foldedTurnOf('m1')
      if (key) reveal(key)
    }}>定位命中</button>
    <div data-native-chat-transcript-column="" style={{ containerType: 'inline-size' }}>
      <NativeChatTranscriptRowStack slots={transcript.slots} context={{
        agentName: 'Codex', agentType: 'codex', expandSignal: false, revealedDiff: null,
        taskListPredecessors: new Map(), expandedTurnIds: expanded, onToggleExpandedTurn: toggle,
        onScrollMessageToTop: () => {}, onRevealDiff: () => {}
      }}/>
    </div>
  </div></div>
}

const rows = Array.from({ length: 40 }, (_, i) => ({
  key: 'row-' + i, name: 'Codex', kind: 'chat', agent: 'codex', title: '会话 ' + (i + 1),
  hostId: i === 2 ? 'runtime:remote' : 'local', workspaceId: i < 3 ? 'project' : 'another',
  sessionId: 'fixture-' + i, updatedAt: 0, root: '测试工作区', active: i === 0, canPin: () => false, open: () => {}
}))

function Conversation() {
  const [query, setQuery] = useState('')
  const [profile, setProfile] = useState('a')
  const { save } = useConversationDisplays(profile)
  return <>
    <button onClick={() => save(qqContactId('local', 'project', 'codex'),
      { name: '小程', project: '桌面', avatar: null })}>本机改名</button>
    <button onClick={() => setProfile(profile === 'a' ? 'b' : 'a')}>切换资料</button>
    <div className="flex" style={{ height: 380 }}>
      {window.scene === 'spaces' && <div className="flex"><QQNavigationRail listVisible /></div>}
      <div style={{ width: 260 }} className="shrink-0">
        <QQConversationSidebar rows={rows} ready profile={profile} query={query}
          setQuery={setQuery} createButton={() => null} />
      </div>
      <div data-qq-chat="" className="min-w-0 flex-1">
        <div data-native-chat-scroll="" tabIndex={0}
          className="scrollbar-sleek scrollbar-sleek-contained h-full overflow-x-hidden overflow-y-auto [scrollbar-gutter:stable_both-edges]">
          {rows.map((row) => <p key={row.key} className="p-3">检查缩放后消息是否保持原有换行。{row.title}</p>)}
        </div>
      </div>
    </div>
  </>
}

const at = 1800000000000
const build = {
  version: '1.4.326', desktopVersion: '1.0.0-beta.8', electronVersion: '45.8.2',
  entryMode: 'portable', qqCommit: 'a'.repeat(40), commit: 'b'.repeat(40),
  mobilePageVersion: 8, mobileProtocolVersion: 3, mobileMinProtocolVersion: 2,
  orca: { phase: 'checked', lastSuccess: {
    latest: '1.4.328', comparison: 1, at, commit: 'c'.repeat(40), electronVersion: '45.8.2'
  } },
  qq: { phase: 'checked', lastSuccess: {
    latest: '1.0.0-beta.3', comparison: -1, at, compatibilityIssues: ['missing-manifest']
  } }
}

function Settings() {
  const [state, setState] = useState(build)
  window.publishUpdate = (change) => {
    const value = { ...build, ...change }
    setState(value)
    notifyQQUpdates(value)
  }
  return <>
    <QQProfileMenu />
    <SettingsGroup title="关于与更新">
      <div data-settings-row=""><QQUpdateRows state={state} /></div>
    </SettingsGroup>
    <QQMobileHelp lan addressMissing />
  </>
}

function setup() {
  window.api.qq = undefined
  window.api.orcaProfiles.onAuthStatusChanged = () => () => {}
  window.api.ui.isMaximized = async () => false
  window.api.ui.onMaximizeChanged = (fn) => {
    window.maximizeFixture = fn
    return () => { delete window.maximizeFixture }
  }
  window.showAuth = (state) => {
    const auth = { state, configured: state !== 'unconfigured', activeProfileId: 'a' }
    window.api.orcaProfiles.authStatus = async () => auth
    useAppStore.setState({ orcaProfileAuthStatus: auth, orcaProfileAuthStatusError: null })
  }
  useAppStore.setState({ activeOrcaProfileId: 'a', updateStatus: { state: 'idle', qq: build } })
  window.showAuth('local')
}

export const workedTurnFolded = defineFixture({
  width: 740, setup,
  render: () => <QQChatLayoutContext value={true}>
    <QQNavigationProvider>
      <div id="sample" className="bg-background text-foreground" style={{ width: window.sampleWidth }}>
        {window.scene === 'settings' ? <Settings /> :
          ['contacts','spaces'].includes(window.scene) ? <Conversation /> : <Transcript />}
      </div>
      <Toaster />
    </QQNavigationProvider>
  </QQChatLayoutContext>,
  interact: async () => { await setRendererUiLanguage('zh') }
})
