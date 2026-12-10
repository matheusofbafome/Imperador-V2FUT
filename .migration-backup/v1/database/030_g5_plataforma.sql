-- Migração 030 reservada pelo orquestrador (rodada multiagente 2, 06/12/2026) para a frente G5 Plataforma, segurança e contrato.
-- Listas fechadas: use SELECT imperador_allow('tabela', 'restricao', 'coluna', ARRAY['valor']); nunca reescreva listas inteiras.
-- Acrescente o SQL da frente ACIMA da linha final. Não crie migrações 031+.
--
-- G5 — Recuperação de acesso "break-glass" (scripts/reset-access.mjs, somente console do servidor PARADO):
--   * novos eventos de auditoria: 'access.reset' (senha redefinida e/ou TOTP desativado pelo console) e
--     'throttle.cleared' (contadores de tentativas limpos pelo console);
--   * nova origem de auditoria 'console' (a trilha distingue o operador no console da pessoa na web).
-- Somente acréscimo: os valores existentes continuam válidos e a trilha segue somente de acréscimo.
SELECT imperador_allow('hosted_auth_events', 'hosted_auth_events_event_type_check', 'event_type', ARRAY['access.reset', 'throttle.cleared']);
SELECT imperador_allow('hosted_auth_events', 'hosted_auth_events_source_check', 'source', ARRAY['console', 'user']);
UPDATE schema_version SET version = 30 WHERE singleton = true;
