import { useRef, useState } from 'react'
import { Columns2, Pin, PinOff, X } from 'lucide-react'
import { NativeChatCopyButton } from '@/components/native-chat/messages/actions/NativeChatCopyButton'
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger
} from '@/components/ui/dialog'
import { useQQProfileId } from './appearance'
import { QQNumber } from './QQNumber'
import { removeReplyPin, replyPinKey, useReplyPins } from './qq-reply-pins'

export function QQReplyTray() {
  const profile = useQQProfileId()
  return <ReplyTray key={profile} storageKey={replyPinKey(profile)} />
}

function ReplyTray({ storageKey }: { storageKey: string }) {
  const pins = useReplyPins(storageKey)
  return pins.length ? <PopulatedReplyTray storageKey={storageKey} pins={pins} /> : null
}

function PopulatedReplyTray({ storageKey, pins }: { storageKey: string; pins: ReturnType<typeof useReplyPins> }) {
  const [open, setOpen] = useState(false)
  const [left, setLeft] = useState('')
  const [right, setRight] = useState('')
  const firstSelect = useRef<HTMLSelectElement>(null)
  const secondSelect = useRef<HTMLSelectElement>(null)
  const first = pins.find((pin) => pin.id === left) ?? pins.find((pin) => pin.id !== right) ?? pins[0]
  const last = pins.find((pin) => pin.id === right && pin !== first)
    ?? pins.find((pin) => pin !== first)
  if (!first) return null
  function remove(side: string, id: string) {
    // Keep the opposite column in place when another snapshot can fill the gap.
    if (last && pins.length > 2 && side === '左侧') setRight(last.id)
    const focus = side === '右侧' && pins.length > 2 ? secondSelect : firstSelect
    focus.current?.focus()
    removeReplyPin(storageKey, id)
  }
  return (
    <div className="qq-reply-tray" aria-label="对照托盘">
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <button type="button" className="qq-tray-trigger">
            <Columns2 size={14} /> 对照托盘 <QQNumber value={pins.length} />
          </button>
        </DialogTrigger>
        {open && (
          <DialogContent className="qq-reply-dialog">
            <DialogHeader>
              <DialogTitle>并排对照</DialogTitle>
              <DialogDescription>选择已固定的回复，复制时保留原文与代码格式。</DialogDescription>
            </DialogHeader>
            <div className="qq-reply-compare" data-single={!last || undefined}>
              {([['左侧', first, last, setLeft], ['右侧', last, first, setRight]] as const).map(
                ([side, pin, other, select]) => pin && (
                  <section key={side}>
                    <div className="qq-compare-actions">
                      <select
                        ref={side === '左侧' ? firstSelect : secondSelect}
                        value={pin.id}
                        aria-label={side + '回复'}
                        onChange={(event) => select(event.target.value)}
                      >
                        {pins.map((entry, index) => (
                          <option key={entry.id} value={entry.id} disabled={entry === other}>
                            {index + 1}. {entry.label} · {entry.text.trim().slice(0, 32)}
                          </option>
                        ))}
                      </select>
                      <NativeChatCopyButton key={pin.id} text={pin.text} label={'复制' + side + '快照'} />
                      <button type="button" aria-label={'移除' + side + '快照'} title="移出对照托盘"
                        onClick={() => remove(side, pin.id)}>
                        <PinOff size={14} />
                      </button>
                    </div>
                    <pre key={pin.id} tabIndex={0} aria-label={side + '原文'}>
                      {pin.text}{pin.clipped ? '\n\n[… 快照已截断]' : ''}
                    </pre>
                  </section>
                )
              )}
            </div>
          </DialogContent>
        )}
      </Dialog>
      <div className="qq-tray-pins">
        {pins.map((pin) => (
          <span key={pin.id} title={pin.label + '\n' + pin.text.slice(0, 120)}>
            <Pin size={11} />
            <button type="button" className="qq-open-pin" onClick={() => {
              if (pin === last) setRight(first.id)
              setLeft(pin.id)
              setOpen(true)
            }}>{pin.label}</button>
            <button type="button" aria-label={`移除 ${pin.label}`} onClick={() => removeReplyPin(storageKey, pin.id)}>
              <X size={12} />
            </button>
          </span>
        ))}
      </div>
    </div>
  )
}
