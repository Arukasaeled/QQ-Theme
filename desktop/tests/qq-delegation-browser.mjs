// Component/SQLite/worker exercise. No real Orca login, Electron bridge, OS dialog or model.
// Only the fixture supplies principals, a session preview, and a temporary file selection.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { openStore } from '../../social/store.mjs'
import { delegation } from '../main/qq-delegation.ts'

if (!process.env.ORCA_CHECKOUT) throw Error('Set ORCA_CHECKOUT to the patched checkout')
const source=resolve(process.env.ORCA_CHECKOUT)
const shots=process.env.QQ_SCREEN_DIR && resolve(process.env.QQ_SCREEN_DIR)
const require=createRequire(join(source,'package.json'))
const { chromium }=require('playwright-core')
const { createServer }=await import(pathToFileURL(require.resolve('vite')))
const fixture=`
  import { useEffect,useState } from 'react'
  import { defineFixture } from '@/component-fixtures/component-fixture'
  import { useAppStore } from '@/store'
  import { setWindowOwnershipSnapshot, workspaceIdentityForRenderer } from '@/lib/workspace/ownership/window-ownership-client'
  import { structuredAgentSessionDraftScopeKey } from '@/store/native-chat/drafts/native-chat-draft-scope'
  import { readNativeChatComposerDraft, updateNativeChatComposerDraft } from '@/store/native-chat/drafts/native-chat-composer-draft-store'
  import { initial, updateCatalog } from '@/qq/capability'
  import SocialDialog from '@/qq/SocialDialog'
  import '@/qq/layout.css'
  function Widget(){
    const [feed,setFeed]=useState()
    const [revision,tick]=useState(0)
    async function refresh(){
      const result=await window.qaTaskBridge('state',{})
      if(!result.ok) throw Error(result.error)
      setFeed(result.value)
      tick(n=>n+1)
    }
    useEffect(()=>{ void refresh() },[])
    return feed ? <SocialDialog feed={feed} revision={revision} refresh={refresh}
      source={window.owner ? {title:'隔离测试',local:window.sourceKey,status:'已完成',rows:[{kind:'human',body:'已核准正文'}]} : undefined}
      error="" busy={false} live={false} close={()=>{}} connect={refresh}/> : null
  }
  export const workedTurnFolded=defineFixture({
    width:760,
    setup(){
      window.api.qq={social:window.qaTaskBridge}
      document.documentElement.dataset.qqMotion='auto'
      const workspace='fixture-workspace'
      const session='qa-original'
      const scope=structuredAgentSessionDraftScopeKey(session)
      const tab={id:'qa-original-tab',entityId:session,label:'隔离测试',contentType:'agent-session',
        worktreeId:workspace,executionHostId:'local',groupId:'fixture-group'}
      window.sourceKey=JSON.stringify(['fixture',workspace,session])
      window.qaScope=mode=>{
        const owner=mode==='elsewhere'?{[workspaceIdentityForRenderer(workspace,'local')]:'another-window'}:{}
        setWindowOwnershipSnapshot({claims:[],ownerByWorkspace:owner},{hydrated:mode!=='loading'})
        const current=mode==='remote'?{...tab,executionHostId:'runtime:other'}:
          mode==='reused'?{...tab,entityId:'different-session'}:tab
        useAppStore.setState({activeOrcaProfileId:mode==='profile'?'different':'fixture',
          unifiedTabsByWorktree:{[workspace]:mode==='closed'?[]:[current]}})
      }
      window.qaScope('local')
      window.qaDraft=()=>readNativeChatComposerDraft(scope)
      updateNativeChatComposerDraft(scope,{text:'保留现有草稿',images:[{id:'fixture-file',path:'',unavailableName:'附件.png'}],
        owner:{workspaceId:workspace,executionHostId:'local'}},'immediate')
      const add=spec=>updateCatalog(localStorage,window.user,{spec,actor:null,post:null})
      if (window.owner) add({...initial,agent:'json',check:'json'})
      else add({...initial,agent:'llama',tokens:512})
      add({...initial,seconds:120})
    },
    render:()=><Widget/>
  })
`
const overlay=resolve(import.meta.dirname,'../src/qq')
const plugin={
  name:'delegation-test',enforce:'pre',
  load(id) {
    if(id.endsWith('/NativeChatTranscriptRhythm.fixture.tsx')) return fixture
    if(/\/src\/renderer\/src\/qq\/(?:Delegation\w*\.tsx|delegation.css)$/.test(id)) return readFileSync(join(overlay,basename(id)),'utf8')
  }
}
process.chdir(source)
const root=mkdtempSync(join(tmpdir(),'qq-task-browser-'))
const file=join(root,'交付说明.md')
const initial='已完成本机验证。  \r\n'
writeFileSync(file,initial)
const db=openStore(':memory:')
const [a,b]=['executor','owner'].map(subject=>db.identify(subject,randomUUID(),Date.now()+60000))
db.dispatch(a,'profile',{name:'执行方'})
db.dispatch(b,'profile',{name:'委托人'})
db.dispatch(a,'answer',{id:db.dispatch(b,'request',{peer:a}).value.id,accept:true})
const errors=[]
let server,browser
const button=(page,name)=>page.getByRole('button',{name,exact:true})
async function render(user,theme) {
  const page=await browser.newPage({viewport:{width:980,height:860},locale:'zh-CN',reducedMotion:'reduce'})
  page.setDefaultTimeout(12000)
  page.on('pageerror',error=>{ errors.push(error.message); console.error(error.message.slice(0,400)) })
  const call=async(op,payload)=>{
    assert.ok(['state','read','taskget','taskact','taskoffer','taskresult','taskapply','taskfinish'].includes(op))
    try { return {ok:true,value:db.dispatch(user,op,payload).value} }
    catch(error) { return {error:error.message} }
  }
  await page.exposeFunction('qaTaskBridge',async(op,input)=>{
    if (op!=='state') assert.equal(input.as,user)
    if (op==='tasklocal') return delegation(user,input.payload,call,()=>true,{
      pick:async()=>[file],confirm:async path=>user===b && path===file
    })
    return call(op,input.payload)
  })
  await page.goto(server.resolvedUrls.local[0]+'fixtures.html?worker=1',{waitUntil:'commit',timeout:90000})
  await page.waitForFunction(()=>!!window.__orcaComponentFixtureHost,null,{timeout:90000})
  await page.evaluate(([owner,theme,user])=>{
    window.owner=owner
    window.user=user
    window.__orcaComponentFixtureHost.render('native-chat/viewport/virtualization/NativeChatTranscriptRhythm:workedTurnFolded',theme)
  },[user===b,theme,user])
  await page.waitForFunction(()=>['ready','error'].includes(document.documentElement.dataset.fixtureState),null,{timeout:90000})
  assert.equal(await page.evaluate(()=>document.documentElement.dataset.fixtureError),undefined)
  await button(page,'委托').click({timeout:30000})
  return page
}
async function shot(page,name) {
  const panel=page.locator('.qq-social')
  assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'panel overflow')
  if (shots) await panel.screenshot({path:join(shots,'task-fixture-'+name+'.png')})
}
try {
  const editors=require('node:fs').readdirSync('node_modules').filter(d=>d.startsWith('prosemirror-'))
  server=await createServer({
    configFile:'config/vite.fixtures.config.ts',logLevel:'error',
    resolve:{dedupe:[...editors,'@tiptap/core','@tiptap/pm']},
    server:{host:'127.0.0.1',port:0,open:false,hmr:false},plugins:[plugin]
  })
  await server.listen()
  browser=await chromium.launch({channel:'chrome',headless:true})
  const owner=await render(b,'light')
  await button(owner,'发起委托').click()
  await owner.getByRole('checkbox',{name:/执行方/}).check()
  await owner.getByLabel('任务标题').fill('校对交付说明')
  await owner.getByLabel('任务说明').fill('清理说明中的行尾空白。')
  await owner.getByLabel('验收条件').fill('原有的文字和换行需要保留。')
  await button(owner,'选择文件').click()
  await button(owner,'重新选择').waitFor()
  const picker=page=>page.getByLabel('本地能力模板')
  const prefill=async(page,index)=>{
    await picker(page).selectOption(index)
    await button(page,'填入并继续核对').click()
  }
  await owner.getByText('从本地能力目录填入选项').click()
  await prefill(owner,'1')
  assert.equal(await owner.getByRole('checkbox',{name:'格式化 JSON'}).isChecked(),true)
  assert.equal(await owner.getByRole('checkbox',{name:'JSON 语法'}).isChecked(),true)
  await owner.getByRole('checkbox',{name:/已核对内容/}).check()
  await prefill(owner,'0')
  assert.equal(await button(owner,'发送委托').isDisabled(),true)
  assert.equal(await owner.getByRole('checkbox',{name:'清理行尾空白'}).isChecked(),true)
  assert.equal(await owner.getByRole('checkbox',{name:'JSON 语法'}).isChecked(),false)
  assert.equal(await owner.getByLabel('授权期限').inputValue(),'86400')
  assert.equal(db.dispatch(a,'state').value.tasks.length,0)
  await owner.getByRole('checkbox',{name:/已核对内容/}).check()
  await shot(owner,'offer')
  await button(owner,'发送委托').click()
  await button(owner,'撤销授权').waitFor()
  const executor=await render(a,'dark')
  await executor.getByRole('button',{name:/校对交付说明/}).click()
  await executor.getByText('从本地能力目录填入选项').click()
  assert.equal(await picker(executor).locator('option').count(),2,'exclude disallowed llama')
  await prefill(executor,'0')
  assert.equal(await executor.getByLabel('停止条件').inputValue(),'120')
  assert.equal(db.dispatch(a,'state').value.tasks[0].status,'offered')
  await button(executor,'接受委托').click()
  await button(executor,'运行独立副本').waitFor()
  const { id }=db.dispatch(a,'state').value.tasks[0]
  assert.equal(db.dispatch(a,'taskget',{id}).value.plan.seconds,120)
  assert.equal(db.dispatch(a,'state').value.tasks[0].status,'accepted')
  if (process.env.QQ_QA_TASK_WSL==='1') {
    assert.ok(process.env.QQ_TASK_WSL,'QQ_TASK_WSL required')
    await executor.getByLabel('本次执行环境').selectOption('wsl')
  }
  await button(executor,'运行独立副本').click()
  await button(executor,'确认回传成果').waitFor()
  if (process.env.QQ_QA_TASK_WSL==='1') assert.match(await executor.getByLabel('回传摘要').inputValue(),/^WSL /)
  assert.equal(readFileSync(file,'utf8'),initial)
  await executor.locator('.qq-task-diff').first().evaluate(el=>el.scrollIntoView({block:'center'}))
  await shot(executor,'candidate')
  await button(executor,'确认回传成果').click()
  await executor.getByText('成果摘要',{exact:true}).waitFor()
  await button(owner,'刷新好友与会话').click()
  await button(owner,'选择原件并应用').waitFor()
  assert.equal(await button(owner,'预览回填摘要').count(),0)
  await owner.setViewportSize({width:415,height:735})
  await button(owner,'选择原件并应用').scrollIntoViewIfNeeded()
  await shot(owner,'review')
  await button(owner,'选择原件并应用').click()
  await owner.getByText('审核完成',{exact:false}).first().waitFor()
  assert.equal(readFileSync(file,'utf8'),'已完成本机验证。\r\n')
  assert.equal(db.dispatch(a,'state').value.tasks[0].applied,1)
  const linked=button(owner,'返回来源会话')
  await linked.waitFor()
  const valid=async mode=>{
    await owner.evaluate(m=>window.qaScope(m),mode)
    await (mode==='local'?linked:owner.getByText('来源会话未在此窗口打开')).waitFor()
  }
  for(const reason of ['loading','profile','elsewhere','remote','reused','closed']){
    await valid(reason)
    assert.equal(await button(owner,'预览回填摘要').count(),0)
    await valid('local')
  }
  const before=await owner.evaluate(()=>window.qaDraft())
  assert.equal(before.text,'保留现有草稿')
  assert.equal(before.images.length,1)
  await button(owner,'预览回填摘要').click()
  await button(owner,'取消').click()
  assert.deepEqual(await owner.evaluate(()=>window.qaDraft()),before)
  for(let i=0;i<2;i++){
    await button(owner,'预览回填摘要').click()
    await button(owner,'确认追加到来源草稿').scrollIntoViewIfNeeded()
    if(!i) await shot(owner,'draft')
    await button(owner,'确认追加到来源草稿').click()
    await owner.getByText('来源草稿中已有此摘要，尚未发送。').waitFor()
    await valid('elsewhere')
    await valid('local')
  }
  const after=await owner.evaluate(()=>window.qaDraft())
  assert.ok(after.text.startsWith(before.text+'\n\n'))
  assert.equal(after.text.match(/【好友委托/g)?.length,1)
  assert.ok(after.text.includes('【好友委托 · '+db.dispatch(b,'state').value.tasks[0].id+' · 第 1 轮】'))
  assert.match(after.text,/已应用 · 通过 2 项/)
  assert.doesNotMatch(after.text,/已完成本机验证|已核准正文|交付说明\.md/)
  assert.deepEqual(after.images,before.images)
  assert.deepEqual(after.owner,before.owner)
  const {room}=db.dispatch(b,'create',{request:randomUUID(),peer:a,title:'本机来源检验',seconds:3600,
    role:'Commenter',rows:[{kind:'human',body:'只读快照'}]}).value
  db.dispatch(a,'respond',{id:db.dispatch(a,'state').value.invitations[0].id,accept:true})
  const note='补充验收说明\n检查原件内容'
  const {seq}=db.dispatch(a,'post',{room,kind:'comment',body:note,request:randomUUID()}).value
  const other='无需带回的讨论'
  db.dispatch(a,'post',{room,kind:'comment',body:other,request:randomUUID()})
  const openRoom=page=>page.getByRole('button',{name:/本机来源检验/}).click()
  const quote=page=>button(page,'引用到来源草稿')
  for(const [page,user] of [[owner,b],[executor,a]]){
    await page.evaluate(([user,room])=>localStorage.setItem('qq-source-v1-'+user+'-'+room,window.sourceKey),[user,room])
    await button(page,'刷新好友与会话').click()
    await button(page,'共享会话').click()
    await openRoom(page)
    await page.getByText('只读快照',{exact:true}).waitFor()
    assert.equal(await button(page,'返回来源会话').count(),user===b?1:0)
    assert.equal(await quote(page).count(),user===b?2:0)
  }
  await valid('elsewhere')
  await valid('local')
  const commentAction=body=>owner.locator('article[data-kind="comment"]').filter({hasText:body})
    .getByRole('button',{name:'引用到来源草稿',exact:true})
  const quoteText=`【共享协作 · 评论 #${seq}】\n> 执行方：补充验收说明\n> 检查原件内容`
  await commentAction('补充验收说明').click()
  assert.equal(await owner.locator('article pre').textContent(),quoteText)
  await button(owner,'取消').click()
  assert.deepEqual(await owner.evaluate(()=>window.qaDraft()),after)
  for(let i=0;i<2;i++){
    await commentAction('补充验收说明').click()
    await button(owner,'确认追加到来源草稿').click()
    await owner.getByText('来源草稿中已有此引用，尚未发送。').waitFor()
    await button(owner,'返回共享列表').click()
    await openRoom(owner)
  }
  const quoted=await owner.evaluate(()=>window.qaDraft())
  assert.equal(quoted.text,after.text+'\n\n'+quoteText)
  assert.deepEqual(quoted.images,after.images)
  assert.deepEqual(quoted.owner,after.owner)
  await commentAction(other).click()
  db.dispatch(b,'close',{room})
  await button(owner,'确认追加到来源草稿').click()
  await owner.getByRole('alert').filter({hasText:'无法确认授权或写入状态'}).waitFor()
  assert.deepEqual(await owner.evaluate(()=>window.qaDraft()),quoted)
  assert.deepEqual(await executor.evaluate(()=>window.qaDraft().text),'保留现有草稿')
  assert.deepEqual(errors,[])
  console.log('PASS local component/SQLite/file fixture: scoped templates, explicit accept/run, review/apply, owner-only room link and quotes, Profile/window/host/session checks, append once with draft and attachment preserved, no append after room close. No official identity or model.')
} finally {
  await browser?.close()
  await server?.close()
  db.close()
  rmSync(root,{recursive:true,force:true})
}
