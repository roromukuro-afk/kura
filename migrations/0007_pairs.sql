-- 議論を「相手のこの言葉に、本人がこう返した」の組にしたもの。原文から切り出すだけで、言い換えない。
-- guess は、Kuraとの議論で、前の答えを出したときに立てた「返ってきそうな言葉」。あとで当たり外れを数えるための記録で、AIには渡さない
CREATE TABLE pairs (id TEXT PRIMARY KEY, src TEXT NOT NULL, turn INTEGER NOT NULL, k INTEGER NOT NULL, who TEXT NOT NULL, part TEXT NOT NULL, reply TEXT NOT NULL, guess TEXT, status TEXT NOT NULL DEFAULT 'active', created INTEGER NOT NULL);
CREATE INDEX pairs_src ON pairs(src, turn, k);
-- その対話の、何番目のやり取りまで組にしたか
ALTER TABLE texts ADD COLUMN learned INTEGER NOT NULL DEFAULT 0;
