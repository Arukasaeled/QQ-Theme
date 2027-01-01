// No filesystem, shell or model access. All functions run inside the caller's transaction.
const actions = new Set(['taskoffer','taskget','taskact','taskresult','taskapply','taskfinish'])
const closed = ['declined','rejected','cancelled','revoked','expired']
const tools = ['json','trim','replace','llama']
const checks = ['nonempty','trim','json','contains']
const secret = /-----BEGIN [\w ]*PRIVATE KEY-----|(?:api[_-]?key|password|secret|token|authorization)["']?\s*[:=]|bearer\s+\S+|\b(?:sk-|gh[pousr]_|github_pat_)[\w-]{12,}|(?:[a-z]:[\\/]|\\\\|file:\/\/|\/(?:home|Users|root|etc|mnt)\/)|\b[A-Z_][A-Z_0-9]{3,}=\S|data:\w+\/|<environment_context>|<system-reminder>/i
const safeName = /^(?!con\.|prn\.|aux\.|nul\.|com[1-9]\.|lpt[1-9]\.)(?!.*(?:credential|secret|password|token|private[-_]?key))[\p{L}\p{N}_][\p{L}\p{N}_. -]{0,88}\.(?:txt|md|json|csv|ts|js|tsx|jsx|py|css|html|yaml|yml|sql|rs|java|go|toml|xml|vue)$/iu
const size = text => new TextEncoder().encode(text).length
const fields = `id,batch,owner,assignee,title,status,revision,created,updated,expires,
  (SELECT count(*) FROM task_decisions d WHERE d.task=t.id AND d.revision=t.revision AND d.outcome IN ('applied','observed')) applied,
  (SELECT count(*) FROM task_decisions d WHERE d.task=t.id AND d.revision=t.revision AND d.outcome='rejected') rejected`

export function tasks({one,all,run,friend,blocked,requireValue:guard,string,randomUUID}) {
  const valid = value => guard(value,'invalid',400)
  const consistent = value => guard(value,'conflict',409)
  const sensitive = value => guard(!secret.test(value) && !/:\/\/[^\s/]+@/.test(value),'task_sensitive',400)
  function text(value,max,empty=false) {
    string(value,max,empty)
    sensitive(value)
    valid(!/[\ud800-\udfff]/u.test(value))
    return value
  }
  function array(value,min,max) {
    valid(Array.isArray(value) && value.length>=min && value.length<=max)
    return value
  }
  function selection(value,allowed,min=1) {
    const list=array(value,min,allowed.length)
    valid(list.every(item=>allowed.includes(item)) && new Set(list).size===list.length)
    return list
  }
  function files(values) {
    let total=0
    const names=new Set()
    return array(values,1,8).map(f=>{
      valid(typeof f?.name==='string' && safeName.test(f.name) && !names.has(f.name.toLowerCase()))
      names.add(f.name.toLowerCase())
      valid(typeof f.base==='string' && /^[0-9a-f]{64}$/.test(f.base))
      const body=text(f.text,65536,true)
      total+=size(body)
      guard(total<=65536,'too_large',413)
      return {name:f.name,base:f.base,text:body}
    })
  }
  function specification(data) {
    const selected=selection(data.checks,checks)
    valid(selected.includes('nonempty'))
    const spec={
      instruction:text(data.instruction,1600),
      criteria:text(data.criteria,600),
      tools:selection(data.tools,tools),
      checks:selected,
      expected:selected.includes('contains') ? text(data.expected,200) : '',
      context:array(data.context,0,8).map(row=>{
        valid(['human','agent','status'].includes(row?.kind))
        return {kind:row.kind,body:text(row.body,8000)}
      }),
      files:files(data.files),
      feedback:''
    }
    guard(size(JSON.stringify(spec))<=180000,'too_large',413)
    return spec
  }
  function executionPlan(plan,spec) {
    guard(spec.tools.includes(plan?.agent))
    valid(Number.isInteger(plan.seconds) && plan.seconds>=5 && plan.seconds<=300)
    if (plan.agent==='llama') {
      valid(Number.isInteger(plan.tokens) && plan.tokens>=32 && plan.tokens<=8192)
      valid(typeof plan.model==='string' && /^[A-Za-z0-9_.-]{1,48}$/.test(plan.model))
      sensitive(plan.model)
      return {agent:plan.agent,model:plan.model,tokens:plan.tokens,seconds:plan.seconds}
    }
    return {agent:plan.agent,model:'',tokens:0,seconds:plan.seconds}
  }
  function report(value,spec,plan) {
    valid(value && typeof value==='object')
    const changes=files(value.changes)
    for (const change of changes) {
      const original=spec.files.find(file=>file.name===change.name)
      guard(original && original.base===change.base && original.text!==change.text)
    }
    const tests=array(value.tests,spec.files.length,spec.files.length).map((entry,i)=>{
      valid(entry?.name===spec.files[i].name)
      const passed=selection(entry.passed,spec.checks,0)
      const failed=selection(entry.failed,spec.checks,0)
      valid(passed.length+failed.length===spec.checks.length && !failed.some(c=>passed.includes(c)))
      // Recompute the declared checks on the exact candidate, including unchanged files.
      const body=(changes.find(file=>file.name===entry.name) || spec.files[i]).text
      for (const check of spec.checks) {
        let ok
        if (check==='json') {
          try { JSON.parse(body); ok=true } catch { ok=false }
        } else if (check==='nonempty') ok=!!body.trim()
        else if (check==='trim') ok=!/[ \t]$/m.test(body)
        else ok=body.includes(spec.expected)
        guard(ok===passed.includes(check),'task_tests',400)
      }
      return {name:entry.name,passed,failed}
    })
    // A tool label alone is not an authorization to return arbitrary edits.
    if (plan.agent==='trim') {
      for (const original of spec.files) {
        const body=(changes.find(file=>file.name===original.name) || original).text
        guard(body===original.text.replace(/(?<![ \t])[ \t]+$/gm,''),'task_scope')
      }
    }
    if (plan.agent==='json') {
      const compact=body=>{
        try { JSON.parse(body) } catch { guard(false,'task_json',400) }
        return body.replace(/"(?:\\.|[^"\\])*"|\s+/gu,token=>token.startsWith('"')?token:'')
      }
      for (const change of changes) {
        guard(compact(change.text)===compact(spec.files.find(file=>file.name===change.name).text),'task_scope')
      }
    }
    if (plan.agent==='replace') guard(changes.length===1,'task_scope')
    let usage=null
    if (plan.agent==='llama') {
      const {input,output}=value.usage || {}
      valid(Number.isSafeInteger(input) && input>=0 && Number.isSafeInteger(output) && output>=0 && output<=plan.tokens)
      usage={input,output}
    }
    return {changes,tests,usage,summary:text(value.summary,1000)}
  }
  const audit=(t,actor,op,now,item=null)=>run('INSERT INTO task_audit(task,revision,actor,op,item,at) VALUES(?,?,?,?,?,?)',t.id,t.revision,actor,op,item,now)
  const touch=(t,notify)=>{ notify.add(t.owner); notify.add(t.assignee) }
  function terminate(t,actor,status,now,notify) {
    run(`UPDATE delegations SET title='',spec=NULL,plan=NULL,result=NULL,execution=NULL,runUntil=NULL,
      status=?,updated=? WHERE id=?`,status,now,t.id)
    audit(t,actor,status,now)
    touch(t,notify)
  }
  function sweep(now,notify) {
    for (const t of all('SELECT id,owner,assignee,revision FROM delegations WHERE spec IS NOT NULL AND expires<=?',now)) {
      terminate(t,null,'expired',now,notify)
    }
  }
  function disconnect(user,peer,now,notify) {
    for (const t of all(`SELECT id,owner,assignee,revision FROM delegations WHERE spec IS NOT NULL AND
      ((owner=? AND assignee=?) OR (owner=? AND assignee=?))`,user,peer,peer,user)) {
      terminate(t,user,'revoked',now,notify)
    }
  }
  function state(user,now) {
    const list=all(`SELECT ${fields} FROM delegations t WHERE owner=? OR assignee=?
      ORDER BY (status IN ('offered','accepted','running','ready','submitted') AND expires>?) DESC,updated DESC,id LIMIT 150`,user,user,now)
    return {tasks:list.map(t=>!closed.includes(t.status) && t.expires<=now ? {...t,title:'',status:'expired'} : t)}
  }
  function offer(user,data,now,notify) {
    const peers=array(data.peers,1,8).map(p=>string(p)).sort()
    valid(new Set(peers).size===peers.length)
    for (const peer of peers) guard(peer!==user && friend(user,peer) && !blocked(user,peer))
    const batch=string(data.request)
    const seconds=data.seconds
    valid(Number.isInteger(seconds) && seconds>=30 && seconds<=604800)
    const title=text(data.title,80)
    const spec=JSON.stringify(specification(data))
    const previous=all('SELECT * FROM delegations WHERE owner=? AND batch=? ORDER BY assignee',user,batch)
    if (previous.length) {
      consistent(previous.length===peers.length && previous.every((t,i)=>t.assignee===peers[i] && t.expires>now &&
        t.title===title && t.spec===spec && t.expires-t.created===seconds*1000))
      return {ids:previous.map(t=>t.id),batch}
    }
    guard(one(`SELECT count(*) AS n FROM delegations WHERE owner=? AND spec IS NOT NULL AND expires>?`,user,now).n+peers.length<=50,'rate_limit',429)
    const ids=peers.map(peer=>{
      guard(one(`SELECT count(*) AS n FROM delegations WHERE assignee=? AND spec IS NOT NULL AND expires>?`,peer,now).n<50,'rate_limit',429)
      const id=randomUUID()
      run(`INSERT INTO delegations(id,batch,owner,assignee,title,status,revision,created,updated,expires,spec)
        VALUES(?,?,?,?,?,'offered',1,?,?,?,?)`,id,batch,user,peer,title,now,now,now+seconds*1000,spec)
      audit({id,revision:1},user,'offered',now)
      notify.add(peer)
      return id
    })
    return {ids,batch}
  }
  function execute(user,action,data,now,notify) {
    if (!actions.has(action)) return undefined
    if (action==='taskoffer') return offer(user,data,now,notify)
    const t=one(`SELECT ${fields},spec,plan,execution,runUntil,result FROM delegations t WHERE id=?`,string(data.id))
    guard(t && (user===t.owner || user===t.assignee) && friend(t.owner,t.assignee) && !blocked(t.owner,t.assignee))
    const owner=user===t.owner
    if (action==='taskget') {
      notify.clear()
      guard(t.expires>now || closed.includes(t.status))
      const spec=JSON.parse(t.spec)
      if (!owner && t.status==='offered') {
        spec.files=spec.files.map(f=>({...f,text:''}))
        spec.context=[]
      }
      return {...t,spec,plan:JSON.parse(t.plan),result:JSON.parse(t.result),
        decisions:all('SELECT item,outcome,deadline,request FROM task_decisions WHERE task=? AND revision=? ORDER BY rowid',t.id,t.revision),
        audit:all('SELECT seq,revision,actor,op,item,at FROM task_audit WHERE task=? ORDER BY seq DESC LIMIT 100',t.id)}
    }
    guard(t.expires>now && t.spec!==null)
    consistent(data.revision===t.revision)
    const spec=JSON.parse(t.spec)
    const plan=JSON.parse(t.plan)
    const result=JSON.parse(t.result)
    touch(t,notify)
    const active=['offered','accepted','running','ready','submitted','done'].includes(t.status)
    const change=(status,op=status,item=null)=>{
      run('UPDATE delegations SET status=?,updated=? WHERE id=?',status,now,t.id)
      audit(t,user,op,now,item)
      return {id:t.id,status}
    }
    const finishItem=(op,item)=>{
      const count=one(`SELECT count(*) n FROM task_decisions WHERE task=? AND revision=?
        AND outcome IN ('applied','observed','rejected')`,t.id,t.revision).n
      return change(count===result.changes.length ? 'done' : 'submitted',op,item)
    }
    if (action==='taskact') {
      const op=data.op
      if (op==='accept') {
        guard(!owner)
        const next=JSON.stringify(executionPlan(data.plan,spec))
        if (t.status==='accepted' && t.plan===next) return {id:t.id,status:t.status}
        guard(t.status==='offered')
        run('UPDATE delegations SET plan=? WHERE id=?',next,t.id)
        return change('accepted')
      }
      if (op==='start') {
        guard(!owner && t.status==='accepted')
        const execution=randomUUID()
        const runUntil=Math.min(t.expires,now+plan.seconds*1000)
        run('UPDATE delegations SET execution=?,runUntil=? WHERE id=?',execution,runUntil,t.id)
        return {...change('running'),execution,runUntil}
      }
      if (op==='reset' || op==='ready') {
        guard(!owner && t.execution===data.execution && (t.status==='running' || t.status==='ready'))
        if (op==='ready') {
          guard(t.runUntil>now && t.status==='running')
          return change('ready')
        }
        run('UPDATE delegations SET execution=NULL,runUntil=NULL WHERE id=?',t.id)
        return change('accepted','reset')
      }
      if (op==='revise') {
        guard(owner && t.status==='submitted' && !t.applied && !t.rejected && t.revision<20)
        consistent(!one("SELECT 1 FROM task_decisions WHERE task=? AND revision=? AND outcome='pending'",t.id,t.revision))
        spec.feedback=text(data.feedback,600)
        run(`UPDATE delegations SET spec=?,plan=NULL,result=NULL,execution=NULL,runUntil=NULL,revision=revision+1 WHERE id=?`,
          JSON.stringify(spec),t.id)
        t.revision++
        return change('offered','revise')
      }
      if (op!=='rejectfile' && op!=='conflict') {
        const target=owner
          ? op==='revoke' && active ? 'revoked' : op==='reject' && t.status==='submitted' && !t.applied ? 'rejected' : null
          : op==='decline' && t.status==='offered' ? 'declined' : op==='cancel' && ['accepted','running','ready'].includes(t.status) ? 'cancelled' : null
        guard(target)
        if (owner) consistent(!one("SELECT 1 FROM task_decisions WHERE task=? AND outcome='pending' AND (deadline>? OR ?='rejected')",t.id,now,target))
        terminate(t,user,target,now,notify)
        return {id:t.id,status:target}
      }
    }
    if (action==='taskresult') {
      guard(!owner && (t.status==='ready' || t.status==='submitted') && t.execution===data.execution)
      const next=JSON.stringify(report(data.result,spec,plan))
      if (t.status==='submitted') {
        consistent(t.result===next)
        return {id:t.id,status:t.status}
      }
      run('UPDATE delegations SET result=? WHERE id=?',next,t.id)
      return change('submitted')
    }
    guard(owner && result && (t.status==='submitted' || t.status==='done'))
    const item=data.item
    valid(Number.isInteger(item) && item>=0 && item<result.changes.length)
    const request=string(data.request)
    const prior=one('SELECT * FROM task_decisions WHERE task=? AND request=?',t.id,request)
    if (prior) consistent(prior.revision===t.revision && prior.item===item)
    if (action==='taskfinish') {
      guard(prior && ['applied','observed','conflict','error'].includes(data.outcome))
      if (prior.outcome===data.outcome) return {id:t.id,status:t.status}
      consistent(t.status==='submitted' && prior.outcome==='pending')
      if (data.outcome==='observed') consistent(prior.deadline<=now)
      run('UPDATE task_decisions SET outcome=? WHERE task=? AND request=?',data.outcome,t.id,request)
      return finishItem(data.outcome,item)
    }
    // A repeated authorization cannot grant a second write, even on another device.
    consistent(t.status==='submitted' && !prior && !one(`SELECT 1 FROM task_decisions WHERE task=? AND revision=? AND item=?
      AND outcome IN ('pending','applied','observed','rejected')`,t.id,t.revision,item))
    const outcome=action==='taskapply' ? 'pending' : data.op==='rejectfile' ? 'rejected' : 'conflict'
    if (outcome==='pending') {
      guard(result.changes[item].base===data.base && !result.tests.some(test=>test.failed.length),'task_tests')
    }
    const deadline=Math.min(now+15000,t.expires)
    run('INSERT INTO task_decisions VALUES(?,?,?,?,?,?)',t.id,t.revision,item,request,outcome,deadline)
    return {...finishItem(outcome,item),deadline}
  }
  return {state,execute,disconnect,sweep}
}
