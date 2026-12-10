-- Migração 026 reservada pelo orquestrador (rodada multiagente 2, 06/12/2026) para a frente G1 Calendário e avisos.
-- Listas fechadas: use SELECT imperador_allow('tabela', 'restricao', 'coluna', ARRAY['valor']); nunca reescreva listas inteiras.
-- Acrescente o SQL da frente ACIMA da linha final. Não crie migrações 031+.

-- G1: avisos persistidos, gerados pelo agendador do servidor (navegador fechado). Dados anteriores intocados.
-- Idempotência entre instâncias: o mesmo gatilho (trigger_key) nunca gera dois avisos (UNIQUE + ON CONFLICT DO NOTHING).
CREATE TABLE notices (
 id uuid PRIMARY KEY, owner_id uuid NOT NULL, scope text NOT NULL CHECK(scope IN ('pessoal','profissional')),
 kind text NOT NULL CHECK(kind IN ('task_due','milestone_due','finance_due','routine_today','review_due')),
 trigger_key text NOT NULL CHECK(char_length(trigger_key) BETWEEN 1 AND 200),
 title text NOT NULL CHECK(char_length(title) BETWEEN 1 AND 400),
 body text NOT NULL CHECK(char_length(body) <= 600),
 source_type text NOT NULL CHECK(source_type IN ('task','milestone','finance_obligation','routine','study_review')),
 source_id uuid,
 link text NOT NULL CHECK(link LIKE '/%' AND char_length(link) <= 300),
 occurrence_date date NOT NULL CHECK(occurrence_date BETWEEN DATE '0001-01-01' AND DATE '9999-12-31'),
 status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','dismissed')),
 snoozed_until timestamptz,
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 source text CHECK(source IS NULL OR source IN ('user','atena','dot')),
 generated_at timestamptz NOT NULL, updated_at timestamptz NOT NULL, dismissed_at timestamptz,
 CHECK((status='dismissed')=(dismissed_at IS NOT NULL)),
 UNIQUE(owner_id,scope,id),
 CONSTRAINT notices_one_per_trigger UNIQUE(owner_id,scope,trigger_key),
 FOREIGN KEY(owner_id,scope) REFERENCES workspace_revisions(owner_id,scope)
);
CREATE INDEX notices_inbox ON notices(owner_id,scope,status,generated_at DESC);
CREATE TABLE notice_settings (
 owner_id uuid NOT NULL, scope text NOT NULL CHECK(scope IN ('pessoal','profissional')),
 quiet_start text CHECK(quiet_start IS NULL OR quiet_start ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
 quiet_end text CHECK(quiet_end IS NULL OR quiet_end ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
 muted_kinds jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(muted_kinds)='array'),
 version integer NOT NULL CHECK(version>0),
 source text NOT NULL CHECK(source IN ('user','atena','dot')),
 created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
 CHECK((quiet_start IS NULL)=(quiet_end IS NULL)),
 PRIMARY KEY(owner_id,scope),
 FOREIGN KEY(owner_id,scope) REFERENCES workspace_revisions(owner_id,scope)
);
CREATE TABLE notice_scheduler_state (
 owner_id uuid PRIMARY KEY REFERENCES owners(id),
 last_run_at timestamptz NOT NULL
);
SELECT imperador_allow('command_receipts','receipt_command_type','command_type', ARRAY['notice.snooze','notice.dismiss','noticeSettings.save']);
SELECT imperador_allow('domain_events','event_type_allowed','event_type', ARRAY['notice.snoozed','notice.dismissed','noticeSettings.saved']);
SELECT imperador_allow('mutation_audit','mutation_audit_target_type_check','target_type', ARRAY['notice']);
UPDATE schema_version SET version = 26 WHERE singleton = true;
