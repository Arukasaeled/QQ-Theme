import { useCallback, useLayoutEffect } from 'react'
import { profilePreference } from './profile-preferences'
import { toast } from 'sonner'
import { useAppStoreKey } from '@/store/use-app-store-keys'

export const accents = {
  blue: { label: '海蓝', action: '#0072d9', dark: '#4ca9ff' },
  teal: { label: '青竹', action: '#007663', dark: '#55d4b4' },
  violet: { label: '紫藤', action: '#6b50bd', dark: '#b7a4ff' },
  rose: { label: '蔷薇', action: '#b3355b', dark: '#ff95b0' }
}

export type Appearance = {
  accent: keyof typeof accents
  compact: boolean
  sessions: boolean
  motion: boolean
  signature: boolean
  navigation: boolean
  themeButton: boolean
  nativeFooter: boolean
  waitingFirst: boolean
  sidebarWidth: number
}

export const defaults: Appearance = {
  accent: 'blue',
  compact: false,
  sessions: true,
  motion: true,
  signature: true,
  navigation: true,
  themeButton: true,
  nativeFooter: false,
  waitingFirst: false,
  sidebarWidth: 250
}

export function parseAppearance(value: unknown): Appearance {
  if (!value || typeof value !== 'object') {
    throw new Error('布局设置格式无效')
  }
  const result = { ...defaults }
  for (const key of Object.keys(defaults) as (keyof Appearance)[]) {
    if (!Object.hasOwn(value, key)) {
      continue
    }
    const field: unknown = Reflect.get(value, key)
    if (key === 'accent') {
      if (typeof field !== 'string' || !Object.hasOwn(accents, field)) {
        throw new Error('不支持该强调色')
      }
      result.accent = field as keyof typeof accents
    } else if (key === 'sidebarWidth') {
      if (typeof field !== 'number' || !Number.isInteger(field) || field < 240 || field > 420) {
        throw new Error('会话栏宽度无效')
      }
      result.sidebarWidth = field
    } else if (typeof field === 'boolean') {
      result[key] = field
    } else {
      throw new Error('布局选项格式无效')
    }
  }
  return result
}

function read(key: string) {
  try {
    return parseAppearance(JSON.parse(localStorage.getItem(key) ?? '{}'))
  } catch {
    return defaults
  }
}

export function useQQProfileId() {
  return useAppStoreKey('activeOrcaProfileId') || 'local-default'
}

const useLayoutPreference = profilePreference(read)

export function useAppearance() {
  const key = `orca-qq-layout-v1-${useQQProfileId()}`
  const value = useLayoutPreference(key)
  const update = useCallback(
    (patch: Partial<Appearance>) => {
      try {
        const newValue = JSON.stringify({ ...read(key), ...patch })
        localStorage.setItem(key, newValue)
        window.dispatchEvent(new StorageEvent('storage', { key, newValue }))
        return true
      } catch {
        toast.error('布局未保存，请检查本地存储空间')
        return false
      }
    },
    [key]
  )
  return { value, update }
}

export function useAppearanceStyles(value: Appearance) {
  useLayoutEffect(() => {
    const root = document.documentElement
    const palette = accents[value.accent]
    root.style.setProperty('--qq-action', palette.action)
    root.style.setProperty('--qq-highlight', palette.dark)
    root.dataset.qqDensity = value.compact ? 'compact' : 'normal'
    root.dataset.qqMotion = value.motion ? 'auto' : 'off'
    root.dataset.qqSignature = String(value.signature)
    root.dataset.qqNavigation = String(value.navigation)
    return () => {
      root.style.removeProperty('--qq-action')
      root.style.removeProperty('--qq-highlight')
      delete root.dataset.qqDensity
      delete root.dataset.qqMotion
      delete root.dataset.qqSignature
      delete root.dataset.qqNavigation
    }
  }, [value])
}
