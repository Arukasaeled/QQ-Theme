// Explicit, local-only run. No WSL enumeration or automatic installation.
import { strict as assert } from 'node:assert'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { configuredWSL, processWSL } from '../main/qq-delegation-wsl.ts'
import { pickGrants, work } from '../main/qq-delegation-engine.ts'

assert.ok(configuredWSL(),'Explicitly set QQ_TASK_WSL to one trusted local WSL distribution before running')
const root=mkdtempSync(join(tmpdir(),'qq-wsl-check-'))
const signal=AbortSignal.timeout(60000)
try {
  const probe=await processWSL('trim',['  文本\t \r\n    '],{},signal)
  assert.equal(probe.texts[0],'  文本\r\n')
  console.log('Guest reports Linux / Python '+probe.python+' in /tmp with unlinked temporary files')
  for (const [agent,text,edits] of [
    ['trim','待审核。 \t\r\n下一行  \n\r换行  \u2028末尾\t',{}],
    ['replace','A unique literal\r\n',{find:'unique literal',replacement:'文字 $1 & $& <示例> "引号"'}],
    ['json',String.raw`{"name":"中文 \"示例\"" , "n":9007199254740993,"n":"重复键", "nested":[{},null]}`+'\r\n',{}]
  ]) {
    const source=join(root,agent+(agent==='json'?'.json':'.txt'))
    writeFileSync(source,text)
    const files=pickGrants([source])
    const spec={files,tools:[agent],checks:['nonempty',agent==='json'?'json':'trim']}
    const plan={agent,seconds:60}
    const result=await work(spec,plan,{...edits,runtime:'wsl'},signal)
    const reference=await work(spec,plan,{...edits,runtime:'host'},signal)
    assert.deepEqual(result.changes,reference.changes)
    assert.deepEqual(result.tests,reference.tests)
    assert.deepEqual(result.tests[0].failed,[])
    assert.equal(result.usage,null)
    assert.match(result.summary,/^WSL /)
    assert.equal(readFileSync(source,'utf8'),text)
    console.log('PASS WSL '+agent+' changed independent copy, byte-for-byte result matches Windows, original unchanged')
  }
  await assert.rejects(processWSL('json',['not valid json'],{},signal),/task_wsl/)
  await assert.rejects(processWSL('trim',['sample'],{},AbortSignal.abort()),/aborted/i)
  console.log('PASS WSL invalid JSON and pre-cancellation terminate without a candidate')
} finally {
  rmSync(root,{recursive:true,force:true})
}
