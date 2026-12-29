-- 考え方は文脈ごとに違う。どんな場での推論か、どこまで当てはまるかを必ず一緒に扱う
ALTER TABLE cases ADD COLUMN context TEXT NOT NULL DEFAULT '';
ALTER TABLE cases ADD COLUMN limits TEXT NOT NULL DEFAULT '';
ALTER TABLE patterns ADD COLUMN scope TEXT NOT NULL DEFAULT '';
