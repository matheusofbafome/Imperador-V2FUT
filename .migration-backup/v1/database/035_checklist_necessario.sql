-- TAR-06: item de checklist pode ser necessário (bloqueia a conclusão) ou opcional.
-- Itens existentes continuam necessários, preservando o comportamento anterior.
ALTER TABLE task_checklist ADD COLUMN required boolean NOT NULL DEFAULT true;
UPDATE schema_version SET version = 35 WHERE singleton = true;
