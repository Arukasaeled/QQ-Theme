import { toast } from 'sonner'
import { useRef, useState } from 'react'
import { Camera, MessagesSquare } from 'lucide-react'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { BotAvatar } from '@/components/bots/avatars/BotAvatar'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { AGENT_SESSION_CONVERSATION_NAME_MAX_LENGTH } from '../../../shared/agent-session/conversation-naming/agent-session-conversation-name'
import type { Conversation } from './conversation-service'
import { cropAvatar } from './qq-avatar'
import { contactOf } from './qq-contacts'

import type { Display } from './conversation-displays'

const defaults: Display = { name: '', project: '', avatar: null }

export type ConversationDisplayProps = {
  row: Conversation
  display?: Display
  save: (key: string, display: Display) => boolean
}

export function ConversationAvatar({ row, avatar }: { row: Conversation; avatar?: string | null }) {
  return (
    <span className="qq-conversation-avatar" aria-hidden>
      {avatar ? (
        <img src={avatar} alt="" draggable={false} loading="lazy" decoding="async" />
      ) : row.bot ? (
        <BotAvatar bot={row.bot} className="size-full rounded-full" />
      ) : row.room ? (
        <MessagesSquare className="size-5" />
      ) : (
        <AgentIcon agent={row.agent} size={24} />
      )}
    </span>
  )
}

export function ConversationEditor({
  row,
  display,
  save,
  mode,
  trigger,
  onDismiss
}: ConversationDisplayProps & {
  mode: 'rename' | 'display'
  trigger: React.RefObject<HTMLButtonElement | null>
  onDismiss: () => void
}) {
  const rename = mode === 'rename'
  const contactId = contactOf(row)
  const [title, setTitle] = useState(row.title)
  const [draft, setDraft] = useState(display ?? defaults)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)

  async function chooseAvatar(file: File) {
    setLoading(true)
    setError('')
    try {
      const avatar = await cropAvatar(file)
      setDraft((current) => ({ ...current, avatar }))
    } catch (cause) {
      setError(
        cause instanceof Error && !(cause instanceof DOMException)
          ? cause.message
          : '无法读取图片，请换一张。'
      )
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          onDismiss()
        }
      }}
    >
      <DialogContent
        size="form"
        scrollable
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          trigger.current?.focus()
        }}
      >
        <DialogHeader>
          <DialogTitle>{rename ? '重命名会话' : '自定义显示'}</DialogTitle>
          <DialogDescription>
            {rename
              ? row.kind === 'terminal'
                ? '留空可恢复终端的默认标题。'
                : '留空可撤销本次打开会话列表后对标题的修改。'
              : contactId
                ? '头像、显示名和项目别名用于这位联系人的所有会话。会话标题和实际路径保持不变。'
                : '头像和显示名同步到会话列表、标题与聊天消息。实际项目路径保持不变。'}
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid min-w-0 gap-3"
          onSubmit={(event) => {
            event.preventDefault()
            if (loading) {
              return
            }
            if (rename) {
              row.rename?.(title.trim())
            } else if (
              !save(contactId ?? row.key, { ...draft, name: draft.name.trim(), project: draft.project.trim() })
            ) {
              setError('无法保存，请检查本地存储空间。')
              return
            }
            if (!rename) toast.success('会话外观已保存', { id: 'qq-contact' })
            onDismiss()
          }}
        >
          {rename ? (
            <Input
              aria-label="会话标题"
              value={title}
              maxLength={AGENT_SESSION_CONVERSATION_NAME_MAX_LENGTH}
              onFocus={(event) => event.target.select()}
              onChange={(event) => setTitle(event.target.value)}
            />
          ) : (
            <>
              <label className="grid gap-1 text-xs">
                智能体显示名
                <Input
                  value={draft.name}
                  placeholder={row.name}
                  maxLength={64}
                  onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                />
              </label>
              <label className="grid min-w-0 gap-1 text-xs">
                项目显示别名
                <Input
                  value={draft.project}
                  placeholder={row.root || '未指定目录'}
                  title={row.root}
                  maxLength={120}
                  onChange={(event) => setDraft({ ...draft, project: event.target.value })}
                />
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <span className="qq-avatar-preview" key={draft.avatar ? 'custom' : 'default'}>
                  <ConversationAvatar row={row} avatar={draft.avatar} />
                </span>
                <input
                  type="file"
                  ref={fileInput}
                  hidden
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
                  size="sm"
                  variant="outline"
                  disabled={loading}
                  onClick={() => fileInput.current?.click()}
                >
                  <Camera />
                  更换头像
                </Button>
                {draft.avatar && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={loading}
                    onClick={() => setDraft({ ...draft, avatar: null })}
                  >
                    还原头像
                  </Button>
                )}
              </div>
            </>
          )}
          {error && (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}
          <DialogFooter
            start={
              !rename && (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={loading}
                  onClick={() => {
                    setDraft(defaults)
                    setError('')
                  }}
                >
                  全部还原
                </Button>
              )
            }
          >
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                取消
              </Button>
            </DialogClose>
            <Button type="submit" disabled={loading}>
              保存
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
