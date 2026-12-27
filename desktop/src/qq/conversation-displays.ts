import { useCallback } from 'react'
import { profilePreference } from './profile-preferences'

export type Display = { name: string; project: string; avatar: string | null }
type Displays = Record<string, Display>

function readDisplays(storageKey: string): Displays {
  try {
    const stored = JSON.parse(window.localStorage.getItem(storageKey) ?? '{}') as Displays
    return Object.fromEntries(
      Object.entries(stored).filter(
        ([, entry]) =>
          typeof entry?.name === 'string' &&
          typeof entry.project === 'string' &&
          (entry.avatar === null ||
            (typeof entry.avatar === 'string' &&
              /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(entry.avatar)))
      )
    )
  } catch {
    return {}
  }
}

const useDisplayPreference = profilePreference(readDisplays)

export function useConversationDisplays(profile: string) {
  const storageKey = `orca-qq-conversations-v1-${profile}`
  const displays = useDisplayPreference(storageKey)

  const save = useCallback(
    (key: string, display: Display) => {
      const next = readDisplays(storageKey)
      if (display.name || display.project || display.avatar) {
        next[key] = display
      } else {
        delete next[key]
      }
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(next))
      } catch {
        return false
      }
      window.dispatchEvent(new StorageEvent('storage', { key: storageKey }))
      return true
    },
    [storageKey]
  )
  return { displays, save }
}
