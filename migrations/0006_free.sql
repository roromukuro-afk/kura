-- 意味で探すための数値(int8にして文字列で保存)と、外部の無料ツール
CREATE TABLE vecs (ref TEXT PRIMARY KEY, kind TEXT NOT NULL, vec TEXT NOT NULL, created INTEGER NOT NULL);
CREATE INDEX vecs_created ON vecs(created DESC);
CREATE TABLE extensions (id TEXT PRIMARY KEY, name TEXT NOT NULL, url TEXT NOT NULL UNIQUE, enabled INTEGER NOT NULL DEFAULT 1, tools TEXT NOT NULL, created INTEGER NOT NULL);
