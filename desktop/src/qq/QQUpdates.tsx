import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { appStoreActions } from '@/store/actions'
import type { QQResult, QQUpdates } from '../../../shared/updater/update-status-types'

const official = 'https://github.com/stablyai/orca/releases/latest'
const releases = 'https://github.com/Arukasaeled/QQ-Theme/releases'

function summary(row: QQResult) {
  switch (row.phase) {
    case 'unchecked': return '尚未检查'
    case 'checking': return '正在检查…'
    case 'failed': return '检查失败'
    case 'unsupported': return '当前入口不支持检查'
    case 'checked':
      return row.comparison > 0 ? row.latest + ' 可用'
        : row.comparison === 0 ? '已是最新 · ' + row.latest : '本地版本领先 · 已发布 ' + row.latest
  }
}

function guidance({ orca, qq, version, commit }: QQUpdates) {
  const required = qq.phase === 'checked' && qq.comparison > 0 ? qq.required : undefined
  if (orca.phase === 'checked' && orca.comparison > 0) {
    if (required?.version === orca.latest) {
      return '先备份 Profile 并完全退出，准备好匹配的 QQ 包再升级原版。启动前核对原版构建。'
    }
    return '当前 QQ 版仅支持 ' + version + '，升级原版后需切回原版使用。'
  }
  if (required && (required.version !== version || required.commit !== commit)) {
    return '新包要求不同的 Orca 构建，请先核对兼容版本。'
  }
  return '仅检查版本。升级前请备份 Profile 并完全退出，原版通过官方流程更新。'
}

export function notifyQQUpdates(state: QQUpdates) {
  const checking = state.orca.phase === 'checking' || state.qq.phase === 'checking'
  const id = 'qq-desktop-check'
  if (checking) {
    toast.loading('正在查询 Orca 和 QQ 发布页…', { id })
    return
  }
  toast('Orca ' + summary(state.orca) + ' · QQ ' + summary(state.qq), {
    id, description: guidance(state), duration: 8000,
    action: { label: '查看详情', onClick: () => {
      appStoreActions.openSettingsTarget({ pane: 'general', repoId: null })
      appStoreActions.openSettingsPage()
    } }
  })
}

function check(qqRetry?: 'orca' | 'qq') {
  void window.api.updater.check({ qqRetry }).catch(() => toast.error('检查失败，请重试'))
}

export function QQUpdateRows({ state }: { state: QQUpdates }) {
  const { orca, qq } = state
  const checking = orca.phase === 'checking' || qq.phase === 'checking'
  return <div className="divide-y divide-border" aria-live="polite">
    {(['orca', 'qq'] as const).map((key) => {
      const original = key === 'orca'
      const row = state[key]
      const url = original ? official : row.phase === 'checked'
        ? releases + '/tag/desktop-v' + row.latest : releases
      return <div key={key} className="flex flex-wrap items-center justify-between gap-3 py-4">
        <div className="grid gap-1 text-sm">
          <strong>{original ? 'Orca 原版' : 'QQ-Theme 桌面版'}</strong>
          <span className="text-xs text-muted-foreground">
            {original ? '本机 ' + state.version : state.desktopVersion + ' · 仅支持 Orca ' + state.version}
          </span>
          <span>{summary(row)}</span>
          {!original && row.phase === 'checked' && <span className="text-xs">
            {row.required ? '发布包需要 Orca ' + row.required.version + ' (' + row.required.commit.slice(0, 9) + ')'
              : '兼容性待确认，请查阅发布说明'}
          </span>}
          {row.phase === 'checked' && <span className="text-xs text-muted-foreground">
            {original ? '官方稳定版' : 'Windows x64 ZIP'} · 上次成功检查 {new Date(row.at).toLocaleString()}
          </span>}
        </div>
        <div className="flex items-center gap-2">
          {row.phase === 'failed' && <Button size="sm" variant="outline" disabled={checking}
            onClick={() => check(key)}>重试</Button>}
          <Button size="sm" variant="outline" onClick={() => void window.api.shell.openUrl(url)}>
            {original ? '查看官方版本' : '查看 QQ 发布页'}
          </Button>
        </div>
      </div>
    })}
    <div className="flex flex-wrap items-center justify-between gap-3 py-4">
      <p className="min-w-48 flex-1 text-xs leading-relaxed text-muted-foreground">{guidance(state)}</p>
      <Button size="sm" disabled={checking} onClick={() => check()}>{checking ? '检查中…' : '检查更新'}</Button>
    </div>
  </div>
}
