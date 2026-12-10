-- PRO-01: resultado esperado opcional (projeto criado só com o nome). Idempotente e independente das demais migrações.
DO $$
DECLARE c record;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid = 'projects'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) ILIKE '%outcome%'
  LOOP
    EXECUTE format('ALTER TABLE projects DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;
ALTER TABLE projects ADD CONSTRAINT projects_outcome_length CHECK (char_length(btrim(outcome)) <= 2000);
-- PRO-05: força da dependência (obrigatória bloqueia; recomendada só informa). Dispensar = excluir a relação; substituir = excluir e criar outra.
ALTER TABLE project_relations ADD COLUMN IF NOT EXISTS strength text NOT NULL DEFAULT 'required';
ALTER TABLE project_relations DROP CONSTRAINT IF EXISTS project_relation_strength;
ALTER TABLE project_relations ADD CONSTRAINT project_relation_strength CHECK (strength IN ('required','recommended'));
-- PRO-03: conclusão simples (sem critério/evidência obrigatórios) x formal.
ALTER TABLE projects ADD COLUMN IF NOT EXISTS completion_mode text NOT NULL DEFAULT 'formal' CHECK (completion_mode IN ('simple','formal'));
ALTER TABLE project_completions ADD COLUMN IF NOT EXISTS mode text NOT NULL DEFAULT 'formal' CHECK (mode IN ('simple','formal'));
ALTER TABLE projects DROP CONSTRAINT IF EXISTS project_completion_criteria;
ALTER TABLE projects ADD CONSTRAINT project_completion_criteria CHECK (lifecycle<>'completed' OR completion_mode='simple' OR char_length(btrim(criteria))>0);
DO $$
DECLARE c record;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid = 'project_completions'::regclass AND contype = 'c' AND (pg_get_constraintdef(oid) ILIKE '%(criteria)%' OR pg_get_constraintdef(oid) ILIKE '%(evidence)%')
  LOOP
    EXECUTE format('ALTER TABLE project_completions DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;
ALTER TABLE project_completions ADD CONSTRAINT project_completions_text_length CHECK (char_length(btrim(criteria)) <= 2000 AND char_length(btrim(evidence)) <= 2000 AND (mode='simple' OR (char_length(btrim(criteria))>=1 AND char_length(btrim(evidence))>=1)));
UPDATE schema_version SET version = 42 WHERE singleton = true;
