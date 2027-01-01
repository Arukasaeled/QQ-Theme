-- Independent chat grants. A native Session or a shared room never confers access.
CREATE TABLE chats (
  id TEXT PRIMARY KEY,
  owner TEXT REFERENCES identities,
  title TEXT NOT NULL DEFAULT '',
  request TEXT,
  first_user TEXT REFERENCES identities,
  second_user TEXT REFERENCES identities,
  created INTEGER NOT NULL,
  closed INTEGER,
  UNIQUE(owner, request),
  CHECK((owner IS NULL AND request IS NULL AND first_user IS NOT NULL
         AND second_user IS NOT NULL AND first_user < second_user)
     OR (owner IS NOT NULL AND request IS NOT NULL AND first_user IS NULL AND second_user IS NULL))
);
CREATE UNIQUE INDEX active_direct ON chats(first_user,second_user)
  WHERE owner IS NULL AND closed IS NULL;

CREATE TABLE chat_members (
  thread TEXT NOT NULL REFERENCES chats,
  user TEXT NOT NULL REFERENCES identities,
  membership TEXT UNIQUE NOT NULL,
  joined INTEGER NOT NULL,
  first INTEGER NOT NULL,
  seen INTEGER NOT NULL DEFAULT 0,
  delivered INTEGER NOT NULL DEFAULT 0 CHECK(delivered>=seen),
  muted INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(thread,user)
);
CREATE INDEX chat_memberships ON chat_members(user,thread);

CREATE TABLE chat_invites (
  id TEXT PRIMARY KEY,
  thread TEXT NOT NULL REFERENCES chats,
  user TEXT NOT NULL REFERENCES identities,
  request TEXT NOT NULL,
  history INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('Pending','Accepted','Rejected','Revoked','Expired')),
  UNIQUE(thread,request)
);
CREATE UNIQUE INDEX pending_chat_invite ON chat_invites(thread,user) WHERE state='Pending';
CREATE INDEX pending_chats ON chat_invites(user,expires) WHERE state='Pending';
CREATE INDEX expiring_chats ON chat_invites(expires) WHERE state='Pending';

CREATE TABLE messages (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  thread TEXT NOT NULL REFERENCES chats,
  actor TEXT NOT NULL REFERENCES identities,
  membership TEXT NOT NULL,
  request TEXT NOT NULL,
  body TEXT NOT NULL,
  at INTEGER NOT NULL,
  reply INTEGER REFERENCES messages,
  removed INTEGER,
  UNIQUE(membership,request)
);
CREATE INDEX chat_history ON messages(thread,seq,actor,removed);
CREATE INDEX actor_messages ON messages(actor,seq) WHERE removed IS NULL;

-- Keep payloads off the hot query path. Revocation deletes bytes and filename.
CREATE TABLE chat_files (
  seq INTEGER PRIMARY KEY REFERENCES messages ON DELETE CASCADE,
  name TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  base64 TEXT
);
CREATE INDEX expiring_files ON chat_files(expires) WHERE base64 IS NOT NULL;

CREATE TABLE chat_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  thread TEXT NOT NULL REFERENCES chats,
  actor TEXT NOT NULL REFERENCES identities,
  subject TEXT REFERENCES identities,
  action TEXT NOT NULL,
  seq INTEGER,
  at INTEGER NOT NULL
);
CREATE INDEX chat_actions ON chat_audit(thread,id);

CREATE TABLE bios (
  user TEXT PRIMARY KEY REFERENCES identities,
  bio TEXT NOT NULL
);
CREATE TABLE hidden_posts (
  user TEXT NOT NULL REFERENCES identities,
  peer TEXT NOT NULL REFERENCES identities,
  PRIMARY KEY(user,peer)
);
CREATE TABLE posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor TEXT NOT NULL REFERENCES identities,
  request TEXT NOT NULL,
  at INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('status','result','ability')),
  body TEXT NOT NULL,
  ability TEXT,
  visibility TEXT NOT NULL CHECK(visibility IN ('private','friends','public')),
  deleted INTEGER,
  UNIQUE(actor,request)
);
CREATE INDEX profiles ON posts(actor,id) WHERE deleted IS NULL;
CREATE INDEX public_feed ON posts(id) WHERE deleted IS NULL AND visibility='public';

CREATE TABLE reactions (
  post INTEGER NOT NULL REFERENCES posts,
  actor TEXT NOT NULL REFERENCES identities,
  visibility TEXT NOT NULL CHECK(visibility IN ('private','friends','public')),
  PRIMARY KEY(post,actor)
);
CREATE TABLE comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post INTEGER NOT NULL REFERENCES posts,
  actor TEXT NOT NULL REFERENCES identities,
  body TEXT NOT NULL,
  request TEXT NOT NULL,
  at INTEGER NOT NULL,
  visibility TEXT NOT NULL CHECK(visibility IN ('private','friends','public')),
  deleted INTEGER,
  UNIQUE(actor,request)
);
CREATE INDEX post_comments ON comments(post,id) WHERE deleted IS NULL;
