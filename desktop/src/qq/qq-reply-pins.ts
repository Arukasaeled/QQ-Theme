import { toast } from 'sonner'
import type { NativeChatReplySource } from '@/components/native-chat/composer/reply/native-chat-reply-context'
import { nativeChatPrimaryComposer } from '@/components/native-chat/composer/focus/native-chat-composer-destination'
import { findAgentSessionPinScope } from './qq-reply-source'
import { profilePreference } from './profile-preferences'
import { useAppStore } from '@/store'
import { sliceAtCodeUnitLimit } from '../../../shared/text/surrogate-safe-text-slice'

export type ReplyPin = {
  id: string
  text: string
  label: string
  clipped?: boolean
}

const MAX_PINS = 8
const MAX_TEXT = 20_000
const prefix = 'orca-qq-reply-pins-v1-'
const empty: ReplyPin[] = []

function read(key: string): ReplyPin[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? 'null')
    return Array.isArray(value)
      ? value.slice(0, MAX_PINS).filter((pin): pin is ReplyPin =>
          !!pin && typeof pin.id === 'string' && pin.id.length <= 2048 &&
          typeof pin.label === 'string' && pin.label.length <= 120 &&
          typeof pin.text === 'string' && pin.text.length <= MAX_TEXT)
      : empty
  } catch {
    return empty
  }
}

export const useReplyPins = profilePreference(read)
export const replyPinKey = (profile: string) => prefix + profile

function save(key: string, pins: ReplyPin[]): boolean {
  try {
    const newValue = JSON.stringify(pins)
    localStorage.setItem(key, newValue)
    window.dispatchEvent(new StorageEvent('storage', { key, newValue }))
    return true
  } catch {
    toast.error('对照托盘未保存')
    return false
  }
}

export function removeReplyPin(key: string, id: string) {
  save(key, read(key).filter((pin) => pin.id !== id))
}

export function pinReply(from: Element, source: NativeChatReplySource): void {
  const root = from.closest<HTMLElement>('[data-native-chat-root]')
  if (!root || !source.text.trim()) return
  const scope = findAgentSessionPinScope(root)
  const draftScope = nativeChatPrimaryComposer(root)?.scopeKey
  const id = JSON.stringify([scope?.identity ?? draftScope, source.botId, source.messageId])
  if ((!scope && !draftScope) || id.length > 2048) {
    toast.error('当前无法识别这条回复所属的会话')
    return
  }
  const key = replyPinKey(useAppStore.getState().activeOrcaProfileId || 'local-default')
  const pins = read(key)
  const others = pins.filter((pin) => pin.id !== id)
  if (others.length >= MAX_PINS) {
    toast.error('对照托盘最多保留 8 条，请先移除一条')
    return
  }
  const pin: ReplyPin = {
    id,
    text: sliceAtCodeUnitLimit(source.text, MAX_TEXT),
    label: sliceAtCodeUnitLimit(source.botName || scope?.label || '智能体回复', 120),
    ...(source.text.length > MAX_TEXT ? { clipped: true } : {})
  }
  if (save(key, [...others, pin])) toast.success('已加入对照托盘')
}
