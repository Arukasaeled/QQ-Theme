import { useMemo } from 'react'
import { History, MessageSquarePlus, Monitor, Moon, PanelsTopLeft, Settings2, Sun, type LucideIcon } from 'lucide-react'
import { toast } from 'sonner'
import type { CmdJQuickAction } from '@/components/cmd-j/quick-actions'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { appStoreActions } from '@/store/actions'
import { useAppearance } from './appearance'
import { useQQPrompts } from './QQPromptTools'
import { insertQQChatDraft, qqActiveChatTarget, qqChatTargetUnchanged } from './qq-composer-target'

function action(
  id: string, title: string, icon: LucideIcon, verbKeywords: string[],
  execute: () => unknown, description = 'QQ 布局'
): CmdJQuickAction {
  return {
    id: 'qq:' + id, kind: 'action', title, description, icon, verbKeywords,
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
  const activeGroup = useAppStoreKey('activeGroupIdByWorktree', (ids) => worktreeId && ids[worktreeId])
  const activeTab = useAppStoreKey('groupsByWorktree', (byWorkspace) =>
    worktreeId && byWorkspace[worktreeId]?.find((group) => group.id === activeGroup)?.activeTabId)
  const tab = useAppStoreKey('unifiedTabsByWorktree', (tabs) =>
    worktreeId && tabs[worktreeId]?.find((entry) => entry.id === activeTab))
  const target = useMemo(() => enabled && tab && tab.contentType === 'agent-session'
    ? qqActiveChatTarget() : null, [enabled, tab])
  return useMemo(() => {
    if (!enabled) return []
    const actions = [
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
  }, [enabled, worktreeId, target, groups, update, value.sessions, value.waitingFirst])
}
