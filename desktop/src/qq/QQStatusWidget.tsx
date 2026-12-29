import { lazyWithPreload } from '@/app-shell/startup/lazy-with-retry'
import { useAgentBucketCounts } from '@/components/dashboard/bucket-counts/useAgentBucketCounts'
import { useStatusBarController } from '@/components/status-bar/composition/use-status-bar-controller'
import { isUsageDialogTarget, isUsageOptionsMenuTarget } from '@/components/status-bar/usage/status-bar-menu-handoff'
import { getUsageRowProviderName } from '@/components/status-bar/usage/usage-chip-title'
import { useResetExpiryClock } from '@/components/status-bar/usage/useResetCountdownClock'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { usageResetTimes } from '../../../shared/agent-usage/rate-limits/without-reset-windows'
import type { ProviderRateLimits } from '../../../shared/agent-usage/rate-limits/rate-limit-types'
import { QQNumber } from './QQNumber'

const UsagePanel = lazyWithPreload(() =>
  import('@/components/status-bar/usage/StatusBarUsageMenuPanel').then(({ StatusBarUsageMenuPanel }) => ({
    default: StatusBarUsageMenuPanel
  }))
)
const noReadings: ProviderRateLimits[] = []

export function QQStatusWidget() {
  const counts = useAgentBucketCounts()
  const controller = useStatusBarController(false, true)
  const readings = controller?.rosterProviders ?? noReadings
  const now = useResetExpiryClock(readings.flatMap(usageResetTimes))
  const quotas = readings.flatMap((provider) => {
    if (provider.status !== 'ok') return []
    const windows = [
      provider.session, provider.weekly, provider.fableWeekly, provider.monthly, ...provider.buckets ?? []
    ].filter((window) => window && Number.isFinite(window.usedPercent) &&
      (window.resetsAt === null || window.resetsAt > now))
    const used = Math.max(...windows.map((window) => window!.usedPercent))
    const name = getUsageRowProviderName(provider)
    const remaining = Number.isFinite(used) ? Math.round(Math.max(0, Math.min(100, 100 - used))) : null
    if (remaining !== null) return [{ name, remaining }]
    return []
  }).sort((a, b) => a.remaining - b.remaining)
  const headline = quotas[0]
  const spend = headline ? undefined : readings.find((provider) =>
    provider.status === 'ok' && provider.apiSpend && Number.isFinite(provider.apiSpend.tokens))
  const tokenCount = spend?.apiSpend?.tokens
  const tokens = tokenCount === undefined ? null
    : Intl.NumberFormat(undefined, { notation: 'compact' }).format(tokenCount)
  const allowance = headline ? '剩余 ' + headline.remaining + '%' :
    tokens !== null ? '今日 ' + tokens + ' Token' : '额度暂无数据'
  const label = '运行中 ' + counts.working + ' · ' + (headline ? headline.name + ' ' : '') + allowance
  if (!controller) return null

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
              <span className="qq-status-dot" />
              <span>运行中 <QQNumber value={counts.working} /></span>
              <span className="qq-status-separator" aria-hidden />
              <span className="qq-status-usage">
                {headline ? <>{headline.name} 剩余 <QQNumber value={headline.remaining} />%</> :
                  tokens !== null ? <>今日 <QQNumber value={tokens} /> Token</> : allowance}
              </span>
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom" align="end" className="max-w-72">
          <div className="grid gap-1">
            <span>运行中 {counts.working} · 待处理 {counts.attention} · 已完成 {counts.done} · 空闲 {counts.idle}</span>
            {quotas.length > 0 ? quotas.map(({ name, remaining }) =>
              <span key={name}>{name} · 最紧额度剩余 {remaining}%</span>
            ) : <span>{spend ? getUsageRowProviderName(spend) + ' · ' : ''}{allowance}</span>}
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
