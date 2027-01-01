import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Copy, Download, KeyRound, LockKeyhole, Paperclip, RotateCw, Send, X } from 'lucide-react'
import { community, cursor, explanations, type Feed } from './social-client'
import type { Chat, ChatMember, ChatMessage } from './community-types'
import {
  asBytes, asBase64, attachmentLimit, createDevice, enroll, inspectCard,
  letterBody, letterName, openLetter, roster, rotate, sealLetter,
  type Card, type InnerFile, type Letter, type Packet, type Vault
} from './sealed'
import { vaultFor } from './sealed-vault'
import './sealed.css'

type Props = { feed:Feed; chat:Chat; seq?:number; close:()=>void; refresh:()=>Promise<void> }
const errors:Record<string,string> = {
  sealed_store:'本机密钥库不可用，请检查 Profile 存储权限。',
  sealed_stale:'另一个窗口已更新密钥，请返回并重新打开。',
  sealed_members:'群成员或授权已改变，发送已停止。请重新核对收件人。',
  sealed_missing:'请至少为每位当前成员登记一台设备。每封信最多支持 96 台设备。',
  sealed_actor:'公钥卡与所选账号不符。',
  sealed_duplicate:'已登记此设备，或它是本机的旧密钥。',
  sealed_author:'未信任发件设备。请通过独立渠道向本人核对并登记公钥卡。',
  sealed_not_recipient:'本机未列入这封信的收件设备。请使用原设备或预先登记的备用设备。',
  sealed_route:'作者或对话不匹配，已拒绝显示正文。',
  sealed_size:'附件需为非空文件，最大 72 KiB。密文总大小不能超过 300 KiB。',
  sealed_expired:'信件已过期、被撤回或失去访问权限。',
  sealed_copy:'剪贴板不可用，请手动复制公钥卡。',
  sealed_invalid:'格式无效，请核对公钥卡或文件名。'
}
const explain = (reason:unknown) => {
  const code = reason instanceof Error ? reason.message : ''
  return errors[code] || explanations[code] || '加密或验证失败，未显示或发送新内容。'
}
const fp = (kid:string)=>kid.match(/.{1,5}/g)?.join(' ')
function saveFile(file:InnerFile) {
  const href = URL.createObjectURL(new Blob([asBytes(file.base64)],{ type:'application/octet-stream' }))
  const anchor = document.createElement('a')
  anchor.download = 'letter-' + file.name + '.bin'
  anchor.href = href
  anchor.click()
  setTimeout(()=>URL.revokeObjectURL(href),60000)
}
async function readPage(feed:Feed, chat:Chat, seq?:number) {
  const page = await community(feed,'history',{ ...cursor(chat),after:seq === undefined ? undefined : seq-1 })
  const row = page.rows.find(m=>m.seq===seq)
  if (seq!==undefined && (!row || row.removed || row.body!==letterBody || row.file?.name!==letterName ||
      !row.file.available || row.file.expires<=Date.now())) throw Error('sealed_expired')
  return { members:page.members,row }
}

type Work = (fn:()=>Promise<void>)=>Promise<void>
function DeviceBook({vault,members,store,work,inform}:{
  vault:Vault; members:ChatMember[]; store:(update:Vault)=>Promise<void>; work:Work; inform:(s:string)=>void
}) {
  const [target,setTarget] = useState(members.find(m=>m.id!==vault.actor)?.id || vault.actor)
  const [input,setInput] = useState('')
  const [candidate,setCandidate] = useState<Card>()
  const [confirm,setConfirm] = useState('')
  const local = vault.current?.card
  return <div className="qq-stack">
    {local && <>
      <h3>本机公钥</h3>
      <small>账号 {local.actor} · 完整指纹</small>
      <code>{fp(local.kid)}</code>
      <div className="qq-line">
        <button onClick={()=>work(async()=>{
          try { await navigator.clipboard.writeText(local.code) } catch { throw Error('sealed_copy') }
          inform('已复制本机公钥卡。请通过当面或可信通话核对完整指纹。')
        })}><Copy/>复制公钥卡</button>
        <button onClick={()=>setConfirm('rotate')}><RotateCw/>轮换本机密钥</button>
      </div>
      <details><summary>查看可分享的公钥卡</summary>
        <textarea readOnly rows={3} aria-label="本机公钥卡" value={local.code} onFocus={e=>e.target.select()}/>
      </details>
      {confirm==='rotate' && <div className="qq-meta qq-stack">
        <p>保留旧解密钥匙用于阅读历史。轮换后需通知所有联系人移除旧卡并重新核验新卡。</p>
        <div className="qq-line">
          <button onClick={()=>setConfirm('')}>取消</button>
          <button className="danger" onClick={()=>work(async()=>store(rotate(vault,await createDevice(vault.actor))))}>确认轮换</button>
        </div>
      </div>}
      <h3>登记可信设备</h3>
      <select aria-label="公钥卡持有人" value={target} onChange={e=>{setTarget(e.target.value);setInput('');setCandidate(undefined)}}>
        {members.map(m=><option key={m.id} value={m.id}>{m.id===vault.actor?'我的其他设备':m.name} · {m.id}</option>)}
      </select>
      <textarea value={input} aria-label="待验证的公钥卡" rows={2} maxLength={2048} spellCheck={false}
        onChange={e=>{setInput(e.target.value);setCandidate(undefined)}} placeholder="粘贴这台设备生成的公钥卡"/>
      <div className="qq-line">
        <button disabled={!input.trim() || !members.some(m=>m.id===target)} onClick={()=>work(async()=>{
          setCandidate(await inspectCard(input.trim(),target))
        })}>检查公钥卡</button>
      </div>
      {candidate && members.some(m=>m.id===target) && <div className="qq-meta qq-stack">
        <strong>请与本人核对账号及完整指纹</strong>
        <small>{candidate.actor}</small><code>{fp(candidate.kid)}</code>
        <p>请当面或通过独立可信渠道确认。仅凭本对话内的公钥卡无法确认身份。</p>
        <div className="qq-line">
          <button onClick={()=>setCandidate(undefined)}>取消</button>
          <button className="primary" onClick={()=>work(async()=>store(enroll(vault,candidate)))}>已线下核对并信任</button>
        </div>
      </div>}
      {vault.contacts.map(c=><div key={c.kid} className="qq-seal-device">
        <div className="qq-line">
          <strong>{c.actor===vault.actor?'我的其他设备':members.find(m=>m.id===c.actor)?.name || '已登记账号'}</strong>
          <small>{c.actor}</small>
          <button className="ml-auto danger" onClick={()=>setConfirm(c.kid)}>移除信任</button>
        </div>
        <code>{fp(c.kid)}</code>
        {confirm===c.kid && <div className="qq-line">
          <small>对本机所有对话生效。该设备发出的旧信件也将无法验签。</small>
          <button onClick={()=>setConfirm('')}>取消</button>
          <button className="danger" onClick={()=>work(async()=>store({ ...vault,contacts:vault.contacts.filter(x=>x.kid!==c.kid) }))}>
            确认移除
          </button>
        </div>}
      </div>)}
    </>}
    <small>私钥留在当前 Profile。要在另一台设备恢复信件，请在发信前让每位发件人登记那台设备。无法从服务端恢复丢失的私钥。</small>
    {!local && <div className="qq-line"><button className="primary" onClick={()=>work(async()=>{
      await store(rotate(vault,await createDevice(vault.actor)))
    })}><KeyRound/>生成本机密钥</button></div>}
  </div>
}

export function SealedLetter(props:Props) {
  return <Desk key={[props.feed.me.id,props.chat.membership,props.seq].join('/')} {...props}/>
}
function Desk({ feed,chat,seq,close,refresh }:Props) {
  const me = feed.me.id
  const [vault,setVault] = useState<Vault>()
  const [members,setMembers] = useState<ChatMember[]>([])
  const [row,setRow] = useState<ChatMessage>()
  const [confirmed,setConfirmed] = useState<string[]>([])
  const [body,setBody] = useState('')
  const [file,setFile] = useState<InnerFile>()
  const [seconds,setSeconds] = useState(86400)
  const [letter,setLetter] = useState<Letter>()
  const [pending,setPending] = useState<Packet>()
  const [error,setError] = useState('')
  const [info,setInfo] = useState('')
  const [busy,setBusy] = useState(false)
  const [book,setBook] = useState(false)
  const lock = useRef(false)
  const live = useRef(false)
  const lastRoster = useRef('')
  const revision = useRef(-1)
  const initial = useRef(true)
  const picker = useRef<HTMLInputElement>(null)
  const work:Work = async fn=>{
    if (lock.current) return
    lock.current=true
    setBusy(true)
    setError('')
    setInfo('')
    try { await fn() } catch (reason) { if(live.current) setError(explain(reason)) }
    finally { lock.current=false; if(live.current) setBusy(false) }
  }
  const update = (next:ChatMember[])=>{
    const current = roster(next)
    if (lastRoster.current!==current) {
      setConfirmed([])
      setPending(undefined)
      lastRoster.current=current
    }
    setMembers(next)
  }
  useEffect(()=>{
    live.current=true
    return ()=>{live.current=false}
  },[])
  useEffect(()=>{
    let stop=false
    void Promise.all([vaultFor(me),readPage(feed,chat,seq)]).then(([keys,page])=>{
      if(stop) return
      if(keys.revision>revision.current) {
        revision.current=keys.revision
        setVault(keys)
        setLetter(undefined)
        setPending(undefined)
        setConfirmed([])
      }
      setRow(page.row)
      update(page.members)
      if(initial.current) {
        initial.current=false
        setBook(!keys.current)
      }
    }).catch(reason=>{
      if(stop) return
      setLetter(undefined)
      setRow(undefined)
      update([])
      setError(explain(reason))
    })
    return ()=>{stop=true}
  },[feed,chat,me,seq])
  useEffect(()=>{
    if(!row?.file) return
    const timer=setTimeout(()=>{
      setLetter(undefined)
      setRow(undefined)
      setError(errors.sealed_expired)
    },Math.max(0,row.file.expires-Date.now()))
    return ()=>clearTimeout(timer)
  },[row])
  const store = async (next:Vault)=>{
    const saved=await vaultFor(me,next)
    revision.current=saved.revision
    setVault(saved)
    setPending(undefined)
    setLetter(undefined)
    setConfirmed([])
    setInfo('设备列表已更新。请核对收件人。')
  }
  const send = async ()=>{
    if(!vault?.current || !ready) return
    const route = { actor:me,thread:chat.thread,request:crypto.randomUUID() }
    const packet = pending ?? await sealLetter(vault,members,route,{ body,file },seconds)
    const [fresh,keys] = await Promise.all([readPage(feed,chat),vaultFor(me)])
    if(!live.current) return
    if(keys.revision!==vault.revision) throw Error('sealed_stale')
    if(roster(fresh.members)!==roster(members)) {
      update(fresh.members)
      throw Error('sealed_members')
    }
    // The same randomized envelope must be retried verbatim after an unknown result.
    setPending(packet)
    await community(feed,'message',{ ...cursor(chat),...packet })
    if(!live.current) return
    setBody('')
    setFile(undefined)
    setPending(undefined)
    close()
    await refresh()
  }
  const read = async ()=>{
    if(!vault?.current || seq===undefined) return
    setLetter(undefined)
    const { row:message } = await readPage(feed,chat,seq)
    if(!message) throw Error('sealed_expired')
    const file = await community(feed,'download',{ ...cursor(chat),seq })
    if(file.name!==letterName) throw Error('sealed_invalid')
    const plain = await openLetter(vault,file.base64,{ actor:message.actor,thread:chat.thread,request:message.request })
    if((await vaultFor(me)).revision!==vault.revision) throw Error('sealed_stale')
    if(!message.file || message.file.expires<=Date.now()) throw Error('sealed_expired')
    if(live.current) setLetter(plain)
  }
  const active = vault?.current
  const cards = active && vault ? [active.card,...vault.contacts] : []
  const ready = members.length>1 && members.every(m=>confirmed.includes(m.id) && cards.some(c=>c.actor===m.id))
  return <>
    <div className="qq-line qq-thread-head">
      <button aria-label="返回对话" onClick={close}><ArrowLeft/></button>
      <LockKeyhole size={17}/><h3>加密信件</h3><small className="flex-1 truncate">{chat.title}</small>
      <button onClick={()=>setBook(!book)} disabled={!active || busy} aria-pressed={book}><KeyRound/>{book?'返回信件':'管理密钥'}</button>
    </div>
    <div className="qq-scroll qq-seal scrollbar-sleek">
      {error && <p role="alert">{error}</p>}
      {info && <p role="status">{info}</p>}
      {!vault && !error && <p role="status">读取本机密钥与成员列表…</p>}
      {vault && <fieldset className="qq-stack" disabled={busy} aria-busy={busy}>
        {book || !active ? <DeviceBook key={vault.revision} vault={vault} members={members} store={store} work={work} inform={setInfo}/>
        : seq!==undefined ? <div className="qq-stack">
          {row && <small>{row.name} · {row.actor} · {new Date(row.at).toLocaleString()}</small>}
          {letter && row ? <>
            <div className="qq-line"><strong>已在本机验签并解密</strong><button onClick={()=>setLetter(undefined)}>隐藏正文</button></div>
            <p className="qq-seal-text">{letter.body}</p>
            {letter.file && <div className="qq-line">
              <button onClick={()=>letter.file && saveFile(letter.file)}><Download/>保存解密附件</button><small>{letter.file.name} · 另存为 .bin</small>
            </div>}
          </> : <div className="qq-line">
            <button className="primary" disabled={!row} onClick={()=>work(read)}>验证并打开</button>
            <small>只信任已核对过的发件设备。</small>
          </div>}
        </div>
        : <>
          <label>正文<textarea rows={4} maxLength={6000} spellCheck={false} value={body}
            onChange={e=>{setBody(e.target.value);setPending(undefined)}} placeholder="仅发送给下方已核验的设备"/></label>
          <div className="qq-line">
            <input hidden type="file" ref={picker} aria-label="选择加密附件" onChange={e=>{
              const f=e.target.files?.[0]
              e.target.value=''
              if (f) void work(async()=>{
                if(!f.size || f.size>attachmentLimit) throw Error('sealed_size')
                const base64=asBase64(new Uint8Array(await f.arrayBuffer()))
                setFile({ name:f.name,base64 })
                setPending(undefined)
              })
            }}/>
            <button onClick={()=>picker.current?.click()}><Paperclip/>添加附件</button>
            <small className="flex-1 truncate">{file?.name || '最多 72 KiB'}</small>
            {file && <button aria-label="移除加密附件" onClick={()=>{setFile(undefined);setPending(undefined)}}><X/></button>}
            <select aria-label="信件有效期" value={seconds} onChange={e=>{setSeconds(Number(e.target.value));setPending(undefined)}}>
              <option value={3600}>1 小时</option><option value={86400}>1 天</option><option value={604800}>7 天</option>
            </select>
          </div>
          <div className="qq-meta qq-stack">
            <strong>逐一确认收件人及设备</strong>
            {members.map(m=>{
              const devices=cards.filter(c=>c.actor===m.id)
              return <div key={m.id}>
                <label className="qq-line">
                  <input type="checkbox" disabled={!devices.length} checked={confirmed.includes(m.id)}
                    onChange={e=>setConfirmed(e.target.checked?[...confirmed,m.id]:confirmed.filter(id=>id!==m.id))}/>
                  {m.id===me?'我':m.name} · {m.id} · {devices.length?devices.length+' 台':'请先登记公钥卡'}
                </label>
                {devices.map(c=><code key={c.kid}>{fp(c.kid)}</code>)}
              </div>
            })}
            {members.length<2 && <small>需要至少一名其他成员。</small>}
          </div>
          <small>仅本封正文及附件加密。服务可见成员、时间与密文大小。已保存的副本无法追回，离开会丢失未发草稿。</small>
          <div className="qq-line">
            <button className="primary" disabled={!ready || !(body.trim() || file)} onClick={()=>work(send)}>
              <Send/>{pending?'重试同一封信':'加密并发送'}
            </button>
            {pending && <small>请先核对原消息，修改内容将作为新信发送。</small>}
          </div>
        </>}
      </fieldset>}
    </div>
  </>
}
