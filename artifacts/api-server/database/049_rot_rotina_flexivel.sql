-- ROT-01..05: descanso por regra, micro-hábitos (duração zero / sem reserva), vigência da regra, snapshot por ocorrência,
-- execução parcial e dia real da execução. Aditiva: regras e registros existentes continuam válidos (padrões abaixo).
ALTER TABLE routines ADD COLUMN IF NOT EXISTS rest_mode text NOT NULL DEFAULT 'respect';
ALTER TABLE routines ADD COLUMN IF NOT EXISTS reserve_capacity boolean NOT NULL DEFAULT true;
ALTER TABLE routines ADD COLUMN IF NOT EXISTS revisions jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE routines DROP CONSTRAINT IF EXISTS routines_rest_mode_check;
ALTER TABLE routines ADD CONSTRAINT routines_rest_mode_check CHECK(rest_mode IN ('respect','also'));
ALTER TABLE routines DROP CONSTRAINT IF EXISTS routines_revisions_check;
ALTER TABLE routines ADD CONSTRAINT routines_revisions_check CHECK(jsonb_typeof(revisions)='array' AND jsonb_array_length(revisions)<=40);
ALTER TABLE routines DROP CONSTRAINT IF EXISTS routines_minutes_check;
ALTER TABLE routines ADD CONSTRAINT routines_minutes_check CHECK(minutes BETWEEN 0 AND 240);
ALTER TABLE routine_occurrences DROP CONSTRAINT IF EXISTS routine_occurrences_minutes_check;
ALTER TABLE routine_occurrences ADD CONSTRAINT routine_occurrences_minutes_check CHECK(minutes BETWEEN 0 AND 240);
ALTER TABLE routine_occurrences DROP CONSTRAINT IF EXISTS routine_occurrences_status_check;
ALTER TABLE routine_occurrences ADD CONSTRAINT routine_occurrences_status_check CHECK(status IN ('pending','done','partial','skipped'));
ALTER TABLE routine_occurrences ADD COLUMN IF NOT EXISTS snapshot jsonb;
ALTER TABLE routine_occurrences ADD COLUMN IF NOT EXISTS done_on date;
UPDATE schema_version SET version = 49 WHERE singleton = true;
