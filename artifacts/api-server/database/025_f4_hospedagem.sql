-- Frente 4 — Preparação hospedada (reservada pelo orquestrador). Escreva o esquema ACIMA da linha final.
-- Para novos comandos/eventos/alvos use imperador_allow(...) (ver 021). Nunca reescreva listas inteiras.
--
-- Item 6 — Autenticação humana do modo hospedado (desligado por padrão; o modo local não usa estas tabelas).
-- Nenhuma senha, segredo TOTP em claro, identificador de sessão em claro ou endereço IP em claro é gravado:
--   * senha: hash scrypt (formato scrypt$N$r$p$sal$hash);
--   * segredo TOTP: cifrado com AES-256-GCM usando chave derivada de V1_SECRET_KEY (fora do banco);
--   * sessão: somente SHA-256 do identificador do cookie;
--   * cliente (limitação de tentativas/auditoria): somente HMAC-SHA-256 do endereço.
-- O Dot continua exclusivamente por bearer (agent_credentials); estas tabelas não o afetam.
CREATE TABLE hosted_credentials (
  owner_id uuid PRIMARY KEY REFERENCES owners(id),
  password_hash text NOT NULL CHECK (password_hash ~ '^scrypt\$[0-9]+\$[0-9]+\$[0-9]+\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$'),
  totp_secret_enc text CHECK (totp_secret_enc IS NULL OR char_length(totp_secret_enc) <= 512),
  totp_pending_enc text CHECK (totp_pending_enc IS NULL OR char_length(totp_pending_enc) <= 512),
  mfa_enabled boolean NOT NULL DEFAULT false,
  totp_last_step bigint CHECK (totp_last_step IS NULL OR totp_last_step >= 0),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  password_changed_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  CHECK (NOT mfa_enabled OR totp_secret_enc IS NOT NULL)
);
CREATE TABLE hosted_sessions (
  id_hash text PRIMARY KEY CHECK (id_hash ~ '^[0-9a-f]{64}$'),
  owner_id uuid NOT NULL REFERENCES owners(id),
  mfa_verified boolean NOT NULL,
  created_at timestamptz NOT NULL,
  last_seen_at timestamptz NOT NULL,
  idle_expires_at timestamptz NOT NULL,
  absolute_expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  CHECK (idle_expires_at <= absolute_expires_at),
  CHECK (created_at <= absolute_expires_at)
);
CREATE INDEX hosted_sessions_owner_active ON hosted_sessions (owner_id) WHERE revoked_at IS NULL;
CREATE TABLE hosted_login_throttle (
  key_hash text PRIMARY KEY CHECK (key_hash ~ '^[0-9a-f]{64}$'),
  failures integer NOT NULL DEFAULT 0 CHECK (failures >= 0),
  window_started_at timestamptz NOT NULL,
  locked_until timestamptz
);
-- Trilha de auditoria somente de acréscimo: proprietário, evento, momento e origem 'user'; sem segredos.
CREATE TABLE hosted_auth_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  owner_id uuid REFERENCES owners(id),
  event_type text NOT NULL CHECK (event_type IN (
    'credential.bootstrapped', 'login.succeeded', 'login.failed', 'login.locked', 'logout',
    'mfa.setup_started', 'mfa.enabled', 'mfa.disabled', 'password.changed', 'sessions.revoked'
  )),
  source text NOT NULL DEFAULT 'user' CHECK (source = 'user'),
  client_hash text CHECK (client_hash IS NULL OR client_hash ~ '^[0-9a-f]{64}$'),
  occurred_at timestamptz NOT NULL
);
CREATE INDEX hosted_auth_events_feed ON hosted_auth_events (owner_id, id DESC);
CREATE FUNCTION hosted_auth_events_append_only() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  RAISE EXCEPTION 'hosted_auth_events é somente de acréscimo';
END;
$fn$;
CREATE TRIGGER hosted_auth_events_no_change BEFORE UPDATE OR DELETE ON hosted_auth_events
  FOR EACH ROW EXECUTE FUNCTION hosted_auth_events_append_only();
UPDATE schema_version SET version = 25 WHERE singleton = true;
