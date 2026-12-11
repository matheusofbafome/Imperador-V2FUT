-- Persist the selected permission profile and data scopes from OAuth consent.
ALTER TABLE mcp_oauth_authorization_codes
  ADD COLUMN permission_profile text NOT NULL DEFAULT 'operador_completo'
    CHECK (permission_profile IN ('leitor_operacional', 'assistente_tatico', 'operador_completo')),
  ADD COLUMN scopes text[] NOT NULL DEFAULT ARRAY['pessoal', 'profissional']::text[];

ALTER TABLE mcp_oauth_refresh_tokens
  ADD COLUMN permission_profile text NOT NULL DEFAULT 'operador_completo'
    CHECK (permission_profile IN ('leitor_operacional', 'assistente_tatico', 'operador_completo'));

UPDATE schema_version SET version = 73 WHERE singleton = true;
