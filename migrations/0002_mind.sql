-- 推論の実例。quote は本人の言葉そのもの。会話から拾ったものは本人が認めるまで candidate
CREATE TABLE cases (
  n INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE,
  situation TEXT NOT NULL, inference TEXT NOT NULL, reasons TEXT NOT NULL DEFAULT '', rejected TEXT NOT NULL DEFAULT '',
  quote TEXT NOT NULL DEFAULT '', source TEXT NOT NULL, conv TEXT, status TEXT NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL
);
CREATE VIRTUAL TABLE cases_fts USING fts5(situation, inference, reasons, content='cases', content_rowid='n', tokenize='trigram');
CREATE TRIGGER cases_ai AFTER INSERT ON cases BEGIN
  INSERT INTO cases_fts(rowid, situation, inference, reasons) VALUES (new.n, new.situation, new.inference, new.reasons);
END;
CREATE TRIGGER cases_ad AFTER DELETE ON cases BEGIN
  INSERT INTO cases_fts(cases_fts, rowid, situation, inference, reasons) VALUES ('delete', old.n, old.situation, old.inference, old.reasons);
END;
-- 実例から見つけた傾向。根拠と反例の実例を必ず持つ
CREATE TABLE patterns (
  id TEXT PRIMARY KEY, cond TEXT NOT NULL, tendency TEXT NOT NULL, support TEXT NOT NULL, counter TEXT NOT NULL,
  status TEXT NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL
);
-- 練習。guess_* は本人が答える前に作った予想、closer は本人の判定
CREATE TABLE practices (
  id TEXT PRIMARY KEY, situation TEXT NOT NULL, guess_mind TEXT, guess_base TEXT, answer TEXT NOT NULL,
  closer TEXT, cases INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL
);
