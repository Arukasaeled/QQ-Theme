import { useEffect } from 'react'
import { CheckCircle2, CircleAlert, LoaderCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { appStoreActions } from '@/store/actions'
import type {
  QQCompatibilityIssue, QQResult, QQUpdateFailure, QQUpdateSource, QQUpdates
} from '../../../shared/updater/update-status-types'

const official = 'https://github.com/stablyai/orca/releases/latest'
const releases = 'https://github.com/Arukasaeled/QQ-Theme/releases'
const modes = {
  portable: '便携入口',
  development: '开发入口',
  preview: '隔离预览'
}
const failures: Record<QQUpdateFailure, string> = {
  offline: '设备离线',
  proxy: '代理未连通或需要认证',
  timeout: '请求超时',
  'rate-limit': 'GitHub 请求限流',
  'team-disabled': '组织策略已禁用检查',
  'no-release': '未找到适用的公开发布',
  'invalid-response': '发布数据格式无效',
  http: '发布服务返回错误',
  network: '无法连接发布服务'
}
const issues: Record<QQCompatibilityIssue, string> = {
  'missing-manifest': '缺少兼容清单',
  'unavailable-manifest': '清单无法读取',
  'invalid-manifest': '兼容清单无效',
  'missing-digest': '缺少 ZIP 摘要',
  'digest-mismatch': 'ZIP 摘要与清单不符'
}

function summary(row: QQResult) {
  switch (row.phase) {
    case 'unchecked': return '尚未检查'
    case 'checking': return '正在检查…'
    case 'failed': return '检查未完成 · ' + failures[row.failure]
    case 'checked': {
      const { comparison, latest } = row.lastSuccess
      return comparison > 0 ? latest + ' · 有新版本'
        : comparison === 0 ? latest + ' · 与本机一致' : latest + ' · 低于本机版本'
    }
  }
}

function upgradeMatch({ orca, qq }: QQUpdates) {
  const original = orca.lastSuccess
  if (!original || original.comparison <= 0 || !original.commit || !original.electronVersion) {
    return undefined
  }
  return qq.lastSuccess?.builds?.find((build) =>
    build.version === original.latest && build.commit === original.commit &&
    build.electronVersion === original.electronVersion
  )
}

function guidance(state: QQUpdates) {
  const { orca, qq } = state
  if (orca.phase === 'checking' || qq.phase === 'checking') return '正在核对两个来源的版本和兼容性…'
  if (orca.phase === 'failed' || qq.phase === 'failed') {
    return '检查未完成，建议保留当前组合。' +
      ([orca, qq].some((row) => row.phase === 'failed' && row.failure === 'team-disabled')
        ? '组织已限制更新检查。' : '请重试失败的来源。')
  }
  if (orca.phase !== 'checked' || qq.phase !== 'checked') {
    return '升级 Orca 前，请先检查是否有匹配的 QQ 桌面版。'
  }
  if (orca.lastSuccess.comparison > 0) {
    const match = upgradeMatch(state)
    if (match) {
      return 'Orca ' + orca.lastSuccess.latest + ' 可搭配 QQ ' + match.desktopVersion +
        '。请先准备匹配包，再通过官方流程升级 Orca。'
    }
    return '建议保留当前组合。Orca ' + orca.lastSuccess.latest +
      ' 尚无确认匹配的 QQ 包，单独升级可能无法使用完整布局。'
  }
  if (qq.lastSuccess.comparison > 0 && qq.lastSuccess.compatible === qq.lastSuccess.latest) {
    return '可单独升级至 QQ ' + qq.lastSuccess.latest + '，无需更新 Orca。'
  }
  return '建议继续使用当前组合。升级时请核对 QQ 包要求的 Orca 构建。'
}

const toastId = 'qq-desktop-check'

export function notifyQQUpdates(state: QQUpdates) {
  if (document.querySelector('[data-qq-updates]')?.checkVisibility()) {
    toast.dismiss(toastId)
    return
  }
  const { orca, qq } = state
  if (orca.phase === 'checking' || qq.phase === 'checking') {
    const target = orca.phase === 'checking' && qq.phase === 'checking' ? 'Orca 和 QQ'
      : orca.phase === 'checking' ? 'Orca' : 'QQ'
    toast.loading('正在查询 ' + target + ' 发布页…', { id: toastId })
    return
  }
  toast('Orca ' + summary(orca) + ' · QQ ' + summary(qq), {
    id: toastId, description: guidance(state), duration: 8000,
    action: { label: '查看详情', onClick: () => {
      appStoreActions.openSettingsTarget({ pane: 'general', repoId: null })
      appStoreActions.openSettingsPage()
    } }
  })
}

function check(qqRetry?: QQUpdateSource) {
  void window.api.updater.check({ qqRetry }).catch(() => toast.error('无法开始检查，请重试', { id: toastId }))
}

function checkedAt(row: QQResult) {
  return row.lastSuccess ? new Date(row.lastSuccess.at).toLocaleString() : undefined
}

export function QQUpdateRows({ state }: { state: QQUpdates }) {
  const { orca, qq } = state
  const checking = orca.phase === 'checking' || qq.phase === 'checking'
  const upgrade = upgradeMatch(state)
  const sharedTime = checkedAt(orca) === checkedAt(qq) ? checkedAt(orca) : undefined
  useEffect(() => { toast.dismiss(toastId) }, [])

  return <div data-qq-updates="" className="divide-y divide-border text-sm [overflow-wrap:anywhere]">
    <div className="grid gap-2 py-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">当前组合</h3>
        <Button size="sm" aria-busy={checking} disabled={checking} onClick={() => check()}>{checking ? '检查中…' : '检查更新'}</Button>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 font-medium">
        <span>Orca {state.version}</span>
        <span>QQ {state.desktopVersion}</span>
      </div>
      <p role="status" className="leading-relaxed"
        data-error={orca.phase === 'failed' || qq.phase === 'failed' || undefined}>{guidance(state)}</p>
      {upgrade && orca.phase === 'checked' && qq.phase === 'checked' &&
        <ReleaseButton version={upgrade.desktopVersion} />}
      <details className="text-xs leading-relaxed text-muted-foreground">
        <summary className="cursor-pointer">{modes[state.entryMode]} · 手机页面 {state.mobilePageVersion} · 构建详情</summary>
        <div className="mt-2 grid select-text gap-1">
          <span>QQ 提交 <code>{state.qqCommit ?? '未记录（本地开发）'}</code></span>
          <span>Orca 提交 <code>{state.commit}</code></span>
          <span>Electron {state.electronVersion} · 手机协议 {state.mobileProtocolVersion}，最低 {state.mobileMinProtocolVersion}</span>
        </div>
      </details>
    </div>
    {(['orca', 'qq'] as const).map((key) => {
      const original = key === 'orca'
      const row = state[key]
      const success = row.lastSuccess
      const url = original ? official : success ? releases + '/tag/desktop-v' + success.latest : releases
      const Icon = row.phase === 'checking' ? LoaderCircle
        : row.phase === 'failed' ? CircleAlert : row.phase === 'checked' ? CheckCircle2 : null
      return <div key={key} data-phase={row.phase} className="flex flex-wrap items-center justify-between gap-3 py-4">
        <div className="grid min-w-0 flex-[1_1_14rem] gap-1">
          <h3 className="font-medium">{original ? 'Orca 官方稳定版' : 'QQ 桌面版公开发布'}</h3>
          <span className="flex items-center gap-1.5" aria-busy={row.phase === 'checking'}>
            {Icon && <Icon aria-hidden className="size-3.5 shrink-0" />}
            {summary(row)}
          </span>
          {success && <>
            {row.phase !== 'checked' && <span>上次查到 {success.latest}</span>}
            {!original && success.required && <span className="text-xs text-muted-foreground">
              最新包需要 Orca {success.required.version}（{success.required.commit.slice(0, 9)}）和 Electron {success.required.electronVersion}
            </span>}
            {!original && success.compatibilityIssues?.length ? <span className="text-xs text-muted-foreground">
              {success.required ? '部分公开包' : '公开包'}兼容性待确认 · {success.compatibilityIssues.map((issue) => issues[issue]).join('、')}
            </span> : null}
            {!original && success.compatible && <span className="text-xs text-muted-foreground">
              匹配本机 Orca 的最高公开版为 QQ {success.compatible}
            </span>}
            {!sharedTime && <span className="text-xs text-muted-foreground">上次查询成功 {checkedAt(row)}</span>}
          </>}
        </div>
        <div className="ms-auto flex flex-wrap justify-end gap-2">
          {row.phase === 'failed' && row.failure !== 'team-disabled' && <Button size="sm" variant="outline"
            disabled={checking} onClick={() => check(key)}>重试</Button>}
          {!original && success?.compatible && success.compatible !== success.latest &&
            <ReleaseButton version={success.compatible} />}
          <Button size="sm" variant="outline" onClick={() => void window.api.shell.openUrl(url)}>
            {original ? '官方发布页' : 'QQ 发布页'}
          </Button>
        </div>
      </div>
    })}
    {sharedTime && <p className="py-3 text-xs text-muted-foreground">上次查询成功 {sharedTime}</p>}
  </div>
}

function ReleaseButton({ version }: { version: string }) {
  return <Button size="sm" variant="outline" className="justify-self-start"
    onClick={() => void window.api.shell.openUrl(releases + '/tag/desktop-v' + version)}>
    查看 QQ {version}
  </Button>
}
