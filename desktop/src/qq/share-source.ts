import { toast } from 'sonner'
import { useAppStore } from '@/store'
import { LOCAL_EXECUTION_HOST_ID } from '../../../shared/execution-host/execution-host'
import type { Tab } from '../../../shared/workspace-layout/tab-groups/tab-types'
import { structuredAgentSessionOwnerForTab, structuredAgentSessionTargetForTab } from './host/ownership'
import { readNativeSessionShareMessages } from './host/native-session-share'
import { projectText } from './share-projection'
import { openSocial } from './social-client'

export function shareSession(tab: Tab, title: string, status: string) {
  const state = useAppStore.getState()
  const target = structuredAgentSessionTargetForTab(state, tab)
  if (!target || structuredAgentSessionOwnerForTab(state, tab) !== LOCAL_EXECUTION_HOST_ID || state.getTab(tab.id)?.entityId !== tab.entityId) { toast.error('会话已切换，请重新打开后共享'); return }
  const messages = readNativeSessionShareMessages(tab.entityId, target)
  const local = JSON.stringify([state.activeOrcaProfileId, tab.worktreeId, tab.entityId])
  openSocial({ source: { local, title, status, rows: projectText(messages) }, page: 'send' })
}
