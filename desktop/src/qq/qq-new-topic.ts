import { toast } from 'sonner'
import { openBotChatTab } from '@/components/bots/chats/bot-session-open'
import { resolveWorkspaceAction, startWorkspaceAgentSession } from '@/components/bots/work/workspace-agent-target'
import { createThreadOwnerChangeCheck, startThread } from '@/components/sidebar/threads/start-thread'
import { cancelPendingBotThreadOpen } from '@/lib/agent-session/open/bot-thread-open-lifecycle'
import { watchChatOpenIntent } from '@/lib/agent-session/open/chat-open-intent'
import { readBots } from '@/lib/bot-catalog'
import { isSharedBotPlaceholder } from '@/lib/shared-bot-placeholder'
import { useAppStore } from '@/store'
import { isTuiAgent } from '../../../shared/agent-launch/catalog/tui-agent-config'
import { isBotAgent } from '../../../shared/bot-types'
import { folderWorkspaceKey } from '../../../shared/workspace/identity/workspace-scope'
import { currentTab } from './conversation-actions'
import { agentIdentity, conversationHost } from './conversation-model'
import type { ConversationItem } from './conversation-service'
import { isWorkspaceOwnedByThisWindow } from './host/ownership'
import { markTopicStart, readTopicConfig, topicKey } from './qq-topic-options'

import { changeSpaces } from './workspaces'
import { linkSpace, sessionKey } from './workspace-model'
const pending = new Set<string>()
const efforts = new Map(Object.entries({ minimal: '最低', low: '低', medium: '中', high: '高', xhigh: '极高' }))

export async function startQQBlankThread() {
  if (pending.has('blank')) return
  pending.add('blank')
  cancelPendingBotThreadOpen()
  const intent = watchChatOpenIntent()
  try {
    await startThread(null, intent.moved)
  } catch (error) {
    if (!intent.moved()) toast.error(error instanceof Error ? error.message : '无法新建会话')
  } finally {
    intent.stop()
    pending.delete('blank')
  }
}

export function offersNewTopic(row: ConversationItem) {
  if (row.room || row.kind === 'terminal' || !row.sessionId) return false
  if (row.bot) {
    return !row.bot.firstRun && !row.bot.shareViewer && row.workspaceId === folderWorkspaceKey(row.bot.folderWorkspaceId) &&
      !!row.agent && isBotAgent(row.agent)
  }
  return !!row.tabId && isTuiAgent(row.chatTitleAgent ?? row.agent)
}

export function topicHint(row: ConversationItem, profile: string) {
  if (row.bot) return '独立侧聊，使用同一智能体和宿主设置'
  const config = readTopicConfig(profile, row)
  const effort = config?.options.effort
  return ['同一工作区', agentIdentity(config?.agent ?? row.chatTitleAgent ?? row.agent).name,
    config?.options.model, effort && '推理强度' + (efforts.get(effort) ?? effort)].filter(Boolean).join(' · ')
}

function activeProfile() {
  return useAppStore.getState().activeOrcaProfileId || 'local-default'
}

function botSessionId(chat: string | { sessionId: string }) {
  return typeof chat === 'string' ? chat : chat.sessionId
}

export async function startQQTopic(row: ConversationItem, profile: string) {
  const { hostId, workspaceId, sessionId } = row
  if (!offersNewTopic(row) || !sessionId || activeProfile() !== profile) return
  const key = topicKey(profile, hostId, workspaceId, sessionId)
  if (pending.has(key)) return
  const config = readTopicConfig(profile, row)
  const agent = config?.agent ?? row.chatTitleAgent ?? row.agent
  const stale = createThreadOwnerChangeCheck(hostId)
  const unavailable = '会话或主机已变化，请重新选择联系人'
  const state = useAppStore.getState()
  const existing = new Set((state.unifiedTabsByWorktree[workspaceId] ?? [])
    .filter((tab) => tab.contentType === 'agent-session' && conversationHost(state, tab) === hostId)
    .map((tab) => tab.entityId))
  existing.add(sessionId)
  const remember = (id: string) => {
    if (stale() || !id || existing.has(id)) return false
    if (!row.bot) void changeSpaces(profile, data => {
      const source = data.links[sessionKey(hostId, workspaceId, sessionId)]?.current
      if (source) linkSpace(data, sessionKey(hostId, workspaceId, id), source, true)
    })
    if (!markTopicStart(topicKey(profile, hostId, workspaceId, id))) {
      toast.error('新会话已创建，无法保存话题分隔标记')
    }
    return true
  }
  pending.add(key)
  cancelPendingBotThreadOpen()
  const intent = watchChatOpenIntent()
  try {
    if (!agent || stale() || !isWorkspaceOwnedByThisWindow(workspaceId, hostId)) {
      throw new Error(unavailable)
    }
    if (row.bot) {
      const bot = readBots().find((entry) => entry.id === row.bot?.id && entry.hostId === hostId)
      if (!bot || isSharedBotPlaceholder(bot) || bot.firstRun || bot.shareViewer ||
        folderWorkspaceKey(bot.folderWorkspaceId) !== workspaceId || !isBotAgent(agent) ||
        !resolveWorkspaceAction(bot, workspaceId).isOwnWorkspace) {
        throw new Error('请在原生智能体视图中检查侧聊权限和可用 Agent')
      }
      const chat = await startWorkspaceAgentSession(bot, { agent }, workspaceId)
      if (remember(botSessionId(chat)) && !intent.moved()) await openBotChatTab(bot, chat, intent)
      return
    }
    const tab = currentTab(row, true)
    if (!tab || !isTuiAgent(agent) || tab.agentSessionAgent !== row.chatTitleAgent) {
      throw new Error(unavailable)
    }
    // startThread allocates a fresh request. No provider id, resume, fork, prompt or attachments.
    await startThread({ id: workspaceId, hostId }, () => intent.moved() || !currentTab(row, true), {
      agent,
      launch: {
        requestedSurface: 'chat',
        selectedExecutionHostId: hostId,
        ...(config && Object.keys(config.options).length ? { chatSessionOptions: config.options } : {})
      },
      onChatStarted: remember
    })
  } catch (error) {
    if (!stale()) toast.error(error instanceof Error ? error.message : '无法新建话题')
  } finally {
    intent.stop()
    pending.delete(key)
  }
}
