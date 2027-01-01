import { request } from 'node:https'
import { randomUUID, sign } from 'node:crypto'

export function issueProof(subject: string, origin: string, key: Buffer, device = false, resume?: string) {
  const payload = Buffer.from(JSON.stringify({
    iss: device ? 'orca-qq:device' : 'orca-qq:managed', sub: subject, aud: origin, nonce: randomUUID(), exp: Date.now() + 30000,
    resume
  })).toString('base64url')
  return payload + '.' + sign(null, Buffer.from(payload), key).toString('base64url')
}

export class ServiceFailure extends Error {
  status: number
  constructor(status: number, code: string) { super(code); this.status = status }
}

export function callSocial(origin: string, ca: Buffer | undefined, token: string | null, action: string, data: unknown) {
  if (!/^https:\/\//.test(origin) || new URL(origin).origin !== origin || !/^[a-z]+$/.test(action)) throw Error('config')
  const body = JSON.stringify(data ?? {})
  return new Promise<unknown>((resolve, reject) => {
    const req = request(origin + '/v1/' + action, {
      method: 'POST', ca, minVersion: 'TLSv1.2', rejectUnauthorized: true,
      signal: AbortSignal.timeout(10000),
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }
    }, res => {
      const chunks: Buffer[] = []
      let size = 0
      res.on('data', (chunk: Buffer) => {
        size += chunk.length
        if (size > 5 * 1024 * 1024) res.destroy(Error('response_size'))
        else chunks.push(chunk)
      })
      res.on('error', reject)
      res.on('end', () => {
        try {
          const value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
          if (res.statusCode === 200) resolve(value)
          else reject(new ServiceFailure(res.statusCode ?? 500, value?.error || 'service'))
        } catch { reject(Error('protocol')) }
      })
    })
    req.on('error', reject)
    req.end(body)
  })
}
