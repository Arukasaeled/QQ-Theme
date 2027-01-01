import { useEffect, useState } from 'react'
import { ShieldCheck, Laptop } from 'lucide-react'
import { failure, send, community, type Feed } from './social-client'
import { time, type Run } from './SocialDialog'
import type { CommunityApi } from './community-types'

export function Pairing() {
  const [device,setDevice] = useState<string|null>()
  const [reset,setReset] = useState(false)
  const [error,setError] = useState('')
  const load = async (action:string) => {
    try {
      const result=await send<string|null>(action)
      setDevice(result.value)
      setReset(false)
      setError('')
    } catch(reason) { setError(failure(reason)) }
  }
  useEffect(()=>{void load('deviceinfo')},[])
  if (!device) return null
  return <details className="qq-meta"><summary>配对此设备</summary>
    <p>在受管端用同一个 Orca 账号登录，进入「设备」，核对并批准下方公钥，再点击连接。</p>
    <code className="select-text">{device}</code>
    <div className="qq-line"><button onClick={()=>navigator.clipboard.writeText(device).catch(()=>setError('请手动复制公钥'))}>复制公钥</button>
      {reset ? <><button onClick={()=>setReset(false)}>取消</button><button className="danger" onClick={()=>load('newdevice')}>确认替换本机密钥</button></>
        : <button onClick={()=>setReset(true)}>更换公钥</button>}</div>
    {reset && <p>旧公钥将无法在本机使用，请在受管端同步撤销旧授权。</p>}
    {error && <p role="alert">{error}</p>}
  </details>
}

export function SocialDevices({feed,run,revision}:{feed:Feed;run:Run;revision:number}) {
  const [label,setLabel] = useState('')
  const [device,setDevice] = useState('')
  const [confirm,setConfirm] = useState('')
  const [eraseConfirm,setEraseConfirm] = useState('')
  const [erasing,setErasing] = useState(false)
  const [usage,setUsage] = useState<CommunityApi['usage'][1]>()
  const [error,setError] = useState('')
  useEffect(()=>{
    let stop=false
    void community(feed,'usage',{}).then(data=>{if(!stop){setUsage(data);setError('')}})
      .catch(reason=>{if(!stop)setError(failure(reason))})
    return ()=>{stop=true}
  },[revision])
  return <div className="qq-scroll qq-stack">
    <section className="qq-meta">
      <h3 className="qq-line"><ShieldCheck size={18}/> {feed.paired?'已配对设备':'受管端'} · {feed.me.name}</h3>
      <p>已启用 HTTPS 与 WSS。普通消息、附件和委托对服务端可见。加密信件仅保护信件内的正文和附件。</p>
      {usage && <small>{usage.messages} 条消息 · {usage.posts} 条动态 · 附件 {(usage.bytes/1048576).toFixed(2)} / {usage.limit/1048576} MiB</small>}
      {error && <p role="alert">{error}</p>}
    </section>
    <label className="qq-line">
      <input type="checkbox" checked={!!feed.remember} onChange={async e=>{
        try {
          await send('remember',feed.me.id,e.target.checked)
          window.dispatchEvent(new Event('qq:refresh'))
        } catch(reason) {setError(failure(reason))}
      }}/>下次登录此账号时自动连接
    </label>
    <small>仅限当前 Profile 和服务地址。手动断开会同时关闭自动连接。</small>
    {!feed.paired && <details><summary>授权我的另一台设备</summary>
      <div className="qq-stack">
        <small>仅粘贴自己设备上显示的公钥。新设备将能访问本账号的好友、历史记录、文件和委托，授权 30 天。</small>
        <label>设备名称<input maxLength={32} value={label} onChange={e=>setLabel(e.target.value)}/></label>
        <label>目标设备公钥<textarea rows={2} maxLength={80} value={device} onChange={e=>{setDevice(e.target.value.trim());setConfirm('')}}/></label>
        <div className="qq-line"><button disabled={!label.trim()||device.length!==59} className="primary" onClick={()=>{
          if (confirm!=='pair') {setConfirm('pair');return}
          void run('pair',{device,label},'设备已授权',()=>{setLabel('');setDevice('');setConfirm('')})
        }}>{confirm==='pair'?'确认授权 '+label:'核对并授权'}</button></div>
      </div>
    </details>}
    <section><h3>设备授权记录</h3>
      {!feed.devices.length && <p className="qq-empty">尚无配对设备</p>}
      {feed.devices.map(d=><div className="qq-person-row" key={d.device}>
        <Laptop size={18}/><div className="min-w-0 flex-1">
          <strong>{d.label}{d.current?' · 本机':''}</strong>
          <small className="block">{d.revoked?'已撤销':d.active?'有效至 '+time(d.expires):'已过期'} · {d.device.slice(-10)}</small>
          <small>{d.lastSeen?'最近登录 '+time(d.lastSeen):'尚未登录'}</small>
        </div>
        {d.active && (!feed.paired||d.current) && <button className="danger" onClick={()=>{
          if(confirm!==d.device) {setConfirm(d.device);return}
          void run('unpair',{device:d.device},'已撤销授权',()=>setConfirm(''))
        }}>{confirm===d.device?'确认断开并撤销':'撤销'}</button>}
      </div>)}
    </section>
    <button disabled={erasing} onClick={()=>window.dispatchEvent(new CustomEvent('qq:disconnect',{detail:{user:feed.me.id}}))}>断开好友服务</button>
    {!feed.paired && <details className="qq-meta">
      <summary className="danger">永久销户</summary>
      <p>将永久删除好友关系、私聊、本人创建的群与共享会话（包括其他人的发言）、本人发布的内容、配对授权和相关委托。其他人创建的群会保留其他成员的发言。</p>
      <p>已下载文件与备份无法追回。Orca 账号、原生 Session、本机工作区和本地密钥不受影响。再次主动连接将得到新好友 ID。</p>
      <label>输入本人好友 ID 以确认
        <input className="select-text" value={eraseConfirm} maxLength={18} onChange={e=>setEraseConfirm(e.target.value.trim())} />
      </label>
      <button className="danger" disabled={erasing || eraseConfirm!==feed.me.id} onClick={async()=>{
        if (eraseConfirm!==feed.me.id) return
        setErasing(true)
        setError('')
        try {
          await send('erase',feed.me.id,{confirm:eraseConfirm})
          window.dispatchEvent(new CustomEvent('qq:disconnect',{detail:{user:feed.me.id,erased:true}}))
        } catch(reason) {
          setError(failure(reason))
          setErasing(false)
        }
      }}>{erasing?'正在删除…':'确认永久销户'}</button>
    </details>}
  </div>
}
