-- Kuraの答えと本人の返しが、どう食い違っていたか。「違う」という印だけでは、次に生かせないため
ALTER TABLE pairs ADD COLUMN diff TEXT NOT NULL DEFAULT '';
