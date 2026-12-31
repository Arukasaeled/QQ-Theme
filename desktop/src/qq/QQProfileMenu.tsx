import { toast } from 'sonner'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Camera, LoaderCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useOrcaProfileAuthStatusRefresh } from '@/components/orca-profiles/use-orca-profile-auth-status-refresh'
import { appStoreActions } from '@/store/actions'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useAppearance, useAppearanceStyles } from './appearance'
import { cropAvatar } from './qq-avatar'

type QQProfile = { nickname: string; motto: string; avatar: string | null }

const emptyProfile: QQProfile = {
  nickname: '',
  motto: '',
  avatar: null
}

function readProfile(key: string): QQProfile {
  try {
    const stored = window.localStorage.getItem(key)
    if (!stored) {
      return emptyProfile
    }
    const value = JSON.parse(stored) as Partial<QQProfile>
    return {
      nickname: typeof value.nickname === 'string' ? value.nickname : '',
      motto: typeof value.motto === 'string' ? value.motto : emptyProfile.motto,
      avatar:
        typeof value.avatar === 'string' &&
        /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(value.avatar)
          ? value.avatar
          : null
    }
  } catch {
    return emptyProfile
  }
}

function Avatar({ profile, name }: { profile: QQProfile; name: string }): React.JSX.Element {
  return profile.avatar ? (
    <img className="size-full object-cover" src={profile.avatar} alt="" draggable={false} />
  ) : (
    <span aria-hidden>{Array.from(name)[0]?.toLocaleUpperCase()}</span>
  )
}

export function QQProfileMenu({ stylesOnly = false }: { stylesOnly?: boolean }) {
  const { value } = useAppearance()
  useAppearanceStyles(value)
  const profileId = useAppStoreKey('activeOrcaProfileId') || 'local-default'
  return (
    <ProfileMenu
      stylesOnly={stylesOnly}
      key={profileId}
      storageKey={`orca-qq-profile-v1-${profileId}`}
    />
  )
}

function ProfileMenu({ storageKey, stylesOnly }: { storageKey: string; stylesOnly: boolean }) {
  const fallbackName = '本地用户'
  const [profile, setProfile] = useState(() => readProfile(storageKey))
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const name = profile.nickname || fallbackName

  useLayoutEffect(() => {
    const root = document.documentElement
    root.style.setProperty(
      '--qq-user-initial',
      JSON.stringify(Array.from(name)[0]?.toLocaleUpperCase() ?? '')
    )
    root.dataset.qqUserInitial = ''
    if (profile.avatar) {
      root.style.setProperty('--qq-user-avatar', `url("${profile.avatar}")`)
      root.dataset.qqUserAvatar = ''
    }
    return () => {
      root.style.removeProperty('--qq-user-initial')
      delete root.dataset.qqUserInitial
      root.style.removeProperty('--qq-user-avatar')
      delete root.dataset.qqUserAvatar
    }
  }, [profile.avatar, name])

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === storageKey || event.key === null) {
        setProfile(readProfile(storageKey))
      }
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [storageKey])

  if (stylesOnly) return null
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button ref={trigger} type="button" className="qq-profile-trigger" aria-label={`编辑个人资料，${name}`} title={name}>
          <span className="qq-profile-avatar size-7 text-xs">
            <Avatar profile={profile} name={name} />
          </span>
          <span className="qq-profile-name">{name}</span>
          {profile.motto && <span className="qq-profile-motto">{profile.motto}</span>}
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="bottom"
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          trigger.current?.focus({ preventScroll: true })
        }}
        align="start"
        sideOffset={6}
        collisionPadding={12}
        className="qq-profile-popover w-80"
        aria-label="QQ 本地资料"
      >
        <ProfileAccountStatus onNavigate={() => setOpen(false)} />
        <ProfileEditor
          initial={profile}
          fallbackName={fallbackName}
          onCancel={() => setOpen(false)}
          onSave={(next) => {
            const newValue = JSON.stringify(next)
            try {
              window.localStorage.setItem(storageKey, newValue)
            } catch {
              return false
            }
            toast.success('本地资料已保存', { id: 'qq-profile' })
            setProfile(next)
            window.dispatchEvent(new StorageEvent('storage', { key: storageKey, newValue }))
            setOpen(false)
            return true
          }}
        />
      </PopoverContent>
    </Popover>
  )
}

function ProfileAccountStatus({ onNavigate }: { onNavigate: () => void }): React.JSX.Element {
  useOrcaProfileAuthStatusRefresh()
  const state = useAppStoreKey('orcaProfileAuthStatus', (auth) =>
    auth?.managedGate?.blocked ? 'restricted' : auth?.state
  )
  const error = useAppStoreKey('orcaProfileAuthStatusError', Boolean)
  const status = error ? '状态暂不可用' : {
    local: '未登录',
    unconfigured: '当前构建未配置',
    connected: '已连接',
    'reconnect-required': '需重新登录',
    restricted: '受组织策略限制'
  }[state ?? 'local']

  function openSettings(pane: 'orca-account' | 'mobile'): void {
    onNavigate()
    appStoreActions.openSettingsTarget({ pane, repoId: null })
    appStoreActions.openSettingsPage()
  }

  return (
    <section className="mb-3 space-y-2 border-b border-border pb-3 text-xs">
      <h2 className="text-sm font-semibold">QQ 本地资料</h2>
      <p className="text-muted-foreground" data-auth={error ? 'error' : state} role="status">
        Orca Cloud · {state || error ? status : '正在读取状态'}
      </p>
      {state === 'unconfigured' && !error && (
        <p className="text-muted-foreground">请使用匹配的 QQ 便携版或官方 Orca 登录。</p>
      )}
      <p className="text-muted-foreground">头像、昵称和签名仅保存在本机。模型账号请在提供商设置中管理。</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => openSettings('orca-account')}>
          Orca 账号
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => openSettings('mobile')}>
          移动端设置
        </Button>
      </div>
    </section>
  )
}

function ProfileEditor({
  initial,
  fallbackName,
  onCancel,
  onSave
}: {
  initial: QQProfile
  fallbackName: string
  onCancel: () => void
  onSave: (profile: QQProfile) => boolean
}): React.JSX.Element {
  const [draft, setDraft] = useState(initial)
  const [processing, setProcessing] = useState(false)
  const [error, setError] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)

  async function chooseAvatar(file: File): Promise<void> {
    setError('')
    setProcessing(true)
    try {
      const avatar = await cropAvatar(file)
      setDraft((current) => ({ ...current, avatar }))
    } catch (cause) {
      setError(
        cause instanceof Error && !(cause instanceof DOMException)
          ? cause.message
          : '图片无法读取，请换一张。'
      )
    } finally {
      setProcessing(false)
    }
  }

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (
          !processing &&
          !onSave({ ...draft, nickname: draft.nickname.trim(), motto: draft.motto.trim() })
        ) {
          setError('无法保存个人资料，请检查本地存储空间。')
        }
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="qq-avatar-preview qq-profile-avatar size-12 text-lg">
          <Avatar profile={draft} name={draft.nickname.trim() || fallbackName} />
        </span>
        <input
          ref={fileInput}
          type="file"
          className="hidden"
          accept="image/png,image/jpeg,image/webp,image/gif,image/bmp"
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) {
              void chooseAvatar(file)
            }
          }}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={processing}
          aria-busy={processing}
          onClick={() => fileInput.current?.click()}
        >
          {processing ? <LoaderCircle aria-hidden /> : <Camera aria-hidden />}
          {processing ? '处理中…' : '更换头像'}
        </Button>
        {draft.avatar && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={processing}
            onClick={() => setDraft({ ...draft, avatar: null })}
          >
            恢复默认
          </Button>
        )}
      </div>
      <label className="grid gap-1 text-xs">
        昵称
        <Input
          maxLength={32}
          placeholder={fallbackName}
          value={draft.nickname}
          onChange={(event) => setDraft({ ...draft, nickname: event.target.value })}
        />
      </label>
      <label className="grid gap-1 text-xs">
        个性签名
        <Input
          maxLength={120}
          value={draft.motto}
          onChange={(event) => setDraft({ ...draft, motto: event.target.value })}
        />
      </label>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      <div className="flex items-center justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          取消
        </Button>
        <Button type="submit" size="sm" disabled={processing}>
          保存
        </Button>
      </div>
    </form>
  )
}
