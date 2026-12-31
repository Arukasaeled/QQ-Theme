import { request } from 'node:https'
import { readFileSync } from 'node:fs'
import { createPublicKey, X509Certificate } from 'node:crypto'
import { join, resolve } from 'node:path'

const dir=resolve(process.env.QQ_SOCIAL_DIR || 'local')
const read=name=>readFileSync(join(dir,name))
const url=process.env.QQ_SOCIAL_URL || 'https://127.0.0.1:47437'
try {
  if (!url.startsWith('https://') || new URL(url).origin!==url) throw Error('invalid_url')
  const ca=process.env.QQ_SOCIAL_SYSTEM_CA==='1' ? undefined : read('server.pem')
  if (ca) console.log('TLS 证书到期时间',new X509Certificate(ca).validTo)
  const issuer=createPublicKey(read('issuer.pub'))
  if (issuer.asymmetricKeyType!=='ed25519') throw Error('invalid_issuer')
  if (process.argv.includes('--managed')) {
    if (!issuer.equals(createPublicKey(read('issuer.key')))) throw Error('issuer_mismatch')
    console.log('本机签发密钥与验证公钥匹配')
  }
  await new Promise((done,fail)=>{
    const req=request(url+'/health',{ca,minVersion:'TLSv1.2',rejectUnauthorized:true,signal:AbortSignal.timeout(5000)},res=>{
      let body=''
      res.setEncoding('utf8')
      res.on('data',chunk=>{body+=chunk; if (body.length>1024) res.destroy(Error('unexpected_reply'))})
      res.on('error',fail)
      res.on('end',()=>{
        try {
          const info=JSON.parse(body)
          if (res.statusCode===200 && info.service==='orca-qq' && info.version===1) return done()
        } catch { /* non-JSON response */ }
        fail(Error('unexpected_reply'))
      })
    })
    req.on('error',fail)
    req.end()
  })
  console.log('HTTPS /health 通过。账号、邀请和 WSS 需另行验证。')
} catch (error) {
  const code=error.code || error.message
  console.error('诊断未通过',code)
  process.exitCode=1
}
