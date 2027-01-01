import { createPublicKey } from 'node:crypto'
import { Buffer } from 'node:buffer'

export function devices({ one, all, run, requireValue, string }) {
  function isActive(user, device, now) {
    return !!one('SELECT 1 FROM devices WHERE user=? AND device=? AND revoked IS NULL AND expires>?',user,device,now)
  }
  function state(user, current, now) {
    return {
      paired: current != null,
      devices: all(`SELECT device,label,issued,expires,last_seen AS lastSeen,revoked FROM devices
        WHERE user=? ORDER BY issued DESC LIMIT 100`,user).map(entry => ({
          ...entry, current: entry.device === current, active: !entry.revoked && entry.expires > now
        }))
    }
  }
  function manage(user, current, action, data, now) {
    const device = string(data.device, 64)
    if (action === 'unpair') {
      requireValue(current == null || current === device)
      requireValue(run('UPDATE devices SET revoked=? WHERE user=? AND device=? AND revoked IS NULL',now,user,device).changes)
      return {}
    }
    requireValue(current == null)
    let valid = false
    try {
      const key = createPublicKey({ key: Buffer.from(device,'base64url'), format:'der', type:'spki' })
      valid = key.asymmetricKeyType === 'ed25519' && key.export({format:'der',type:'spki'}).toString('base64url') === device
    } catch { /* malformed public key */ }
    requireValue(valid,'invalid',400)
    requireValue(!one('SELECT 1 FROM devices WHERE device=?',device), 'device_exists',409)
    requireValue(one('SELECT count(*) AS n FROM devices WHERE user=? AND revoked IS NULL AND expires>?',user,now).n<10,'device_limit',409)
    const expires = now + 30 * 86400000
    run('INSERT INTO devices VALUES(?,?,?,?,?,NULL,NULL)',device,user,string(data.label,32),now,expires)
    return { expires }
  }
  return { state, manage, isActive }
}
