-- Avis de paiement : chaque versement fait à un ouvrier (ou à un chef) lié à un compte
-- apparaît dans sa cloche et réveille son téléphone. Un seul avis par paiement et par compte.
CREATE TABLE IF NOT EXISTS pay_notices (
 id TEXT PRIMARY KEY,
 company_id TEXT NOT NULL,
 user_id TEXT NOT NULL,
 payment_id TEXT NOT NULL,
 amount INTEGER NOT NULL DEFAULT 0,
 title TEXT NOT NULL,
 text TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL,
 UNIQUE(user_id, payment_id)
);
CREATE INDEX IF NOT EXISTS pay_notices_user ON pay_notices(user_id, created_at);
