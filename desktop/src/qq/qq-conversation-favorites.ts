import { useCallback } from 'react'
import { toast } from 'sonner'
import { profilePreference } from './profile-preferences'
import type { Conversation } from './conversation-service'

export function conversationFavoriteKey(row: Conversation): string {
  // The Bot entry stays the same when Orca replaces its Home chat.
  return row.kind === 'bot' && row.bot
    ? JSON.stringify([row.hostId, row.workspaceId, 'bot', row.bot.id])
    : row.key
}

function readFavorites(key: string): ReadonlySet<string> {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(key) ?? '[]')
    return new Set(Array.isArray(stored) ? stored.filter((id) => typeof id === 'string') : [])
  } catch {
    return new Set()
  }
}

const useFavoritesPreference = profilePreference(readFavorites)

export function useConversationFavorites(profile: string) {
  const storageKey = 'orca-qq-conversation-favorites-v1-' + profile
  const favorites = useFavoritesPreference(storageKey)
  const setFavorite = useCallback(
    (key: string, favorite: boolean) => {
      const next = new Set(readFavorites(storageKey))
      if (favorite) {
        next.add(key)
      } else {
        next.delete(key)
      }
      try {
        window.localStorage.setItem(storageKey, JSON.stringify([...next]))
      } catch {
        toast.error('无法保存会话收藏')
        return
      }
      window.dispatchEvent(new StorageEvent('storage', { key: storageKey }))
    },
    [storageKey]
  )
  return { favorites, setFavorite }
}
