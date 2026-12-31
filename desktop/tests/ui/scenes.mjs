import assert from 'node:assert/strict'

export async function checkSettings({ page, render, shot }) {
  const updates = page.locator('[data-qq-updates]')
  for (const [width, theme] of [[680, 'light'], [320, 'dark']]) {
    await render('settings', width, theme)
    await updates.waitFor()
    const text = await updates.innerText()
    assert.match(text, /当前组合[\s\S]+建议保留当前组合[\s\S]+Orca 官方稳定版[\s\S]+公开包兼容性待确认/)
    assert.equal(text.match(/上次查询成功/g)?.length, 1)
    assert.equal(await updates.evaluate((el) => el.scrollWidth - el.clientWidth), 0)
    await shot('updates-' + width, '[data-settings-group-card]')
    await updates.locator('summary').click()
    assert.ok((await updates.innerText()).includes('a'.repeat(40)))
    assert.equal(await updates.evaluate((el) => el.scrollWidth - el.clientWidth), 0)
    await page.evaluate(() => window.publishUpdate({ qq: { phase: 'failed', failure: 'offline' } }))
    await updates.getByRole('button', { name: '重试' }).waitFor()
    assert.ok((await updates.innerText()).includes('1.4.328'))
    assert.equal(await page.locator('[data-sonner-toast]').filter({ hasText: /Orca|QQ/ }).count(), 0)
    await page.evaluate(() => window.publishUpdate({ qq: { phase: 'checked', lastSuccess: {
      latest: '1.0.0-beta.8', comparison: 1, at: 1800000002000, builds: [{
        version: '1.4.328', commit: 'c'.repeat(40), electronVersion: '45.8.2', desktopVersion: '1.0.0-beta.8'
      }]
    } } }))
    await updates.getByText(/可搭配 QQ/).waitFor()
    assert.equal((await updates.innerText()).match(/上次查询成功/g)?.length, 2)
    assert.equal(await page.locator('[data-sonner-toast]').filter({ hasText: /Orca|QQ/ }).count(), 0)
    const trigger = page.locator('.qq-profile-trigger')
    const card = page.locator('.qq-profile-popover')
    await trigger.click()
    await card.getByText(/Orca Cloud · 未登录/).waitFor()
    const nickname = card.getByLabel('昵称')
    const motto = card.getByLabel('个性签名')
    await nickname.fill('名字'.repeat(16))
    await motto.fill('签名'.repeat(60))
    await card.getByRole('button', { name: '保存' }).click()
    await card.waitFor({ state: 'hidden' })
    assert.equal(await trigger.evaluate((el) => el === document.activeElement), true)
    await trigger.click()
    assert.equal(await motto.inputValue(), '签名'.repeat(60))
    assert.equal(await card.locator('.qq-profile-motto').count(), 0)
    for (const [state, label] of [['connected', '已连接'], ['reconnect-required', '需重新登录'], ['unconfigured', '当前构建未配置']]) {
      await page.evaluate((value) => window.showAuth(value), state)
      await card.getByText('Orca Cloud · ' + label).waitFor()
    }
    await page.locator('[data-qq-mobile-help]').getByText(/此入口未配置/).waitFor()
    const geometry = await card.evaluate((el) => {
      const rect = (selector) => el.querySelector(selector).getBoundingClientRect()
      const left = rect('section').left
      const right = rect('section').right
      const buttons = [...el.querySelectorAll('button')]
      return {
        aligned: ['h2', 'section p', 'section button', '.qq-avatar-preview', 'label', 'label input']
          .every((s) => Math.abs(rect(s).left - left) < 1) &&
          ['label input', 'button[type=submit]'].every((s) => Math.abs(rect(s).right - right) < 1),
        inset: left - el.getBoundingClientRect().left,
        overflow: el.scrollWidth - el.clientWidth,
        heights: [...new Set(buttons.map((b) => b.getBoundingClientRect().height))]
      }
    })
    assert.deepEqual(geometry, { aligned: true, inset: 17, overflow: 0, heights: [30] })
    await shot('profile-' + width, '.qq-profile-popover')
    await motto.fill('')
    await card.getByRole('button', { name: '保存' }).click()
    await card.waitFor({ state: 'hidden' })
    assert.equal(await trigger.locator('.qq-profile-motto').count(), 0)
    console.log('PASS updates, mobile help, profile alignment, long and empty fields, focus', width, theme)
  }
}

export async function checkConversation({ page, render, shot }) {
  const sidebar = '.qq-conversations > .scrollbar-sleek'
  const chat = '[data-qq-chat] [data-native-chat-scroll]'
  const color = (selector) => page.locator(selector).evaluate((el) => getComputedStyle(el).scrollbarColor)
  const hidden = 'rgba(0, 0, 0, 0) rgba(0, 0, 0, 0)'
  const geometry = () => page.evaluate(([a, b]) => [a, b].map((s) => {
    const el = document.querySelector(s)
    const child = el.querySelector('button > span, p').getBoundingClientRect()
    return [el.clientWidth, child.x, child.width, child.height]
  }), [sidebar, chat])
  const visible = async (selector) => {
    await page.locator(selector + '[data-scrolling=true]').waitFor()
    assert.notEqual(await color(selector), hidden)
  }
  const idle = async (selector) => {
    await page.locator(selector + '[data-scrolling=true]').waitFor({ state: 'detached' })
    await page.waitForFunction(([s, transparent]) => getComputedStyle(document.querySelector(s)).scrollbarColor === transparent,
      [selector, hidden])
  }
  const cdp = await page.context().newCDPSession(page)
  for (const [width, theme] of [[720, 'light'], [490, 'dark']]) {
    if (theme === 'dark') {
      await page.emulateMedia({ reducedMotion: 'no-preference' })
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 900, height: 900, deviceScaleFactor: 1.5, mobile: false })
    }
    await render('contacts', width, theme)
    await page.locator('.qq-conversation-row strong').first().waitFor()
    await page.getByText('本机改名').click()
    const renamed = page.locator('.qq-conversation-row strong').filter({ hasText: '小程' })
    await renamed.first().waitFor()
    assert.equal(await renamed.count(), 2)
    await page.getByText('切换资料').click()
    await renamed.first().waitFor({ state: 'hidden' })
    await page.getByText('切换资料').click()
    await renamed.first().waitFor()
    await page.locator(sidebar).hover()
    await idle(sidebar)
    await idle(chat)
    const before = await geometry()
    await page.mouse.wheel(0, 140)
    await visible(sidebar)
    assert.equal(await color(chat), hidden)
    await page.mouse.wheel(0, 60)
    await idle(sidebar)
    assert.deepEqual(await geometry(), before)
    const target = page.locator(chat)
    await target.focus()
    await page.keyboard.press('PageDown')
    await visible(chat)
    assert.equal(await color(sidebar), hidden)
    await idle(chat)
    await target.evaluate(async (el) => {
      el.scrollTop = 0
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
    })
    const bounds = await target.boundingBox()
    const x = bounds.x + bounds.width - 4
    const y = bounds.y + 20
    assert.equal(await target.evaluate((el, [x, y]) => document.elementFromPoint(x, y) === el && el.scrollTop === 0, [x, y]), true)
    await page.mouse.move(x, y)
    await page.mouse.down()
    try {
      await page.mouse.move(x, y + 60, { steps: 8 })
      await visible(chat)
      // Chromium scrolls the native thumb on the compositor. Wait for the final
      // pointer move to reach the main thread before testing a stationary hold.
      const held = await target.evaluate(async (el) => {
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
        return el.scrollTop
      })
      assert.ok(held > 0)
      await page.waitForTimeout(1000)
      assert.equal(await target.getAttribute('data-scrolling'), 'true')
      assert.equal(await target.evaluate((el) => el.scrollTop), held)
    } finally {
      await page.mouse.up()
    }
    await idle(chat)
    assert.deepEqual(await geometry(), before)
    const position = await target.evaluate((el) => el.scrollTop)
    await target.hover()
    for (let n = 0; n < 12; n++) await page.mouse.wheel(0, 3.5)
    await visible(chat)
    await idle(chat)
    assert.ok(await target.evaluate((el) => el.scrollTop) > position)
    await page.evaluate(() => window.maximizeFixture(true))
    assert.notEqual(await color(chat), hidden)
    assert.notEqual(await color(sidebar), hidden)
    await page.evaluate(() => window.maximizeFixture(false))
    await idle(chat)
    await idle(sidebar)
    assert.deepEqual(await geometry(), before)
    await shot('conversation-' + width)
    console.log('PASS host and profile isolation, wheel, PageDown, drag, maximize, restore, geometry', width, theme)
  }
  await cdp.send('Emulation.clearDeviceMetricsOverride')
  await cdp.detach()
  await page.emulateMedia({ reducedMotion: 'reduce' })
}

export async function checkTranscript({ page, render }) {
  await render('turns', 390)
  const bar = page.locator('[data-native-chat-turn-status]').first()
  const hit = page.getByText('正在核对搜索结果', { exact: false }).first()
  assert.equal(await bar.getAttribute('aria-expanded'), 'false', await bar.evaluate((el) => el.outerHTML.slice(0, 450)))
  assert.equal(await hit.isVisible(), false)
  await page.getByText('定位命中').click()
  await hit.waitFor()
  assert.equal(await bar.getAttribute('aria-expanded'), 'true')
  await bar.press('Enter')
  await hit.waitFor({ state: 'hidden' })
  console.log('PASS successful turn folded, search reveal and keyboard close')
}

export async function checkComposer({ page, render, shot }) {
  for (const [name, theme] of [['zhLimit320', 'dark'], ['zhAuto390', 'light'], ['zhQuestion390', 'dark']]) {
    const width = Number(name.slice(-3))
    await render('composer:' + name, width, theme)
    const root = page.locator('#sample')
    assert.deepEqual(await root.evaluate((el) => [el.clientWidth, el.scrollWidth]), [width, width])
    const menu = root.locator('[data-qq-send-options]')
    if (name.includes('Question')) assert.equal(await menu.count(), 0)
    else {
      const box = await root.boundingBox()
      const stop = await root.locator('[data-native-chat-critical-action=stop]').boundingBox()
      const send = await menu.boundingBox()
      assert.ok(send && stop && stop.x >= box.x && stop.x + stop.width <= send.x + 1 &&
        send.x + send.width <= box.x + width && stop.y === send.y && stop.height === send.height)
    }
    await shot('composer-' + name)
    console.log('PASS composer', name, theme)
  }
}

// Check the rendered colors, including color-mix and the active theme cascade.
export async function checkFeedback({ page, render, shot }) {
  for (const theme of ['light', 'dark']) {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await render('settings', 520, theme)
    const panel = page.locator('[data-qq-updates]')
    const button = panel.getByRole('button', { name: '检查更新' })
    await button.waitFor()
    const normal = await button.boundingBox()
    await button.hover()
    await shot('hover-' + theme, '[data-settings-group-card]')
    await page.mouse.down()
    try {
      assert.equal(await button.evaluate((el) => getComputedStyle(el).boxShadow.includes('inset')), true)
      assert.deepEqual(await button.boundingBox(), normal)
      await shot('pressed-' + theme, '[data-settings-group-card]')
    } finally {
      await page.mouse.move(0, 0)
      await page.mouse.up()
    }
    await panel.locator('summary').focus()
    await page.keyboard.press('Shift+Tab')
    assert.equal(await button.evaluate((el) => el.matches(':focus-visible') && getComputedStyle(el).outlineWidth === '2px'), true)
    await shot('focus-' + theme, '[data-settings-group-card]')
    await page.evaluate(() => window.publishUpdate({ qq: { phase: 'checking' } }))
    const busy = panel.locator('[data-phase="checking"] svg')
    await busy.waitFor()
    assert.equal(await panel.locator('button[aria-busy=true]').isDisabled(), true)
    await shot('loading-' + theme, '[data-settings-group-card]')
    const animation = () => busy.evaluate((el) => getComputedStyle(el).animationName)
    assert.equal(await animation(), 'qq-busy')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    assert.equal(await animation(), 'none')
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.evaluate(() => { document.documentElement.dataset.qqMotion = 'off' })
    assert.equal(await animation(), 'none')
    await page.evaluate(() => {
      document.documentElement.dataset.qqMotion = 'auto'
      window.publishUpdate({ qq: { phase: 'failed', failure: 'offline' } })
    })
    await panel.locator('[data-error]').waitFor()
    assert.equal(await panel.locator('[data-phase="failed"]').getByRole('button', { name: '重试' }).count(), 1)
    await shot('offline-' + theme, '[data-settings-group-card]')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await render('contacts', 620, theme)
    const selected = page.locator('[data-qq-row][aria-current="true"]').first()
    const other = page.locator('[data-qq-row]:not([aria-current])').first()
    const fill = (row) => row.evaluate((el) => getComputedStyle(el).backgroundColor)
    const initial = await fill(selected)
    assert.notEqual(initial, await fill(other))
    await selected.hover()
    assert.notEqual(await fill(selected), initial)
    await render('turns', 480, theme)
    const ratios = await page.evaluate(() => {
      const pixel = document.createElement('canvas').getContext('2d')
      const luminance = (color) => {
        pixel.clearRect(0, 0, 1, 1)
        pixel.fillStyle = color
        pixel.fillRect(0, 0, 1, 1)
        const [r, g, b, a] = pixel.getImageData(0, 0, 1, 1).data
        if (a !== 255) throw Error('Expected opaque surface, got ' + color)
        const linear = (x) => x <= 10 ? x / 3294.6 : ((x / 255 + 0.055) / 1.055) ** 2.4
        return .2126 * linear(r) + .7152 * linear(g) + .0722 * linear(b)
      }
      const root = getComputedStyle(document.documentElement)
      const ratio = (fg, bg) => {
        const a = luminance(fg)
        const b = luminance(bg)
        return (Math.max(a, b) + .05) / (Math.min(a, b) + .05)
      }
      const token = (name) => root.getPropertyValue('--qq-' + name)
      const bubble = getComputedStyle(document.querySelector('[data-qq-message="user"] > [data-qq-message-body]'))
      return [
        ratio(bubble.color, bubble.backgroundColor),
        ratio(token('text'), token('incoming')),
        ratio(token('muted'), token('list')),
        ratio(token('blue'), token('selected'))
      ]
    })
    assert.ok(ratios.every((value) => value >= 4.5), theme + ' ' + ratios.join(', '))
    console.log('PASS press, focus, busy, reduced/disabled motion, error, selected, contrast', theme,
      ratios.map((value) => value.toFixed(2)).join(', '))
  }
}
