import { randomUUID, randomBytes } from 'node:crypto'
import { community } from './community.mjs'
import { tasks } from './tasks.mjs'
import { devices } from './devices.mjs'
import { eraseAccount } from './erasure.mjs'

export class Rejected extends Error {
  constructor(code, status = 403) { super(code); this.status = status }
}

export function requireValue(value, code = 'denied', status = 403) {
  if (!value) throw new Rejected(code, status)
}

function string(value, max = 64, empty = false) {
  requireValue(typeof value === 'string' && value.length <= max && (empty || value.trim()) &&
    !/[\x00-\x08\x0b\x0c\x0e-\x1f\u202a-\u202e\u2066-\u2069]/u.test(value), 'invalid', 400)
  return value.trim()
}
function role(value) {
  requireValue(['Viewer','Commenter','Collaborator','Operator'].includes(value), 'invalid_role', 400)
  return value
}
function duration(seconds) {
  requireValue(Number.isSafeInteger(seconds) && seconds >= 30 && seconds <= 604800, 'invalid_ttl', 400)
  return seconds * 1000
}

export function createStore({ one, all, run, atomic }, clock = Date.now) {
  function identify(subject, nonce, expires, device, resume) {
    return atomic(() => {
      const now = clock()
      requireValue(expires > now, 'expired', 401)
      run('DELETE FROM proofs WHERE expires<=?',now)
      requireValue(run('INSERT OR IGNORE INTO proofs VALUES(?,?)',nonce,expires).changes, 'replay', 401)
      const existing = one('SELECT id FROM identities WHERE subject=?',subject)
      // A silent login is bound to the old service identity. Never recreate it
      // after erasure or follow a later manual registration from another client.
      if (resume !== undefined) requireValue(existing && existing.id === resume, 'identity_changed', 401)
      if (device != null) {
        requireValue(existing && identity.isActive(existing.id, device, now), 'unpaired', 401)
        run('UPDATE devices SET last_seen=? WHERE device=?', now, device)
      }
      if (existing) return existing.id
      const id = randomBytes(9).toString('hex')
      run('INSERT INTO identities VALUES(?,?,?,?)', id, subject, '好友 ' + id.slice(-5), now)
      return id
    })
  }
  const friend = (a,b) => one('SELECT 1 FROM friends WHERE user=? AND peer=?',a,b)
  const blocked = (a,b) => one('SELECT 1 FROM blocks WHERE (user=? AND peer=?) OR (user=? AND peer=?)',a,b,b,a)
  const person = id => one('SELECT id,name FROM identities WHERE id=?',id)
  const context = { one, all, run, friend, blocked, person, requireValue, string, randomUUID }
  const identity = devices(context)
  const features = [community(context), tasks(context)]
  const readers = (room,now) => all('SELECT user FROM members WHERE room=? AND expires>?',room,now).map(m=>m.user)
  function access(user, room, now) {
    const result = one(`SELECT r.id,r.title,r.owner,m.expires,m.first,a.id AS membership,p.* FROM rooms r
      JOIN members m ON m.room=r.id JOIN permissions p ON p.role=m.role
      LEFT JOIN invitations a ON a.room=m.room AND a.user=m.user AND a.state='Accepted'
      WHERE r.id=? AND m.user=? AND r.closed IS NULL AND r.expires>? AND m.expires>?`,room,user,now,now)
    requireValue(result && (result.owner === user || friend(user,result.owner)))
    return result
  }
  function remove(room, user, actor, reason, now) {
    const deleted = run('DELETE FROM members WHERE room=? AND user=?',room,user)
    const changed = run("UPDATE invitations SET state='Revoked' WHERE room=? AND user=? AND state IN ('Pending','Accepted')",room,user)
    if (deleted.changes || changed.changes) {
      run('INSERT INTO revocations(room,user,actor,reason,at) VALUES(?,?,?,?,?)',room,user,actor,reason,now)
    }
  }
  function sweep() {
    const now = clock()
    const affected = new Set()
    atomic(() => {
      for (const feature of features) feature.sweep(now, affected)
      for (const { room,user } of all('SELECT room,user FROM members WHERE expires<=?',now)) {
        for (const id of readers(room,now)) affected.add(id)
        affected.add(user)
        remove(room,user,user,'expired',now)
      }
      for (const { user,owner } of all("SELECT i.user,r.owner FROM invitations i JOIN rooms r ON i.room=r.id WHERE i.state='Pending' AND i.expires<=?",now)) {
        affected.add(user)
        affected.add(owner)
      }
      run("UPDATE invitations SET state='Revoked' WHERE expires<=? AND state='Pending'",now)
      run('DELETE FROM events WHERE room IN (SELECT id FROM rooms WHERE expires<=? OR closed IS NOT NULL)',now)
      run("UPDATE rooms SET title='' WHERE title<>'' AND (expires<=? OR closed IS NOT NULL)",now)
    })
    return affected
  }
  function dispatch(user, action, data = {}, device) {
    const notify = new Set([user])
    const now = clock()
    requireValue(data && typeof data === 'object' && !Array.isArray(data),'invalid',400)
    const touch = room => { for (const id of readers(room,now)) notify.add(id) }
    function invite(room, peer, request, expires, first = 0) {
      requireValue(friend(user,peer) && !blocked(user,peer))
      const previous = one('SELECT id,user,state,expires,role,first FROM invitations WHERE room=? AND request=?',room,request)
      if (previous) {
        requireValue(previous.user === peer && previous.role === data.role &&
          !!previous.first === !!first && previous.expires>now && ['Pending','Accepted'].includes(previous.state),'conflict',409)
        return previous.id
      }
      requireValue(!one('SELECT 1 FROM members WHERE room=? AND user=? AND expires>?',room,peer,now),'already_member',409)
      const pending = one("SELECT * FROM invitations WHERE room=? AND user=? AND state='Pending'",room,peer)
      if (pending?.expires > now) {
        requireValue(pending.role===data.role && !!pending.first===!!first && pending.expires-pending.at===expires-now,'conflict',409)
        return pending.id
      }
      if (pending || one('SELECT 1 FROM members WHERE room=? AND user=?',room,peer)) remove(room,peer,user,'expired',now)
      const id = randomUUID()
      run("INSERT INTO invitations VALUES(?,?,?,?,?,?,'Pending',?,?)",id,room,peer,role(data.role),first,expires,now,request)
      notify.add(peer)
      return id
    }
    function execute() {
      requireValue(person(user),'unknown_identity',401)
      if (device != null) requireValue(identity.isActive(user, device, now), 'unpaired', 401)
      if (action === 'state') {
        notify.clear()
        return {
          me: person(user),
          ...identity.state(user, device, now),
          ...Object.assign({}, ...features.map(feature => feature.state(user, now))),
          friends: all('SELECT id,name,note,category FROM friends JOIN identities ON peer=id WHERE user=? ORDER BY category,note,name',user),
          blocked: all('SELECT id,name FROM blocks JOIN identities ON peer=id WHERE user=?',user),
          requests: all(`SELECT q.id,q.sender,q.recipient,q.state,q.at,i.name FROM requests q JOIN identities i
            ON i.id=CASE WHEN q.sender=? THEN q.recipient ELSE q.sender END
            WHERE (q.sender=? OR q.recipient=?) AND q.state='Pending' ORDER BY at DESC`,user,user,user),
          invitations: all(`SELECT a.id,a.room,a.role,a.expires,a.first,r.owner,r.title,i.name FROM invitations a
            JOIN rooms r ON r.id=a.room JOIN identities i ON i.id=r.owner JOIN friends f ON f.user=a.user AND f.peer=r.owner
            WHERE a.user=? AND a.state='Pending' AND a.expires>? AND r.closed IS NULL AND r.expires>? ORDER BY a.at DESC`,user,now,now),
          rooms: all(`SELECT r.id,r.owner,r.title,m.role,m.expires,a.id AS membership,i.name FROM rooms r
            JOIN members m ON r.id=m.room JOIN identities i ON i.id=r.owner
            LEFT JOIN invitations a ON a.room=m.room AND a.user=m.user AND a.state='Accepted'
            WHERE m.user=? AND m.expires>? AND r.expires>? AND r.closed IS NULL ORDER BY r.created DESC`,user,now,now)
        }
      }
      if (action === 'erase') {
        return eraseAccount({ one, all, run, requireValue }, user, data, device, now, notify)
      }
      if (['pair', 'unpair'].includes(action)) return identity.manage(user, device, action, data, now)
      for (const feature of features) {
        const value = feature.execute(user, action, data, now, notify)
        if (value !== undefined) return value
      }
      if (action === 'profile') {
        run('UPDATE identities SET name=? WHERE id=?',string(data.name,32),user)
        for (const f of all('SELECT peer FROM friends WHERE user=?',user)) notify.add(f.peer)
        return person(user)
      }
      if (['search','request','block','unblock','delete','note'].includes(action)) {
        const peer = string(data.peer)
        requireValue(peer !== user && person(peer),'not_found',404)
        if (action === 'unblock') {
          run('DELETE FROM blocks WHERE user=? AND peer=?',user,peer)
          return {}
        }
        if (action === 'delete' || action === 'block') {
          if (action === 'block') run('INSERT OR IGNORE INTO blocks VALUES(?,?)',user,peer)
          else requireValue(friend(user,peer))
          run('DELETE FROM friends WHERE (user=? AND peer=?) OR (user=? AND peer=?)',user,peer,peer,user)
          for (const feature of features) feature.disconnect(user, peer, now, notify)
          run(`UPDATE requests SET state=? WHERE ((sender=? AND recipient=?) OR (sender=? AND recipient=?))
            AND state IN ('Pending','Accepted')`,action==='block'?'Blocked':'Removed',user,peer,peer,user)
          for (const r of all(`SELECT DISTINCT r.id,a.user FROM rooms r JOIN invitations a ON r.id=a.room
            WHERE ((r.owner=? AND a.user=?) OR (r.owner=? AND a.user=?)) AND a.state IN ('Accepted','Pending')`,user,peer,peer,user)) {
            touch(r.id)
            remove(r.id,r.user,user,action,now)
          }
          notify.add(peer)
          return {}
        }
        requireValue(!blocked(user,peer),'not_found',404)
        if (action === 'search') { notify.clear(); return person(peer) }
        if (action === 'note') {
          requireValue(friend(user,peer))
          run('UPDATE friends SET note=?,category=? WHERE user=? AND peer=?',string(data.note,40,true),string(data.category,24,true),user,peer)
          return {}
        }
        requireValue(!friend(user,peer),'already_friends',409)
        const pending = one("SELECT id,sender FROM requests WHERE ((sender=? AND recipient=?) OR (sender=? AND recipient=?)) AND state='Pending'",user,peer,peer,user)
        if (pending) {
          requireValue(pending.sender===user,'incoming_request',409)
          return { id: pending.id }
        }
        const id = randomUUID()
        run("INSERT INTO requests VALUES(?,?,?,'Pending',?)",id,user,peer,now)
        notify.add(peer)
        return { id }
      }
      if (action === 'answer') {
        const q = one("SELECT sender FROM requests WHERE id=? AND recipient=? AND state='Pending'",string(data.id),user)
        requireValue(q && !blocked(user,q.sender) && typeof data.accept === 'boolean')
        run('UPDATE requests SET state=? WHERE id=?',data.accept?'Accepted':'Rejected',data.id)
        if (data.accept) run('INSERT INTO friends(user,peer) VALUES(?,?),(?,?)',user,q.sender,q.sender,user)
        notify.add(q.sender)
        return {}
      }
      if (action === 'create') {
        const request = string(data.request)
        const prior = one(`SELECT r.id,r.title,r.expires,r.created,r.closed,i.user,i.role,i.state FROM rooms r
          JOIN invitations i ON i.room=r.id AND i.request=r.request WHERE r.owner=? AND r.request=?`,user,request)
        if (prior) {
          const history = all("SELECT kind,body FROM events WHERE room=? AND request LIKE 'history:%' ORDER BY seq",prior.id)
          requireValue(prior.expires>now && prior.closed===null && prior.user===data.peer &&
            prior.role===data.role && prior.title===string(data.title,80) && prior.expires-prior.created===duration(data.seconds) &&
            ['Pending','Accepted'].includes(prior.state) && Array.isArray(data.rows) && history.length===data.rows.length &&
            history.every((row,i)=>row.kind===data.rows[i]?.kind && row.body===string(data.rows[i].body,8000)), 'conflict',409)
          return { room: prior.id }
        }
        const room = randomUUID()
        const expires = now + duration(data.seconds)
        const rows = data.rows
        requireValue(Array.isArray(rows) && rows.length <= 50,'invalid_history',400)
        run('INSERT INTO rooms VALUES(?,?,?,?,?,NULL,?)',room,user,string(data.title,80),now,expires,request)
        run("INSERT INTO members VALUES(?,?,'Owner',0,?)",room,user,expires)
        for (const [i,row] of rows.entries()) {
          requireValue(['human','agent','status'].includes(row?.kind),'invalid_projection',400)
          run('INSERT INTO events(room,actor,kind,body,at,request) VALUES(?,?,?,?,?,?)',room,user,row.kind,string(row.body,8000),now,'history:'+i)
        }
        invite(room,string(data.peer),request,expires)
        return { room }
      }
      if (action === 'respond') {
        const a = one(`SELECT a.*,r.owner FROM invitations a JOIN rooms r ON r.id=a.room
          WHERE a.id=? AND a.user=? AND a.state='Pending' AND a.expires>? AND r.closed IS NULL AND r.expires>?`,string(data.id),user,now,now)
        requireValue(a && friend(user,a.owner) && typeof data.accept === 'boolean')
        run('UPDATE invitations SET state=? WHERE id=?',data.accept?'Accepted':'Rejected',data.id)
        if (data.accept) run('INSERT INTO members VALUES(?,?,?,?,?)',a.room,user,a.role,a.first,a.expires)
        touch(a.room)
        return { room:a.room }
      }
      const room = string(data.room)
      const grant = access(user,room,now)
      if (action === 'read') {
        notify.clear()
        if (data.membership !== undefined) requireValue(data.membership===grant.membership)
        const after = data.after ?? 0
        requireValue(Number.isSafeInteger(after) && after>=0,'invalid',400)
        const rows = all(`SELECT e.seq,e.actor,i.name,e.kind,e.body,e.at FROM events e JOIN identities i ON e.actor=i.id
          WHERE e.room=? AND e.seq>=? AND e.seq>? ORDER BY e.seq LIMIT 101`,room,grant.first,after)
        return {
          grant, rows:rows.slice(0,100), more:rows.length>100,
          members:all(`SELECT i.id,i.name,m.role,m.expires FROM members m JOIN identities i ON i.id=m.user
            WHERE m.room=? AND m.expires>? ORDER BY m.role='Owner' DESC`,room,now),
          pending:grant.manage ? all(`SELECT i.id,i.name,a.role,a.expires FROM invitations a JOIN identities i ON i.id=a.user
            WHERE a.room=? AND a.state='Pending' AND a.expires>?`,room,now) : []
        }
      }
      touch(room)
      if (action === 'post') {
        const kind = data.kind
        requireValue((kind==='comment' && grant.comment) || (kind==='message' && grant.speak) ||
          (kind==='task' && grant.operate) || (['status','human','agent'].includes(kind) && grant.manage))
        const body = string(data.body,8000)
        if (kind==='task') requireValue(['待处理','进行中','已完成','已搁置'].includes(body),'invalid_task',400)
        const request = 'post:' + string(data.request)
        run('INSERT OR IGNORE INTO events(room,actor,kind,body,at,request) VALUES(?,?,?,?,?,?)',room,user,kind,body,now,request)
        const event = one('SELECT seq,kind,body FROM events WHERE room=? AND actor=? AND request=?',room,user,request)
        requireValue(event.kind===kind && event.body===body,'conflict',409)
        return { seq:event.seq }
      }
      if (action === 'leave' && !grant.manage) {
        remove(room,user,user,'leave',now)
        return {}
      }
      requireValue(grant.manage)
      if (action === 'close') {
        for (const { user:peer } of all('SELECT user FROM members WHERE room=? UNION SELECT user FROM invitations WHERE room=?',room,room)) {
          remove(room,peer,user,'closed',now)
          notify.add(peer)
        }
        run("UPDATE rooms SET closed=?,title='' WHERE id=?",now,room)
        run('DELETE FROM events WHERE room=?',room)
        return {}
      }
      const peer = string(data.peer)
      requireValue(peer!==user)
      notify.add(peer)
      if (action==='invite') {
        const first = data.history === true ? 0 : one('SELECT coalesce(max(seq),0)+1 AS next FROM events WHERE room=?',room).next
        return { id:invite(room,peer,string(data.request),Math.min(grant.expires,now+duration(data.seconds)),first) }
      }
      if (action==='revoke') {
        remove(room,peer,user,'revoke',now)
        return {}
      }
      if (action==='role') {
        requireValue(run('UPDATE members SET role=? WHERE room=? AND user=? AND expires>?',role(data.role),room,peer,now).changes)
        return {}
      }
      throw new Rejected('invalid',400)
    }
    return { value:atomic(execute), notify }
  }
  return {
    identify, dispatch, sweep,
    peers: user => all('SELECT peer FROM friends WHERE user=?',user).map(row=>row.peer),
    isActive: (user, device) => {
      if (!one('SELECT 1 FROM identities WHERE id=?', user)) return false
      return device == null || identity.isActive(user, device, clock())
    }
  }
}
