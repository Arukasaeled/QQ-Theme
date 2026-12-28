import { useState } from 'react'
import { Columns2, Pin, X } from 'lucide-react'
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger
} from '@/components/ui/dialog'
import { useQQProfileId } from './appearance'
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
  const first = pins.find((pin) => pin.id === left) ?? pins[0]
  const last = pins.find((pin) => pin.id === right && pin !== first)
    ?? pins.find((pin) => pin !== first)
  if (!first) return null
  return (
    <div className="qq-reply-tray" aria-label="对照托盘">
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <button type="button" className="qq-tray-trigger">
            <Columns2 size={14} /> 对照托盘 <span>{pins.length}</span>
          </button>
        </DialogTrigger>
        {open && (
          <DialogContent className="qq-reply-dialog">
            <DialogHeader>
              <DialogTitle>并排对照</DialogTitle>
              <DialogDescription>选择已固定的回复。保留原文与代码格式。</DialogDescription>
            </DialogHeader>
            <div className="qq-reply-compare" data-single={!last || undefined}>
              {([['左侧', first, last, setLeft], ['右侧', last, first, setRight]] as const).map(
                ([side, pin, other, select]) => pin && (
                  <section key={side}>
                    <select
                      value={pin.id}
                      aria-label={side + '回复'}
                      onChange={(event) => select(event.target.value)}
                    >
                      {pins.map((entry, index) => (
                        <option key={entry.id} value={entry.id} disabled={entry === other}>
                          {index + 1}. {entry.label}
                        </option>
                      ))}
                    </select>
                    <pre tabIndex={0} aria-label={side + '原文'}>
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
          <span key={pin.id} title={pin.label}>
            <Pin size={11} />
            <span>{pin.label}</span>
            <button type="button" aria-label={`移除 ${pin.label}`} onClick={() => removeReplyPin(storageKey, pin.id)}>
              <X size={12} />
            </button>
          </span>
        ))}
      </div>
    </div>
  )
}
