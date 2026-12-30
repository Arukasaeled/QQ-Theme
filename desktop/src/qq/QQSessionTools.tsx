import { createContext, useContext, useLayoutEffect, useMemo, type ReactNode } from 'react'
import type { NativeChatStructuredComposerTransport } from '@/components/native-chat/composer/submit/native-chat-structured-composer-transport'
import type { StructuredAgentSessionQueuedMessagesController } from '@/components/native-chat/queue/use-structured-agent-session-queued-messages'
import { useUsageLimitHoldsQueue } from '@/components/native-chat/queue/use-usage-limit-holds-queue'
import { useNativeChatOrcaStopView } from '@/components/native-chat/messages/notices/native-chat-orca-stop-context'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import { useQQProfileId } from './appearance'
import { structuredAgentSessionOwnerForTab, workspaceOwnerKeys } from './host/ownership'
import { profilePreference } from './profile-preferences'
import { QQChatLayoutContext } from './qq-chat-layout'
import { qqTopicOptions, registerTopicConfig, topicKey } from './qq-topic-options'

type Delivery = {
  steering?: 'inject' | 'queue'
  queue: boolean
  stop: boolean
  stopping: boolean
  pause: boolean
  pending: boolean
  action?: 'steer' | 'queue'
  alternate: boolean
}

const Topic = createContext<string | null>(null)
const DeliveryContext = createContext<Delivery | null>(null)
const ownerFields = [...workspaceOwnerKeys, 'unifiedTabsByWorktree'] as const
const useTopicMarker = profilePreference((key) => {
  try {
    return Boolean(key && window.localStorage.getItem(key) === '1')
  } catch {
    return false
  }
})

type Props = {
  workspace: string
  tabId: string
  agent: string
  transport: NativeChatStructuredComposerTransport
  queue: StructuredAgentSessionQueuedMessagesController
  steering?: Delivery['steering']
  stop: boolean
  stopping: boolean
  published: boolean
  children: ReactNode
}

export function QQSessionTools({ workspace, tabId, agent, transport, queue, steering, stop, stopping, published, children }: Props) {
  const qq = useContext(QQChatLayoutContext)
  const profile = useQQProfileId()
  const host = useAppStoreFields(ownerFields, (state) => {
    const tab = state.unifiedTabsByWorktree[workspace]?.find((item) =>
      item.id === tabId && item.contentType === 'agent-session' && item.entityId === transport.sessionId)
    return tab ? structuredAgentSessionOwnerForTab(state, tab) : null
  })
  const key = qq && host && topicKey(profile, host, workspace, transport.sessionId)
  const ready = !!key && published && !transport.sessionPending
  const staged = transport.harnessSwitch?.pickedTargetSelection
  useLayoutEffect(() => {
    if (ready && key && !staged) {
      return registerTopicConfig(key, { agent, options: qqTopicOptions(transport.optionSnapshot) })
    }
    return undefined
  }, [ready, key, agent, staged, transport.optionSnapshot])

  const available = ready && !transport.sendBlockedReason && !transport.sendOut && !staged
  const action = available && queue.isWorking && !stopping ? transport.sendFollowUp?.action : undefined
  const alternate = !!transport.sendFollowUp?.offersChoice
  const delivery = useMemo<Delivery>(() => ({
    steering: ready ? steering : undefined,
    queue: ready && queue.queueCapable,
    stop: ready && stop,
    stopping: ready && stopping,
    pause: ready && queue.pause != null,
    pending: queue.queuePending != null,
    action,
    alternate
  }), [ready, steering, queue.queueCapable, stop, stopping, queue.pause, queue.queuePending, action, alternate])
  return (
    <Topic value={key || null}>
      <DeliveryContext value={qq ? delivery : null}>{children}</DeliveryContext>
    </Topic>
  )
}

export function QQTopicStart() {
  const key = useContext(Topic)
  const marked = useTopicMarker(key ?? '')
  return marked ? (
    <div role="separator" data-qq-topic-start="" data-native-chat-find-skip
      className="py-2 text-center text-xs text-chat-foreground-faint">
      —— 以下为新话题 ——
    </div>
  ) : null
}

// Capabilities describe the current input. Only Orca's own cards and receipts describe delivery.
export function QQDeliverySummary({ alternateKey }: { alternateKey: string }) {
  const delivery = useContext(DeliveryContext)
  return delivery ? <DeliverySummary delivery={delivery} alternateKey={alternateKey} /> : null
}

function DeliverySummary({ delivery, alternateKey }: { delivery: Delivery; alternateKey: string }) {
  const held = useUsageLimitHoldsQueue()
  const continuation = useNativeChatOrcaStopView()
  const { steering, queue, stop, stopping, pause, pending, action, alternate } = delivery
  const steer = steering === 'inject' ? '追加到当前任务'
    : steering === 'queue' ? '立即发送会中断当前任务' : '未确认支持'
  const resume = continuation.continueAvailable && continuation.offeredTurnItemId
    ? '可在中断处继续任务' : !queue ? '未确认支持' : !pause ? '当前没有暂停的队列'
    : held ? '等待额度恢复' : pending ? '等待队列操作结束' : '可在队列栏恢复'
  const plain = action === 'queue' && queue ? '排队'
    : action === 'steer' && steering ? (steering === 'inject' ? '追加指令' : '中断并发送') : null
  return (
    <div data-qq-delivery="" className="mt-1 max-w-72 border-t border-border px-2 py-2 text-xs">
      <p className="mb-1 font-medium">{plain ? '当前发送方式 · ' + plain : '当前会话能力'}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-muted-foreground">
        <dt>Steering</dt><dd>{steer}</dd>
        <dt>Queue</dt><dd>{queue ? '支持排队' : '未确认支持'}</dd>
        <dt>Interrupt</dt><dd>{stopping ? '正在停止' : stop ? '可停止当前任务' : '当前不可用'}</dd>
        <dt>Resume</dt><dd>{resume}</dd>
      </dl>
      {plain && alternate && queue && steering && (
        <p className="mt-2 text-muted-foreground">
          {alternateKey} · {action === 'queue' ? steer : '排队'}
        </p>
      )}
    </div>
  )
}
