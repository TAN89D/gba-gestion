-- Abonnement SoBara : autorisation des entreprises, essai gratuit, paiement, délai de grâce.
-- Ajouts uniquement. Les entreprises déjà inscrites sont considérées comme autorisées.
ALTER TABLE companies ADD COLUMN approved_at TEXT;
ALTER TABLE companies ADD COLUMN paid_until TEXT;
ALTER TABLE companies ADD COLUMN trial_over_at TEXT;
ALTER TABLE companies ADD COLUMN billed_total INTEGER NOT NULL DEFAULT 0;
ALTER TABLE companies ADD COLUMN note TEXT NOT NULL DEFAULT '';
UPDATE companies SET approved_at = created_at WHERE approved_at IS NULL;
