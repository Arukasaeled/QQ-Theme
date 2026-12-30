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
      return comparison > 0 ? latest + ' 可用'
        : comparison === 0 ? '已是最新 · ' + latest : '本地版本领先 · 已发布 ' + latest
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
  if (state.orca.lastSuccess && state.orca.lastSuccess.comparison > 0) {
    const upgrade = upgradeMatch(state)
    if (upgrade && state.orca.phase === 'checked' && state.qq.phase === 'checked') {
      return '通过官方流程升级 Orca。需要 QQ 完整布局时，可另行准备 QQ ' +
        upgrade.desktopVersion + '。启动时仍会校验原版构建和运行资源。'
    }
    return '升级后可使用原版和 QQ 配色插件。完整 QQ 布局取决于可用的兼容包。'
  }
  return '此处只查版本。通过官方流程更新原版，启动 QQ 时仍会校验完整构建和资源。'
}

function compatibleSummary(row: QQResult) {
  if (!row.lastSuccess) return '待查询'
  const version = row.lastSuccess.compatible
  const match = version ? 'QQ ' + version : '暂无确认匹配的发布包'
  return row.lastSuccess.compatibilityIssues?.length ? match + ' · 部分包待确认' : match
}

export function notifyQQUpdates(state: QQUpdates) {
  const { orca, qq } = state
  const id = 'qq-desktop-check'
  if (orca.phase === 'checking' || qq.phase === 'checking') {
    const target = orca.phase === 'checking' && qq.phase === 'checking' ? 'Orca 和 QQ'
      : orca.phase === 'checking' ? 'Orca' : 'QQ'
    toast.loading('正在查询 ' + target + ' 发布页…', { id })
    return
  }
  toast('Orca ' + summary(orca) + ' · QQ ' + summary(qq), {
    id, description: guidance(state), duration: 8000,
    action: { label: '查看详情', onClick: () => {
      appStoreActions.openSettingsTarget({ pane: 'general', repoId: null })
      appStoreActions.openSettingsPage()
    } }
  })
}

function check(qqRetry?: QQUpdateSource) {
  void window.api.updater.check({ qqRetry }).catch(() => toast.error('无法开始检查，请重试'))
}

function checkedAt(row: QQResult) {
  return row.lastSuccess ? new Date(row.lastSuccess.at).toLocaleString() : undefined
}

export function QQUpdateRows({ state }: { state: QQUpdates }) {
  const { orca, qq } = state
  const checking = orca.phase === 'checking' || qq.phase === 'checking'
  const upgrade = upgradeMatch(state)
  const qqSuccess = qq.lastSuccess
  const orcaSuccess = orca.lastSuccess
  const upgradeStatus = upgrade ? 'QQ ' + upgrade.desktopVersion
    : !orcaSuccess || !qqSuccess ? '需先查询两个来源'
    : orcaSuccess.comparison <= 0 ? '官方暂无高于本机的稳定版'
    : !orcaSuccess.commit || !orcaSuccess.electronVersion ? '官方构建或 Electron 版本待确认'
    : '暂无确认适配的发布包'
  return <div className="divide-y divide-border" aria-live="polite">
    <p className="py-3 text-xs text-muted-foreground">
      {modes[state.entryMode]} · QQ {state.desktopVersion} · Orca {state.version} · Electron {state.electronVersion}
    </p>
    {(['orca', 'qq'] as const).map((key) => {
      const original = key === 'orca'
      const row = state[key]
      const success = row.lastSuccess
      const url = original ? official : success ? releases + '/tag/desktop-v' + success.latest : releases
      return <div key={key} className="flex flex-wrap items-center justify-between gap-3 py-3">
        <div className="grid min-w-0 flex-1 gap-1 text-sm">
          <strong>{original ? 'Orca 官方最新稳定版' : 'QQ 桌面版公开发布'}</strong>
          <span>{summary(row)}</span>
          {success && <>
            {row.phase !== 'checked' && <span>上次查到 {success.latest}</span>}
            {!original && success.required && <span className="text-xs">
              最新包需要 Orca {success.required.version}（{success.required.commit.slice(0, 9)}）和 Electron {success.required.electronVersion}
            </span>}
            {!original && success.compatibilityIssues?.length ? <span className="text-xs text-muted-foreground">
              {success.compatibilityIssues.map((issue) => issues[issue]).join('、')}
            </span> : null}
            <span className="text-xs text-muted-foreground">上次查询成功 {checkedAt(row)}</span>
          </>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {row.phase === 'failed' && row.failure !== 'team-disabled' && <Button size="sm" variant="outline"
            disabled={checking} onClick={() => check(key)}>重试</Button>}
          <Button size="sm" variant="outline" onClick={() => void window.api.shell.openUrl(url)}>
            {original ? '官方发布页' : 'QQ 发布页'}
          </Button>
        </div>
      </div>
    })}
    <div className="grid gap-1 py-3 text-sm">
      <strong>匹配本机的最高 QQ 版本</strong>
      <span>{compatibleSummary(qq)}</span>
      {qqSuccess && <span className="text-xs text-muted-foreground">使用 QQ 目录 {checkedAt(qq)}</span>}
      {qqSuccess?.compatible && <ReleaseButton version={qqSuccess.compatible} />}
    </div>
    <div className="grid gap-1 py-3 text-sm">
      <strong>升级 Orca 后的 QQ 版本</strong>
      <span>{upgradeStatus}</span>
      {orcaSuccess && qqSuccess && <span className="text-xs text-muted-foreground">
        使用 Orca 结果 {checkedAt(orca)} · QQ 目录 {checkedAt(qq)}
      </span>}
      {upgrade && <ReleaseButton version={upgrade.desktopVersion} />}
    </div>
    <div className="flex flex-wrap items-center justify-between gap-3 py-3">
      <p className="min-w-48 flex-1 text-xs leading-relaxed text-muted-foreground">{guidance(state)}</p>
      <Button size="sm" disabled={checking} onClick={() => check()}>{checking ? '检查中…' : '检查更新'}</Button>
    </div>
  </div>
}

function ReleaseButton({ version }: { version: string }) {
  return <Button size="sm" variant="outline" className="justify-self-start"
    onClick={() => void window.api.shell.openUrl(releases + '/tag/desktop-v' + version)}>
    查看 QQ {version}
  </Button>
}
