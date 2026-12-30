import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { registerHooks } from 'node:module'
import test from 'node:test'

const overlay = new URL('../src/qq/', import.meta.url)
const source = (file) => readFileSync(new URL(file, overlay), 'utf8')

test('ownership and window policy imports stay at the QQ host boundary', () => {
  for (const file of readdirSync(overlay).filter((name) => /\.tsx?$/.test(name))) {
    assert.doesNotMatch(source(file),
      /from ['"]@\/(?:lib\/workspace\/ownership\/|runtime\/native-chat\/session-ownership\/|runtime\/workspace-layout\/intents\/layout-owner-pending-tabs|app-shell\/platform\/web-client-location)/,
      file)
  }
})

test('the host keeps its original editor, composition handlers and workspace prop types', () => {
  const patch = source('../../patches/02-chat.patch')
  const editor = patch.split(/^diff --git /m).find((section) => section.startsWith('a/') &&
    section.split('\n')[0].includes('/editor/NativeChatComposerField.tsx'))
  assert.match(editor, /\+ +<QQComposerSlot /)
  assert.doesNotMatch(editor, /^[+-] +(?:<NativeChatPromptEditor|onComposition|onKeyDown|onSend|initialValue|isComposing)/m)
  assert.doesNotMatch(patch, /^diff --git .+\/(?:native-chat-composer-field-props\.ts|NativeChatComposerPane\.tsx) /m)
})

test('the shell, sidebar and palette fall back together outside desktop workspaces', async (t) => {
  const state = globalThis.__qqShell = { web: false, kind: 'main' }
  globalThis.window = { api: { runtime: { call() {} } } }
  const hooks = registerHooks({
    resolve(specifier, context, resolve) {
      const mocks = {
        '@/app-shell/platform/web-client-location': 'export const isWebClientLocation = () => globalThis.__qqShell.web',
        '@/lib/workspace/ownership/window-ownership-identity':
          'export const isMainWindow = () => globalThis.__qqShell.kind === "main", isTabWindow = () => globalThis.__qqShell.kind === "tab"'
      }
      if (Object.hasOwn(mocks, specifier)) {
        return { url: 'data:text/javascript,' + encodeURIComponent(mocks[specifier]), shortCircuit: true }
      }
      return resolve(specifier, context)
    }
  })
  t.after(() => { hooks.deregister(); delete globalThis.window; delete globalThis.__qqShell })
  const { qqWorkspaceLayout } = await import('../src/qq/host/workspace.ts')
  const native = { qqChat: false, qqChrome: false, qqPopup: false }
  assert.deepEqual(qqWorkspaceLayout('terminal'), { ...native, qqChat: true, qqChrome: true })
  assert.deepEqual(qqWorkspaceLayout('activity'), native)
  state.kind = 'tab'
  assert.deepEqual(qqWorkspaceLayout('terminal'), { ...native, qqChat: true, qqPopup: true })
  state.kind = 'secondary'
  assert.deepEqual(qqWorkspaceLayout('terminal'), { ...native, qqChat: true })
  state.web = true
  assert.deepEqual(qqWorkspaceLayout('terminal'), native)
  state.web = false
  state.kind = 'main'
  delete window.api.runtime
  assert.deepEqual(qqWorkspaceLayout('terminal'), native)
})

test('window transfer checks ownership and only makes one native claim, even without compact support', async (t) => {
  const row = { workspaceId: 'worktree', hostId: 'host', kind: 'chat' }
  const fixture = globalThis.__qqTransfer = {
    tab: { worktreeId: 'worktree', id: 'tab', groupId: 'group' },
    workspace: { workspaceKey: 'worktree', hostId: 'host' },
    host: 'host', pending: false, hydrated: true, owned: true, movable: true,
    calls: []
  }
  globalThis.window = { api: { runtime: { call() {} } } }
  const mocks = {
    './conversation-actions': 'export const currentTab = () => f.tab',
    './host/ownership': [
      'export const getResolvedExecutionHostIdForWorktree = () => f.host',
      'export const isPendingTab = () => f.pending',
      'export const hasWindowOwnershipSnapshotHydrated = () => f.hydrated',
      'export const isTabOwnedByThisWindow = () => f.owned'
    ].join('\n'),
    '@/store': 'export const useAppStore = { getState: () => ({ groupsByWorktree: { worktree: [{ id: "group", tabOrder: ["tab"] }] } }) }',
    '@/components/tab-bar/pane-actions/tab-window-menu-model':
      'export const findMovableTabOrGroup = () => ({ canMoveToNewWindow: f.movable, workspace: f.workspace })',
    '@/lib/workspace/ownership/tab-window-moves': [
      'export function moveTabToNewWindow(workspace, tab, point) {',
      '  f.calls.push({ workspace, tab, point })',
      '  if (f.fail) throw Error("RPC failed")',
      '  return Promise.resolve({ ok: true })',
      '}'
    ].join('\n')
  }
  const hooks = registerHooks({
    resolve(specifier, context, resolve) {
      if (specifier === './host/window-transfer') return resolve(specifier + '.ts', context)
      if (Object.hasOwn(mocks, specifier)) {
        const code = 'const f = globalThis.__qqTransfer\n' + mocks[specifier]
        return { url: 'data:text/javascript,' + encodeURIComponent(code), shortCircuit: true }
      }
      return resolve(specifier, context)
    }
  })
  t.after(() => { hooks.deregister(); delete globalThis.window; delete globalThis.__qqTransfer })
  const { conversationWindowTransferState, moveConversationToNewWindow } =
    await import('../src/qq/conversation-layout-actions.ts')
  const point = { x: 7, y: -30 }
  assert.deepEqual(conversationWindowTransferState(row), { ready: true })
  assert.equal(await moveConversationToNewWindow(row, 'compact', point), undefined)
  assert.equal(await moveConversationToNewWindow(row, 'native', { x: Infinity, y: 0 }), undefined)
  assert.deepEqual(fixture.calls, [
    { workspace: fixture.workspace, tab: 'tab', point },
    { workspace: fixture.workspace, tab: 'tab', point: undefined }
  ])
  for (const [key, value] of [
    ['host', 'other'], ['hydrated', false], ['owned', false], ['movable', false],
    ['pending', true], ['tab', undefined], ['workspace', { hostId: 'other' }]
  ]) {
    const previous = fixture[key]
    fixture[key] = value
    assert.equal(conversationWindowTransferState(row).ready, false, key)
    assert.ok(await moveConversationToNewWindow(row, 'compact'), key)
    fixture[key] = previous
  }
  assert.equal(fixture.calls.length, 2)
  fixture.fail = true
  assert.ok(await moveConversationToNewWindow(row, 'compact'))
  assert.equal(fixture.calls.length, 3)
  delete window.api.runtime
  assert.match(conversationWindowTransferState(row).reason, /无法使用会话转移/)
})
