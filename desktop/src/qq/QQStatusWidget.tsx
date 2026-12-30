import { lazyWithPreload } from '@/app-shell/startup/lazy-with-retry'
import { useAgentBucketCounts } from '@/components/dashboard/bucket-counts/useAgentBucketCounts'
import { useStatusBarController } from '@/components/status-bar/composition/use-status-bar-controller'
import { isUsageDialogTarget, isUsageOptionsMenuTarget } from '@/components/status-bar/usage/status-bar-menu-handoff'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { QQNumber } from './QQNumber'

const UsagePanel = lazyWithPreload(() =>
  import('@/components/status-bar/usage/StatusBarUsageMenuPanel').then(({ StatusBarUsageMenuPanel }) => ({
    default: StatusBarUsageMenuPanel
  }))
)

export function QQStatusWidget() {
  const counts = useAgentBucketCounts()
  const controller = useStatusBarController(false, true)
  const total = counts.working + counts.attention + counts.done + counts.idle
  const state = counts.attention ? '待处理 ' + counts.attention
    : counts.working ? '运行中 ' + counts.working : '暂无运行任务'
  const label = state + ' · ' + total + ' 个 Agent'
  const summary = (
    <>
      <span className="qq-status-dot" />
      <span>{state}</span>
      <span className="qq-status-separator" aria-hidden />
      <span className="qq-status-agents">Agent <QQNumber value={total} /></span>
    </>
  )
  if (!controller) return <span className="qq-status flex items-center gap-2 px-2" title={label}>{summary}</span>

  return (
    <DropdownMenu modal={false}
      open={controller.usageMenuOpen}
      onOpenChange={controller.handleUsageMenuOpenChange}>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button className="qq-status gap-2 px-2" variant="ghost" size="sm"
              aria-label={label + '，查看用量详情'}
              data-active={counts.working > 0}
              onPointerEnter={UsagePanel.preload}
              onFocus={UsagePanel.preload}>
              {summary}
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom" align="end" className="max-w-72">
          <div className="grid gap-1">
            <span>运行中 {counts.working} · 待处理 {counts.attention} · 已结束 {counts.done} · 空闲 {counts.idle}</span>
            {controller.remoteOwner && <span>{controller.remoteOwner.label}</span>}
            <span>点击查看各额度窗口与账户详情</span>
          </div>
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent
        align="end"
        sideOffset={7}
        variant="picker"
        className="w-[440px] max-w-[calc(100vw-1rem)]"
        aria-label="智能体用量"
        onInteractOutside={(event) => {
          if (isUsageDialogTarget(event.target) || isUsageOptionsMenuTarget(event.target)) {
            event.preventDefault()
          }
        }}
        onPointerDownOutside={(event) => {
          if (isUsageDialogTarget(event.target) || isUsageOptionsMenuTarget(event.target)) {
            event.preventDefault()
          } else {
            controller.usageMenuFocusHandoff.onPointerDownOutside()
          }
        }}
        onCloseAutoFocus={controller.usageMenuFocusHandoff.onCloseAutoFocus}
      >
        <UsagePanel.WithFallback fallback={<span className="px-2 py-1 text-xs">正在加载用量…</span>}
          controller={controller} loading={{ isLoading: controller.usageLoading, waiting: [] }} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
