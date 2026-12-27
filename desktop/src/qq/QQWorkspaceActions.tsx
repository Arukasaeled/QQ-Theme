import { History, LayoutDashboard } from 'lucide-react'
import { AgentQuestionIcon } from '@/components/agent/status/AgentQuestionIcon'
import { useAgentBucketCounts } from '@/components/dashboard/bucket-counts/useAgentBucketCounts'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { toggleAgentDashboardFromWindowShortcut } from '@/hooks/app-commands/workspace-shortcut-ipc-bridge'
import { appStoreActions } from '@/store/actions'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import {
  DASHBOARD_BUCKET_ORDER,
  type DashboardBucket
} from '../../../shared/agent-status/presentation/dashboard-snapshot'

const bucketLabels: Record<DashboardBucket, string> = {
  attention: '待处理',
  working: '进行中',
  done: '已完成',
  idle: '空闲'
}

const bucketDotColors: Record<Exclude<DashboardBucket, 'attention'>, string> = {
  working: 'bg-yellow-500',
  done: 'bg-emerald-500',
  idle: 'bg-neutral-500/50'
}

function QQAgentDashboardAction() {
  const counts = useAgentBucketCounts()
  const showIdle = useAppStoreKey(
    'settings',
    (settings) => settings?.experimentalAgentDashboardShowIdle === true
  )
  const buckets = DASHBOARD_BUCKET_ORDER.filter(
    (bucket) => counts[bucket] > 0 && (bucket !== 'idle' || showIdle)
  )
  const title = [
    '任务仪表盘',
    ...buckets.map((bucket) => `${bucketLabels[bucket]} ${counts[bucket]}`)
  ].join('，')

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className={buckets.length > 0 ? 'w-auto gap-1.5 px-2' : undefined}
          aria-label={title}
          onClick={toggleAgentDashboardFromWindowShortcut}
        >
          <LayoutDashboard aria-hidden />
          {buckets.map((bucket) => (
            <span
              key={bucket}
              aria-hidden
              className="inline-flex items-center gap-1 text-[10px] tabular-nums"
            >
              {bucket === 'attention' ? (
                <AgentQuestionIcon className="size-2.5" />
              ) : (
                <span className={`size-1.5 rounded-full ${bucketDotColors[bucket]}`} />
              )}
              {counts[bucket]}
            </span>
          ))}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{title}</TooltipContent>
    </Tooltip>
  )
}

export function QQWorkspaceActions() {
  const showDashboard = useAppStoreKey(
    'settings',
    (settings) => settings?.experimentalAgentDashboardPopout === true
  )

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="全局历史搜索"
            onClick={appStoreActions.showAiVaultSearch}
          >
            <History aria-hidden />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom">全局历史搜索</TooltipContent>
      </Tooltip>
      {showDashboard && <QQAgentDashboardAction />}
    </>
  )
}
