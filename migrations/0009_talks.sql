-- ほかのAIとの過去の会話。AIには読ませず、Kura専用モデルの訓練の材料として、原文のまま取っておく。body は [[だれ, 言葉], …] で、だれは 0 が本人、1 がAI
CREATE TABLE talks (id TEXT PRIMARY KEY, app TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, turns INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'active', at INTEGER NOT NULL, created INTEGER NOT NULL);
CREATE INDEX talks_at ON talks(at DESC);
