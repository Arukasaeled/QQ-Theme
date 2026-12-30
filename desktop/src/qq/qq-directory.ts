export type QQDirectoryMode = 'contacts' | 'sessions' | 'topics'
export const QQ_DIRECTORY_OPEN = 'orca-qq-directory-open'

// The palette is a sibling of the workspace shell. Hand off after its modal closes.
export function openQQDirectory(mode: QQDirectoryMode, contactId?: string) {
  queueMicrotask(() => window.dispatchEvent(new CustomEvent(QQ_DIRECTORY_OPEN, {
    detail: { mode, contactId }
  })))
}

export type QQDirectoryRequest = { mode: QQDirectoryMode; contactId?: string }
