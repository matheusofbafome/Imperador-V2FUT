import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { grantAuthorized, type AgentAction, type AgentModule } from './agent-authz';
import { AGENT_PERMISSION_PROFILES, issueDotCredentialScoped, revokeDotCredentialScoped } from './agent-credentials';
import type { Store } from './store';

const MCP_RESOURCE_PATH = '/api/mcp';
const AUTHORIZATION_TTL_MS = 5 * 60_000;
const ACCESS_TOKEN_TTL_SECONDS = 60 * 60;
const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60_000;
const OAUTH_SCOPE = 'imperador';
const DEFAULT_CHATGPT_CLIENT_ID = 'imperador-chatgpt-mcp';
const DEFAULT_CHATGPT_CLIENT_NAME = 'ChatGPT · Imperador MCP';
const DEFAULT_CHATGPT_REDIRECT_URIS = [
  'https://chatgpt.com/connector/oauth/qTkcmxnjgdak',
  'https://chatgpt.com/connector_platform_oauth_redirect',
];
const OAUTH_GRANTS = [
  ...AGENT_PERMISSION_PROFILES.find((p) => p.id === 'operador_completo')!.grants,
];
const DEFAULT_PERMISSION_PROFILE = 'leitor_operacional';
const DEFAULT_CONSENT_SCOPES = ['pessoal'];
const CONSENT_MODULES: ReadonlyArray<{ id: AgentModule; label: string }> = [
  { id: 'identity', label: 'Identidade' },
  { id: 'planning', label: 'Planejamento' },
  { id: 'projects', label: 'Projetos' },
  { id: 'tasks', label: 'Tarefas' },
  { id: 'followups', label: 'Acompanhamentos' },
  { id: 'calendar', label: 'Calendário' },
  { id: 'studies', label: 'Estudos' },
  { id: 'focus', label: 'Foco' },
  { id: 'notices', label: 'Avisos' },
  { id: 'finance', label: 'Finanças' },
  { id: 'settings', label: 'Configurações' },
  { id: 'export', label: 'Exportação' },
  { id: 'routine', label: 'Rotina' },
  { id: 'health', label: 'Saúde' },
  { id: 'library', label: 'Biblioteca' },
];
const CONSENT_ACTIONS: ReadonlyArray<{ id: AgentAction; label: string }> = [
  { id: 'read', label: 'Consultar' },
  { id: 'preview', label: 'Pré-visualizar' },
  { id: 'create', label: 'Criar' },
  { id: 'update', label: 'Atualizar' },
  { id: 'delete', label: 'Excluir' },
  { id: 'archive', label: 'Arquivar' },
  { id: 'restore', label: 'Restaurar' },
  { id: 'execute', label: 'Executar' },
  { id: 'export', label: 'Exportar' },
];
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const b64urlSha256 = (value: string) => createHash('sha256').update(value).digest('base64url');

class OAuthError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

interface OAuthClient {
  client_id: string;
  client_name: string;
  redirect_uris: string[];
  grant_types: string[];
  response_types: string[];
  client_secret_hash: string | null;
  token_endpoint_auth_method: 'none' | 'client_secret_basic' | 'client_secret_post';
}

interface OAuthOptions {
  publicOrigin?: string;
  sessionHash: string | null;
}

function publicOrigin(req: IncomingMessage, configured?: string): string {
  if (configured) {
    const url = new URL(configured);
    if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash)
      throw new OAuthError(500, 'server_error', 'A origem pública do MCP OAuth está mal configurada.');
    return url.origin;
  }
  const host = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? '127.0.0.1:8080').split(',')[0].trim();
  const forwardedProto = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim();
  const isLocal = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i.test(host);
  const scheme = forwardedProto === 'https' || (!isLocal && /\.(?:replit\.app|replit\.dev|repl\.co)$/i.test(host)) ? 'https' : 'http';
  return new URL(`${scheme}://${host}`).origin;
}

function bypassQuery(url: URL): string {
  const token = url.searchParams.get('project-protection-bypass');
  return token ? `?project-protection-bypass=${encodeURIComponent(token)}` : '';
}

function headers(res: ServerResponse, origin: string) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Accept');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
  void origin;
}

function sendJson(res: ServerResponse, status: number, value: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
}

function sendError(res: ServerResponse, error: OAuthError) {
  sendJson(res, error.status, { error: error.code, error_description: error.message });
}

function escapeHtml(value: string): string {
  const replacements: Record<string, string> = {
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  };
  return value.replace(/[&<>"']/g, (char) => replacements[char]!);
}

async function readRawBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > 65_536) throw new OAuthError(413, 'invalid_request', 'O pedido OAuth excedeu o limite permitido.');
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function readForm(req: IncomingMessage): Promise<Record<string, string>> {
  const raw = await readRawBody(req);
  const contentType = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
  if (contentType === 'application/x-www-form-urlencoded') {
    const values = new URLSearchParams(raw);
    const result: Record<string, string> = {};
    for (const [key, value] of values) {
      if (Object.hasOwn(result, key)) throw new OAuthError(400, 'invalid_request', 'Campo OAuth repetido.');
      result[key] = value;
    }
    return result;
  }
  if (contentType === 'application/json') {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new OAuthError(400, 'invalid_request', 'JSON OAuth inválido.');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
      throw new OAuthError(400, 'invalid_request', 'Envie um objeto OAuth.');
    return Object.fromEntries(
      Object.entries(parsed as Record<string, unknown>).map(([key, value]) => [key, String(value)]),
    );
  }
  throw new OAuthError(415, 'invalid_request', 'Use application/x-www-form-urlencoded.');
}

function validRedirectUri(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 2048) return false;
  try {
    const url = new URL(value);
    if (url.username || url.password || url.hash) return false;
    if (url.protocol === 'https:') return true;
    return url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  } catch {
    return false;
  }
}

function validScope(raw: string | undefined): string {
  const trimmed = (raw ?? '').trim();
  const requested = (trimmed || `${OAUTH_SCOPE} offline_access`).split(/\s+/).filter(Boolean);
  const unique = [...new Set(requested)];
  if (!unique.includes(OAUTH_SCOPE) || unique.some((scope) => scope !== OAUTH_SCOPE && scope !== 'offline_access'))
    throw new OAuthError(400, 'invalid_scope', 'Solicite o escopo imperador; offline_access é opcional.');
  return unique.join(' ');
}

function validateResource(value: string | undefined, origin: string): void {
  if (!value) return;
  try {
    const url = new URL(value);
    if (url.origin !== origin || url.pathname !== MCP_RESOURCE_PATH || url.username || url.password || url.hash)
      throw new Error();
  } catch {
    throw new OAuthError(400, 'invalid_target', 'O recurso OAuth solicitado não é este servidor MCP.');
  }
}

async function ensureDefaultChatGptClient(store: Store): Promise<OAuthClient | null> {
  return store.runHostedAuth(async (tx) => {
    const result = await tx.query<OAuthClient>(
    `INSERT INTO mcp_oauth_clients(client_id, owner_id, client_name, redirect_uris, grant_types, response_types, client_secret_hash, token_endpoint_auth_method, created_at)
     VALUES($1,$2,$3,$4,$5,$6,NULL,'none',$7)
     ON CONFLICT (client_id) DO UPDATE
       SET redirect_uris = EXCLUDED.redirect_uris,
           grant_types = EXCLUDED.grant_types,
           response_types = EXCLUDED.response_types,
           token_endpoint_auth_method = 'none'
       WHERE mcp_oauth_clients.owner_id = EXCLUDED.owner_id
     RETURNING client_id, client_name, redirect_uris, grant_types, response_types, client_secret_hash, token_endpoint_auth_method`,
      [
        DEFAULT_CHATGPT_CLIENT_ID,
        store.owner.id,
        DEFAULT_CHATGPT_CLIENT_NAME,
        DEFAULT_CHATGPT_REDIRECT_URIS,
        ['authorization_code', 'refresh_token'],
        ['code'],
        new Date().toISOString(),
      ],
    );
    return result.rows[0] ?? null;
  });
}

async function findClient(store: Store, clientId: string): Promise<OAuthClient | null> {
  if (clientId === DEFAULT_CHATGPT_CLIENT_ID) return ensureDefaultChatGptClient(store);
  return store.runHostedAuth(async (tx) => {
    const result = await tx.query<OAuthClient>(
      'SELECT client_id, client_name, redirect_uris, grant_types, response_types, client_secret_hash, token_endpoint_auth_method FROM mcp_oauth_clients WHERE owner_id=$1 AND client_id=$2',
      [store.owner.id, clientId],
    );
    return result.rows[0] ?? null;
  });
}

function basicCredentials(req: IncomingMessage): { clientId: string; secret: string } | null {
  const authorization = req.headers.authorization;
  if (typeof authorization !== 'string' || !authorization.startsWith('Basic ')) return null;
  try {
    const raw = Buffer.from(authorization.slice(6), 'base64').toString('utf8');
    const split = raw.indexOf(':');
    if (split <= 0) return null;
    return {
      clientId: decodeURIComponent(raw.slice(0, split)),
      secret: decodeURIComponent(raw.slice(split + 1)),
    };
  } catch {
    return null;
  }
}

function constantTimeHexEqual(expected: string, candidate: string): boolean {
  const left = Buffer.from(expected, 'hex');
  const right = Buffer.from(candidate, 'hex');
  return left.length === right.length && timingSafeEqual(left, right);
}

async function authenticateClient(
  req: IncomingMessage,
  body: Record<string, string>,
  store: Store,
): Promise<OAuthClient> {
  const basic = basicCredentials(req);
  const clientId = basic?.clientId ?? body.client_id;
  if (!clientId || clientId.length > 200) throw new OAuthError(401, 'invalid_client', 'Cliente OAuth inválido.');
  const client = await findClient(store, clientId);
  if (!client) throw new OAuthError(401, 'invalid_client', 'Cliente OAuth inválido.');
  if (client.token_endpoint_auth_method === 'none') {
    if (basic || body.client_secret) throw new OAuthError(401, 'invalid_client', 'Este cliente não usa segredo.');
    return client;
  }
  const supplied = client.token_endpoint_auth_method === 'client_secret_basic' ? basic?.secret : body.client_secret;
  if (!supplied || !client.client_secret_hash || !constantTimeHexEqual(client.client_secret_hash, sha256(supplied)))
    throw new OAuthError(401, 'invalid_client', 'Autenticação do cliente inválida.');
  return client;
}

function htmlConsent(
  origin: string,
  actionUrl: string,
  requestId: string,
  csrf: string,
  clientName: string,
  scope: string,
  scriptNonce: string,
): string {
  const label = escapeHtml(clientName);
  const scopeLabel = escapeHtml(scope);
  const profiles = AGENT_PERMISSION_PROFILES.map((profile) =>
    `<option value="${escapeHtml(profile.id)}"${profile.id === DEFAULT_PERMISSION_PROFILE ? ' selected' : ''}>${escapeHtml(profile.name)} — ${escapeHtml(profile.description)}</option>`,
  ).join('');
  const profileSummaries = AGENT_PERMISSION_PROFILES.map((profile) => ({
    id: profile.id,
    grants: profile.grants,
    modules: CONSENT_MODULES.flatMap((module) => {
      const actions = CONSENT_ACTIONS.filter((action) =>
        grantAuthorized(profile.grants, ['pessoal', 'profissional'], 'pessoal', module.id, action.id),
      ).map(({ id, label: actionLabel }) => ({ id, label: actionLabel }));
      return actions.length
        ? [{ id: module.id, label: module.label, actions, sensitive: profile.grants.includes(`${module.id}:sensitive`) }]
        : [];
    }),
    operations: profile.grants.filter((grant) => grant.includes('op:')),
  }));
  const profileSummariesJson = JSON.stringify(profileSummaries).replace(/</g, '\\u003c');
  const defaultProfile = profileSummaries.find((profile) => profile.id === DEFAULT_PERMISSION_PROFILE)!;
  const defaultModules = defaultProfile.modules.map((module) =>
    `<article class="summary-module"><strong>${escapeHtml(module.label)}</strong><div class="action-list">${module.actions.map((action) => `<span class="action-tag">${escapeHtml(action.label)}</span>`).join('')}</div></article>`,
  ).join('');
  const defaultGrants = defaultProfile.grants.map((grant) => `<code>${escapeHtml(grant)}</code>`).join('');
  const personalChecked = DEFAULT_CONSENT_SCOPES.includes('pessoal') ? ' checked' : '';
  const professionalChecked = DEFAULT_CONSENT_SCOPES.includes('profissional') ? ' checked' : '';
  return `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Autorizar conector · Imperador</title><style>
  :root{color-scheme:dark;font-family:Inter,ui-sans-serif,system-ui,sans-serif;background:#080d12;color:#e5edf4}
  body{min-height:100vh;margin:0;display:grid;place-items:center;padding:24px;box-sizing:border-box}
  main{width:min(100%,540px);border:1px solid #273640;border-radius:18px;background:#101920;padding:30px;box-shadow:0 24px 80px #0008}
  .eyebrow{color:#69e0ae;text-transform:uppercase;letter-spacing:.14em;font:11px ui-monospace,monospace}
  h1{font-size:24px;margin:12px 0 8px}p{color:#a9b6c1;line-height:1.6}
  .permissions{border:1px solid #273640;border-radius:12px;padding:16px;margin:22px 0;background:#0c1319}
  .permissions strong{display:block;margin-bottom:7px}.buttons{display:flex;gap:12px;margin-top:22px}
  button{cursor:pointer;border:1px solid #354751;border-radius:9px;background:#111c23;color:#e5edf4;padding:12px 16px;font:inherit;flex:1}
  button.allow{background:#62dfa7;border-color:#62dfa7;color:#08120e;font-weight:700}
  .client{color:#eaf3f8;font-weight:650}.foot{font:11px ui-monospace,monospace;color:#7f929e;margin-top:18px}
  label{display:block;color:#dce7ed;font-weight:600;margin:16px 0 8px}
  select{box-sizing:border-box;width:100%;border:1px solid #354751;border-radius:9px;background:#111c23;color:#e5edf4;padding:12px;font:inherit}
  fieldset{border:0;padding:0;margin:16px 0 8px}legend{color:#dce7ed;font-weight:600;padding:0;margin-bottom:8px}
  .scope-options{display:flex;gap:18px;flex-wrap:wrap;margin-top:10px}.scope-options label{display:flex;align-items:center;gap:8px;margin:0;font-weight:500}
  .effective-summary{border:1px solid #273640;border-radius:12px;padding:16px;margin:16px 0;background:#0c1319}
  .effective-summary h2{font-size:15px;margin:0 0 5px}.summary-copy{font-size:13px;margin:0 0 12px}
  .scope-list,.action-list,.grant-list{display:flex;gap:6px;flex-wrap:wrap}
  .scope-tag,.action-tag{border:1px solid #31443d;border-radius:999px;padding:4px 8px;color:#b8f0d3;font-size:11px}
  .summary-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:8px;margin-top:14px}
  .summary-module{border:1px solid #26343d;border-radius:9px;padding:10px}.summary-module strong{display:block;font-size:12px;margin-bottom:8px}
  .action-tag{border-color:#354751;color:#c3d0d9}.grant-details{margin-top:14px}.grant-details summary{cursor:pointer;color:#9cabb5;font-size:12px}
  .sensitive-tag{display:inline-block;margin:0 0 8px;border:1px solid #755d37;border-radius:999px;padding:3px 7px;color:#f1c579;font-size:10px}
  .grant-list{margin-top:8px}.grant-list code{background:#17232b;border-radius:5px;padding:4px 6px;color:#bdd0da;font-size:11px}
  .no-access{color:#f1c579;font-size:13px}.buttons button.allow:disabled{opacity:.45;cursor:not-allowed}
  noscript{display:block;color:#f1c579;font-size:12px;margin-top:12px}
  </style><main><div class="eyebrow">Imperador · autorização OAuth</div><h1>Conectar ${label}?</h1><p>O conector poderá acessar e alterar dados do seu Imperador depois que você autorizar.</p>
  <div class="permissions"><strong>Acesso solicitado</strong><p>Escolha o nível de permissão e os âmbitos que este conector poderá acessar. Você pode alterar ou revogar o acesso nas configurações.</p><div class="foot">ESCOPO OAUTH: ${scopeLabel}</div></div>
  <form method="post" action="${escapeHtml(actionUrl)}"><input type="hidden" name="request_id" value="${escapeHtml(requestId)}"><input type="hidden" name="csrf" value="${escapeHtml(csrf)}">
  <label for="permission-profile">Perfil de permissão</label><select id="permission-profile" name="permission_profile" required>${profiles}</select>
  <fieldset><legend>Âmbitos de dados</legend><div class="scope-options"><label><input type="checkbox" name="scope_pessoal" value="on"${personalChecked}> Pessoal</label><label><input type="checkbox" name="scope_profissional" value="on"${professionalChecked}> Profissional</label></div></fieldset>
  <section class="effective-summary" aria-live="polite" aria-labelledby="effective-summary-title"><h2 id="effective-summary-title">Permissões efetivas</h2><p class="summary-copy">O resumo considera os acessos que o perfil realmente permite nos âmbitos selecionados.</p>
  <div id="effective-scopes" class="scope-list">${DEFAULT_CONSENT_SCOPES.map((selectedScope) => `<span class="scope-tag">${selectedScope === 'pessoal' ? 'Pessoal' : 'Profissional'}</span>`).join('')}</div>
  <div id="effective-modules" class="summary-grid">${defaultModules}</div>
  <p id="effective-empty" class="no-access" hidden>Nenhum âmbito selecionado. O conector não terá acesso a módulos até selecionar Pessoal ou Profissional.</p>
  <details class="grant-details"><summary>Grants exatos que serão emitidos</summary><div id="effective-grants" class="grant-list">${defaultGrants}</div></details></section>
  <div class="buttons"><button name="decision" value="deny">Cancelar</button><button class="allow" name="decision" value="allow" disabled>Autorizar acesso</button></div><noscript>Ative o JavaScript para atualizar e confirmar as permissões efetivas antes de autorizar.</noscript></form>
  <script nonce="${escapeHtml(scriptNonce)}">const profiles=${profileSummariesJson};
  const form=document.querySelector('form');const profileSelect=document.getElementById('permission-profile');
  const scopeInputs=Array.from(form.querySelectorAll('input[name^="scope_"]'));
  const scopeSummary=document.getElementById('effective-scopes');const moduleSummary=document.getElementById('effective-modules');
  const grantSummary=document.getElementById('effective-grants');const noAccess=document.getElementById('effective-empty');
  const allowButton=form.querySelector('button.allow');
  function node(tag,className,text){const item=document.createElement(tag);if(className)item.className=className;if(text!==undefined)item.textContent=text;return item;}
  function updateEffectivePermissions(){
    const profile=profiles.find(function(candidate){return candidate.id===profileSelect.value;});
    const selected=scopeInputs.filter(function(input){return input.checked;}).map(function(input){return input.name==='scope_pessoal'?'pessoal':'profissional';});
    scopeSummary.replaceChildren();moduleSummary.replaceChildren();grantSummary.replaceChildren();
    selected.forEach(function(scope){scopeSummary.append(node('span','scope-tag',scope==='pessoal'?'Pessoal':'Profissional'));});
    allowButton.disabled=!profile||selected.length===0;
    noAccess.hidden=selected.length>0;
    if(profile&&selected.length){
      profile.modules.forEach(function(module){
        const card=node('article','summary-module');card.append(node('strong','',module.label));
        if(module.sensitive)card.append(node('span','sensitive-tag','Inclui acesso a dados sensíveis'));
        const actions=node('div','action-list');
        module.actions.forEach(function(action){actions.append(node('span','action-tag',action.label));});
        card.append(actions);moduleSummary.append(card);
      });
      profile.grants.forEach(function(grant){grantSummary.append(node('code','',grant));});
      profile.operations.forEach(function(operation){const card=node('article','summary-module');card.append(node('strong','','Operação específica'));card.append(node('code','',operation));moduleSummary.append(card);});
    }
  }
  profileSelect.addEventListener('change',updateEffectivePermissions);
  scopeInputs.forEach(function(input){input.addEventListener('change',updateEffectivePermissions);});
  updateEffectivePermissions();</script>
  <div class="foot">${escapeHtml(origin)} · O acesso pode ser revogado nas configurações do conector.</div></main></html>`;
}

function setConsentCsp(res: ServerResponse, redirectUri: string, scriptNonce?: string) {
  const redirectOrigin = new URL(redirectUri).origin;
  res.setHeader(
    'Content-Security-Policy',
    `default-src 'none'; style-src 'unsafe-inline';${scriptNonce ? ` script-src 'nonce-${scriptNonce}';` : ''} form-action 'self' ${redirectOrigin}; base-uri 'none'; frame-ancestors 'none'`,
  );
}

function writeHtml(res: ServerResponse, status: number, html: string) {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
}

async function registerClient(req: IncomingMessage, res: ServerResponse, store: Store) {
  const contentType = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/json')
    throw new OAuthError(415, 'invalid_client_metadata', 'Use application/json para registrar o cliente.');
  const raw = await readRawBody(req);
  let json: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
    json = parsed as Record<string, unknown>;
  } catch {
    throw new OAuthError(400, 'invalid_client_metadata', 'Metadados JSON inválidos.');
  }
  const redirectUris = json.redirect_uris;
  if (!Array.isArray(redirectUris) || redirectUris.length < 1 || redirectUris.length > 10 || !redirectUris.every(validRedirectUri))
    throw new OAuthError(400, 'invalid_redirect_uri', 'Registre entre 1 e 10 URLs de retorno HTTPS válidas.');
  const authMethod = String(json.token_endpoint_auth_method ?? 'none');
  if (!['none', 'client_secret_basic', 'client_secret_post'].includes(authMethod))
    throw new OAuthError(400, 'invalid_client_metadata', 'Método de autenticação do cliente não suportado.');
  const rawGrants = Array.isArray(json.grant_types) && json.grant_types.length > 0
    ? json.grant_types.map(String)
    : ['authorization_code', 'refresh_token'];
  const rawResponses = Array.isArray(json.response_types) && json.response_types.length > 0
    ? json.response_types.map(String)
    : ['code'];
  const grants = [...new Set(rawGrants.filter((grant) => grant === 'authorization_code' || grant === 'refresh_token'))];
  const responses = [...new Set(rawResponses.filter((response) => response === 'code'))];
  if (!grants.includes('authorization_code') || !responses.includes('code'))
    throw new OAuthError(400, 'invalid_client_metadata', 'O cliente deve usar authorization_code com resposta code.');
  const clientId = `mcp_${randomBytes(24).toString('base64url')}`;
  const clientSecret = authMethod === 'none' ? null : `mcp_secret_${randomBytes(36).toString('base64url')}`;
  const now = new Date();
  await store.runHostedAuth((tx) => tx.query(
    'INSERT INTO mcp_oauth_clients(client_id, owner_id, client_name, redirect_uris, grant_types, response_types, client_secret_hash, token_endpoint_auth_method, created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [
      clientId,
      store.owner.id,
      typeof json.client_name === 'string' && json.client_name.trim() ? json.client_name.trim().slice(0, 120) : 'Cliente MCP',
      redirectUris,
      grants,
      responses,
      clientSecret ? sha256(clientSecret) : null,
      authMethod,
      now.toISOString(),
    ],
  ));
  const output: Record<string, unknown> = {
    client_id: clientId,
    client_name: typeof json.client_name === 'string' ? json.client_name.trim().slice(0, 120) : 'Cliente MCP',
    redirect_uris: redirectUris,
    response_types: ['code'],
    grant_types: grants,
    token_endpoint_auth_method: authMethod,
    client_id_issued_at: Math.floor(now.getTime() / 1000),
    scope: `${OAUTH_SCOPE} offline_access`,
  };
  if (clientSecret) {
    output.client_secret = clientSecret;
    output.client_secret_expires_at = 0;
  }
  sendJson(res, 201, output);
}

async function authorizeGet(
  req: IncomingMessage,
  res: ServerResponse,
  store: Store,
  url: URL,
  origin: string,
  options: OAuthOptions,
) {
  const responseType = url.searchParams.get('response_type');
  const clientId = url.searchParams.get('client_id') ?? '';
  const redirectUri = url.searchParams.get('redirect_uri') ?? '';
  const challenge = url.searchParams.get('code_challenge') ?? '';
  const challengeMethod = url.searchParams.get('code_challenge_method');
  const state = url.searchParams.get('state');
  const scope = validScope(url.searchParams.get('scope') ?? undefined);
  validateResource(url.searchParams.get('resource') ?? undefined, origin);
  if (responseType !== 'code' || !/^[A-Za-z0-9_-]{43,128}$/.test(challenge) || challengeMethod !== 'S256')
    throw new OAuthError(400, 'invalid_request', 'Use authorization_code com PKCE S256.');
  if (state !== null && (state.length < 1 || state.length > 1024))
    throw new OAuthError(400, 'invalid_request', 'O parâmetro state é inválido.');
  const client = await findClient(store, clientId);
  if (!client || !client.redirect_uris.includes(redirectUri))
    throw new OAuthError(400, 'invalid_request', 'Cliente ou URL de retorno não registrado.');
  if (scope.split(/\s+/).includes('offline_access') && !client.grant_types.includes('refresh_token'))
    throw new OAuthError(400, 'invalid_scope', 'Este cliente não registrou suporte a refresh_token.');
  if (!options.sessionHash)
    throw new OAuthError(401, 'login_required', 'Abra primeiro o Imperador no mesmo navegador e tente autorizar novamente.');
  const requestId = randomBytes(24).toString('base64url');
  const csrf = randomBytes(32).toString('base64url');
  const now = new Date();
  await store.runHostedAuth(async (tx) => {
    await tx.query('DELETE FROM mcp_oauth_authorization_requests WHERE expires_at <= $1', [now.toISOString()]);
    await tx.query(
      'INSERT INTO mcp_oauth_authorization_requests(request_id, owner_id, client_id, redirect_uri, code_challenge, state, scope, csrf_hash, session_hash, created_at, expires_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
      [requestId, store.owner.id, clientId, redirectUri, challenge, state, scope, sha256(csrf), options.sessionHash, now.toISOString(), new Date(now.getTime() + AUTHORIZATION_TTL_MS).toISOString()],
    );
  });
  const actionUrl = `${origin}/api/oauth/authorize${bypassQuery(url)}`;
  const scriptNonce = randomBytes(18).toString('base64url');
  setConsentCsp(res, redirectUri, scriptNonce);
  writeHtml(res, 200, htmlConsent(origin, actionUrl, requestId, csrf, client.client_name, scope, scriptNonce));
}

async function authorizePost(
  req: IncomingMessage,
  res: ServerResponse,
  store: Store,
  origin: string,
  url: URL,
  options: OAuthOptions,
) {
  const form = await readForm(req);
  if (!options.sessionHash) throw new OAuthError(401, 'login_required', 'A sessão do Imperador expirou. Reabra a autorização.');
  const originHeader = req.headers.origin;
  if (originHeader && originHeader !== origin)
    throw new OAuthError(403, 'invalid_request', 'Origem de autorização inválida.');
  const requestId = form.request_id ?? '';
  const csrf = form.csrf ?? '';
  if (!/^[A-Za-z0-9_-]{32}$/.test(requestId) || !/^[A-Za-z0-9_-]{43}$/.test(csrf))
    throw new OAuthError(400, 'invalid_request', 'Pedido de autorização inválido ou expirado.');
  const profile = AGENT_PERMISSION_PROFILES.find((candidate) => candidate.id === form.permission_profile);
  const scopeChoices = [
    ['scope_pessoal', 'pessoal'],
    ['scope_profissional', 'profissional'],
  ] as const;
  const selectedScopes = scopeChoices
    .filter(([field]) => form[field] === 'on')
    .map(([, value]) => value);
  if (form.decision === 'allow') {
    if (!profile)
      throw new OAuthError(400, 'invalid_request', 'Selecione um perfil de permissão válido.');
    if (scopeChoices.some(([field]) => form[field] !== undefined && form[field] !== 'on') || !selectedScopes.length)
      throw new OAuthError(400, 'invalid_request', 'Selecione ao menos um âmbito válido.');
  }
  const outcome = await store.runHostedAuth(async (tx) => {
    const result = await tx.query<{
      client_id: string;
      redirect_uri: string;
      code_challenge: string;
      state: string | null;
      scope: string;
    }>(
      'DELETE FROM mcp_oauth_authorization_requests WHERE request_id=$1 AND owner_id=$2 AND csrf_hash=$3 AND session_hash=$4 AND expires_at > now() RETURNING client_id, redirect_uri, code_challenge, state, scope',
      [requestId, store.owner.id, sha256(csrf), options.sessionHash],
    );
    const row = result.rows[0];
    if (!row) return null;
    if (form.decision !== 'allow') return { ...row, denied: true as const };
    const code = `mcp_code_${randomBytes(32).toString('base64url')}`;
    const now = new Date();
    await tx.query(
      'INSERT INTO mcp_oauth_authorization_codes(code_hash, owner_id, client_id, redirect_uri, code_challenge, scope, permission_profile, scopes, session_hash, created_at, expires_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
      [sha256(code), store.owner.id, row.client_id, row.redirect_uri, row.code_challenge, row.scope, profile!.id, selectedScopes, options.sessionHash, now.toISOString(), new Date(now.getTime() + AUTHORIZATION_TTL_MS).toISOString()],
    );
    return { ...row, code, denied: false as const };
  });
  if (!outcome) throw new OAuthError(400, 'invalid_request', 'Pedido de autorização inválido ou expirado.');
  const redirect = new URL(outcome.redirect_uri);
  if (outcome.denied) {
    redirect.searchParams.set('error', 'access_denied');
    redirect.searchParams.set('error_description', 'A autorização foi cancelada.');
    if (outcome.state) redirect.searchParams.set('state', outcome.state);
  } else {
    redirect.searchParams.set('code', outcome.code);
    if (outcome.state) redirect.searchParams.set('state', outcome.state);
  }
  redirect.searchParams.set('iss', origin);
  setConsentCsp(res, outcome.redirect_uri);
  res.writeHead(302, { Location: redirect.toString() });
  res.end();
}

function makeRefreshToken() {
  return `mcp_refresh_${randomBytes(48).toString('base64url')}`;
}

async function issueOAuthTokens(
  store: Store,
  clientId: string,
  scope: string,
  grants: string[] = OAUTH_GRANTS,
  canRefresh = true,
  scopes: string[] = ['pessoal', 'profissional'],
  permissionProfile = 'operador_completo',
) {
  const issued = await issueDotCredentialScoped(store, {
    scopes,
    grants,
    expiresInSeconds: ACCESS_TOKEN_TTL_SECONDS,
  });
  const accessExpiresAt = issued.credential.expiresAt;
  if (!accessExpiresAt) {
    await revokeDotCredentialScoped(store, issued.credential.id, 'OAuth access token failed to expire');
    throw new OAuthError(500, 'server_error', 'Não foi possível criar um token OAuth temporário.');
  }
  const response: Record<string, unknown> = {
    access_token: issued.token,
    token_type: 'Bearer',
    expires_in: ACCESS_TOKEN_TTL_SECONDS,
    scope,
  };
  const refreshToken = canRefresh && scope.split(/\s+/).includes('offline_access') ? makeRefreshToken() : null;
  if (refreshToken) response.refresh_token = refreshToken;
  try {
    await store.runHostedAuth(async (tx) => {
      const now = new Date();
      await tx.query(
        'INSERT INTO mcp_oauth_access_tokens(token_hash, owner_id, client_id, credential_id, created_at, expires_at) VALUES($1,$2,$3,$4,$5,$6)',
        [sha256(issued.token), store.owner.id, clientId, issued.credential.id, now.toISOString(), accessExpiresAt],
      );
      if (refreshToken) {
        await tx.query(
          'INSERT INTO mcp_oauth_refresh_tokens(token_hash, owner_id, client_id, credential_id, scopes, grants, oauth_scope, permission_profile, created_at, expires_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
          [sha256(refreshToken), store.owner.id, clientId, issued.credential.id, scopes, grants, scope, permissionProfile, now.toISOString(), new Date(now.getTime() + REFRESH_TOKEN_TTL_MS).toISOString()],
        );
      }
    });
  } catch {
    await revokeDotCredentialScoped(store, issued.credential.id, 'OAuth token persistence failed');
    throw new OAuthError(500, 'server_error', 'Não foi possível salvar a autorização OAuth.');
  }
  return response;
}

async function exchangeCode(
  req: IncomingMessage,
  form: Record<string, string>,
  store: Store,
  origin: string,
) {
  const client = await authenticateClient(req, form, store);
  const code = form.code ?? '';
  const redirectUri = form.redirect_uri ?? '';
  const verifier = form.code_verifier ?? '';
  if (form.grant_type !== 'authorization_code' || !/^mcp_code_[A-Za-z0-9_-]{43}$/.test(code) ||
      verifier.length < 43 || verifier.length > 128 || !/^[A-Za-z0-9._~-]+$/.test(verifier))
    throw new OAuthError(400, 'invalid_grant', 'Código ou verificador PKCE inválido.');
  if (!client.grant_types.includes('authorization_code'))
    throw new OAuthError(400, 'unauthorized_client', 'O cliente não registrou authorization_code.');
  validateResource(form.resource, origin);
  const consumed = await store.runHostedAuth(async (tx) => {
    const result = await tx.query<{ scope: string; permission_profile: string; scopes: string[] }>(
      'UPDATE mcp_oauth_authorization_codes SET used_at=now() WHERE code_hash=$1 AND owner_id=$2 AND client_id=$3 AND redirect_uri=$4 AND code_challenge=$5 AND used_at IS NULL AND expires_at > now() RETURNING scope, permission_profile, scopes',
      [sha256(code), store.owner.id, client.client_id, redirectUri, b64urlSha256(verifier)],
    );
    return result.rows[0] ?? null;
  });
  if (!consumed) throw new OAuthError(400, 'invalid_grant', 'Código OAuth inválido, expirado ou já utilizado.');
  const profile = AGENT_PERMISSION_PROFILES.find((candidate) => candidate.id === consumed.permission_profile);
  if (!profile) throw new OAuthError(500, 'server_error', 'O perfil salvo no código OAuth não é válido.');
  return issueOAuthTokens(
    store,
    client.client_id,
    consumed.scope,
    [...profile.grants],
    client.grant_types.includes('refresh_token'),
    consumed.scopes,
    profile.id,
  );
}

async function refreshOAuthTokens(
  req: IncomingMessage,
  form: Record<string, string>,
  store: Store,
  origin: string,
) {
  const client = await authenticateClient(req, form, store);
  if (!client.grant_types.includes('refresh_token'))
    throw new OAuthError(400, 'unauthorized_client', 'O cliente não registrou refresh_token.');
  const token = form.refresh_token ?? '';
  if (form.grant_type !== 'refresh_token' || !/^mcp_refresh_[A-Za-z0-9_-]{64}$/.test(token))
    throw new OAuthError(400, 'invalid_grant', 'Refresh token inválido.');
  validateResource(form.resource, origin);
  const consumed = await store.runHostedAuth(async (tx) => {
    const result = await tx.query<{
      credential_id: string;
      scopes: string[];
      grants: string[];
      oauth_scope: string;
      permission_profile: string;
    }>(
      'UPDATE mcp_oauth_refresh_tokens SET revoked_at=now() WHERE token_hash=$1 AND owner_id=$2 AND client_id=$3 AND revoked_at IS NULL AND expires_at > now() RETURNING credential_id, scopes, grants, oauth_scope, permission_profile',
      [sha256(token), store.owner.id, client.client_id],
    );
    return result.rows[0] ?? null;
  });
  if (!consumed) throw new OAuthError(400, 'invalid_grant', 'Refresh token inválido, expirado ou já utilizado.');
  await store.runHostedAuth((tx) => tx.query(
    'UPDATE mcp_oauth_access_tokens SET revoked_at=now() WHERE credential_id=$1 AND revoked_at IS NULL',
    [consumed.credential_id],
  ));
  await revokeDotCredentialScoped(store, consumed.credential_id, 'OAuth access token rotated');
  return issueOAuthTokens(
    store,
    client.client_id,
    consumed.oauth_scope,
    consumed.grants,
    true,
    consumed.scopes,
    consumed.permission_profile,
  );
}

async function revokeOAuthToken(
  req: IncomingMessage,
  form: Record<string, string>,
  store: Store,
) {
  const token = form.token ?? '';
  if (!token) return;
  const basic = basicCredentials(req);
  const clientId = basic?.clientId ?? form.client_id ?? '';
  const client = clientId ? await findClient(store, clientId) : null;
  if (!client) return;
  if (client.token_endpoint_auth_method !== 'none') {
    const supplied = client.token_endpoint_auth_method === 'client_secret_basic' ? basic?.secret : form.client_secret;
    if (!supplied || !client.client_secret_hash || !constantTimeHexEqual(client.client_secret_hash, sha256(supplied))) return;
  }
  const hash = sha256(token);
  const credential = await store.runHostedAuth(async (tx) => {
    const result = await tx.query<{ credential_id: string }>(
      'UPDATE mcp_oauth_refresh_tokens SET revoked_at=COALESCE(revoked_at,now()) WHERE token_hash=$1 AND owner_id=$2 AND client_id=$3 RETURNING credential_id',
      [hash, store.owner.id, client.client_id],
    );
    if (result.rows[0]) return result.rows[0];
    const access = await tx.query<{ credential_id: string }>(
      'UPDATE mcp_oauth_access_tokens SET revoked_at=COALESCE(revoked_at,now()) WHERE token_hash=$1 AND owner_id=$2 AND client_id=$3 RETURNING credential_id',
      [hash, store.owner.id, client.client_id],
    );
    return access.rows[0] ?? null;
  });
  if (credential) {
    await store.runHostedAuth(async (tx) => {
      await tx.query('UPDATE mcp_oauth_refresh_tokens SET revoked_at=COALESCE(revoked_at,now()) WHERE credential_id=$1', [credential.credential_id]);
      await tx.query('UPDATE mcp_oauth_access_tokens SET revoked_at=COALESCE(revoked_at,now()) WHERE credential_id=$1', [credential.credential_id]);
    });
    await revokeDotCredentialScoped(store, credential.credential_id, 'OAuth token revoked');
  }
}

export async function handleMcpOAuthRequest(
  req: IncomingMessage,
  res: ServerResponse,
  store: Store,
  options: OAuthOptions,
): Promise<boolean> {
  const origin = publicOrigin(req, options.publicOrigin);
  const url = new URL(req.url ?? '/', origin);
  const path = url.pathname;
  const metadata =
    path === '/.well-known/oauth-authorization-server' ||
    path === '/.well-known/openid-configuration' ||
    path === '/.well-known/oauth-protected-resource' ||
    path === '/.well-known/oauth-protected-resource/api/mcp' ||
    path === '/api/mcp/.well-known/oauth-authorization-server' ||
    path === '/api/mcp/.well-known/openid-configuration' ||
    path === '/api/mcp/.well-known/oauth-protected-resource' ||
    path === '/api/oauth/.well-known/oauth-authorization-server' ||
    path === '/api/oauth/authorization-server' ||
    path === '/api/oauth/protected-resource';
  const oauth = path.startsWith('/api/oauth/');
  if (!metadata && !oauth) return false;
  headers(res, origin);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return true;
  }
  const logOAuth = (status: number, errorCode?: string) => {
    console.info(JSON.stringify({
      event: 'mcp_oauth',
      method: req.method ?? 'GET',
      path,
      status,
      ...(errorCode ? { errorCode } : {}),
    }));
  };
  try {
    if (
      req.method === 'GET' &&
      (path === '/.well-known/oauth-authorization-server' ||
        path === '/.well-known/openid-configuration' ||
        path === '/api/mcp/.well-known/oauth-authorization-server' ||
        path === '/api/mcp/.well-known/openid-configuration' ||
        path === '/api/oauth/.well-known/oauth-authorization-server' ||
        path === '/api/oauth/authorization-server')
    ) {
      const bypass = bypassQuery(url);
      sendJson(res, 200, {
        issuer: origin,
        authorization_endpoint: `${origin}/api/oauth/authorize${bypass}`,
        token_endpoint: `${origin}/api/oauth/token${bypass}`,
        registration_endpoint: `${origin}/api/oauth/register${bypass}`,
        revocation_endpoint: `${origin}/api/oauth/revoke${bypass}`,
        response_types_supported: ['code'],
        grant_types_supported: ['authorization_code', 'refresh_token'],
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['none', 'client_secret_basic', 'client_secret_post'],
        scopes_supported: [OAUTH_SCOPE, 'offline_access'],
        authorization_response_iss_parameter_supported: true,
      });
      logOAuth(200);
      return true;
    }
    if (req.method === 'GET' && metadata) {
      const bypass = bypassQuery(url);
      sendJson(res, 200, {
        resource: `${origin}${MCP_RESOURCE_PATH}`,
        authorization_servers: [origin],
        bearer_methods_supported: ['header'],
        scopes_supported: [OAUTH_SCOPE, 'offline_access'],
        authorization_server_metadata: `${origin}/.well-known/oauth-authorization-server${bypass}`,
      });
      logOAuth(200);
      return true;
    }
    if (path === '/api/oauth/register' && req.method === 'POST') {
      await registerClient(req, res, store);
      logOAuth(201);
      return true;
    }
    if (path === '/api/oauth/authorize' && req.method === 'GET') {
      await authorizeGet(req, res, store, url, origin, options);
      logOAuth(200);
      return true;
    }
    if (path === '/api/oauth/authorize' && req.method === 'POST') {
      await authorizePost(req, res, store, origin, url, options);
      logOAuth(302);
      return true;
    }
    if (path === '/api/oauth/token' && req.method === 'POST') {
      const form = await readForm(req);
      const token = form.grant_type === 'authorization_code'
        ? await exchangeCode(req, form, store, origin)
        : form.grant_type === 'refresh_token'
          ? await refreshOAuthTokens(req, form, store, origin)
          : (() => { throw new OAuthError(400, 'unsupported_grant_type', 'Use authorization_code ou refresh_token.'); })();
      sendJson(res, 200, token);
      logOAuth(200);
      return true;
    }
    if (path === '/api/oauth/revoke' && req.method === 'POST') {
      await revokeOAuthToken(req, await readForm(req), store);
      sendJson(res, 200, {});
      logOAuth(200);
      return true;
    }
    if (oauth || metadata) {
      throw new OAuthError(405, 'invalid_request', 'Método não permitido.');
    }
  } catch (error) {
    if (error instanceof OAuthError) {
      logOAuth(error.status, error.code);
      sendError(res, error);
    } else {
      logOAuth(500, 'server_error');
      console.error('MCP OAuth request failed:', error instanceof Error ? error.message : 'unknown error');
      sendError(res, new OAuthError(500, 'server_error', 'Erro interno no servidor OAuth.'));
    }
  }
  return true;
}
