-- 本人が書いた文章の原文。要約も分解もせず、そのまま保存して全文を読ませる
CREATE TABLE texts (id TEXT PRIMARY KEY, title TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', body TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', created INTEGER NOT NULL, updated INTEGER NOT NULL);
