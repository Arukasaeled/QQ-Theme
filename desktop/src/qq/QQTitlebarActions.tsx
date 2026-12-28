import { useState } from 'react'
import {
  Check,
  Monitor,
  Moon,
  PanelsTopLeft,
  Settings2,
  Sun,
  SwatchBook,
  type LucideIcon
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from '@/components/ui/dialog'
import { Switch } from '@/components/ui/switch'
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip'
import { useDocumentDarkTheme } from '@/hooks/theme/use-document-dark-theme'
import { appStoreActions } from '@/store/actions'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { accents, defaults, useAppearance, type Appearance } from './appearance'
import { QQAppearanceTransfer } from './QQAppearanceTransfer'
import { QQStatusWidget } from './QQStatusWidget'

function Action({
  title,
  icon: Icon,
  onClick
}: {
  title: string
  icon: LucideIcon
  onClick: React.MouseEventHandler<HTMLButtonElement>
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button type="button" variant="ghost" size="icon-sm" aria-label={title} onClick={onClick}>
          <Icon aria-hidden />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{title}</TooltipContent>
    </Tooltip>
  )
}

const themeModes = [
  { id: 'light', label: '浅色', icon: Sun },
  { id: 'dark', label: '深色', icon: Moon },
  { id: 'system', label: '跟随系统', icon: Monitor }
] as const

const options = [
  ['sessions', '聊天时只显示当前会话'],
  ['compact', '紧凑会话列表'],
  ['signature', '显示个性签名'],
  ['navigation', '显示前进与后退'],
  ['themeButton', '顶栏快速切换深浅色'],
  ['motion', '界面动效'],
  ['nativeFooter', '显示底部状态栏']
] as const

function changeTheme(theme: (typeof themeModes)[number]['id'], event: React.MouseEvent) {
  const root = document.documentElement
  const apply = () =>
    appStoreActions.updateSettings({ theme }).catch(() => {
      toast.error('Orca 外观设置未保存')
    })
  if (
    !document.startViewTransition ||
    root.dataset.qqMotion !== 'auto' ||
    matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    void apply()
    return
  }
  const rect = event.currentTarget.getBoundingClientRect()
  const x = event.detail ? event.clientX : rect.x + rect.width / 2
  const y = event.detail ? event.clientY : rect.y + rect.height / 2
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))
  root.style.setProperty('--qq-reveal', x + 'px ' + y + 'px')
  root.style.setProperty('--qq-radius', radius + 'px')
  document.startViewTransition({ types: ['qq-theme'], update: apply })
}

function AppearancePanel({
  value,
  update,
  close
}: {
  value: Appearance
  update: (patch: Partial<Appearance>) => boolean
  close: () => void
}) {
  const theme = useAppStoreKey('settings', (settings) => settings?.theme ?? 'system')
  return (
    <DialogContent className="qq-preferences max-h-[90vh] w-[410px] max-w-[94vw] gap-4 overflow-y-auto">
      <DialogHeader>
        <DialogTitle>外观与布局</DialogTitle>
        <DialogDescription>深浅色与 Orca 同步，布局按当前个人资料保存。</DialogDescription>
      </DialogHeader>
      <div className="qq-theme-modes" role="group" aria-label="外观模式">
        {themeModes.map(({ id, label, icon: Icon }) => (
          <button
            type="button"
            key={id}
            aria-pressed={theme === id}
            onClick={(event) => changeTheme(id, event)}
          >
            <Icon className="size-4" />
            {label}
          </button>
        ))}
      </div>
      <div className="flex items-center justify-between text-[13px]">
        强调色
        <div className="flex gap-2" role="group" aria-label="强调色">
          {(Object.keys(accents) as (keyof typeof accents)[]).map((accent) => (
            <button
              type="button"
              className="qq-swatch"
              key={accent}
              title={accents[accent].label}
              aria-label={accents[accent].label}
              aria-pressed={accent === value.accent}
              style={{ backgroundColor: accents[accent].action }}
              onClick={() => update({ accent })}
            >
              {accent === value.accent && <Check className="size-4" />}
            </button>
          ))}
        </div>
      </div>
      <div className="grid gap-3 border-t pt-4">
        {options.map(([key, label]) => (
          <label key={key} className="flex items-center justify-between text-[13px]">
            {label}
            <Switch
              checked={value[key]}
              aria-label={label}
              onCheckedChange={(checked) => update({ [key]: checked })}
            />
          </label>
        ))}
      </div>
      <QQAppearanceTransfer value={value} update={update} />
      <DialogFooter>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="mr-auto"
          onClick={() => update(defaults)}
        >
          重置布局
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => {
            close()
            appStoreActions.openSettingsPage()
          }}
        >
          <Settings2 />
          Orca 设置
        </Button>
        <Button type="button" size="sm" onClick={close}>
          完成
        </Button>
      </DialogFooter>
    </DialogContent>
  )
}

export function QQTitlebarActions() {
  const dark = useDocumentDarkTheme()
  const [open, setOpen] = useState(false)
  const { value, update } = useAppearance()
  return (
    <div className="qq-title-actions titlebar-no-drag">
      <QQStatusWidget />
      <Action
        icon={PanelsTopLeft}
        title={value.sessions ? '显示工作区标签' : '切换到会话模式'}
        onClick={() => update({ sessions: !value.sessions })}
      />
      {value.themeButton && (
        <Action
          icon={dark ? Sun : Moon}
          title={dark ? '切换到浅色' : '切换到深色'}
          onClick={(event) => changeTheme(dark ? 'light' : 'dark', event)}
        />
      )}
      <Action icon={SwatchBook} title="外观与布局" onClick={() => setOpen(true)} />
      <Dialog open={open} onOpenChange={setOpen}>
        {open && <AppearancePanel value={value} update={update} close={() => setOpen(false)} />}
      </Dialog>
    </div>
  )
}
