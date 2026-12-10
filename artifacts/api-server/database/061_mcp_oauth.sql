-- 061 — OAuth 2.1 authorization-code + PKCE support for the MCP connector.
CREATE TABLE mcp_oauth_clients (
  client_id text PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES owners(id),
  client_name text NOT NULL,
  redirect_uris text[] NOT NULL,
  grant_types text[] NOT NULL,
  response_types text[] NOT NULL,
  client_secret_hash text,
  token_endpoint_auth_method text NOT NULL CHECK (token_endpoint_auth_method IN ('none','client_secret_basic','client_secret_post')),
  created_at timestamptz NOT NULL,
  CHECK (cardinality(redirect_uris) BETWEEN 1 AND 10)
);

CREATE TABLE mcp_oauth_authorization_codes (
  code_hash text PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES owners(id),
  client_id text NOT NULL REFERENCES mcp_oauth_clients(client_id) ON DELETE CASCADE,
  redirect_uri text NOT NULL,
  code_challenge text NOT NULL,
  scope text NOT NULL,
  session_hash text NOT NULL,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz
);
CREATE INDEX mcp_oauth_codes_expiry ON mcp_oauth_authorization_codes(expires_at);

CREATE TABLE mcp_oauth_authorization_requests (
  request_id text PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES owners(id),
  client_id text NOT NULL REFERENCES mcp_oauth_clients(client_id) ON DELETE CASCADE,
  redirect_uri text NOT NULL,
  code_challenge text NOT NULL,
  state text,
  scope text NOT NULL,
  csrf_hash text NOT NULL,
  session_hash text NOT NULL,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX mcp_oauth_requests_expiry ON mcp_oauth_authorization_requests(expires_at);

CREATE TABLE mcp_oauth_refresh_tokens (
  token_hash text PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES owners(id),
  client_id text NOT NULL REFERENCES mcp_oauth_clients(client_id) ON DELETE CASCADE,
  credential_id uuid NOT NULL REFERENCES agent_credentials(id),
  scopes text[] NOT NULL,
  grants text[] NOT NULL,
  oauth_scope text NOT NULL,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz
);
CREATE INDEX mcp_oauth_refresh_expiry ON mcp_oauth_refresh_tokens(expires_at);

CREATE TABLE mcp_oauth_access_tokens (
  token_hash text PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES owners(id),
  client_id text NOT NULL REFERENCES mcp_oauth_clients(client_id) ON DELETE CASCADE,
  credential_id uuid NOT NULL REFERENCES agent_credentials(id),
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz
);
CREATE INDEX mcp_oauth_access_expiry ON mcp_oauth_access_tokens(expires_at);

UPDATE schema_version SET version = 61 WHERE singleton = true;
