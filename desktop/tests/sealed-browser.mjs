// Chromium + IndexedDB + real social store. The test bridge calls the transaction
// layer directly. It does not exercise Electron IPC, official identity or the network.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { join,resolve } from 'node:path'
import { openStore } from '../../social/store.mjs'

if (!process.env.ORCA_CHECKOUT) throw Error('Set ORCA_CHECKOUT to the pinned checkout (docs/BUILD.md)')
const host = resolve(process.env.ORCA_CHECKOUT)
const fromHost = createRequire(join(host,'package.json'))
const { chromium } = fromHost('playwright-core')
const { build } = fromHost('esbuild')
const { outputFiles } = await build({
  write:false,bundle:true,platform:'browser',target:'chrome140',jsx:'automatic',outdir:'out',format:'iife',
  nodePaths:[join(host,'node_modules')],define:{ 'process.env.NODE_ENV':'"production"' },
  stdin:{ resolveDir:resolve(import.meta.dirname,'../src/qq'),loader:'tsx',contents:`
    import {createRoot} from 'react-dom/client'
    import './tokens.css'
    import './panels.css'
    import './community.css'
    import {SealedLetter} from './SealedLetter'
    import {vaultFor} from './sealed-vault'
    const root=createRoot(document.querySelector('main'))
    window.api={qq:{social:window.dispatchSocial}}
    window.vaultFor=vaultFor
    window.show=(feed,chat,seq)=>root.render(<SealedLetter feed={feed} chat={chat} seq={seq}
      close={()=>root.render(null)} refresh={()=>window.dispatchSocial('state',{})}/>)
  ` }
})
const css = outputFiles.find(f=>f.path.endsWith('.css')).text
const script = outputFiles.find(f=>f.path.endsWith('.js')).text
const html = `<!doctype html><html data-qq-motion="off"><meta charset="utf-8">
  <style>*{box-sizing:border-box;margin:0;padding:0}button,input,textarea{font:inherit}body{margin:6px}fieldset{border:0}
  .flex-1{flex:1}.truncate{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.ml-auto{margin-left:auto}
  ${css}</style>
  <div class="qq-social qq-panel" data-connected="true"><div>QQ</div><div class="qq-social-tabs"></div>
    <main class="qq-social-body" data-thread="true"></main></div></html>`
const store = openStore(':memory:')
const [a,b,c] = ['A','B','C'].map(name=>store.identify(name,randomUUID(),Date.now()+60000))
const call = (user,action,data)=>store.dispatch(user,action,data).value
for(const peer of [b,c]) call(peer,'answer',{ ...call(a,'request',{ peer }),accept:true })
const one = call(a,'direct',{ peer:b })
const two = call(b,'direct',{ peer:a })
const browser = await chromium.launch({ channel:'chrome',headless:true })
const failures = []
try {
  const start = async (actor,width) => {
    const ctx = await browser.newContext({ viewport:{ width,height:700 },locale:'zh-CN' })
    const page = await ctx.newPage()
    page.setDefaultTimeout(6500)
    page.on('pageerror',err=>failures.push(err.message))
    await page.route('**/*',route=>route.fulfill({ contentType:'text/html',body:html }))
    await page.exposeFunction('dispatchSocial',(operation,request)=>{
      if(request.as!==actor && operation!=='state') return { error:'identity' }
      try { return { ok:true,value:call(actor,operation,request.payload) } }
      catch(error) { return { error:error.message } }
    })
    const mount = async (scope,seq)=>{
      const feed = call(actor,'state')
      const chat = feed.chats.find(x=>x.thread===scope.thread)
      await page.evaluate(args=>window.show(...args),[feed,chat,seq])
    }
    const load = async ()=>{
      await page.goto('http://127.0.0.1/letters')
      await page.addScriptTag({ content:script })
      if(actor===b) await page.evaluate(()=>document.documentElement.classList.add('dark'))
    }
    const button = name=>page.getByRole('button',{ name,exact:true })
    await load()
    await mount(actor===a?one:two)
    await button('生成本机密钥').click()
    const code = await page.getByLabel('本机公钥卡',{exact:true}).inputValue()
    const trust = async other=>{
      await page.getByLabel('待验证的公钥卡').fill(other)
      await button('检查公钥卡').click()
      await button('已线下核对并信任').click()
      await button('移除信任').waitFor()
      assert.ok(await page.locator('.qq-seal').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'keys overflow')
      await button('返回信件').click()
    }
    return { page,code,button,mount,load,trust }
  }
  const A = await start(a,960)
  const B = await start(b,390)
  assert.notEqual(A.code,B.code)
  await A.trust(B.code)
  await B.trust(A.code)
  await A.page.getByLabel('正文').fill('在本人设备阅读')
  await A.page.getByLabel('选择加密附件').setInputFiles({
    name:'letter.txt',mimeType:'text/plain',buffer:Buffer.from('收到')
  })
  await A.page.getByText('letter.txt',{ exact:true }).waitFor()
  const agree = async view=>{
    assert.ok(await view.button('加密并发送').isDisabled())
    for(const label of await view.page.getByRole('checkbox').all()) await label.check()
    await view.button('加密并发送').click()
  }
  await agree(A)
  await A.page.locator('.qq-seal').waitFor({ state:'detached' })
  const row = call(b,'history',two).rows.at(-1)
  assert.equal(row.body,'🔒 加密信件')
  await B.load()
  await B.mount(two,row.seq)
  await B.button('验证并打开').click()
  await B.page.getByText('在本人设备阅读',{ exact:true }).waitFor()
  assert.ok(await B.page.locator('.qq-seal').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'letter overflow')
  const pending = B.page.waitForEvent('download')
  await B.button('保存解密附件').click()
  const downloaded = await pending
  assert.equal(downloaded.suggestedFilename(),'letter-letter.txt.bin')
  const chunks = []
  for await (const part of await downloaded.createReadStream()) chunks.push(part)
  assert.equal(Buffer.concat(chunks).toString(),'收到')
  await downloaded.delete()
  const persisted = await B.page.evaluate(async ([actor,peer])=>{
    const vault = await window.vaultFor(actor)
    const other = await window.vaultFor(peer)
    const { current,contacts } = vault
    await window.vaultFor(actor,vault)
    let stale=false
    try { await window.vaultFor(actor,vault) } catch(error) { stale=error.message==='sealed_stale' }
    return [current.sign.extractable,current.decrypt.extractable,contacts.length,!!other.current,stale]
  },[b,a])
  assert.deepEqual(persisted,[false,false,1,false,true])
  call(a,'withdraw',{ ...one,seq:row.seq })
  await B.mount(two,row.seq)
  await B.page.getByRole('alert').waitFor()
  assert.equal(await B.page.getByText('在本人设备阅读',{ exact:true }).count(),0)
  const group = call(a,'group',{ request:randomUUID(),title:'成员校验' })
  const add = peer=>call(peer,'groupanswer',{ ...call(a,'groupinvite',{
    ...group,peer,history:false,request:randomUUID()
  }),accept:true })
  add(b)
  await A.mount(group)
  await A.page.getByLabel('正文').fill('请勿投递给变更后的群')
  add(c)
  await agree(A)
  await A.page.getByText('群成员或授权已改变，发送已停止。请重新核对收件人。',{ exact:true }).waitFor()
  assert.equal(call(a,'history',group).rows.length,0)
  assert.deepEqual(failures,[])
  console.log('PASS Chromium key persistence, separate contexts, stale write rejection, message + file, revocation, changing roster')
} finally {
  await browser.close()
  store.close()
}
