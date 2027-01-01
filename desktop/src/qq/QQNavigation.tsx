import { lazy, Suspense, createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Bell, Ellipsis, FolderTree, History, LayoutDashboard, MessageCircle, Settings, Star, UsersRound } from 'lucide-react'
import { activateListRailItem } from '@/components/app-rail/app-rail-navigation'
import {
  activateRailDestination,
  selectShownRailDestinationsKey,
  shownRailDestinationsFromKey,
  type AppRailDestinationId
} from '@/components/app-rail/app-rail-destinations'
import { WORKSPACE_LIST_REGION_ID } from '@/components/app-rail/app-rail-layout'
import { toggleAgentDashboardFromWindowShortcut } from '@/app-shell/app-commands/workspace-shortcut-ipc-bridge'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { appStoreActions } from '@/store/actions'
import { useAppStore } from '@/store'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { getEffectiveKeybindingsForAction } from '../../../shared/keybindings/effective'
import { getShortcutPlatform } from '@/lib/keyboard/shortcut-platform'
import { QQChatLayoutContext } from './qq-chat-layout'
import { useRailPhysics } from './physical'
import { useQQScrollbars } from './use-qq-scrollbars'
import { useQQProfileId } from './appearance'
import { openQQDirectory, QQ_DIRECTORY_OPEN, type QQDirectoryRequest } from './qq-directory'
import type { ConversationFilter } from './use-conversation-list'

import { SocialHub, FriendsButton, MomentsButton } from './SocialHub'
import { spaceEvent, type SpaceRequest } from './workspaces'
const QQSpaces = lazy(() => import('./QQSpaces').then(({ QQSpaces }) => ({ default: QQSpaces })))
const QQPeople = lazy(() => import('./QQPeople').then(({ QQPeople }) => ({ default: QQPeople })))

type View = { projects: boolean; filter: ConversationFilter }
const initial: View = { projects: false, filter: 'all' }
type Navigation = View & { select: (view: Partial<View>) => void }
const NavigationContext = createContext<Navigation>({ ...initial, select: () => {} })

export function QQNavigationProvider({ children }: { children: ReactNode }) {
  const qqChat = useContext(QQChatLayoutContext)
  useQQScrollbars(qqChat)
  useRailPhysics(qqChat)
  // Main normally intercepts the shortcut. Handle keys forwarded to the chat renderer
  // without taking Ctrl+K from terminals, Markdown link editors or a remapped command.
  useEffect(() => {
    if (!qqChat) return
    function openPalette(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || event.isComposing || event.keyCode === 229 ||
        !event.ctrlKey || event.altKey || event.shiftKey || event.metaKey || event.code !== 'KeyK') return
      const target = event.target
      if (!(target instanceof Element) || !target.closest('[data-native-chat-root], .qq-conversations, .qq-navigation, .qq-workspace-drawer') ||
        target.closest('.rich-markdown-editor, [role=dialog], [role=menu], .xterm')) return
      const state = useAppStore.getState()
      if (state.activeModal !== 'none') return
      const bindings = getEffectiveKeybindingsForAction('worktree.palette', getShortcutPlatform(), state.keybindings)
      if (!bindings.some((key) => key === 'Ctrl+K' || (key === 'Mod+K' && getShortcutPlatform() !== 'darwin'))) return
      event.preventDefault()
      event.stopPropagation()
      state.openModal('worktree-palette')
    }
    window.addEventListener('keydown', openPalette, true)
    return () => window.removeEventListener('keydown', openPalette, true)
  }, [qqChat])
  const profile = useQQProfileId()
  const [space, setSpace] = useState<SpaceRequest>()
  useEffect(() => {
    setSpace(undefined)
    if (!qqChat) return
    const open = (e: Event) => setSpace((e as CustomEvent<SpaceRequest>).detail)
    window.addEventListener(spaceEvent, open)
    return () => window.removeEventListener(spaceEvent, open)
  }, [profile, qqChat])
  const [directory, setDirectory] = useState<QQDirectoryRequest | null>(null)
  useEffect(() => {
    setDirectory(null)
    if (!qqChat) return undefined
    const open = (event: Event) => setDirectory((event as CustomEvent<QQDirectoryRequest>).detail)
    window.addEventListener(QQ_DIRECTORY_OPEN, open)
    return () => window.removeEventListener(QQ_DIRECTORY_OPEN, open)
  }, [profile, qqChat])
  const [views, setViews] = useState<Record<string, View>>({})
  const view = views[profile] ?? initial
  const select = useCallback((patch: Partial<View>) => {
    setViews((current) => {
      const previous = current[profile] ?? initial
      const next = { ...previous, ...patch }
      if (next.projects === previous.projects && next.filter === previous.filter) return current
      return { ...current, [profile]: next }
    })
  }, [profile])
  const value = useMemo(() => ({ ...view, select }), [view, select])
  return (
    <NavigationContext value={value}>
      <SocialHub profile={profile} enabledHere={qqChat}>{children}</SocialHub>
      {qqChat && space && <Suspense fallback={null}>
        <QQSpaces key={profile} profile={profile} request={space} close={() => setSpace(undefined)} />
      </Suspense>}
      {qqChat && directory && (
        <Suspense fallback={null}>
          <QQPeople
            key={profile}
            request={directory}
            profile={profile}
            onClose={() => setDirectory(null)}
            onShowProjects={() => {
              select({ projects: true, filter: 'all' })
              appStoreActions.setSidebarBody('workspaces')
              appStoreActions.setSidebarOpen(true)
            }}
            onShowActivity={() => activateListRailItem(useAppStore, 'activity')}
          />
        </Suspense>
      )}
    </NavigationContext>
  )
}

export const useQQNavigation = () => useContext(NavigationContext)

const names: Record<AppRailDestinationId, string> = {
  tasks: '任务',
  automations: '自动化',
  artifacts: '成果',
  skills: '技能',
  plugins: '插件',
  mobile: '移动端'
}

export function QQNavigationRail({ listVisible }: { listVisible: boolean }) {
  const { projects, filter, select } = useQQNavigation()
  const activity = useAppStoreKey('sidebarBody', (body) => body === 'agents')
  const shown = useAppStore(selectShownRailDestinationsKey)
  const dashboard = useAppStoreKey('settings', (settings) => settings?.experimentalAgentDashboardPopout === true)
  const current = activity || !listVisible ? undefined : projects ? 'projects' : filter === 'favorites' ? 'favorites' : 'chat'
  const selectView = (next: View, key: typeof current, toggle = true) => {
    select(next)
    if (activity) appStoreActions.setSidebarBody('workspaces')
    appStoreActions.setSidebarOpen(!(toggle && current === key))
  }
  return (
    <nav className="qq-navigation" aria-label="QQ 导航">
      <Button variant="ghost" size="icon-sm" aria-label="会话" title="会话"
        aria-current={current === 'chat' ? 'page' : undefined}
        aria-controls={listVisible ? WORKSPACE_LIST_REGION_ID : undefined}
        onClick={() => selectView(initial, 'chat')}>
        <MessageCircle />
      </Button>
      <FriendsButton />
      <MomentsButton />
      <Button variant="ghost" size="icon-sm" aria-label="联系人" title="智能体联系人"
        aria-haspopup="dialog" onClick={() => openQQDirectory('contacts')}>
        <UsersRound />
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label="收藏会话" title="收藏会话"
        aria-current={current === 'favorites' ? 'page' : undefined}
        aria-controls={listVisible ? WORKSPACE_LIST_REGION_ID : undefined}
        onClick={() => selectView({ projects: false, filter: 'favorites' }, 'favorites')}>
        <Star />
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label="切换工作区" title="切换工作区"
        aria-current={current === 'projects' ? 'page' : undefined}
        aria-controls={listVisible ? WORKSPACE_LIST_REGION_ID : undefined}
        onClick={() => selectView({ projects: true, filter: 'all' }, 'projects')}>
        <FolderTree />
      </Button>
      <div className="qq-navigation-spacer" />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label="更多导航" title="更多导航">
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="right" align="end" sideOffset={7} aria-label="更多导航">
          <DropdownMenuItem onSelect={() => activateListRailItem(useAppStore, 'activity')}>
            <Bell />
            智能体动态
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={appStoreActions.showAiVaultSearch}>
            <History />
            全局历史搜索
          </DropdownMenuItem>
          {dashboard && (
            <DropdownMenuItem onSelect={toggleAgentDashboardFromWindowShortcut}>
              <LayoutDashboard />
              任务仪表盘
            </DropdownMenuItem>
          )}
          {shownRailDestinationsFromKey(shown).map((id) => (
            <DropdownMenuItem key={id} onSelect={() => activateRailDestination(id)}>
              {names[id]}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <Button variant="ghost" size="icon-sm" aria-label="设置" title="设置"
        onClick={() => appStoreActions.openSettingsPage()}>
        <Settings />
      </Button>
    </nav>
  )
}
