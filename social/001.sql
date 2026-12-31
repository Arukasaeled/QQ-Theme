CREATE TABLE identities (
  id TEXT PRIMARY KEY, subject TEXT UNIQUE NOT NULL, name TEXT NOT NULL, created INTEGER NOT NULL
);
CREATE TABLE requests (
  id TEXT PRIMARY KEY, sender TEXT NOT NULL REFERENCES identities, recipient TEXT NOT NULL REFERENCES identities,
  state TEXT CHECK(state IN ('Pending','Accepted','Rejected','Blocked','Removed')) NOT NULL, at INTEGER NOT NULL,
  CHECK(sender<>recipient)
);
CREATE UNIQUE INDEX pending_pair ON requests(min(sender,recipient),max(sender,recipient)) WHERE state='Pending';
CREATE TABLE friends (
  user TEXT NOT NULL REFERENCES identities, peer TEXT NOT NULL REFERENCES identities,
  note TEXT NOT NULL DEFAULT '', category TEXT NOT NULL DEFAULT '', PRIMARY KEY(user,peer), CHECK(user<>peer)
);
CREATE TABLE blocks (
  user TEXT NOT NULL REFERENCES identities, peer TEXT NOT NULL REFERENCES identities, PRIMARY KEY(user,peer)
);
CREATE TABLE rooms (
  id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES identities, title TEXT NOT NULL,
  created INTEGER NOT NULL, expires INTEGER NOT NULL, closed INTEGER,
  request TEXT NOT NULL, UNIQUE(owner,request)
);
CREATE TABLE permissions (
  role TEXT PRIMARY KEY, comment INTEGER NOT NULL, speak INTEGER NOT NULL, operate INTEGER NOT NULL, manage INTEGER NOT NULL
);
INSERT INTO permissions VALUES ('Viewer',0,0,0,0),('Commenter',1,0,0,0),('Collaborator',1,1,0,0),
  ('Operator',1,1,1,0),('Owner',1,1,1,1);
CREATE TABLE invitations (
  id TEXT PRIMARY KEY, room TEXT NOT NULL REFERENCES rooms, user TEXT NOT NULL REFERENCES identities,
  role TEXT NOT NULL REFERENCES permissions, first INTEGER NOT NULL, expires INTEGER NOT NULL,
  state TEXT CHECK(state IN ('Pending','Accepted','Rejected','Revoked')) NOT NULL, at INTEGER NOT NULL,
  request TEXT NOT NULL, UNIQUE(room,request), CHECK(role<>'Owner')
);
CREATE UNIQUE INDEX pending_invite ON invitations(room,user) WHERE state='Pending';
CREATE TABLE members (
  room TEXT NOT NULL REFERENCES rooms, user TEXT NOT NULL REFERENCES identities, role TEXT NOT NULL REFERENCES permissions,
  first INTEGER NOT NULL, expires INTEGER NOT NULL, PRIMARY KEY(room,user)
);
CREATE INDEX member_rooms ON members(user,expires);
CREATE TABLE events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, room TEXT NOT NULL REFERENCES rooms, actor TEXT NOT NULL REFERENCES identities,
  kind TEXT NOT NULL, body TEXT NOT NULL, at INTEGER NOT NULL, request TEXT NOT NULL, UNIQUE(room,actor,request)
);
CREATE INDEX room_events ON events(room,seq);
CREATE TABLE revocations (
  id INTEGER PRIMARY KEY, room TEXT NOT NULL REFERENCES rooms, user TEXT NOT NULL REFERENCES identities,
  actor TEXT NOT NULL REFERENCES identities, reason TEXT NOT NULL, at INTEGER NOT NULL
);
CREATE TABLE proofs (nonce TEXT PRIMARY KEY, expires INTEGER NOT NULL);
PRAGMA user_version=1;
