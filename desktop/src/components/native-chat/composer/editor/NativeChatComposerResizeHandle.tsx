import { useRef, useState } from 'react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'

const MIN = 6
const DEFAULT = 14
const MAX = 30

/** Only the editor changes height. The dock still sets its upper limit in a short split. */
export function NativeChatComposerResizeHandle({
  controls
}: {
  controls: string
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const [height, setHeight] = useState(DEFAULT)
  const drag = useRef<{ y: number; height: number; pane: number } | null>(null)
  function resize(handle: HTMLElement, value: number | null): void {
    if (value === null) {
      handle.parentElement?.style.removeProperty('--qq-editor-height')
      setHeight(DEFAULT)
      return
    }
    const next = Math.min(MAX, Math.max(MIN, Math.round(value)))
    handle.parentElement?.style.setProperty('--qq-editor-height', `${next}cqh`)
    setHeight(next)
  }

  return (
    <div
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
          y: event.clientY,
          height: editor ? (editor.clientHeight * 100) / pane : height,
          pane
        }
      }}
      onPointerMove={(event) => {
        const start = drag.current
        if (start && event.currentTarget.hasPointerCapture(event.pointerId)) {
          resize(event.currentTarget, start.height + ((start.y - event.clientY) * 100) / start.pane)
        }
      }}
      onLostPointerCapture={() => {
        drag.current = null
      }}
      onDoubleClick={(event) => resize(event.currentTarget, null)}
      onKeyDown={(event) => {
        const keys: Record<string, number | null> = {
          ArrowUp: height + 2,
          ArrowDown: height - 2,
          Home: MIN,
          End: MAX,
          Enter: null
        }
        const next = keys[event.key]
        if (next !== undefined) {
          event.preventDefault()
          event.stopPropagation()
          resize(event.currentTarget, next)
        }
      }}
    />
  )
}
