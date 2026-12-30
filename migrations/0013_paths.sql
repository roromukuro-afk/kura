-- 考えの道筋。本人が普通に返したり書いたりした中から取り出した、考えの進み方。元の言葉はどこにも書き換えない
CREATE TABLE paths (id TEXT PRIMARY KEY, src TEXT NOT NULL, seg INTEGER NOT NULL DEFAULT 0, whenever TEXT NOT NULL, steps TEXT NOT NULL, reached TEXT NOT NULL DEFAULT '', quotes TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL DEFAULT 'active', uses INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL);
CREATE INDEX paths_src ON paths(src, seg);
-- どこまで読み取ったか。中身が増えたら、もう一度読み取る
CREATE TABLE drawn (key TEXT PRIMARY KEY, mark TEXT NOT NULL, at INTEGER NOT NULL);
