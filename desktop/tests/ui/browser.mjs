import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import versions from '../../versions.json' with { type: 'json' }
import { checkSpaces } from './spaces.mjs'
import { checkConversation, checkSettings, checkFeedback, checkTranscript, checkComposer } from './scenes.mjs'

const here = import.meta.dirname
if (!process.env.ORCA_CHECKOUT) throw Error('Set ORCA_CHECKOUT to the patched Orca checkout (docs/BUILD.md)')
const source = path.resolve(process.env.ORCA_CHECKOUT)
const shots = process.env.QQ_SCREEN_DIR && path.resolve(process.env.QQ_SCREEN_DIR)
const require = createRequire(path.join(source, 'package.json'))
const { chromium } = require('playwright-core')
const { createServer } = await import(pathToFileURL(require.resolve('vite')))
process.chdir(source)
assert.equal(execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), versions.commit)
for (const name of await readdir(path.join(here, '../../src/qq'), { withFileTypes: true })) {
  if (!name.isFile()) continue
  const current = await readFile(path.join(here, '../../src/qq', name.name), 'utf8')
  const overlay = await readFile(path.join('src/renderer/src/qq', name.name), 'utf8')
  assert.equal(current.replaceAll('\r', ''), overlay.replaceAll('\r', ''), 'Refresh the QQ overlay: ' + name.name)
}

// Use the pinned explorer's React context, host CSS, store and fixture APIs. Only the
// fixture bodies change in memory. The checkout and production components stay untouched.
const plugin = {
  name: 'qq-desktop-fixtures', enforce: 'pre',
  async load(id) {
    if (id.endsWith('/NativeChatTranscriptRhythm.fixture.tsx')) {
      return readFile(path.join(here, 'desktop.fixture.tsx'), 'utf8')
    }
    if (id.endsWith('/ComposerSurroundings.fixture.tsx')) {
      const code = await readFile(id, 'utf8')
      assert.ok(code.includes('<div style={{ width }}>') && code.includes('</UsageLimitFixtureProviders>'))
      return "import {QQChatLayoutContext} from '@/qq/qq-chat-layout'\nimport '@/qq/layout.css'\n" +
        code.replace('<div style={{ width }}>', '<div id="sample" data-qq-chat="" style={{ width }}><QQChatLayoutContext value={true}>')
          .replace('</UsageLimitFixtureProviders>', '</UsageLimitFixtureProviders></QQChatLayoutContext>')
    }
    if (id.endsWith('/worker-dock-stack-fixture.tsx')) {
      const code = await readFile(id, 'utf8')
      assert.ok(code.includes('isWorking={false}'))
      return code.replace('isWorking={false}', 'isWorking={true} onStop={()=>{}}')
    }
  }
}
const editor = (await readdir('node_modules')).filter((dep) => dep.startsWith('prosemirror-'))
const server = await createServer({
  configFile: 'config/vite.fixtures.config.ts', logLevel: 'error',
  resolve: { dedupe: [...editor, '@tiptap/core', '@tiptap/pm'] },
  server: { host: '127.0.0.1', port: 0, open: false, hmr: false }, plugins: [plugin]
})
let browser
try {
  await server.listen()
  browser = await chromium.launch({ channel: 'chrome', headless: true, ignoreDefaultArgs: ['--hide-scrollbars'] })
  const errors = []
  const page = await browser.newPage({ viewport: { width: 1000, height: 1100 }, locale: 'zh-CN', reducedMotion: 'reduce' })
  page.setDefaultTimeout(10000)
  page.on('pageerror', (e) => { errors.push(e.message); console.error(e.message.slice(0, 450)) })
  page.on('console', (m) => { if (m.type() === 'error') console.error(m.text().slice(0, 350)) })
  await page.goto(server.resolvedUrls.local[0] + 'fixtures.html?worker=1', { waitUntil: 'commit', timeout: 90000 })
  await page.waitForFunction(() => !!window.__orcaComponentFixtureHost, null, { timeout: 100000 })

  const render = async (scene, width, theme = 'light') => {
    const fixture = scene.startsWith('composer:') ? 'native-chat/composer/ComposerSurroundings:' + scene.slice(9)
      : 'native-chat/viewport/virtualization/NativeChatTranscriptRhythm:workedTurnFolded'
    await page.evaluate(([scene, width, theme, fixture]) => {
      window.scene = scene
      window.sampleWidth = width
      window.__orcaComponentFixtureHost.render(fixture, theme)
    }, [scene, width, theme, fixture])
    await page.waitForFunction(() => ['ready', 'error'].includes(document.documentElement.dataset.fixtureState),
      null, { timeout: 90000 })
    assert.equal(await page.evaluate(() => document.documentElement.dataset.fixtureError), undefined)
    await page.locator('#sample').waitFor()
  }
  const shot = async (name, selector = '#sample') => {
    if (shots) await page.locator(selector).screenshot({ path: path.join(shots, name + '.png'), animations: 'disabled' })
  }
  const cases = [checkSettings, checkFeedback, checkConversation, checkTranscript, checkComposer, checkSpaces]
    .filter((test) => !process.argv[2] || process.argv[2] === test.name)
  if (process.argv[2] === 'checkCommunity') cases.push((await import('./community.mjs')).checkCommunity)
  assert.ok(cases.length, 'Unknown browser scene')
  for (const test of cases) {
    try {
      await test({ page, render, shot })
    } catch (error) {
      console.error(test.name, error)
      errors.push(test.name)
    }
  }
  assert.deepEqual(errors, [])
  console.log('PASS browser fixtures, no page errors')
} finally {
  await browser?.close()
  await server.close()
}
