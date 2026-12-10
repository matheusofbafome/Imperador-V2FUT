-- 059 — Gasto direto sem conta (FIN-01/FIN-02: classificar depois).
-- O movimento fica "sem conta" e pode ser classificado posteriormente.
ALTER TABLE finance_movements ALTER COLUMN account_id DROP NOT NULL;
UPDATE schema_version SET version = 59 WHERE singleton = true;
