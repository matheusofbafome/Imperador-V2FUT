-- PRO-02: estado "abandonado" (distinto de pausado e de concluído). Idempotente.
DO $$
DECLARE c record;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid = 'projects'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) ILIKE '%lifecycle%' AND pg_get_constraintdef(oid) ILIKE '%planned%'
  LOOP
    EXECUTE format('ALTER TABLE projects DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;
ALTER TABLE projects ADD CONSTRAINT projects_lifecycle_values CHECK (lifecycle IN ('planned','active','paused','abandoned','completed'));
UPDATE schema_version SET version = 44 WHERE singleton = true;
