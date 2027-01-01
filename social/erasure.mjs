// Called inside dispatch's transaction with an authenticated service ID.
// All interpolated SQL fragments are constants. Values never come from SQL text.
const closedChats = 'SELECT id FROM chats WHERE owner=? OR first_user=? OR second_user=?'
const closedRooms = 'SELECT id FROM rooms WHERE owner=?'
const delegated = 'SELECT id FROM delegations WHERE owner=? OR assignee=?'

function affected(all, user, notify) {
  // Remember participants before removing grants, including readers of messages
  // or events that the author left behind when leaving a third-party group.
  // workerd limits compound SELECT terms. Collect recipients by domain
  // inside the same transaction, deduplicating across domains in notify.
  const collect = sql => {
    for (const { id } of all(sql,user)) if (id !== user) notify.add(id)
  }
  collect(`WITH
    target(id) AS (VALUES (?)),
    touchedChats AS (
      SELECT id FROM chats WHERE owner IN target OR first_user IN target OR second_user IN target
      UNION SELECT thread FROM messages WHERE actor IN target
      UNION SELECT thread FROM chat_members WHERE user IN target
      UNION SELECT thread FROM chat_invites WHERE user IN target AND state='Pending'
    )
    SELECT user AS id FROM chat_members WHERE thread IN touchedChats
    UNION SELECT user FROM chat_invites WHERE thread IN touchedChats AND state='Pending'`)
  collect(`WITH
    target(id) AS (VALUES (?)),
    touchedRooms AS (
      SELECT id FROM rooms WHERE owner IN target
      UNION SELECT room FROM events WHERE actor IN target
      UNION SELECT room FROM members WHERE user IN target
      UNION SELECT room FROM invitations WHERE user IN target AND state='Pending'
    )
    SELECT user AS id FROM members WHERE room IN touchedRooms
    UNION SELECT user FROM invitations WHERE room IN touchedRooms AND state='Pending'`)
  collect(`WITH
    target(id) AS (VALUES (?)),
    authors AS (
      SELECT actor FROM posts WHERE id IN (
        SELECT post FROM comments WHERE actor IN target
        UNION SELECT post FROM reactions WHERE actor IN target
      )
    )
    SELECT peer AS id FROM friends WHERE user IN target OR user IN authors
    UNION SELECT actor FROM authors
    UNION SELECT user FROM blocks WHERE peer IN target
    UNION SELECT user FROM hidden_posts WHERE peer IN target`)
  collect(`WITH target(id) AS (VALUES (?))
    SELECT sender AS id FROM requests WHERE recipient IN target AND state='Pending'
    UNION SELECT recipient FROM requests WHERE sender IN target AND state='Pending'
    UNION SELECT owner FROM delegations WHERE assignee IN target
    UNION SELECT assignee FROM delegations WHERE owner IN target`)
}

export function eraseAccount({ one, all, run, requireValue }, user, data, device, now, notify) {
  requireValue(device == null, 'managed_only')
  requireValue(/^[a-f0-9]{18}$/.test(user) && data?.confirm === user && Object.keys(data).length === 1,
    'confirmation_required', 400)
  requireValue(!one(`SELECT 1 FROM task_decisions WHERE task IN (${delegated})
    AND outcome='pending' AND deadline>? LIMIT 1`, user,user,now), 'write_in_progress', 409)
  affected(all, user, notify)

  run(`DELETE FROM task_decisions WHERE task IN (${delegated})`,user,user)
  run(`DELETE FROM task_audit WHERE task IN (${delegated})`,user,user)
  run('DELETE FROM delegations WHERE owner=? OR assignee=?',user,user)

  // A room is a revocable projection. No native Session or workspace is opened.
  run(`DELETE FROM events WHERE actor=? OR room IN (${closedRooms})`,user,user)
  run(`DELETE FROM revocations WHERE actor=? OR user=? OR room IN (${closedRooms})`,user,user,user)
  run(`DELETE FROM members WHERE user=? OR room IN (${closedRooms})`,user,user)
  run(`DELETE FROM invitations WHERE user=? OR room IN (${closedRooms})`,user,user)
  run('DELETE FROM rooms WHERE owner=?',user)

  // Other authors' replies survive in third-party groups without the erased
  // quotation. Keep monotonic sequence/receipt cursors. Files cascade by seq.
  run('UPDATE messages SET reply=NULL WHERE reply IN (SELECT seq FROM messages WHERE actor=?)',user)
  run(`DELETE FROM messages WHERE actor=? OR thread IN (${closedChats})`,user,user,user,user)
  run(`DELETE FROM chat_audit WHERE actor=? OR subject=? OR thread IN (${closedChats})`,user,user,user,user,user)
  run(`DELETE FROM chat_members WHERE user=? OR thread IN (${closedChats})`,user,user,user,user)
  run(`DELETE FROM chat_invites WHERE user=? OR thread IN (${closedChats})`,user,user,user,user)
  run('DELETE FROM chats WHERE owner=? OR first_user=? OR second_user=?',user,user,user)

  run('DELETE FROM comments WHERE actor=? OR post IN (SELECT id FROM posts WHERE actor=?)',user,user)
  run('DELETE FROM reactions WHERE actor=? OR post IN (SELECT id FROM posts WHERE actor=?)',user,user)
  run('DELETE FROM posts WHERE actor=?',user)
  run('DELETE FROM hidden_posts WHERE user=? OR peer=?',user,user)
  run('DELETE FROM bios WHERE user=?',user)
  run('DELETE FROM friends WHERE user=? OR peer=?',user,user)
  run('DELETE FROM blocks WHERE user=? OR peer=?',user,user)
  run('DELETE FROM requests WHERE sender=? OR recipient=?',user,user)
  run('DELETE FROM devices WHERE user=?',user)
  requireValue(run('DELETE FROM identities WHERE id=?',user).changes === 1, 'unknown_identity', 401)
  // Never remove replay nonces. The transport invalidates all sessions and
  // sockets after commit, before publishing invalidations to the other users.
  notify.delete(user)
  return { erased: true }
}
