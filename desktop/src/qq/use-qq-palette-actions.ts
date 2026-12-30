import { useMemo } from 'react'
import { History, MessageSquarePlus, MessagesSquare, Monitor, Moon, PanelsTopLeft, Settings2, Sun, UsersRound, type LucideIcon } from 'lucide-react'
import { toast } from 'sonner'
import type { CmdJQuickAction } from '@/components/cmd-j/quick-actions'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { useAppStoreFields, useAppStoreKey } from '@/store/use-app-store-keys'
import {
  EXECUTION_HOST_LABEL_FIELDS,
  selectExecutionHostDisplayLabel
} from '@/runtime/hosts/display/execution-host-display-label'
import { appStoreActions } from '@/store/actions'
import { useAppearance } from './appearance'
import { useQQPrompts } from './QQPromptTools'
import { insertQQChatDraft, qqActiveChatTarget, qqChatTargetUnchanged } from './qq-composer-target'
import { useNativeConversations } from './conversations'
import { useConversationDisplays } from './conversation-displays'
import { qqContacts } from './qq-contacts'
import { openQQDirectory } from './qq-directory'
import { offersNewTopic, startQQBlankThread, startQQTopic, topicHint } from './qq-new-topic'

const readHostFields = <T>(state: T): T => state

function action(
  id: string, title: string, icon: LucideIcon, verbKeywords: string[],
  execute: () => unknown, description = 'QQ 布局'
): CmdJQuickAction {
  return {
    // Orca ranks exact action keywords ahead of fuzzy settings hits, even for a full title.
    id: 'qq:' + id, kind: 'action', title, description, icon, verbKeywords: [title, ...verbKeywords],
    isAvailable: () => ({ available: true }),
    async run() {
      await execute()
      return { status: 'ok' }
    }
  }
}

// Extend Orca's ranked results so workspace/tab search, filters, IME and shortcut remapping stay native.
export function useQQPaletteActions(visible: boolean, worktreeId: string | null) {
  const view = useAppStoreKey('activeView')
  const enabled = visible && view === 'terminal' && !isWebClientLocation()
  const { groups } = useQQPrompts(enabled && worktreeId ? worktreeId : '')
  const { value, update } = useAppearance()
  const profile = useAppStoreKey('activeOrcaProfileId') || 'local-default'
  const { rows } = useNativeConversations(enabled)
  const { displays } = useConversationDisplays(profile)
  const hostState = useAppStoreFields(EXECUTION_HOST_LABEL_FIELDS, readHostFields)
  const activeGroup = useAppStoreKey('activeGroupIdByWorktree', (ids) => worktreeId && ids[worktreeId])
  const activeTab = useAppStoreKey('groupsByWorktree', (byWorkspace) =>
    worktreeId && byWorkspace[worktreeId]?.find((group) => group.id === activeGroup)?.activeTabId)
  const tab = useAppStoreKey('unifiedTabsByWorktree', (tabs) =>
    worktreeId && tabs[worktreeId]?.find((entry) => entry.id === activeTab))
  const target = useMemo(() => enabled && tab && tab.contentType === 'agent-session'
    ? qqActiveChatTarget() : null, [enabled, tab])
  return useMemo(() => {
    if (!enabled) return []
    const current = rows.find((row) => row.active && offersNewTopic(row))
    const actions = [
      action('contacts', '搜索联系人', UsersRound, ['通讯录', '联系人', 'contacts'], () => openQQDirectory('contacts')),
      action('switch', '切换会话', MessagesSquare, ['切换', '会话', 'switch'], () => openQQDirectory('sessions')),
      action('new', '新建无项目会话', MessageSquarePlus, ['新建会话', '创建会话', 'new chat'], startQQBlankThread),
      action('topic', '新话题', MessageSquarePlus, ['新话题', '新建话题', 'new topic'],
        () => current ? startQQTopic(current, profile) : openQQDirectory('topics'),
        current ? topicHint(current, profile) + ' · 不带入历史' : '选择联系人和配置来源'),
      action('history', '全局历史搜索', History, ['历史记录', '消息搜索', 'history'], appStoreActions.showAiVaultSearch),
      action('prompts', '管理快捷提示词', Settings2, ['快捷指令', 'prompt'], () =>
        appStoreActions.openSettingsTarget({ pane: 'quick-commands', repoId: null })),
      action('layout', value.sessions ? '切换到工作区标签模式' : '切换到会话模式', PanelsTopLeft,
        ['模式切换', '切换布局', '标签页'], () => update({ sessions: !value.sessions })),
      action('waiting', value.waitingFirst ? '取消待处理优先' : '待处理排在置顶之后', PanelsTopLeft,
        ['待处理优先', '会话排序'], () => update({ waitingFirst: !value.waitingFirst })),
      ...([['dark', '深色模式', Moon], ['light', '浅色模式', Sun], ['system', '跟随系统', Monitor]] as const)
        .map(([theme, label, icon]) => action(theme, '切换到' + label, icon,
          ['模式切换', '主题', label, theme], () => appStoreActions.updateSettings({ theme })))
    ]
    for (const contact of qqContacts(rows, displays)) {
      const row = contact.latest
      const project = contact.project || row.root.split(/[\\/]/u).filter(Boolean).at(-1) || row.workspaceId
      const host = selectExecutionHostDisplayLabel(hostState, row.hostId)
      actions.push(action('contact-' + encodeURIComponent(contact.id), '联系人 · ' + contact.name, UsersRound,
        ['联系人', contact.name, row.name, project, host], () =>
          contact.sessions.length ? openQQDirectory('contacts', contact.id) : row.open(),
        project + ' · ' + host + ' · ' + contact.sessions.length + ' 个会话'))
    }
    if (!target || target.worktreeId !== worktreeId) return actions
    for (const group of groups) {
      for (const command of group.prompts) {
        actions.push(action(JSON.stringify([group.hostId, command.id]), command.label, MessageSquarePlus,
          ['快捷提示词', '插入提示词', 'prompt', command.label], () => {
            if (!qqChatTargetUnchanged(target)) throw new Error('会话已切换，请重新选择提示词')
            insertQQChatDraft(target, command.prompt, () => toast.error('当前输入框无法接收草稿'))
          }, '插入提示词 · ' + group.label))
      }
    }
    return actions
  }, [enabled, worktreeId, target, groups, update, value.sessions, value.waitingFirst, rows, displays, profile, hostState])
}
