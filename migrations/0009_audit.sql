-- Corrections de l'audit (décembre 2026). Ajouts uniquement : rien n'est modifié ni effacé.
-- 1. Code de secours de la direction (empreinte seulement, jamais le code lui-même).
ALTER TABLE users ADD COLUMN recovery_hash TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS users_recovery ON users(recovery_hash) WHERE recovery_hash IS NOT NULL;
-- 2. Photos et messages vocaux rangés dans le stockage de fichiers (R2) plutôt que dans la base.
ALTER TABLE entries ADD COLUMN photo_key TEXT;
ALTER TABLE entries ADD COLUMN audio_key TEXT;
ALTER TABLE entries ADD COLUMN media_bytes INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS companies_active ON companies(active);
