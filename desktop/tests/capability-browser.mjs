// Component test with a real in-memory store, not an Electron or official login test.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { join,resolve } from 'node:path'
import { openStore } from '../../social/store.mjs'
import { declaration,initial } from '../src/qq/capability.ts'

if (!process.env.ORCA_CHECKOUT) throw Error('Set ORCA_CHECKOUT to the pinned checkout (docs/BUILD.md)')
const host = resolve(process.env.ORCA_CHECKOUT)
const requireHost = createRequire(join(host,'package.json'))
const { chromium } = requireHost('playwright-core')
const { build } = requireHost('esbuild')
const { outputFiles } = await build({
  bundle:true,write:false,platform:'browser',target:'chrome140',jsx:'automatic',outdir:'out',format:'iife',
  nodePaths:[join(host,'node_modules')],define:{'process.env.NODE_ENV':'"production"'},
  stdin:{resolveDir:resolve(import.meta.dirname,'../src/qq'),loader:'tsx',contents:
    "import {createRoot} from 'react-dom/client'\n"+
    "import './tokens.css';import './panels.css';import './community.css'\n"+
    "import {CapabilityDirectory} from './CapabilityDirectory'\n"+
    "const root=createRoot(document.querySelector('fieldset'));let revision=0\n"+
    "window.api={qq:{social:window.dispatchSocial}}\n"+
    "window.show=(feed)=>{ const run=async(op,payload,text,done)=>{\n"+
    " const r=await window.dispatchSocial(op,{as:feed.me.id,payload});done?.(r.value);window.show(feed)\n"+
    "};root.render(<CapabilityDirectory feed={feed} run={run} revision={++revision}/>)}"
  }
})
const css = outputFiles.find(f=>f.path.endsWith('.css')).text
const js = outputFiles.find(f=>f.path.endsWith('.js')).text
const html = '<!doctype html><html data-qq-motion="off"><meta charset="utf-8">'+
  '<style>:root{--qq-canvas:white;--qq-on-accent:white}*{box-sizing:border-box;margin:0;padding:0}'+
  'body{padding:6px;font-family:system-ui}button,input,select{font:inherit}button,fieldset{background:none;color:inherit;border:0}'+
  '.ml-auto{margin-inline-start:auto}'+css+'</style>'+
  '<main class="qq-social qq-panel" data-connected="true"><div>QQ</div><nav class="qq-social-tabs"></nav>'+
  '<fieldset class="qq-social-body"></fieldset></main></html>'

const store = openStore(':memory:')
const [a,b] = ['writer','reader'].map(name=>store.identify(name,randomUUID(),Date.now()+60000))
const call = (actor,op,data)=>store.dispatch(actor,op,data).value
call(b,'answer',{...call(a,'request',{peer:b}),accept:true})
const browser = await chromium.launch({channel:'chrome',headless:true})
try {
  const errors = []
  const calls = []
  const start = async (actor,width)=>{
    const ctx = await browser.newContext({viewport:{width,height:710},locale:'zh-CN'})
    const page = await ctx.newPage()
    page.setDefaultTimeout(5000)
    page.on('pageerror',err=>errors.push(err.message))
    await page.route('**/*',route=>route.fulfill({contentType:'text/html',body:html}))
    await page.exposeFunction('dispatchSocial',(op,{as,payload})=>{
      calls.push(op)
      assert.equal(as,actor)
      return {ok:true,value:call(actor,op,payload)}
    })
    const show = async (id=actor)=>{
      actor=id
      await page.evaluate(feed=>window.show(feed),call(actor,'state'))
    }
    const load = async ()=>{
      await page.goto('http://127.0.0.1/directory')
      if(actor===b) await page.evaluate(()=>document.documentElement.classList.add('dark'))
      await page.addScriptTag({content:js})
      await show()
    }
    await load()
    return {
      page,show,load,
      click:name=>page.getByRole('button',{name,exact:true}).click(),
      fit:async()=>assert.ok(await page.locator('.qq-cap').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'horizontal overflow'),
      open:title=>page.locator('summary').filter({hasText:title}).click()
    }
  }
  const A = await start(a,970)
  const B = await start(b,350)
  await A.click('分享模板')
  await A.page.getByRole('combobox',{name:'工具',exact:true}).selectOption('llama')
  await A.page.getByLabel('版本号').fill('2.3.0')
  await A.page.getByLabel('单次时限').selectOption('120')
  await A.fit()
  const pending = A.page.waitForEvent('download')
  await A.click('导出 JSON')
  const download = await pending
  const chunks = []
  for await (const chunk of await download.createReadStream()) chunks.push(chunk)
  const buffer = Buffer.concat(chunks)
  await download.delete()
  assert.deepEqual(JSON.parse(buffer.toString()),{
    ...initial,agent:'llama',version:'2.3.0',check:'nonempty',seconds:120,tokens:2048
  })
  await A.click('分享给好友')
  await A.open('本机 llama.cpp')
  await B.show()
  await B.page.getByLabel('筛选工具').selectOption('trim')
  await B.page.getByText('当前结果中没有匹配的能力').waitFor()
  await B.page.getByLabel('筛选工具').selectOption('llama')
  await B.open('本机 llama.cpp')
  await B.fit()
  await A.click('撤下')
  await A.click('确认撤下')
  await A.page.getByText(/还没有可见的能力/).waitFor()
  await B.click('确认导入本机')
  await B.page.getByText(/模板已撤下/).waitFor()
  assert.equal(await B.page.evaluate(()=>localStorage.length),0)
  call(a,'publish',{kind:'ability',...declaration(initial),visibility:'friends',request:randomUUID()})
  await B.load()
  await B.open('清理行尾空白')
  await B.click('确认导入本机')
  await B.page.getByText(/已导入本地目录/).waitFor()
  await B.load()
  await B.click('本地目录 1')
  await B.open('清理行尾空白')
  await B.page.getByText('空间发布者 '+a,{exact:false}).waitFor()
  const file = data=>B.page.getByLabel('选择模板文件').setInputFiles({name:'config.json',mimeType:'application/json',buffer:data})
  await file(Buffer.from(JSON.stringify({...initial,command:'demo'})))
  await B.page.getByRole('alert').waitFor()
  await file(buffer)
  await B.page.getByText('本地文件 · 来源未认证').waitFor()
  await B.fit()
  await B.click('确认导入本机')
  await B.page.getByRole('button',{name:'本地目录 2'}).waitFor()
  await file(buffer)
  assert.ok(await B.page.getByRole('button',{name:'已导入',exact:true}).isDisabled())
  await B.click('取消')
  await B.click('移除')
  await B.click('确认移除')
  await B.page.getByRole('button',{name:'本地目录 1'}).waitFor()
  await B.show(a)
  await B.click('本地目录 0')
  await B.page.getByText(/在「发现」中审阅模板/).waitFor()
  for (let n=0;n<20;n++) call(a,'publish',{
    kind:'ability',body:'文字说明 '+n,visibility:'friends',request:randomUUID(),
    ability:{tools:['read'],version:'1.0',workflow:'只阅读说明',source:'空间'}
  })
  await B.click('发现')
  await B.page.getByLabel('筛选工具').selectOption('legacy')
  await B.open('文字说明 19')
  await B.page.locator('details[open]').getByText(/仅供阅读，无法导入/).waitFor()
  assert.equal(await B.page.getByRole('button',{name:'确认导入本机'}).count(),0)
  await B.page.getByLabel('筛选工具').selectOption('')
  await B.click('下一页')
  await B.page.getByText('第 2 页').waitFor()
  await B.open('清理行尾空白')
  await B.click('上一页')
  await B.page.getByText('第 1 页').waitFor()
  await B.page.getByRole('searchbox',{name:'搜索能力'}).fill('文字说明 19')
  assert.equal(await B.page.locator('summary').count(),1)
  assert.deepEqual([...new Set(calls)].sort(),['publish','space','unpublish'])
  assert.deepEqual(errors,[])
  console.log('PASS Chromium controlled export, publish, discovery, stale rejection, review, local snapshots, account isolation and narrow layout')
} finally {
  await browser.close()
  store.close()
}
