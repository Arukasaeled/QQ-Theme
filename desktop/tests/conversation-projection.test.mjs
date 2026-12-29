import assert from 'node:assert/strict'
import test from 'node:test'
import { conversationNamingTab, projectConversationBot } from '../src/qq/conversation-projection.ts'

const row = {
  kind: 'chat', hostId: 'runtime:other', workspaceId: 'workspace', tabId: 'tab', sessionId: 'session',
  chatTitleAgent: 'claude', chatCustomTitle: 'Custom title'
}

test('a bot row keeps avatar inputs and qualified identity', () => {
  const bot = {
    id: 'bot', hostId: 'runtime:other', folderWorkspaceId: 'workspace', chatSessionId: 'session',
    name: 'A bot', avatar: '😄', avatarColor: '#123456', avatarOutfit: 'tie',
    shareViewer: { accountId: 'account' }, members: ['account']
  }
  const projected = projectConversationBot(bot)
  assert.deepEqual(projected, {
    id: 'bot', hostId: 'runtime:other', folderWorkspaceId: 'workspace', chatSessionId: 'session',
    name: 'A bot', avatar: '😄', avatarColor: '#123456', avatarOutfit: 'tie', shareViewer: true
  })
  assert.strictEqual(projectConversationBot(bot), projected)
  assert.equal(projectConversationBot({ ...bot, shareViewer: undefined }).shareViewer, false)
})

test('the chat naming adapter passes the known host, session and title inputs', () => {
  assert.deepEqual(conversationNamingTab(row), {
    entityId: 'session', worktreeId: 'workspace', executionHostId: 'runtime:other',
    agentSessionAgent: 'claude', customLabel: 'Custom title'
  })
  assert.equal(conversationNamingTab({ ...row, chatCustomTitle: undefined }).customLabel, null)
})

test('rows without a regular open chat do not subscribe to staged chat naming', () => {
  for (const fields of [
    { kind: 'terminal' }, { kind: 'bot' }, { room: true }, { bot: { id: 'bot' } },
    { tabId: undefined }, { sessionId: undefined }
  ]) {
    assert.equal(conversationNamingTab({ ...row, ...fields }), undefined)
  }
})
