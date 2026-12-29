CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE usage (day TEXT NOT NULL, key TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY (day, key));
CREATE TABLE cooldown (key TEXT PRIMARY KEY, until INTEGER NOT NULL);

CREATE TABLE conversations (
  id TEXT PRIMARY KEY, title TEXT NOT NULL DEFAULT '',
  learned INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, updated INTEGER NOT NULL
);
CREATE INDEX conversations_updated ON conversations(updated DESC);

CREATE TABLE messages (
  n INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, conv TEXT NOT NULL,
  role TEXT NOT NULL, content TEXT NOT NULL, meta TEXT NOT NULL DEFAULT '{}', created INTEGER NOT NULL
);
CREATE INDEX messages_conv ON messages(conv, n);
CREATE VIRTUAL TABLE messages_fts USING fts5(content, content='messages', content_rowid='n', tokenize='trigram');
CREATE TRIGGER messages_ai AFTER INSERT ON messages WHEN new.role IN ('user','assistant') BEGIN
  INSERT INTO messages_fts(rowid, content) VALUES (new.n, new.content);
END;
CREATE TRIGGER messages_ad AFTER DELETE ON messages WHEN old.role IN ('user','assistant') BEGIN
  INSERT INTO messages_fts(messages_fts, rowid, content) VALUES ('delete', old.n, old.content);
END;

-- 置き換えられた記憶も消さず、status と replaced_by で履歴として残す
CREATE TABLE memories (
  n INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL, text TEXT NOT NULL, basis TEXT NOT NULL DEFAULT 'stated',
  status TEXT NOT NULL DEFAULT 'active', replaced_by TEXT, conv TEXT,
  created INTEGER NOT NULL, updated INTEGER NOT NULL
);
CREATE INDEX memories_status ON memories(status, updated DESC);
CREATE VIRTUAL TABLE memories_fts USING fts5(text, content='memories', content_rowid='n', tokenize='trigram');
CREATE TRIGGER memories_ai AFTER INSERT ON memories BEGIN
  INSERT INTO memories_fts(rowid, text) VALUES (new.n, new.text);
END;
CREATE TRIGGER memories_ad AFTER DELETE ON memories BEGIN
  INSERT INTO memories_fts(memories_fts, rowid, text) VALUES ('delete', old.n, old.text);
END;
CREATE TRIGGER memories_au AFTER UPDATE OF text ON memories BEGIN
  INSERT INTO memories_fts(memories_fts, rowid, text) VALUES ('delete', old.n, old.text);
  INSERT INTO memories_fts(rowid, text) VALUES (new.n, new.text);
END;

CREATE TABLE harnesses (id TEXT PRIMARY KEY, name TEXT NOT NULL, body TEXT NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL);
CREATE TABLE files (n INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, content TEXT NOT NULL, conv TEXT, created INTEGER NOT NULL);
CREATE INDEX files_name ON files(name, n DESC);
