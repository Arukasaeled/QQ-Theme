import { createHash } from 'node:crypto'

// All entry points run inside the host store's transaction. user is the authenticated
// subject's service ID, never a value selected by the caller. WSS carries no body.
const operations = new Set([
  'direct', 'group', 'groupinvite', 'groupanswer', 'groupremove', 'groupleave', 'groupclose',
  'renamegroup', 'history', 'message', 'sharechat', 'delivered', 'receipt', 'unsend', 'usage', 'chatprefs', 'download', 'withdraw',
  'bio', 'space', 'hideposts', 'publish', 'sharepost', 'unpublish', 'visibility', 'like', 'comment', 'uncomment'
])
const spaceOperations = new Set(['bio', 'space', 'hideposts', 'publish', 'sharepost', 'unpublish', 'visibility', 'like', 'comment', 'uncomment'])
const week = 7 * 24 * 3600
const pageSize = 50
const fileLimit = 300 * 1024
const storageLimit = 16 * 1024 * 1024
const maxGroup = 32
const sensitive = /-----BEGIN [\w ]*PRIVATE KEY-----|(?:api[_-]?key|password|secret|token|authorization)["']?\s*[:=]|bearer\s+\S+|\b(?:sk-|gh[pousr]_|github_pat_)[\w-]{12,}|(?:[a-z]:[\\/]|\\\\|file:\/\/|\/(?:home|Users|root|etc|mnt)\/)|\b[A-Z_][A-Z_0-9]{3,}=\S|data:\w+\/|<environment_context>|<system-reminder>|:\/\/[^\s/]+@/i
const fileFingerprint = (name, base64) => createHash('sha256').update(name).update('\0').update(base64).digest('hex')

export function community({ one, all, run, friend, blocked, person, requireValue, string, randomUUID }) {
  const valid = value => requireValue(value, 'invalid', 400)
  const consistent = value => requireValue(value, 'conflict', 409)
  function number(n) {
    valid(Number.isSafeInteger(n) && n > 0)
    return n
  }

  function state(user, now) {
    const chats = all(`WITH visible AS (
        SELECT c.id thread, c.owner, c.title, c.created, m.membership, m.seen, m.muted, m.archived,
          CASE WHEN c.first_user=m.user THEN c.second_user ELSE c.first_user END peer,
          (SELECT max(seq) FROM messages WHERE thread=c.id AND seq>=m.first) latest,
          (SELECT count(*) FROM messages WHERE thread=c.id AND seq>=m.first AND seq>m.seen AND actor<>m.user AND removed IS NULL) unread
        FROM chat_members m JOIN chats c ON c.id=m.thread WHERE m.user=? AND c.closed IS NULL)
      SELECT v.thread, v.owner, v.membership, v.peer, v.seen AS read, v.unread, v.muted, v.archived,
        CASE WHEN v.owner IS NULL THEN 'direct' ELSE 'group' END kind,
        CASE WHEN v.owner IS NULL THEN coalesce(nullif(f.note,''),i.name) ELSE v.title END title,
        coalesce(v.latest,0) latest, coalesce(m.at,v.created) at,
        CASE WHEN m.removed IS NOT NULL THEN '[消息已撤回]' WHEN m.snapshot IS NOT NULL THEN '[会话快照]'
          WHEN m.body='' THEN '[附件]' ELSE coalesce(substr(m.body,1,80),'') END preview
      FROM visible v LEFT JOIN messages m ON m.seq=v.latest
      LEFT JOIN identities i ON i.id=v.peer LEFT JOIN friends f ON f.peer=v.peer AND f.user=?
      WHERE v.owner IS NOT NULL OR f.peer IS NOT NULL ORDER BY at DESC, latest DESC, v.thread`, user, user)
    const groupInvites = all(`SELECT i.id,i.thread,c.owner,c.title,p.name,i.history,i.expires
      FROM chat_invites i JOIN chats c ON c.id=i.thread JOIN identities p ON p.id=c.owner
      JOIN friends f ON f.user=i.user AND f.peer=c.owner
      WHERE i.user=? AND i.state='Pending' AND i.expires>? AND c.closed IS NULL ORDER BY i.expires`, user, now)
    return {
      sessionSnapshots: true,
      chats: chats.map(c => ({ ...c, muted: !!c.muted, archived: !!c.archived })),
      groupInvites: groupInvites.map(i => ({ ...i, history: !!i.history }))
    }
  }

  const audit = (thread, actor, subject, action, now, seq = null) =>
    run('INSERT INTO chat_audit(thread,actor,subject,action,at,seq) VALUES(?,?,?,?,?,?)', thread,actor,subject,action,now,seq)
  function touch(thread, notify) {
    for (const { user } of all('SELECT user FROM chat_members WHERE thread=?', thread)) notify.add(user)
  }
  function notifyFriends(actor, notify) {
    for (const { peer } of all('SELECT peer FROM friends WHERE user=?', actor)) notify.add(peer)
  }
  function enter(thread, user, membership, now, first = 0) {
    run('INSERT INTO chat_members(thread,user,membership,joined,first) VALUES(?,?,?,?,?)', thread,user,membership,now,first)
    audit(thread, user, user, 'join', now)
    return { thread, membership }
  }
  function grant(thread, user, membership) {
    const current = one(`SELECT c.owner,c.first_user,c.second_user,m.first,m.seen,m.delivered,m.muted,m.archived
      FROM chats c JOIN chat_members m ON m.thread=c.id
      WHERE c.id=? AND m.user=? AND m.membership=? AND c.closed IS NULL`, thread, user, membership)
    requireValue(current)
    if (current.owner === null) {
      const peer = current.first_user === user ? current.second_user : current.first_user
      requireValue(friend(user, peer) && !blocked(user, peer))
    }
    return current
  }
  function startDirect(user, peer, now, notify) {
    requireValue(friend(user,peer) && !blocked(user,peer))
    const [first,second] = [user,peer].sort()
    const chat = one(`SELECT c.id thread,m.membership FROM chats c JOIN chat_members m ON m.thread=c.id
      WHERE c.first_user=? AND c.second_user=? AND c.closed IS NULL AND m.user=?`, first,second,user)
    if (chat) {
      notify.clear()
      return chat
    }
    const thread = randomUUID()
    run('INSERT INTO chats(id,first_user,second_user,created) VALUES(?,?,?,?)', thread,first,second,now)
    notify.add(peer)
    enter(thread,peer,randomUUID(),now)
    return enter(thread,user,randomUUID(),now)
  }
  function startGroup(user, data, now, notify) {
    const title = string(data.title,80)
    const request = string(data.request)
    const previous = one('SELECT id,title,closed FROM chats WHERE owner=? AND request=?', user,request)
    if (previous) {
      consistent(previous.closed === null && previous.title === title)
      notify.clear()
      return one('SELECT thread,membership FROM chat_members WHERE thread=? AND user=?',previous.id,user)
    }
    const thread = randomUUID()
    run('INSERT INTO chats(id,owner,title,request,created) VALUES(?,?,?,?,?)',thread,user,title,request,now)
    return enter(thread,user,randomUUID(),now)
  }

  function closeChat(thread, actor, now, notify, reason) {
    touch(thread, notify)
    for (const entry of all("SELECT user FROM chat_invites WHERE thread=? AND state='Pending'",thread)) notify.add(entry.user)
    run("UPDATE chat_invites SET state='Revoked' WHERE thread=? AND state IN ('Pending','Accepted')",thread)
    run('DELETE FROM chat_members WHERE thread=?',thread)
    run('DELETE FROM messages WHERE thread=?',thread)
    run("UPDATE chats SET closed=?,title='' WHERE id=?",now,thread)
    audit(thread, actor, null, reason, now)
  }
  function removeMember(thread, actor, user, now, notify, reason) {
    const removed = run('DELETE FROM chat_members WHERE thread=? AND user=?',thread,user)
    const revoked = run("UPDATE chat_invites SET state='Revoked' WHERE thread=? AND user=? AND state IN ('Pending','Accepted')",
      thread,user)
    requireValue(removed.changes || revoked.changes)
    if (removed.changes) {
      run(`UPDATE chat_files SET name='',base64=NULL,content_hash=NULL WHERE base64 IS NOT NULL AND seq IN
        (SELECT seq FROM messages WHERE thread=? AND actor=?)`,thread,user)
    }
    audit(thread, actor, user, reason, now)
    touch(thread, notify)
    notify.add(user)
  }
  // A group grant is independent of friendship between two guests. Blocking does
  // additionally separate them: the blocker exits third-party groups they share.
  function disconnect(user, peer, now, notify) {
    const isBlock = !!blocked(user, peer)
    const [first,second] = [user,peer].sort()
    const direct = one('SELECT id FROM chats WHERE first_user=? AND second_user=? AND closed IS NULL',first,second)
    if (direct) closeChat(direct.id, user, now, notify, isBlock ? 'block' : 'unfriend')
    const grants = all(`SELECT DISTINCT c.id thread, i.user FROM chats c JOIN chat_invites i ON i.thread=c.id
      WHERE c.closed IS NULL AND i.state IN ('Pending','Accepted')
      AND ((c.owner=? AND i.user=?) OR (c.owner=? AND i.user=?))`,user,peer,peer,user)
    for (const g of grants) removeMember(g.thread,user,g.user,now,notify,isBlock ? 'block' : 'unfriend')
    if (isBlock) {
      for (const { thread } of all(`SELECT a.thread FROM chat_members a JOIN chat_members b ON a.thread=b.thread
        WHERE a.user=? AND b.user=?`,user,peer)) {
        removeMember(thread,user,user,now,notify,'block')
      }
    }
    run('DELETE FROM hidden_posts WHERE (user=? AND peer=?) OR (user=? AND peer=?)',user,peer,peer,user)
  }

  function sweep(now, notify) {
    for (const i of all(`SELECT i.user,c.owner FROM chat_invites i JOIN chats c ON c.id=i.thread
      WHERE i.state='Pending' AND i.expires<=?`,now)) {
      notify.add(i.user)
      notify.add(i.owner)
    }
    run("UPDATE chat_invites SET state='Expired' WHERE state='Pending' AND expires<=?",now)
    for (const file of all(`SELECT seq,name,base64 FROM chat_files
      WHERE content_hash IS NULL AND base64 IS NOT NULL AND expires<=?`,now)) {
      run('UPDATE chat_files SET content_hash=? WHERE seq=?',fileFingerprint(file.name,file.base64),file.seq)
    }
    for (const row of all(`SELECT DISTINCT m.thread FROM chat_files f JOIN messages m ON m.seq=f.seq
      WHERE f.base64 IS NOT NULL AND f.expires<=?`,now)) touch(row.thread,notify)
    run("UPDATE chat_files SET name='',base64=NULL WHERE base64 IS NOT NULL AND expires<=?",now)
  }

  function allowGuest(thread, owner, guest) {
    requireValue(friend(owner,guest) && !blocked(owner,guest))
    requireValue(!one(`SELECT 1 FROM chat_members m JOIN blocks b
      ON (b.user=m.user AND b.peer=?) OR (b.peer=m.user AND b.user=?) WHERE m.thread=? LIMIT 1`,guest,guest,thread))
    consistent(one('SELECT count(*) total FROM chat_members WHERE thread=?',thread).total < maxGroup)
  }
  function invite(user, thread, data, now, notify) {
    const peer = string(data.peer)
    const request = string(data.request)
    valid(typeof data.history === 'boolean')
    const history = Number(data.history)
    const existing = one('SELECT * FROM chat_invites WHERE thread=? AND request=?',thread,request)
    if (existing) {
      consistent(existing.user === peer && existing.history === history &&
        (existing.state === 'Accepted' || (existing.state === 'Pending' && existing.expires > now)))
      notify.clear()
      return { id: existing.id }
    }
    allowGuest(thread, user, peer)
    consistent(!one('SELECT 1 FROM chat_members WHERE thread=? AND user=?',thread,peer))
    run("UPDATE chat_invites SET state='Expired' WHERE thread=? AND user=? AND state='Pending' AND expires<=?",thread,peer,now)
    consistent(!one("SELECT 1 FROM chat_invites WHERE thread=? AND user=? AND state='Pending'",thread,peer))
    const id = randomUUID()
    run(`INSERT INTO chat_invites(id,thread,user,request,history,expires,state)
      VALUES(?,?,?,?,?,?,'Pending')`,id,thread,peer,request,history,now + week * 1000)
    audit(thread,user,peer,history ? 'invite-history' : 'invite-new',now)
    notify.add(peer)
    return { id }
  }
  function answer(user, data, now, notify) {
    valid(typeof data.accept === 'boolean')
    const i = one(`SELECT i.*,c.owner FROM chat_invites i JOIN chats c ON i.thread=c.id
      WHERE i.id=? AND i.user=? AND c.closed IS NULL`, string(data.id),user)
    requireValue(i && friend(user,i.owner) && !blocked(user,i.owner))
    const state = data.accept ? 'Accepted' : 'Rejected'
    if (i.state === state) {
      notify.clear()
      return { thread:i.thread }
    }
    requireValue(i.state === 'Pending' && i.expires > now)
    if (data.accept) {
      allowGuest(i.thread,i.owner,user)
      const first = i.history ? 0 : one('SELECT coalesce(max(seq),0)+1 next FROM messages WHERE thread=?',i.thread).next
      enter(i.thread,user,i.id,now,first)
      touch(i.thread,notify)
    } else {
      audit(i.thread,user,user,'decline',now)
      notify.add(i.owner)
    }
    run('UPDATE chat_invites SET state=? WHERE id=?',state,i.id)
    return { thread:i.thread }
  }

  // A one-way tag lets clients detect a leave/rejoin without exposing another
  // user's grant. Names and read cursors can change independently.
  const tag = grant => createHash('sha256').update(grant).digest('hex')
  function history(user, thread, current, data, now) {
    valid(data.after === undefined || data.before === undefined)
    const forward = data.after !== undefined
    const after = data.after === undefined || data.after === 0 ? 0 : number(data.after)
    const before = data.before === undefined ? Number.MAX_SAFE_INTEGER : number(data.before)
    const rows = all(`SELECT m.seq,m.actor,p.name,m.body,m.at,m.removed,m.snapshot,CASE WHEN m.actor=? THEN m.request END request,
      r.seq quotedSeq,rp.name quotedName,CASE WHEN r.snapshot IS NOT NULL THEN '[会话快照]' ELSE substr(r.body,1,160) END quotedBody,
      f.name filename,f.bytes,f.expires,f.base64 IS NOT NULL AND f.expires>? available
      FROM messages m JOIN identities p ON p.id=m.actor
      LEFT JOIN messages r ON r.thread=m.thread AND r.seq=m.reply AND r.seq>=? AND r.removed IS NULL
      LEFT JOIN identities rp ON rp.id=r.actor LEFT JOIN chat_files f ON f.seq=m.seq
      WHERE m.thread=? AND m.seq>=? AND m.seq>? AND m.seq<?
      ORDER BY m.seq ${forward ? 'ASC' : 'DESC'} LIMIT ?`,user,now,current.first,thread,current.first,after,before,pageSize+1)
    const more = rows.length > pageSize
    if (more) rows.pop()
    if (!forward) rows.reverse()
    const members = all(`SELECT p.id,p.name,m.membership,max(m.first,?) AS first,CASE WHEN m.seen>=? THEN m.seen ELSE 0 END AS read,
      CASE WHEN m.delivered>=? THEN m.delivered ELSE 0 END AS delivered
      FROM chat_members m JOIN identities p ON p.id=m.user WHERE m.thread=?
      ORDER BY m.user=? DESC,m.joined,p.id`,current.first,current.first,current.first,thread,current.owner)
    const pending = current.owner === user
      ? all(`SELECT p.id,p.name FROM chat_invites i JOIN identities p ON p.id=i.user
          WHERE i.thread=? AND i.state='Pending' AND i.expires>? ORDER BY i.expires,p.id`,thread,now)
      : []
    return {
      members:members.map(({membership,...member})=>({...member,generation:tag(membership)})),pending,more,
      rows: rows.map(({ quotedSeq,quotedName,quotedBody,filename,bytes,expires,available,snapshot,...msg }) => ({
        ...msg, removed:msg.removed !== null, snapshot: snapshot === null ? null : JSON.parse(snapshot),
        reply: quotedSeq === null ? null : { seq:quotedSeq, name:quotedName, body:quotedBody || '[附件]' },
        file: bytes === null ? null : {
          name: available ? filename : '', bytes:available ? bytes : 0, expires, available:!!available
        }
      }))
    }
  }
  function parseFile(file) {
    if (file === undefined) return null
    const name = string(file?.name,120)
    valid(!/[\\/<>:"|?*\u0000-\u001f\u007f]/.test(name) && !/[. ]$/.test(name) &&
      !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name))
    const { base64,seconds } = file
    valid(Number.isSafeInteger(seconds) && seconds >= 30 && seconds <= week)
    valid(typeof base64 === 'string' && base64.length > 0 && base64.length % 4 === 0)
    requireValue(base64.length <= fileLimit * 4 / 3, 'too_large', 413)
    valid(/^[A-Za-z0-9+/]+={0,2}$/.test(base64) && !/\s/.test(base64))
    const bytes = base64.length * 3 / 4 - (base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0)
    const contentHash = fileFingerprint(name,base64)
    return { name,base64,bytes,seconds,contentHash }
  }
  function message(user, thread, membership, current, data, now, notify, snapshot = null) {
    const file = parseFile(data.file)
    const body = snapshot === null ? string(data.body,8000,!!file) : description(data.body,2000,true)
    const request = string(data.request)
    const reply = data.reply === undefined ? null : number(data.reply)
    // Confirm a committed request before revalidating a reply target that may since have been withdrawn.
    const previous = one(`SELECT m.seq,m.reply,m.body,m.at,m.removed,m.snapshot,f.name,f.base64,f.expires,f.content_hash FROM messages m
      LEFT JOIN chat_files f ON f.seq=m.seq WHERE m.membership=? AND m.request=?`,membership,request)
    if (previous) {
      // After expiry or withdrawal, match the original request by its retained attachment fingerprint.
      const sameFile = file
        ? previous.expires === previous.at + file.seconds * 1000 &&
          (previous.base64 !== null
            ? previous.name === file.name && previous.base64 === file.base64
            : previous.content_hash === file.contentHash)
        : previous.name === null
      consistent(previous.removed === null && previous.body === body && previous.reply === reply && previous.snapshot === snapshot &&
        sameFile)
      notify.clear()
      return { seq:previous.seq }
    }
    if (reply !== null) requireValue(one('SELECT 1 FROM messages WHERE thread=? AND seq=? AND seq>=? AND removed IS NULL',thread,reply,current.first))
    if (data.roster !== undefined || (file?.name==='orca-letter.jwe' && body==='🔒 加密信件')) {
      const live = all('SELECT user,membership,max(first,?) AS start FROM chat_members WHERE thread=?',current.first,thread)
      const roster = JSON.stringify(live.map(m=>[m.user,m.start,tag(m.membership)]).sort())
      requireValue(data.roster === roster,'sealed_members',409)
    }
    const { seq } = one(`INSERT INTO messages(thread,actor,membership,request,body,at,reply,snapshot)
      VALUES(?,?,?,?,?,?,?,?) RETURNING seq`,thread,user,membership,request,body,now,reply,snapshot)
    if (file) {
      requireValue(storage(user,now).bytes + file.bytes <= storageLimit, 'too_large',413)
      run('INSERT INTO chat_files(seq,name,bytes,expires,base64,content_hash) VALUES(?,?,?,?,?,?)',
        seq,file.name,file.bytes,now + file.seconds * 1000,file.base64,file.contentHash)
      audit(thread,user,null,'attach',now,seq)
    }
    run('UPDATE chat_members SET archived=0 WHERE thread=? AND (user=? OR muted=0) AND archived=1',thread,user)
    touch(thread,notify)
    return { seq }
  }

  function fileAction(user, action, thread, current, seq, now, notify) {
    const item = one(`SELECT f.name,f.expires,f.base64,f.content_hash,m.actor FROM chat_files f JOIN messages m ON m.seq=f.seq
      WHERE m.thread=? AND m.seq=? AND m.seq>=?`,thread,seq,current.first)
    requireValue(item)
    if (action === 'download') {
      requireValue(item.expires>now && item.base64 !== null)
      audit(thread,user,item.actor,'download',now,seq)
      notify.clear()
      return { name:item.name, base64:item.base64 }
    }
    requireValue(item.actor === user || current.owner === user)
    if (item.base64 !== null) {
      const contentHash = item.content_hash || fileFingerprint(item.name,item.base64)
      run("UPDATE chat_files SET name='',base64=NULL,content_hash=? WHERE seq=?",contentHash,seq)
      audit(thread,user,item.actor,'withdraw',now,seq)
      touch(thread,notify)
    } else notify.clear()
    return {}
  }

  function visibility(value) {
    valid(['public','friends','private'].includes(value))
    return value
  }
  function description(input, max, empty = false) {
    const value = string(input,max,empty)
    valid(!sensitive.test(value))
    return value
  }
  function sessionSnapshot(input) {
    const record = (value, keys) => value && typeof value === 'object' && !Array.isArray(value) &&
      Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value,k))
    valid(record(input,['title','rows']) && Array.isArray(input.rows) && input.rows.length > 0 && input.rows.length <= 40)
    const title = description(input.title,80)
    let units = 0
    const rows = input.rows.map(row => {
      valid(record(row,['kind','body']) && ['human','agent'].includes(row.kind))
      const body = description(row.body,8000)
      units += body.length
      return { kind:row.kind,body }
    })
    const snapshot = JSON.stringify({ title,rows })
    requireValue(units <= 8000 && new TextEncoder().encode(snapshot).length <= 32768,'too_large',413)
    return snapshot
  }
  function abilitySpec(ability) {
    valid(ability && typeof ability === 'object' && !Array.isArray(ability) &&
      Object.keys(ability).every(k => ['version','source','tools','workflow'].includes(k)))
    const { tools } = ability
    valid(Array.isArray(tools) && tools.length <= 3 && new Set(tools).size === tools.length &&
      tools.every(t => ['read','edit','test'].includes(t)))
    return JSON.stringify({
      version: description(ability.version,32), source: description(ability.source,100),
      tools, workflow: description(ability.workflow,1000)
    })
  }
  function publish(user, data, now, notify, snapshot = null) {
    const request = string(data.request)
    const body = description(data.body,2000,snapshot !== null)
    const scope = visibility(data.visibility)
    const kind = data.kind
    valid(['ability','status','result'].includes(kind))
    if (snapshot !== null) valid(kind === 'status' && scope !== 'public')
    valid(kind === 'ability' || data.ability === undefined)
    const ability = kind === 'ability' ? abilitySpec(data.ability) : null
    const previous = one('SELECT * FROM posts WHERE actor=? AND request=?', user,request)
    if (previous) {
      consistent(previous.deleted === null && previous.kind === kind && previous.body === body &&
        previous.ability === ability && previous.visibility === scope && previous.snapshot === snapshot)
      notify.clear()
      return { id:previous.id }
    }
    if (scope !== 'private') notifyFriends(user,notify)
    return one(`INSERT INTO posts(actor,request,at,kind,body,ability,visibility,snapshot)
      VALUES(?,?,?,?,?,?,?,?) RETURNING id`,user,request,now,kind,body,ability,scope,snapshot)
  }

  // An interaction made on a friends-only post must not become public if the
  // author broadens visibility later. Filter it at read time, including counts.
  function space(user, data) {
    const before = data.before === undefined ? Number.MAX_SAFE_INTEGER : number(data.before)
    const peer = data.peer === undefined ? null : string(data.peer)
    const kind = data.kind === undefined ? null : data.kind
    valid(kind === null || ['ability','status','result'].includes(kind))
    let profile = null
    if (peer) {
      const target = person(peer)
      requireValue(target && !blocked(user,peer),'not_found',404)
      profile = { ...target, bio: peer === user || friend(user,peer)
        ? one('SELECT bio FROM bios WHERE user=?',peer)?.bio || '' : '' }
    }
    const hidden = all('SELECT peer FROM hidden_posts WHERE user=?',user).map(h => h.peer)
    const rows = all(`SELECT p.id,p.actor,i.name,p.at,p.kind,p.body,p.ability,p.visibility,p.snapshot,
        (p.actor=? OR f.peer IS NOT NULL) closeToAuthor
      FROM posts p JOIN identities i ON i.id=p.actor
      LEFT JOIN friends f ON f.user=? AND f.peer=p.actor
      WHERE p.deleted IS NULL AND p.id<? AND (? IS NULL OR p.actor=?) AND (? IS NULL OR p.kind=?)
        AND (p.actor=? OR p.visibility='public' OR (p.visibility='friends' AND f.peer IS NOT NULL))
        AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.user=? AND b.peer=p.actor) OR (b.peer=? AND b.user=p.actor))
        AND (? IS NOT NULL OR NOT EXISTS (SELECT 1 FROM hidden_posts h WHERE h.user=? AND h.peer=p.actor))
      ORDER BY p.id DESC LIMIT 21`,user,user,before,peer,peer,kind,kind,user,user,user,peer,user)
    const more = rows.length > 20
    if (more) rows.pop()
    // Fetch only this page's reactions. Keep bound parameter counts low for SQLite adapters.
    if (rows.length) {
      const ids = rows.map(p => p.id)
      const nearby = rows.filter(p => p.closeToAuthor).map(p => p.id)
      const marks = list => list.length ? list.map(() => '?').join(',') : 'NULL'
      const visible = `a.post IN (${marks(ids)}) AND (a.visibility='public' OR (a.visibility='friends' AND a.post IN (${marks(nearby)})) OR a.actor=?)
        AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.user=? AND b.peer=a.actor) OR (b.peer=? AND b.user=a.actor))`
      const args = [...ids,...nearby,user,user,user]
      const likes = all(`SELECT a.post,count(*) likes,max(a.actor=?) liked FROM reactions a
        WHERE ${visible} GROUP BY a.post`,user,...args)
      const comments = all(`SELECT a.post,a.id,a.actor,i.name,a.at,a.body FROM comments a JOIN identities i ON i.id=a.actor
        WHERE a.deleted IS NULL AND ${visible} ORDER BY a.id`,...args)
      const byId = new Map()
      for (const row of rows) {
        delete row.closeToAuthor
        row.ability = row.ability === null ? null : JSON.parse(row.ability)
        row.snapshot = row.snapshot === null ? null : JSON.parse(row.snapshot)
        row.likes = 0
        row.liked = false
        row.comments = []
        byId.set(row.id,row)
      }
      for (const item of likes) Object.assign(byId.get(item.post),{ likes:item.likes,liked:!!item.liked })
      for (const { post,...comment } of comments) byId.get(post).comments.push(comment)
    }
    return { profile, rows, hidden, more }
  }
  function spaceAction(user, action, data, now, notify) {
    if (action === 'bio') {
      run('INSERT INTO bios VALUES(?,?) ON CONFLICT(user) DO UPDATE SET bio=excluded.bio',user,description(data.bio,160,true))
      notifyFriends(user,notify)
      return {}
    }
    if (action === 'space') {
      notify.clear()
      return space(user,data)
    }
    if (action === 'hideposts') {
      const peer = string(data.peer)
      valid(typeof data.hidden === 'boolean')
      if (data.hidden) {
        requireValue(user !== peer && person(peer) && !blocked(user,peer))
        run('INSERT OR IGNORE INTO hidden_posts VALUES(?,?)',user,peer)
      } else run('DELETE FROM hidden_posts WHERE user=? AND peer=?',user,peer)
      return {}
    }
    if (action === 'publish') return publish(user,data,now,notify)
    if (action === 'sharepost') return publish(user,{...data,kind:'status'},now,notify,sessionSnapshot(data.snapshot))
    const id = number(data.id)
    if (action === 'uncomment') {
      const comment = one(`SELECT c.actor,p.actor owner,p.visibility,c.deleted FROM comments c JOIN posts p ON p.id=c.post
        WHERE c.id=?`, id)
      requireValue(comment && (comment.actor === user || comment.owner === user))
      if (comment.deleted === null) {
        run("UPDATE comments SET body='',deleted=? WHERE id=?",now,id)
        notify.add(comment.owner)
        if (comment.visibility !== 'private') notifyFriends(comment.owner,notify)
      }
      return {}
    }
    const post = one('SELECT actor,visibility,deleted,snapshot IS NOT NULL AS hasSnapshot FROM posts WHERE id=?',id)
    if (action === 'unpublish') {
      requireValue(post && post.actor === user)
      if (post.deleted === null) {
        run("UPDATE posts SET body='',ability=NULL,snapshot=NULL,deleted=? WHERE id=?",now,id)
        run('DELETE FROM reactions WHERE post=?',id)
        run("UPDATE comments SET body='',deleted=? WHERE post=? AND deleted IS NULL",now,id)
        if (post.visibility !== 'private') notifyFriends(user,notify)
      }
      return {}
    }
    requireValue(post && post.deleted === null && !blocked(user,post.actor) &&
      (post.actor === user || post.visibility === 'public' || (post.visibility === 'friends' && friend(user,post.actor))))
    if (action === 'visibility') {
      requireValue(post.actor === user)
      valid(!post.hasSnapshot || data.visibility !== 'public')
      run('UPDATE posts SET visibility=? WHERE id=?',visibility(data.visibility),id)
      if (post.visibility !== data.visibility) notifyFriends(user,notify)
      return {}
    }
    notify.add(post.actor)
    if (post.visibility !== 'private') notifyFriends(post.actor,notify)
    if (action === 'like') {
      valid(typeof data.liked === 'boolean')
      if (data.liked) run('INSERT OR IGNORE INTO reactions VALUES(?,?,?)',id,user,post.visibility)
      else run('DELETE FROM reactions WHERE post=? AND actor=?',id,user)
      return {}
    }
    const request = string(data.request)
    const body = description(data.body,500)
    const previous = one('SELECT * FROM comments WHERE actor=? AND request=?',user,request)
    if (previous) {
      consistent(previous.deleted === null && previous.post === id && previous.body === body)
      notify.clear()
      return { id:previous.id }
    }
    requireValue(one('SELECT count(*) n FROM comments WHERE post=? AND deleted IS NULL',id).n < 64, 'too_large',413)
    return one(`INSERT INTO comments(post,actor,body,request,at,visibility)
      VALUES(?,?,?,?,?,?) RETURNING id`,id,user,body,request,now,post.visibility)
  }

  function storage(user, now) {
    return one(`SELECT count(*) files, coalesce(sum(f.bytes),0) bytes FROM chat_files f JOIN messages m ON m.seq=f.seq
      WHERE m.actor=? AND m.removed IS NULL AND f.base64 IS NOT NULL AND f.expires>?`, user,now)
  }

  function execute(user, action, data, now, notify) {
    if (!operations.has(action)) return undefined
    if (spaceOperations.has(action)) return spaceAction(user,action,data,now,notify)
    if (action === 'usage') {
      notify.clear()
      return {
        ...storage(user,now),limit:storageLimit,
        messages:one('SELECT count(*) total FROM messages WHERE actor=? AND removed IS NULL',user).total,
        posts:one('SELECT count(*) total FROM posts WHERE actor=? AND deleted IS NULL',user).total
      }
    }
    if (action === 'direct') return startDirect(user,string(data.peer),now,notify)
    if (action === 'sharechat') {
      const snapshot = sessionSnapshot(data.snapshot)
      const { thread,membership } = startDirect(user,string(data.peer),now,notify)
      const current = grant(thread,user,membership)
      return { thread,...message(user,thread,membership,current,{body:data.body,request:data.request},now,notify,snapshot) }
    }
    if (action === 'group') return startGroup(user,data,now,notify)
    if (action === 'groupanswer') return answer(user,data,now,notify)
    const thread = string(data.thread)
    const membership = string(data.membership)
    const current = grant(thread,user,membership)
    if (action === 'history') {
      notify.clear()
      return history(user,thread,current,data,now)
    }
    if (action === 'message') return message(user,thread,membership,current,data,now,notify)
    if (action === 'withdraw' || action === 'download') {
      return fileAction(user,action,thread,current,number(data.seq),now,notify)
    }
    if (action === 'receipt' || action === 'delivered') {
      const seq = number(data.seq)
      requireValue(one('SELECT 1 FROM messages WHERE thread=? AND seq=? AND seq>=?',thread,seq,current.first))
      const seen = action === 'receipt' ? Math.max(seq,current.seen) : current.seen
      const delivered = Math.max(seq,current.delivered)
      if (seen === current.seen && delivered === current.delivered) notify.clear()
      else {
        run('UPDATE chat_members SET seen=?,delivered=? WHERE membership=?',seen,delivered,membership)
        touch(thread,notify)
      }
      return action === 'receipt' ? { read:seen } : { delivered }
    }
    if (action === 'unsend') {
      const seq = number(data.seq)
      const original = one('SELECT actor,removed FROM messages WHERE thread=? AND seq=? AND seq>=?',thread,seq,current.first)
      requireValue(original && original.actor === user)
      if (original.removed !== null) notify.clear()
      else {
        run("UPDATE messages SET body='',reply=NULL,snapshot=NULL,removed=? WHERE seq=?",now,seq)
        run('DELETE FROM chat_files WHERE seq=?',seq)
        audit(thread,user,user,'unsend',now,seq)
        touch(thread,notify)
      }
      return {}
    }
    if (action === 'chatprefs') {
      const { muted,archived } = data
      valid((muted !== undefined || archived !== undefined) && (muted === undefined || typeof muted === 'boolean') &&
        (archived === undefined || typeof archived === 'boolean'))
      run('UPDATE chat_members SET muted=?,archived=? WHERE membership=?',
        Number(muted ?? current.muted),Number(archived ?? current.archived),membership)
      return {}
    }
    requireValue(current.owner !== null)
    if (action === 'groupleave') {
      requireValue(user !== current.owner)
      removeMember(thread,user,user,now,notify,'leave')
      return {}
    }
    requireValue(current.owner === user)
    if (action === 'groupinvite') return invite(user,thread,data,now,notify)
    if (action === 'groupremove') {
      const peer = string(data.peer)
      requireValue(user !== peer)
      removeMember(thread,user,peer,now,notify,'remove')
      return {}
    }
    if (action === 'groupclose') {
      closeChat(thread,user,now,notify,'close')
      return {}
    }
    if (action === 'renamegroup') {
      run('UPDATE chats SET title=? WHERE id=?',string(data.title,80),thread)
      touch(thread,notify)
      for (const row of all("SELECT user FROM chat_invites WHERE thread=? AND state='Pending'",thread)) notify.add(row.user)
      audit(thread,user,null,'rename',now)
      return {}
    }
    return undefined
  }

  return { state, execute, disconnect, sweep }
}
