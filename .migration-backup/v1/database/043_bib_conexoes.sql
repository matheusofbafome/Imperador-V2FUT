-- BIB-02/04/08: anotações persistidas, conexões entre registros (com backlinks) e compartilhamento explícito entre âmbitos.
-- Aditivo; listas fechadas estendidas por imperador_allow (021).
CREATE TABLE knowledge_annotations (
  id uuid PRIMARY KEY, owner_id uuid NOT NULL, scope text NOT NULL CHECK(scope IN ('pessoal','profissional')),
  reference_id uuid NOT NULL, file_id uuid,
  kind text NOT NULL CHECK(kind IN ('highlight','note')),
  page integer CHECK(page IS NULL OR page >= 1),
  start_offset integer CHECK(start_offset IS NULL OR start_offset >= 0),
  end_offset integer CHECK(end_offset IS NULL OR end_offset >= 0),
  quote text NOT NULL DEFAULT '' CHECK(char_length(quote) <= 1000),
  note text NOT NULL DEFAULT '' CHECK(char_length(note) <= 4000),
  version integer NOT NULL DEFAULT 1 CHECK(version > 0),
  created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL, deleted_at timestamptz,
  CHECK(end_offset IS NULL OR start_offset IS NULL OR end_offset >= start_offset),
  CHECK(kind = 'note' OR char_length(btrim(quote)) > 0),
  CHECK(kind = 'highlight' OR char_length(btrim(note)) > 0 OR char_length(btrim(quote)) > 0),
  UNIQUE(owner_id, scope, id),
  FOREIGN KEY(owner_id, scope, reference_id) REFERENCES knowledge_references(owner_id, scope, id)
);
CREATE INDEX knowledge_annotations_reference ON knowledge_annotations(owner_id, scope, reference_id, created_at, id) WHERE deleted_at IS NULL;

-- Conexão tipada e estável: aponta por ID (nunca por título), opcionalmente ancorada em uma anotação (referência em bloco).
CREATE TABLE knowledge_connections (
  id uuid PRIMARY KEY, owner_id uuid NOT NULL, scope text NOT NULL CHECK(scope IN ('pessoal','profissional')),
  reference_id uuid NOT NULL,
  target_kind text NOT NULL CHECK(target_kind IN ('reference','project','task','subject','study_session','study_material','study_curriculum','study_activity','study_review')),
  target_id uuid NOT NULL,
  anchor_id uuid,
  label text NOT NULL DEFAULT '' CHECK(char_length(label) <= 200),
  version integer NOT NULL DEFAULT 1 CHECK(version > 0),
  created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL, deleted_at timestamptz,
  CHECK(NOT (target_kind = 'reference' AND target_id = reference_id)),
  FOREIGN KEY(owner_id, scope, reference_id) REFERENCES knowledge_references(owner_id, scope, id),
  FOREIGN KEY(owner_id, scope, anchor_id) REFERENCES knowledge_annotations(owner_id, scope, id)
);
CREATE UNIQUE INDEX knowledge_connection_unique ON knowledge_connections(owner_id, scope, reference_id, target_kind, target_id, coalesce(anchor_id, '00000000-0000-0000-0000-000000000000'::uuid)) WHERE deleted_at IS NULL;
CREATE INDEX knowledge_connection_target ON knowledge_connections(owner_id, scope, target_kind, target_id) WHERE deleted_at IS NULL;

-- Compartilhamento autorizado: a cópia no outro âmbito é um registro independente; esta linha registra a decisão humana.
CREATE TABLE knowledge_shares (
  id uuid PRIMARY KEY, owner_id uuid NOT NULL,
  source_scope text NOT NULL CHECK(source_scope IN ('pessoal','profissional')),
  source_reference_id uuid NOT NULL,
  target_scope text NOT NULL CHECK(target_scope IN ('pessoal','profissional')),
  target_reference_id uuid NOT NULL,
  include_body boolean NOT NULL,
  shared_at timestamptz NOT NULL,
  CHECK(source_scope <> target_scope),
  UNIQUE(owner_id, source_scope, source_reference_id, target_scope),
  FOREIGN KEY(owner_id, source_scope, source_reference_id) REFERENCES knowledge_references(owner_id, scope, id),
  FOREIGN KEY(owner_id, target_scope, target_reference_id) REFERENCES knowledge_references(owner_id, scope, id)
);

SELECT imperador_allow('command_receipts', 'receipt_command_type', 'command_type', ARRAY['knowledge.annotation.save', 'knowledge.annotation.delete', 'knowledge.connect', 'knowledge.disconnect', 'knowledge.share']);
SELECT imperador_allow('domain_events', 'event_type_allowed', 'event_type', ARRAY['knowledge.annotation.saved', 'knowledge.annotation.deleted', 'knowledge.connected', 'knowledge.disconnected', 'knowledge.shared']);
UPDATE schema_version SET version = 43 WHERE singleton = true;
