-- Delegations are not shared sessions. A grant covers one assignee and one revision.
CREATE TABLE delegations (
  id TEXT PRIMARY KEY,
  batch TEXT NOT NULL,
  owner TEXT NOT NULL REFERENCES identities,
  assignee TEXT NOT NULL REFERENCES identities CHECK(assignee<>owner),
  title TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('offered','accepted','running','ready','submitted','done','rejected','declined','revoked','cancelled','expired')),
  revision INTEGER NOT NULL,
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  spec TEXT,
  plan TEXT,
  execution TEXT,
  runUntil INTEGER,
  result TEXT,
  UNIQUE(owner,batch,assignee)
);
CREATE INDEX delegations_owner ON delegations(owner,updated);
CREATE INDEX delegations_assignee ON delegations(assignee,updated);
CREATE INDEX delegations_expiry ON delegations(expires) WHERE spec IS NOT NULL;

CREATE TABLE task_decisions (
  task TEXT NOT NULL REFERENCES delegations,
  revision INTEGER NOT NULL,
  item INTEGER NOT NULL,
  request TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK(outcome IN ('pending','applied','observed','rejected','conflict','error')),
  deadline INTEGER NOT NULL,
  PRIMARY KEY(task,request)
);
CREATE UNIQUE INDEX task_item_decision ON task_decisions(task,revision,item)
  WHERE outcome IN ('pending','applied','observed','rejected');

CREATE TABLE task_audit (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  task TEXT NOT NULL REFERENCES delegations,
  revision INTEGER NOT NULL,
  actor TEXT REFERENCES identities,
  op TEXT NOT NULL,
  item INTEGER,
  at INTEGER NOT NULL
);
CREATE INDEX task_history ON task_audit(task,seq);
