-- 復習の問題。quote は答えの元になった資料の言葉。step は続けて言えた回数、due は次に出す時刻
CREATE TABLE cards (id TEXT PRIMARY KEY, deck TEXT NOT NULL, title TEXT NOT NULL, q TEXT NOT NULL, a TEXT NOT NULL, quote TEXT NOT NULL, step INTEGER NOT NULL DEFAULT 0, due INTEGER NOT NULL, seen INTEGER NOT NULL DEFAULT 0, missed INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL);
CREATE INDEX cards_due ON cards(due);
-- 変わったら知らせるページ。body は前に見たときの文字、look は本人が気にしていること、last は最後に見たときの結果
CREATE TABLE watches (id TEXT PRIMARY KEY, title TEXT NOT NULL, url TEXT NOT NULL, look TEXT NOT NULL DEFAULT '', body TEXT NOT NULL, last TEXT NOT NULL DEFAULT '', next_at INTEGER, checked INTEGER NOT NULL, changed INTEGER, fails INTEGER NOT NULL DEFAULT 0, enabled INTEGER NOT NULL DEFAULT 1, created INTEGER NOT NULL);
-- 1 なら、AIを動かさずに、その時刻に名前だけを知らせる
ALTER TABLE schedules ADD COLUMN plain INTEGER NOT NULL DEFAULT 0;
