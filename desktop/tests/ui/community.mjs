import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { callSocial, issueProof } from '../../main/qq-transport.ts'
import { createSocial } from '../../../social/server.mjs'
import { initialize } from '../../../social/init-local.mjs'

// Browser fixture -> Node transport -> real ephemeral HTTPS server. No Orca account or desktop IPC.
export async function checkCommunity({page,render,shot}) {
  const root = mkdtempSync(join(tmpdir(),'qq-ui-'))
  const dir=join(root,'test')
  initialize(dir)
  const read=file=>readFileSync(join(dir,file))
  const ca=read('server.pem'), audience='https://127.0.0.1'
  const api=createSocial({database:join(root,'db'),cert:ca,key:read('server.key'),issuer:read('issuer.pub'),audience})
  api.server.listen(0,'127.0.0.1')
  await once(api.server,'listening')
  const origin=audience+':'+api.server.address().port
  const call=(token,action,payload)=>callSocial(origin,ca,token,action,payload)
  const login=()=>call(null,'login',{proof:issueProof(randomUUID(),audience,read('issuer.key'))})
  try {
    const a=await login(), b=await login()
    const A=(op,data)=>call(a.token,op,data)
    const B=(op,data)=>call(b.token,op,data)
    await A('profile',{name:'林川'})
    await B('profile',{name:'苏禾'})
    await A('answer',{id:(await B('request',{peer:a.user})).id,accept:true})
    const scope=await B('direct',{peer:a.user})
    for (let i=1;i<54;i++) await B('message',{...scope,request:randomUUID(),body:'第 '+i+' 条 · 阅读位置检查'})
    const msg=await B('message',{...scope,request:randomUUID(),body:'我把首页的排版又调了一遍。你想先看哪个版本？'})
    const cardAttempts=[], messageAttempts=[]
    let failRefresh=false
    await page.exposeFunction('qqTestTransport',async (action,{payload,as})=>{
      if(action==='deviceinfo') return {ok:true,value:null}
      if (['login','logout'].includes(action)|| (as && as!==a.user)) return {error:'identity'}
      if(action==='sharechat'){
        cardAttempts.push(payload)
        if(cardAttempts.length===1){ await A(action,payload); return {error:'unknown'} }
        if(cardAttempts.length===2) return {error:'offline'}
      }
      if(action==='message'){
        messageAttempts.push(payload)
        if(messageAttempts.length===1) return {error:'unknown'}
        if(messageAttempts.length===2) return {error:'offline'}
      }
      if(action==='sharepost'){
        const value=await A(action,payload)
        failRefresh=true
        return {ok:true,live:false,value}
      }
      if(action==='state' && failRefresh){ failRefresh=false; return {error:'offline'} }
      try {return {ok:true,live:false,value:await A(action==='connect'?'state':action,payload)}}
      catch (e) { return {error:e.message} }
    })
    await page.setViewportSize({width:1040,height:810})
    const panel=page.locator('.qq-social')
    const btn=name=>panel.getByRole('button',{name,exact:true})
    const showPage=name=>page.locator('.qq-social[data-page="'+name+'"]').waitFor()
    const openShare=async(title='设计讨论',rows=[
      {kind:'human',body:'先看浅色版本。'}, {kind:'agent',body:'这条先留在本机。'}
    ])=>{
      await page.evaluate(([title,rows])=>window.dispatchEvent(new CustomEvent('qq:social-open',{detail:{
        page:'send',source:{local:'fixture-session',title,status:'正在整理',rows}
      }})),[title,rows])
      await showPage('send')
      await panel.getByText('来源 · '+title).waitFor()
    }
    const open=async theme=>{
      await render('spaces',660,theme)
      await page.evaluate(()=>{
        document.documentElement.dataset.qqMotion='auto'
        window.api.qq={social:window.qqTestTransport,listen:()=>()=>{}}
      })
      await page.locator('.qq-navigation button[aria-label="好友与消息"]').click()
      // The protocol transport already has a session at mount.
      await panel.locator('.qq-social-tabs').waitFor()
    }
    const clickChat=()=>panel.locator('.qq-chat-link').first().click()
    await open('light')
    await showPage('chats')
    await page.keyboard.press('Escape')
    await panel.waitFor({state:'hidden'})
    await page.locator('.qq-navigation button[aria-label="好友动态"]').click()
    await panel.locator('.qq-social-tabs').waitFor()
    await showPage('space')
    await btn('我的空间').waitFor()
    await openShare()
    await panel.getByLabel('收件人').selectOption(b.user)
    assert.equal(await btn('发送会话卡片').isDisabled(),true)
    await panel.getByRole('checkbox',{name:/先看浅色版本/}).check()
    assert.equal(await btn('发送会话卡片').isEnabled(),true)
    await openShare('发布前检查', [{kind:'human',body:'只核对可见的发布说明。'}])
    assert.equal(await panel.getByRole('checkbox',{name:/发布说明/}).isChecked(),false)
    assert.equal(await btn('发送会话卡片').isDisabled(),true)
    await panel.getByLabel('收件人').selectOption(b.user)
    await panel.getByRole('checkbox',{name:/发布说明/}).check()
    await openShare()
    await panel.getByLabel('收件人').selectOption(b.user)
    assert.equal(await btn('发送会话卡片').isDisabled(),true)
    await panel.getByRole('checkbox',{name:/先看浅色版本/}).check()
    await shot('share-compose-light','.qq-social')
    await page.setViewportSize({width:420,height:760})
    assert.equal(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true)
    await panel.getByRole('group',{name:'分享方式'}).waitFor()
    await btn('发送会话卡片').waitFor()
    await shot('share-compose-narrow','.qq-social')
    await page.setViewportSize({width:1040,height:810})
    await btn('限时协作共享…').click()
    await btn('发出邀请').waitFor()
    await btn('返回发送会话卡片').click()
    await btn('消息').click()
    await clickChat()
    const log=panel.locator('.qq-chat-log')
    await log.getByText(/首页的排版/).waitFor()
    await page.waitForFunction(()=>document.querySelector('.qq-chat-log').scrollTop>0)
    await page.waitForTimeout(650)
    assert.equal((await A('state')).chats[0].read,msg.seq)
    await log.evaluate(el=>{el.scrollTop=0})
    await page.waitForTimeout(100)
    const first=log.locator('article').first()
    const offset=(row)=>row.evaluate(el=>el.getBoundingClientRect().top-el.parentElement.getBoundingClientRect().top)
    const original=await offset(first)
    await btn('查看更早消息').click()
    await log.getByText('第 1 条 · 阅读位置检查',{exact:true}).waitFor()
    assert.equal(await log.locator('article').count(),54)
    assert.ok(Math.abs(original-await offset(log.locator('article').nth(4)))<2,'preserve first row through pagination')
    await log.evaluate(el=>{el.scrollTop=70})
    await page.waitForTimeout(100)
    const position=await offset(log.locator('article').nth(1))
    const seq=(await B('message',{...scope,body:'深色和浅色都能用了。',request:randomUUID()})).seq
    await btn('刷新好友与会话').click()
    await log.getByText('深色和浅色都能用了。').waitFor()
    await page.waitForTimeout(600)
    assert.ok(Math.abs(position-await offset(log.locator('article').nth(1)))<2,'preserve viewport on arrival')
    assert.equal((await A('state')).chats[0].read,msg.seq,'reading older messages must not mark new arrivals read')
    await panel.getByRole('button',{name:/回到最新/}).click()
    await page.waitForTimeout(700)
    assert.equal((await A('state')).chats[0].read,seq)
    await btn('引用回复').last().click()
    const input=panel.getByLabel('输入消息')
    await input.fill('先看浅色吧，深色我晚点再看。')
    await input.dispatchEvent('compositionstart')
    await input.press('Enter')
    await input.dispatchEvent('compositionend')
    assert.equal((await B('state')).chats[0].latest,seq)
    assert.equal(messageAttempts.length,0,'IME composition must not attempt a write')
    await input.press('Enter')
    await btn('重试').waitFor().catch(error=>{
      console.error('Direct-message transport attempts:',messageAttempts.length)
      throw error
    })
    await btn('重试').click()
    await panel.getByRole('alert').filter({hasText:'连接失败'}).waitFor()
    assert.equal(await input.isEditable(),false)
    await btn('重试').click()
    await log.getByText(/先看浅色/).waitFor()
    const rows=(await B('history',scope)).rows
    assert.equal(rows.at(-1).reply.seq,seq)
    assert.equal(rows.filter(r=>r.actor===a.user).length,1)
    assert.deepEqual(messageAttempts,[messageAttempts[0],messageAttempts[0],messageAttempts[0]])
    await B('receipt',{...scope,seq:rows.at(-1).seq})
    await btn('刷新好友与会话').click()
    await log.getByText('已读',{exact:true}).waitFor()
    await page.mouse.move(1,1)
    await shot('chat-light','.qq-social')
    await btn('写加密信件').click()
    await btn('生成本机密钥').waitFor()
    await shot('letter-setup','.qq-social')
    await btn('返回对话').click()
    await btn('消息免打扰').click()
    await panel.locator('[aria-label="消息免打扰"][aria-pressed="true"]').waitFor()
    await btn('好友').click()
    await panel.locator('.qq-name').click()
    await btn('好友空间').click()
    await panel.getByText('还没有个人简介').waitFor()
    await btn('我的空间').click()
    await btn('发动态').click()
    await panel.getByLabel('发布内容').fill('本周完成了列表排版和输入区测试。')
    await btn('项目成果').click()
    await btn('发布').last().click()
    await panel.getByText(/本周完成/).waitFor()
    await btn('点赞').click()
    await panel.locator('[aria-label="点赞"][aria-pressed="true"]').waitFor()
    await panel.getByRole('button',{name:/评论 0/}).click()
    await panel.getByLabel('评论内容').fill('下一步试试窄窗口。')
    await btn('发送评论').click()
    await panel.getByText(/下一步试试/).waitFor()
    await shot('space-light','.qq-social')
    await btn('消息').click()
    await btn('建群').click()
    await panel.getByLabel('群名').fill('周五设计评审')
    await btn('创建群聊').click()
    await btn('对话设置与成员').click()
    await panel.getByLabel('邀请入群').selectOption(b.user)
    await btn('邀请入群').click()
    await panel.getByText(/待接受/).waitFor()
    const group=(await B('state')).groupInvites[0]
    await B('groupanswer',{id:group.id,accept:true})
    await btn('刷新好友与会话').click()
    await panel.getByText(/群聊 · 2 人/).waitFor()
    await shot('group-light','.qq-social')
    await btn('委托').click()
    await panel.locator('.qq-delegation').waitFor()
    await btn('能力目录').click()
    await btn('本地目录 0').click()
    await btn('导入 JSON').waitFor()
    assert.equal(await btn('本地目录 0').getAttribute('aria-pressed'),'true')
    await btn('发现').click()
    await panel.getByText(/还没有可见的能力/).waitFor()
    await shot('capability-light','.qq-social')
    await btn('委托').focus()
    await page.keyboard.press('End')
    assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('aria-label')),'刷新好友与会话')
    await page.keyboard.press('ArrowUp')
    assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('aria-label')),'设备')
    await page.keyboard.press('Enter')
    await panel.getByText(/条动态/).waitFor()
    await page.setViewportSize({width:360,height:640})
    for (const label of ['好友','通知','空间','共享会话','委托','能力目录','设备','消息']) {
      await btn(label).click()
      await page.waitForTimeout(150)
      assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1),label)
    }
    await panel.locator('.qq-chat-link').filter({hasText:'苏禾'}).click()
    await log.getByText(/先看浅色/).waitFor()
    await shot('chat-narrow','.qq-social')
    await page.keyboard.press('Escape')
    await panel.waitFor({state:'hidden'})
    await page.setViewportSize({width:1040,height:810})
    await open('dark')
    await btn('消息').click()
    await panel.locator('.qq-chat-link').filter({hasText:'苏禾'}).click()
    await log.getByText(/先看浅色/).waitFor()
    await shot('chat-dark','.qq-social')
    await openShare()
    await panel.getByLabel('收件人').selectOption(b.user)
    await panel.getByLabel('卡片标题').fill('浅色版设计讨论')
    await panel.getByLabel('配文（可选）').fill('分享我选中的一条。')
    await panel.getByRole('checkbox',{name:/先看浅色版本/}).check()
    await btn('发送会话卡片').click()
    await btn('重试原请求').waitFor()
    await page.keyboard.press('Escape')
    await panel.waitFor({state:'hidden'})
    await openShare('重新读取的会话', [{kind:'human',body:'分享后才出现的内容。'}])
    assert.equal(await panel.getByLabel('卡片标题').inputValue(),'浅色版设计讨论')
    assert.equal(await panel.getByLabel('收件人').inputValue(),b.user)
    assert.equal(await panel.getByRole('checkbox',{name:/先看浅色版本/}).isChecked(),true)
    assert.equal(await panel.getByText('分享后才出现的内容。').count(),0)
    await btn('重试原请求').click()
    await panel.getByRole('alert').filter({hasText:'连接失败'}).waitFor()
    await btn('结束重试…').click()
    await btn('继续保留').click()
    await btn('重试原请求').click()
    await showPage('chats')
    const card=log.locator('.qq-session-card').filter({hasText:'浅色版设计讨论'})
    await card.locator('summary').click()
    await card.getByText('先看浅色版本。').waitFor()
    assert.equal(await card.getByText('这条先留在本机。').count(),0)
    const received=(await B('history',scope)).rows.filter(row=>row.snapshot?.title==='浅色版设计讨论')
    assert.equal(received.length,1)
    assert.deepEqual(cardAttempts,[cardAttempts[0],cardAttempts[0],cardAttempts[0]])
    const sent=received[0]
    assert.deepEqual(sent.snapshot,{title:'浅色版设计讨论',rows:[{kind:'human',body:'先看浅色版本。'}]})
    assert.ok(!JSON.stringify(sent).includes('fixture-session'))
    assert.equal((await B('state')).invitations.length,0)
    await shot('share-chat-dark','.qq-social')

    await openShare()
    await btn('发到动态').click()
    await panel.getByLabel('卡片标题').fill('这周的排版讨论')
    await panel.getByLabel('配文（可选）').fill('和朋友分享这次迭代。')
    await panel.getByRole('checkbox',{name:/先看浅色版本/}).check()
    assert.equal(await panel.getByLabel('可见范围').inputValue(),'friends')
    await btn('发布到好友动态').click()
    await page.getByText('会话已发布到动态',{exact:true}).waitFor()
    await panel.getByRole('status').filter({hasText:'连接失败'}).waitFor()
    assert.equal((await B('space',{peer:a.user})).rows.filter(p=>p.snapshot?.title==='这周的排版讨论').length,1)
    await btn('连接好友服务').click()
    await btn('空间').click()
    await showPage('space')
    const post=panel.locator('.qq-post').filter({hasText:'这周的排版讨论'})
    await post.locator('summary').click()
    await post.getByText('先看浅色版本。').waitFor()
    const shared=(await B('space',{peer:a.user})).rows.find(p=>p.snapshot?.title==='这周的排版讨论')
    assert.deepEqual(shared.snapshot.rows,[{kind:'human',body:'先看浅色版本。'}])
    await shot('share-moment-dark','.qq-social')
    await post.getByLabel('可见范围').selectOption('private')
    await panel.getByText('已更新可见范围',{exact:true}).waitFor()
    assert.equal((await B('space',{peer:a.user})).rows.some(p=>p.id===shared.id),false)
    await btn('消息').click()
    await panel.locator('.qq-chat-link').filter({hasText:'苏禾'}).click()
    await card.waitFor()
    await B('block',{peer:a.user})
    await btn('刷新好友与会话').click()
    await log.waitFor({state:'hidden'})
    console.log('PASS browser via HTTPS with isolated protocol subjects: direct chat and session card retries, share receipt after refresh failure, friends-only and private audiences, explicit selection, group, history and receipts, narrowing, block')
  } catch(error) {
    await shot('community-diagnostic','body')
    throw error
  } finally {
    await api.close()
    rmSync(root,{recursive:true,force:true})
  }
}
