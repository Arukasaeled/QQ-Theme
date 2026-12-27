import { useCallback, useSyncExternalStore } from 'react'

// Retained panes share one parsed copy of a profile's preferences and cropped avatars.
export function profilePreference<T>(load: (key: string) => T) {
  const snapshots = new Map<string, T>()
  const subscriptions = new Map<string, Set<() => void>>()
  function onStorage(event: StorageEvent) {
    for (const [key, listeners] of subscriptions) {
      if (event.key === null || key === event.key) {
        snapshots.set(key, load(key))
        for (const listener of listeners) {
          listener()
        }
      }
    }
  }
  return function usePreference(key: string) {
    const read = useCallback((): T => {
      const existing = snapshots.get(key)
      if (existing !== undefined) {
        return existing
      }
      const value = load(key)
      snapshots.set(key, value)
      return value
    }, [key])
    const subscribe = useCallback(
      (listener: () => void) => {
        const listeners = subscriptions.get(key) ?? new Set<() => void>()
        listeners.add(listener)
        subscriptions.set(key, listeners)
        window.addEventListener('storage', onStorage)
        return () => {
          listeners.delete(listener)
          if (!listeners.size) {
            subscriptions.delete(key)
            snapshots.delete(key)
          }
          if (!subscriptions.size) {
            window.removeEventListener('storage', onStorage)
          }
        }
      },
      [key]
    )
    return useSyncExternalStore(subscribe, read, read)
  }
}
