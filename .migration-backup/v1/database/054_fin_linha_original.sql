-- FIN-06: preserva a linha original do arquivo importado (auditoria). Aditiva; linhas antigas ficam com texto vazio.
-- (Número 054: 051 já é SAU e 053 é AGE; avisado ao coordenador.)
ALTER TABLE finance_import_lines ADD COLUMN IF NOT EXISTS raw_line text NOT NULL DEFAULT '' CHECK(length(raw_line) <= 1000);
UPDATE schema_version SET version = 54 WHERE singleton = true;
