-- Migração 027 reservada pelo orquestrador (rodada multiagente 2, 06/12/2026) para a frente G2 Configurações, busca e exportação.
-- Listas fechadas: use SELECT imperador_allow('tabela', 'restricao', 'coluna', ARRAY['valor']); nunca reescreva listas inteiras.
-- Acrescente o SQL da frente ACIMA da linha final. Não crie migrações 031+.

-- G2: preferências transversais do proprietário (uma linha por proprietário; ausência = padrões exibidos, versão 0).
-- Nenhum segredo aqui. Fuso IANA validado no domínio; padrão Europe/Madrid. Canais externos (e-mail/push) não são
-- persistidos: permanecem desligados e rotulados como futuros até existir canal implementado.
-- A visibilidade da Atena NÃO é duplicada aqui: continua em atena_settings / knowledge_references.atena_allowed.
CREATE TABLE owner_settings (
 owner_id uuid PRIMARY KEY REFERENCES owners(id),
 display_name text NOT NULL DEFAULT '' CHECK(char_length(display_name)<=80),
 time_zone text NOT NULL DEFAULT 'Europe/Madrid' CHECK(char_length(time_zone) BETWEEN 1 AND 64),
 hide_finance_values boolean NOT NULL DEFAULT false,
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 source text NOT NULL CHECK(source IN ('user','atena','dot')),
 created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL
);

SELECT imperador_allow('command_receipts', 'receipt_command_type', 'command_type', ARRAY['settings.update']);
SELECT imperador_allow('domain_events', 'event_type_allowed', 'event_type', ARRAY['settings.updated']);
SELECT imperador_allow('mutation_audit', 'mutation_audit_target_type_check', 'target_type', ARRAY['settings']);

UPDATE schema_version SET version = 27 WHERE singleton = true;
