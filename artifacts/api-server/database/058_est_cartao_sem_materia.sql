-- 058 — Cartão de revisão avulso sem matéria pré-cadastrada (EST-02/EST-22: classificação posterior).
-- Sessão de tema livre também pode gerar cartões ainda sem matéria.
ALTER TABLE study_reviews ALTER COLUMN subject_id DROP NOT NULL;
UPDATE schema_version SET version = 58 WHERE singleton = true;
