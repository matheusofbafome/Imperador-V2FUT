-- Frente 1 — Projetos, Tarefas, Rotina e Foco (reservada pelo orquestrador). Escreva o esquema ACIMA da linha final.
-- Para novos comandos/eventos/alvos use imperador_allow(...) (ver 021). Nunca reescreva listas inteiras.

-- Conclusão formal: cada pendência (tarefa/marco) recebe uma decisão explícita registrada junto da evidência.
-- Conclusões anteriores permanecem com lista vazia (reconhecimento global legado).
ALTER TABLE project_completions ADD COLUMN decisions jsonb NOT NULL DEFAULT '[]'::jsonb
  CHECK (jsonb_typeof(decisions) = 'array');

-- Moldes reutilizáveis: retrato da estrutura (etapas, marcos e tarefas com deslocamento em dias).
-- Criar projeto a partir do molde passa pela prévia/confirmação de project.prepare; o molde nunca grava execução.
CREATE TABLE project_templates (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  scope text NOT NULL,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 2000),
  source_project_id uuid,
  content jsonb NOT NULL CHECK (jsonb_typeof(content) = 'object'),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  deleted_at timestamptz,
  FOREIGN KEY (owner_id, scope) REFERENCES workspace_revisions (owner_id, scope),
  FOREIGN KEY (owner_id, scope, source_project_id) REFERENCES projects (owner_id, scope, id)
);
CREATE UNIQUE INDEX project_template_name ON project_templates (owner_id, scope, lower(btrim(name))) WHERE deleted_at IS NULL;
CREATE INDEX project_template_list ON project_templates (owner_id, scope, created_at, id) WHERE deleted_at IS NULL;

SELECT imperador_allow('command_receipts', 'receipt_command_type', 'command_type',
  ARRAY['projectTemplate.save', 'projectTemplate.delete']);
SELECT imperador_allow('domain_events', 'event_type_allowed', 'event_type',
  ARRAY['projectTemplate.saved', 'projectTemplate.deleted']);
UPDATE schema_version SET version = 22 WHERE singleton = true;
