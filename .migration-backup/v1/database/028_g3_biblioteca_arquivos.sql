-- Migração 028 reservada pelo orquestrador (rodada multiagente 2, 06/12/2026) para a frente G3 Biblioteca, arquivos e Estudos/Saúde.
-- Listas fechadas: use SELECT imperador_allow('tabela', 'restricao', 'coluna', ARRAY['valor']); nunca reescreva listas inteiras.
-- Acrescente o SQL da frente ACIMA da linha final. Não crie migrações 031+.

-- G3 — Arquivos privados da Biblioteca. Os bytes ficam fora do banco (ObjectStorage: disco local ou
-- Supabase Storage); aqui ficam dono, âmbito, fonte vinculada, integridade (SHA-256), tipo verificado
-- pela assinatura, texto extraído por página (PDF/texto) e a política de lixeira com prazo.
-- Chave de objeto opaca gerada pelo servidor (biblioteca/<uuid>); o nome original é só rótulo.

-- Etapa de envio: criada pela rota de upload (fora do executor, sem bytes no comando) e consumida
-- uma única vez pelo comando knowledge.file.attach no mesmo dono/âmbito.
CREATE TABLE library_file_uploads (
 id uuid PRIMARY KEY, owner_id uuid NOT NULL, scope text NOT NULL,
 storage_key text NOT NULL UNIQUE CHECK(storage_key ~ '^[a-z0-9][a-z0-9/-]{0,200}$'),
 media_type text NOT NULL CHECK(media_type IN ('application/pdf','text/plain','text/markdown','image/png','image/jpeg','image/webp','image/gif')),
 size_bytes bigint NOT NULL CHECK(size_bytes BETWEEN 1 AND 52428800),
 sha256 text NOT NULL CHECK(sha256 ~ '^[a-f0-9]{64}$'),
 page_count integer CHECK(page_count IS NULL OR page_count BETWEEN 0 AND 100000),
 extraction text NOT NULL CHECK(extraction IN ('text','empty','failed','not_applicable','truncated')),
 pages jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(pages)='array'),
 created_at timestamptz NOT NULL, consumed_at timestamptz,
 FOREIGN KEY(owner_id,scope) REFERENCES workspace_revisions(owner_id,scope)
);
CREATE INDEX library_file_uploads_pending ON library_file_uploads(created_at) WHERE consumed_at IS NULL;

CREATE TABLE library_files (
 id uuid PRIMARY KEY, owner_id uuid NOT NULL, scope text NOT NULL, reference_id uuid NOT NULL,
 storage_key text NOT NULL UNIQUE CHECK(storage_key ~ '^[a-z0-9][a-z0-9/-]{0,200}$'),
 name text NOT NULL CHECK(char_length(btrim(name)) BETWEEN 1 AND 200),
 media_type text NOT NULL CHECK(media_type IN ('application/pdf','text/plain','text/markdown','image/png','image/jpeg','image/webp','image/gif')),
 size_bytes bigint NOT NULL CHECK(size_bytes BETWEEN 1 AND 52428800),
 sha256 text NOT NULL CHECK(sha256 ~ '^[a-f0-9]{64}$'),
 page_count integer CHECK(page_count IS NULL OR page_count BETWEEN 0 AND 100000),
 extraction text NOT NULL CHECK(extraction IN ('text','empty','failed','not_applicable','truncated')),
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 source text NOT NULL CHECK(source IN ('user','atena','dot')),
 created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
 trashed_at timestamptz, purge_after timestamptz, purged_at timestamptz,
 reading_page integer CHECK(reading_page IS NULL OR reading_page>=1),
 reading_excerpt text NOT NULL DEFAULT '' CHECK(char_length(reading_excerpt)<=280),
 reading_version integer NOT NULL DEFAULT 0 CHECK(reading_version>=0),
 reading_updated_at timestamptz,
 CHECK((trashed_at IS NULL) = (purge_after IS NULL)),
 CHECK(purged_at IS NULL OR trashed_at IS NOT NULL),
 UNIQUE(owner_id,scope,id),
 FOREIGN KEY(owner_id,scope,reference_id) REFERENCES knowledge_references(owner_id,scope,id)
);
CREATE INDEX library_files_reference ON library_files(owner_id,scope,reference_id,created_at,id) WHERE purged_at IS NULL;
CREATE INDEX library_files_purge ON library_files(purge_after) WHERE trashed_at IS NOT NULL AND purged_at IS NULL;

CREATE TABLE library_file_pages (
 owner_id uuid NOT NULL, scope text NOT NULL, file_id uuid NOT NULL,
 page integer NOT NULL CHECK(page>=1),
 content text NOT NULL CHECK(char_length(content)<=40000),
 PRIMARY KEY(owner_id,scope,file_id,page),
 FOREIGN KEY(owner_id,scope,file_id) REFERENCES library_files(owner_id,scope,id)
);

SELECT imperador_allow('command_receipts', 'receipt_command_type', 'command_type', ARRAY[
 'knowledge.file.attach','knowledge.file.trash','knowledge.file.restore','knowledge.file.reading']);
SELECT imperador_allow('domain_events', 'event_type_allowed', 'event_type', ARRAY[
 'knowledge.file.attached','knowledge.file.trashed','knowledge.file.restored','knowledge.file.reading.saved']);
UPDATE schema_version SET version = 28 WHERE singleton = true;
