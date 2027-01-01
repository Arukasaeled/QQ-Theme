CREATE TABLE devices (
  device TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES identities, label TEXT NOT NULL,
  issued INTEGER NOT NULL, expires INTEGER NOT NULL, last_seen INTEGER, revoked INTEGER
);
CREATE INDEX devices_owner ON devices(user, expires);
