-- EST-05/06/07: programa de estudo sem projeto obrigatório, em qualquer dia da semana (0 = domingo).
-- Registrar em store.ts / serverless-db.ts / backup-lib.mjs na integração (coordenador).
ALTER TABLE study_programs ALTER COLUMN project_id DROP NOT NULL;
ALTER TABLE study_programs DROP CONSTRAINT IF EXISTS study_programs_weekdays_check;
ALTER TABLE study_programs ADD CONSTRAINT study_programs_weekdays_check
  CHECK (cardinality(weekdays) BETWEEN 1 AND 7 AND weekdays <@ ARRAY[0,1,2,3,4,5,6]);
ALTER TABLE study_programs ADD CONSTRAINT study_program_stage_needs_project CHECK (stage_id IS NULL OR project_id IS NOT NULL);
ALTER TABLE tasks DROP CONSTRAINT IF EXISTS task_program_integrity;
ALTER TABLE tasks ADD CONSTRAINT task_program_integrity CHECK((study_program_id IS NULL AND study_occurrence_date IS NULL AND study_occurrence IS NULL) OR (study_program_id IS NOT NULL AND study_subject_id IS NOT NULL AND study_occurrence_date IS NOT NULL AND study_occurrence IS NOT NULL AND followup_id IS NULL));
UPDATE schema_version SET version = 39 WHERE singleton = true;
