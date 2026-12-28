import { useLayoutEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { defaults, parseAppearance, type Appearance } from './appearance'

const format = 'qq-theme-appearance'
const version = 1
const preferenceKeys = new Set(Object.keys(defaults))
const originalKeys = ['accent', 'compact', 'sessions', 'motion', 'signature', 'navigation', 'themeButton']
const maxFileBytes = 16 * 1024

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function readAppearanceFile(text: string): Appearance {
  const file: unknown = JSON.parse(text)
  if (!isRecord(file) || file.format !== format || Object.keys(file).length !== 3) {
    throw new Error('请选择 QQ 外观导出的 JSON 文件')
  }
  if (file.version !== version) {
    throw new Error('不支持此 QQ 外观文件版本')
  }
  const { preferences } = file
  if (
    !isRecord(preferences) ||
    Object.keys(preferences).some((key) => !preferenceKeys.has(key)) ||
    !originalKeys.every((key) => Object.hasOwn(preferences, key))
  ) {
    throw new Error('QQ 外观文件中的布局选项与此版本不匹配')
  }
  return parseAppearance(preferences)
}

function downloadAppearance(value: Appearance) {
  const json = JSON.stringify({ format, version, preferences: parseAppearance(value) }, null, 2)
  const url = URL.createObjectURL(new Blob([json + '\n'], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'qq-appearance.json'
  try {
    link.click()
    toast('已发起外观文件下载', { id: 'qq-export' })
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}

export function QQAppearanceTransfer({
  value,
  update
}: {
  value: Appearance
  update: (preferences: Appearance) => boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const activeUpdate = useRef<typeof update | null>(null)
  const [importing, setImporting] = useState(false)

  useLayoutEffect(() => {
    activeUpdate.current = update
    return () => {
      activeUpdate.current = null
    }
  }, [update])

  async function importAppearance(file: File) {
    setImporting(true)
    try {
      if (file.size > maxFileBytes) {
        throw new Error('QQ 外观文件不能超过 16 KB')
      }
      const preferences = readAppearanceFile(await file.text())
      // The save callback changes when the active profile changes.
      if (activeUpdate.current === update && update(preferences)) {
        toast.success('已导入 QQ 外观')
      }
    } catch (error) {
      if (activeUpdate.current === update) {
        toast.error(
          error instanceof SyntaxError
            ? 'QQ 外观文件不是有效的 JSON'
            : error instanceof Error && !(error instanceof DOMException)
              ? error.message
              : '无法读取 QQ 外观文件'
        )
      }
    } finally {
      setImporting(false)
    }
  }

  return (
    <div className="grid gap-2 border-t pt-4">
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={importing}
          onClick={() => input.current?.click()}
        >
          {importing ? '正在导入…' : '导入 QQ 外观'}
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={() => downloadAppearance(value)}>
          导出 QQ 外观
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        导入会替换当前个人资料的 QQ 布局和强调色。文件不包含 Orca 设置或会话数据。
      </p>
      <input
        ref={input}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(event) => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (file) {
            void importAppearance(file)
          }
        }}
      />
    </div>
  )
}
