import { useLayoutEffect, useRef, useState } from 'react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { useAppStoreKey } from '@/store/use-app-store-keys'

const MIN = 6
const DEFAULT = 14
const MAX = 30

function readHeight(key: string): number | null {
  try {
    const value = Number(window.localStorage.getItem(key))
    return Number.isInteger(value) && value >= MIN && value <= MAX ? value : null
  } catch {
    return null
  }
}

function saveHeight(key: string, value: number | null): void {
  try {
    if (value === null) {
      window.localStorage.removeItem(key)
    } else {
      window.localStorage.setItem(key, String(value))
    }
  } catch {
    // An unavailable store must not interrupt the current drag.
    console.warn('Could not save the QQ chat composer height')
  }
}

type Drag = { pointerId: number; y: number; height: number; pane: number; next?: number }

/** Only the editor changes height. The dock still sets its upper limit in a short split. */
export function NativeChatComposerResizeHandle({
  controls
}: {
  controls: string
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const profile = useAppStoreKey('activeOrcaProfileId') || 'local-default'
  const inWorkspace = useAppStoreKey('activeView', (view) => view === 'terminal')
  const storageKey = `orca-qq-composer-height-v1-${profile}`
  const handleRef = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState(DEFAULT)
  const drag = useRef<Drag | null>(null)

  function resize(handle: HTMLElement, value: number | null): void {
    if (value === null) {
      handle.parentElement?.style.removeProperty('--qq-editor-height')
      setHeight(DEFAULT)
      return
    }
    handle.parentElement?.style.setProperty('--qq-editor-height', `${value}cqh`)
    setHeight(value)
  }

  // Retained panes can switch workspace or profile without remounting the editor.
  useLayoutEffect(() => {
    const handle = handleRef.current
    if (!inWorkspace || !handle?.closest('[data-qq-workspace] [data-native-chat-root]')) {
      return
    }
    const card = handle.parentElement
    resize(handle, readHeight(storageKey))
    return () => {
      drag.current = null
      card?.style.removeProperty('--qq-editor-height')
    }
  }, [storageKey, inWorkspace])

  function commit(handle: HTMLElement, value: number | null): void {
    resize(handle, value)
    saveHeight(storageKey, value)
  }

  return (
    <div
      ref={handleRef}
      data-chat-composer-resize
      className="hidden touch-none select-none"
      role="separator"
      tabIndex={0}
      aria-label={t(
        'components.native-chat.composer.resize',
        locale.startsWith('zh') ? '调整输入框高度' : 'Resize message box'
      )}
      aria-controls={controls}
      aria-orientation="horizontal"
      aria-keyshortcuts="ArrowUp ArrowDown Home End Enter"
      aria-valuemin={MIN}
      aria-valuemax={MAX}
      aria-valuenow={height}
      aria-valuetext={`${height}%`}
      onPointerDown={(event) => {
        const handle = event.currentTarget
        const pane = handle.closest('[data-native-chat-root]')?.clientHeight
        if (event.button !== 0 || !event.isPrimary || !pane) {
          return
        }
        event.preventDefault()
        handle.setPointerCapture(event.pointerId)
        const editor = handle.ownerDocument.getElementById(controls)
        drag.current = {
          pointerId: event.pointerId,
          y: event.clientY,
          height: editor ? (editor.clientHeight * 100) / pane : height,
          pane
        }
      }}
      onPointerMove={(event) => {
        const start = drag.current
        if (
          start?.pointerId !== event.pointerId ||
          !event.currentTarget.hasPointerCapture(event.pointerId) ||
          (start.next === undefined && start.y === event.clientY)
        ) {
          return
        }
        const value = start.height + ((start.y - event.clientY) * 100) / start.pane
        const next = Math.min(MAX, Math.max(MIN, Math.round(value)))
        if (next !== start.next) {
          start.next = next
          resize(event.currentTarget, next)
        }
      }}
      onLostPointerCapture={(event) => {
        const start = drag.current
        if (start?.pointerId !== event.pointerId) {
          return
        }
        drag.current = null
        if (start.next !== undefined) {
          saveHeight(storageKey, start.next)
        }
      }}
      onDoubleClick={(event) => commit(event.currentTarget, null)}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) {
          return
        }
        const keys: Record<string, number | null> = {
          ArrowUp: Math.min(MAX, height + 2),
          ArrowDown: Math.max(MIN, height - 2),
          Home: MIN,
          End: MAX,
          Enter: null
        }
        const next = keys[event.key]
        if (next !== undefined) {
          event.preventDefault()
          event.stopPropagation()
          if (next !== height && !(event.repeat && next === null)) {
            commit(event.currentTarget, next)
          }
        }
      }}
    />
  )
}
