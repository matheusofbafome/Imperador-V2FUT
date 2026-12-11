import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { LocalSession } from '@imperador/contracts';
import { DomainError, parseId, parseScope, record } from '@imperador/domain';
import type { Store } from './store';
import { localUser } from './executor';
import { RouteError, semanticRoute } from './semantic-api';
import { AuthError, clientAddress, hostedAuthRoute, hostedCookieId, type HostedAuth, type HostedSession } from './hosted-auth';
import type { ObjectStorage } from './object-storage';
import type { RequestLogger } from './logger';
import { isLibraryFileRoute, libraryFileRoute } from './library-files';
import { assertRouteAuthorized, loadAgentGrantsStore, routeRequirement, type AgentGrants } from './agent-authz';
import {
  issueDotCredentialScoped,
  listDotCredentialsDetailed,
  revokeDotCredentialScoped,
  updateDotCredentialGrants,
} from './agent-credentials';
import { readAgentGovernance } from './agent-governance';
import { handleMcpOAuthRequest } from './mcp-oauth';
import { formatHttpError } from './error-format';
import {
  AccountError,
  accountCookieFromRequest,
  buildAccountSessionCookie,
  buildClearAccountCookie,
  type AccountSessionInfo,
  type MultiUserManager,
} from './multi-user';

export interface AppOptions {
  store: Store;
  /** Multi-user control plane + isolated tenant stores. Optional so single-tenant tests stay untouched. */
  multiUser?: MultiUserManager;
  webOrigin?: string;
  /**
   * Item 6 — modo hospedado (desligado por padrão). Ausente, o comportamento local é idêntico ao atual.
   * Presente: origem pública HTTPS, login humano com cookie __Host- e CSRF; o Dot segue só por bearer.
   */
  hosted?: { auth: HostedAuth; publicOrigin: string; trustProxy?: boolean };
  /** MCP OAuth issuer origin used by the public metadata endpoints. */
  mcpPublicOrigin?: string;
  /**
   * Item 5 — optional HTTPS origin of a secure tunnel/hosted proxy that forwards to this loopback API.
   * Requests carrying that Host are accepted only with a valid agent:dot bearer and only on /api/v1.
   */
  agentPublicOrigin?: string;
  /** G3 — bytes dos arquivos privados da Biblioteca (disco local ou Supabase Storage). Ausente: rotas de arquivo respondem 503. */
  objectStorage?: ObjectStorage;
  /** G5 — logs estruturados (JSON por linha, sem dados sensíveis). Ausente: nada é registrado. */
  requestLog?: RequestLogger;
}
export function validateAgentPublicOrigin(value: string): string {
  const parsed = new URL(value);
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash)
    throw new Error('V1_AGENT_PUBLIC_ORIGIN deve ser uma origem https://<host>, sem caminho ou credenciais.');
  return parsed.origin;
}
// The same transport budget applies to semantic routes and command envelopes.
// A 240 kB preparation plus its reviewed warnings must fit in a single request.
const MAX_BODY_BYTES = 524_288;
const COOKIE_NAME = 'imperador_v1_session';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly field?: string,
    readonly retryable?: boolean,
  ) {
    super(message);
  }
}
interface Session {
  csrfToken: string;
  expiresAt: number;
}

export function validateWebOrigin(value: string): string {
  const parsed = new URL(value);
  if (
    parsed.protocol !== 'http:' ||
    parsed.hostname !== '127.0.0.1' ||
    parsed.username ||
    parsed.password ||
    parsed.pathname !== '/' ||
    parsed.search ||
    parsed.hash
  ) {
    throw new Error(
      'A origem local deve ser http://127.0.0.1:<porta>, sem caminho ou credenciais.',
    );
  }
  return parsed.origin;
}

function send(response: ServerResponse, status: number, value: unknown) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  });
  response.end(JSON.stringify(value));
}

function readBody(request: IncomingMessage, allowEmpty = false): Promise<unknown> {
  const path = (request.url ?? '').split('?')[0];
  const limit = request.method === 'POST' && ['/api/v1/portability/import/preview', '/api/v1/portability/import'].includes(path) ? 20 * 1024 * 1024 : MAX_BODY_BYTES;
  const declared = request.headers['content-length'];
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > limit)) {
    request.resume();
    return Promise.reject(
      new HttpError(413, 'BODY_TOO_LARGE', 'O pedido excedeu o tamanho permitido.'),
    );
  }
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let failed = false;
    request.on('data', (chunk: Buffer) => {
      if (failed) return;
      size += chunk.length;
      if (size > limit) {
        failed = true;
        chunks.length = 0;
        reject(new HttpError(413, 'BODY_TOO_LARGE', 'O pedido excedeu o tamanho permitido.'));
      } else chunks.push(chunk);
    });
    request.on('end', () => {
      if (failed) return;
      try {
        if (size === 0 && allowEmpty) {
          resolve({});
          return;
        }
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new HttpError(400, 'INVALID_JSON', 'O pedido não contém JSON válido.'));
      }
    });
    request.on('error', () =>
      reject(new HttpError(400, 'INCOMPLETE_REQUEST', 'O envio foi interrompido.')),
    );
    request.on('aborted', () =>
      reject(new HttpError(400, 'INCOMPLETE_REQUEST', 'O envio foi interrompido.')),
    );
  });
}

function cookieId(request: IncomingMessage): string | undefined {
  const matches = (request.headers.cookie ?? '')
    .split(';')
    .map((value) => value.trim())
    .filter((value) => value.startsWith(`${COOKIE_NAME}=`));
  if (matches.length !== 1) return undefined;
  const id = matches[0].slice(COOKIE_NAME.length + 1);
  return /^[A-Za-z0-9_-]{43}$/.test(id) ? id : undefined;
}

function equalToken(value: string | string[] | undefined, expected: string) {
  if (typeof value !== 'string') return false;
  const actual = Buffer.from(value);
  const wanted = Buffer.from(expected);
  return actual.length === wanted.length && timingSafeEqual(actual, wanted);
}

/** Local trust boundary only: the OS account owns this loopback service. */
export function createApp(options: AppOptions): Server {
  // G7: o tratamento HTTP é o mesmo de createRequestHandler; aqui só se acrescenta o servidor em loopback.
  const server: Server = createServer();
  const handler = createRequestHandler(options, { localPort: () => (server.address() as AddressInfo).port });
  server.on('request', handler);
  server.requestTimeout = 15_000;
  server.headersTimeout = 10_000;
  server.keepAliveTimeout = 5_000;
  server.maxHeadersCount = 50;
  server.on('close', () => handler.dispose());
  return server;
}

/**
 * G7 — Onde o pedido chega:
 * - `localPort` presente (processo contínuo): somente loopback; o Host precisa ser 127.0.0.1:<porta>,
 *   a origem da web ou a do túnel do Dot (comportamento local inalterado).
 * - `localPort` ausente (Vercel Function): a plataforma termina o TLS e entrega o pedido; exige o modo
 *   hospedado e aceita somente o Host da origem pública (V1_PUBLIC_ORIGIN).
 */
export interface RequestHandlerRuntime {
  localPort?: () => number;
}
export type RequestHandler = ((request: IncomingMessage, response: ServerResponse) => void) & { dispose(): void };

export function createRequestHandler(
  { store, multiUser, webOrigin = 'http://127.0.0.1:8761', agentPublicOrigin, hosted, objectStorage, requestLog, mcpPublicOrigin }: AppOptions,
  runtime: RequestHandlerRuntime,
): RequestHandler {
  const localPort = runtime.localPort;
  if (!localPort && (!hosted || agentPublicOrigin))
    throw new Error('Fora do loopback (serverless) a API exige o modo hospedado e não aceita V1_AGENT_PUBLIC_ORIGIN.');
  const origin = hosted ? validateAgentPublicOrigin(hosted.publicOrigin) : validateWebOrigin(webOrigin);
  if (hosted && agentPublicOrigin && validateAgentPublicOrigin(agentPublicOrigin) === origin)
    throw new Error('No modo hospedado, o Dot usa a própria origem pública; não repita V1_AGENT_PUBLIC_ORIGIN.');
  const webHost = new URL(origin).host;
  const agentHost = agentPublicOrigin ? new URL(validateAgentPublicOrigin(agentPublicOrigin)).host : null;
  const sessions = new Map<string, Session>();
  // ARQ-08: sessões locais sobrevivem a reinício (persistidas em arquivo pelo store). Carregadas uma vez.
  const sessionsReady: Promise<void> = hosted
    ? Promise.resolve()
    : store.readLocalSessions().then((entries) => {
        for (const [id, session] of Object.entries(entries)) sessions.set(id, session);
      }, () => undefined);
  const listener = (request: IncomingMessage, response: ServerResponse) => {
    // G5: id de correlação + linha JSON ao terminar (IP só como HMAC no modo hospedado).
    const trace = requestLog?.begin(request, response, hosted ? clientAddress(request, hosted.trustProxy === true) : null);
    const incomingReqId = request.headers['x-request-id'];
    const correlationId =
      trace?.id ??
      (typeof incomingReqId === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(incomingReqId)
        ? incomingReqId
        : randomUUID());
    if (!response.headersSent) response.setHeader('X-Request-Id', correlationId);
    const rawPath = (request.url ?? '/').split('?')[0] || '/';
    const operation = `${request.method ?? 'GET'} ${rawPath}`;
    void handle(request, response, correlationId).catch((error) => {
      if (
        trace &&
        !(
          error instanceof HttpError ||
          error instanceof RouteError ||
          error instanceof AuthError ||
          error instanceof AccountError ||
          error instanceof DomainError
        )
      )
        trace.fail(error);
      if (response.destroyed || response.writableEnded) return;
      const structured =
        error instanceof HttpError || error instanceof RouteError
          ? {
              status: error.status,
              code: error.code,
              message: error.message,
              field: error.field,
              retryable: error.retryable,
            }
          : error instanceof AccountError
            ? {
                status: error.status,
                code: error.code,
                message: error.message,
                field: error.field,
              }
            : error instanceof AuthError
            ? {
                status: error.status,
                code: error.code,
                message: error.message,
                retryAfterSeconds: error.retryAfterSeconds,
              }
            : null;
      const formatted = formatHttpError(error, operation, structured);
      for (const [key, value] of Object.entries(formatted.headers ?? {}))
        response.setHeader(key, value);
      send(response, formatted.status, formatted.body);
    });
  };

  async function handle(request: IncomingMessage, response: ServerResponse, correlationId: string) {
    const remote = request.socket?.remoteAddress;
    const isReplitProxy = !hosted && Boolean(process.env.REPL_ID || process.env.REPLIT_DEV_DOMAIN || process.env.REPLIT_DEPLOYMENT);
    const isLoopbackRemote =
      remote === '127.0.0.1' || remote === '::ffff:127.0.0.1' || remote === '::1';
    if (localPort && !isLoopbackRemote && !isReplitProxy)
      throw new HttpError(
        403,
        'LOCAL_ONLY',
        'Este serviço está disponível somente neste computador.',
      );
    // Serverless: sem endereço de loopback próprio; só o Host público (webHost) é aceito.
    const apiHost = localPort ? `127.0.0.1:${localPort()}` : webHost;
    const viaTunnel = agentHost !== null && request.headers.host === agentHost;
    const reqHost = request.headers.host ?? '';
    const isAllowedLocalHost =
      reqHost === apiHost ||
      reqHost === webHost ||
      viaTunnel ||
      (!hosted &&
        (/^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(reqHost) ||
          /^[a-z0-9.-]+\.(replit\.dev|repl\.co|replit\.app)(:\d+)?$/i.test(reqHost)));
    if (!isAllowedLocalHost)
      throw new HttpError(403, 'INVALID_HOST', 'Endereço de acesso local inválido.');
    if (viaTunnel) {
      // Remote surface: agent bearer only, semantic API only, never cookies, sessions or browser origins.
      if (!/^Bearer [A-Za-z0-9_-]+$/.test(request.headers.authorization ?? ''))
        throw new HttpError(401, 'INVALID_CREDENTIAL', 'A credencial do operador está ausente, inválida ou revogada.');
      if (request.headers.origin !== undefined || request.headers.cookie !== undefined)
        throw new HttpError(403, 'INVALID_ORIGIN', 'O acesso remoto aceita somente o operador, sem navegador.');
      if (!request.url?.startsWith('/api/v1/'))
        throw new HttpError(404, 'ROUTE_NOT_FOUND', 'Este endereço não está disponível pelo acesso remoto.');
    }
    const ownOrigin = localPort ? `http://${apiHost}` : origin;
    if (!request.url?.startsWith('/') || request.url.startsWith('//'))
      throw new HttpError(400, 'INVALID_URL', 'Endereço de acesso inválido.');
    const url = new URL(request.url, ownOrigin);
    const hasPrivateBypass = url.searchParams.has('project-protection-bypass');
    const isMcpOAuthPath =
      url.pathname.startsWith('/api/oauth/') ||
      url.pathname.startsWith('/.well-known/oauth-') ||
      url.pathname === '/.well-known/openid-configuration' ||
      url.pathname.startsWith('/api/mcp/.well-known/');
    const isPublicOAuthApi = isMcpOAuthPath && url.pathname !== '/api/oauth/authorize';
    const requestOrigin = request.headers.origin;
    const isAllowedOrigin =
      isPublicOAuthApi ||
      requestOrigin === undefined ||
      requestOrigin === origin ||
      requestOrigin === ownOrigin ||
      (!hosted &&
        (/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(requestOrigin) ||
          /^https:\/\/[a-z0-9.-]+\.(replit\.dev|repl\.co|replit\.app)(:\d+)?$/i.test(requestOrigin)));
    if (!isAllowedOrigin)
      throw new HttpError(403, 'INVALID_ORIGIN', 'Origem de acesso não autorizada.');
    if (hosted && !isPublicOAuthApi && request.headers['sec-fetch-site'] === 'cross-site')
      throw new HttpError(403, 'INVALID_ORIGIN', 'Origem de acesso não autorizada.');
    if (hasPrivateBypass && !isMcpOAuthPath)
      throw new HttpError(404, 'ROUTE_NOT_FOUND', 'O acesso externo privado está limitado ao conector MCP.');
    // A repeated scope is ambiguous (first-wins would silently pick one): refuse it everywhere.
    if (url.searchParams.getAll('scope').length > 1)
      throw new HttpError(400, 'VALIDATION_ERROR', 'Informe um único âmbito.');
    const now = Date.now();
    await sessionsReady;
    for (const [id, session] of sessions) if (session.expiresAt <= now) sessions.delete(id);

    const isHttpsCookie =
      Boolean(hosted) ||
      String(request.headers['x-forwarded-proto'] ?? '').split(',')[0].trim() === 'https' ||
      process.env.NODE_ENV === 'production';

    let accountSession: AccountSessionInfo | null = null;
    if (multiUser) {
      const accountToken = accountCookieFromRequest(request);
      accountSession = await multiUser.authenticateSession(accountToken);

      if (url.pathname.startsWith('/api/accounts/')) {
        if (url.pathname === '/api/accounts/status' && request.method === 'GET') {
          send(response, 200, await multiUser.getStatus(accountToken));
          return;
        }
        if (url.pathname === '/api/accounts/register' && request.method === 'POST') {
          const body = record(await readBody(request), ['name', 'email', 'password'], ['inviteCode']);
          const created = await multiUser.register({
            name: body.name,
            email: body.email,
            password: body.password,
            inviteCode: body.inviteCode,
          });
          response.setHeader('Set-Cookie', buildAccountSessionCookie(created.sessionToken, isHttpsCookie));
          send(response, 201, {
            authenticated: true,
            locked: false,
            isBootstrapAdmin: created.isBootstrapAdmin,
            account: created.session.account,
            csrfToken: created.session.csrfToken,
          });
          return;
        }
        if (url.pathname === '/api/accounts/login' && request.method === 'POST') {
          const body = record(await readBody(request), ['email', 'password']);
          const logged = await multiUser.login({ email: body.email, password: body.password });
          response.setHeader('Set-Cookie', buildAccountSessionCookie(logged.sessionToken, isHttpsCookie));
          send(response, 200, {
            authenticated: true,
            locked: false,
            account: logged.session.account,
            csrfToken: logged.session.csrfToken,
          });
          return;
        }
        if (url.pathname === '/api/accounts/logout' && request.method === 'POST') {
          await multiUser.logout(accountToken);
          response.setHeader('Set-Cookie', buildClearAccountCookie(isHttpsCookie));
          send(response, 200, { ok: true });
          return;
        }
        if (url.pathname === '/api/accounts/lock' && request.method === 'POST') {
          if (!accountSession) throw new HttpError(401, 'LOGIN_REQUIRED', 'Entre para bloquear a tela.');
          if (!equalToken(request.headers['x-csrf-token'], accountSession.csrfToken))
            throw new HttpError(403, 'CSRF_INVALID', 'Sessão inválida. Atualize a página.');
          await multiUser.lockSession(accountSession.idHash);
          send(response, 200, { locked: true });
          return;
        }
        if (url.pathname === '/api/accounts/unlock' && request.method === 'POST') {
          if (!accountSession) throw new HttpError(401, 'LOGIN_REQUIRED', 'Sessão expirada. Entre novamente.');
          const body = record(await readBody(request), ['password']);
          const unlocked = await multiUser.unlockSession(accountSession.idHash, body.password);
          send(response, 200, {
            locked: false,
            account: unlocked.account,
            csrfToken: unlocked.csrfToken,
          });
          return;
        }
        if (url.pathname === '/api/accounts/invites' && request.method === 'GET') {
          if (!accountSession || accountSession.locked)
            throw new HttpError(accountSession ? 423 : 401, accountSession ? 'ACCOUNT_LOCKED' : 'LOGIN_REQUIRED', 'Autenticação necessária.');
          send(response, 200, await multiUser.listInvitesAndAccounts(accountSession.account.id));
          return;
        }
        if (url.pathname === '/api/accounts/invites' && request.method === 'POST') {
          if (!accountSession || accountSession.locked)
            throw new HttpError(accountSession ? 423 : 401, accountSession ? 'ACCOUNT_LOCKED' : 'LOGIN_REQUIRED', 'Autenticação necessária.');
          if (!equalToken(request.headers['x-csrf-token'], accountSession.csrfToken))
            throw new HttpError(403, 'CSRF_INVALID', 'Sessão inválida. Atualize a página.');
          const body = record(await readBody(request, true), [], ['label', 'expiresInDays']);
          const created = await multiUser.createInvite(accountSession.account.id, {
            label: body.label,
            expiresInDays: body.expiresInDays,
          });
          send(response, 201, created);
          return;
        }
        const revokeInviteMatch = /^\/api\/accounts\/invites\/([^/]+)\/revoke$/.exec(url.pathname);
        if (revokeInviteMatch && request.method === 'POST') {
          if (!accountSession || accountSession.locked)
            throw new HttpError(accountSession ? 423 : 401, accountSession ? 'ACCOUNT_LOCKED' : 'LOGIN_REQUIRED', 'Autenticação necessária.');
          if (!equalToken(request.headers['x-csrf-token'], accountSession.csrfToken))
            throw new HttpError(403, 'CSRF_INVALID', 'Sessão inválida. Atualize a página.');
          await multiUser.revokeInvite(accountSession.account.id, revokeInviteMatch[1]);
          send(response, 200, { ok: true });
          return;
        }
        throw new HttpError(404, 'ROUTE_NOT_FOUND', 'Rota de conta não encontrada.');
      }
    }

    const existingId = hosted ? undefined : cookieId(request);
    // Item 6: no modo hospedado a sessão vem do banco (cookie __Host-); no multi-usuário, da conta; localmente, do mapa em memória.
    const session: (Session & { restricted?: boolean }) | undefined = accountSession
      ? {
          csrfToken: accountSession.csrfToken,
          expiresAt: new Date(accountSession.expiresAt).getTime(),
        }
      : hosted
        ? ((await hosted.auth.authenticate(hostedCookieId(request))) ?? undefined)
        : existingId
          ? sessions.get(existingId)
          : undefined;
    if (hosted) response.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    const authorization = request.headers.authorization;
    const bearer = authorization ? /^Bearer ([A-Za-z0-9_-]+)$/.exec(authorization)?.[1] : undefined;

    // Resolve the isolated Store for this user or bearer token
    let activeStore: Store = store;
    if (multiUser) {
      if (accountSession) {
        if (
          accountSession.locked &&
          url.pathname !== '/api/session' &&
          url.pathname !== '/api/health' &&
          !isMcpOAuthPath
        ) {
          throw new HttpError(423, 'ACCOUNT_LOCKED', 'Tela bloqueada. Informe sua senha para desbloquear.');
        }
        activeStore = await multiUser.getStoreForAccount(accountSession.account.id);
      } else if (bearer && !isMcpOAuthPath) {
        const resolved = await multiUser.resolveMcpTarget({ bearerToken: bearer });
        if (resolved) activeStore = resolved.store;
      } else if (
        url.pathname !== '/api/session' &&
        url.pathname !== '/api/health' &&
        !isMcpOAuthPath &&
        (await multiUser.hasUsers())
      ) {
        throw new HttpError(401, 'LOGIN_REQUIRED', 'Entre com sua conta para continuar.');
      }
    }

    const agent = !isMcpOAuthPath && bearer ? await activeStore.authenticateAgent(bearer) : null;
    if (!isMcpOAuthPath && authorization && !agent)
      throw new HttpError(
        401,
        'INVALID_CREDENTIAL',
        'A credencial do operador está ausente, inválida ou revogada.',
      );
    const actor = { ...(agent ?? localUser), correlationId };
    // AGE-01/02: carrega as permissões granulares da credencial e aplica expiração/revogação antes de qualquer rota.
    let agentGrants: AgentGrants | null = null;
    if (agent) {
      agentGrants = await loadAgentGrantsStore(activeStore, agent.credentialId!);
      if (
        !agentGrants ||
        agentGrants.revokedAt ||
        (agentGrants.expiresAt && new Date(agentGrants.expiresAt).getTime() <= now)
      )
        throw new HttpError(
          401,
          'INVALID_CREDENTIAL',
          'A credencial do operador está ausente, inválida, expirada ou revogada.',
        );
    }
    /** AGE-01: verificação server-side de leitura (default-deny para credenciais restritas). */
    const authorizeAgentRoute = (method: string, path: string) => {
      if (!agent || !agentGrants) return;
      const req = routeRequirement(method, path);
      if (!req) return;
      const scope = url.searchParams.get('scope') ?? '';
      // Âmbito ausente/inválido segue para a validação (parseScope) e responde 400; aqui só se autoriza âmbito válido.
      if (scope !== 'pessoal' && scope !== 'profissional') return;
      for (const requirement of req.requires ?? [req])
        assertRouteAuthorized(agentGrants, scope, requirement.module, requirement.action, requirement.operationId);
    };
    // G3: `binary` só para o upload de arquivo da Biblioteca (application/octet-stream, teto próprio).
    const verifyWrite = (binary = false) => {
      if (
        request.headers['x-source'] ||
        request.headers['x-actor-id'] ||
        url.searchParams.has('source') ||
        url.searchParams.has('actorId') ||
        url.searchParams.has('ownerId')
      )
        throw new HttpError(
          400,
          'FORGED_IDENTITY',
          'A identidade e a autoria são atribuídas pelo servidor.',
        );
      if (!agent) {
        if (!requestOrigin)
          throw new HttpError(403, 'INVALID_ORIGIN', 'A origem do pedido deve ser confirmada.');
        if (!session || !equalToken(request.headers['x-csrf-token'], session.csrfToken))
          throw new HttpError(
            403,
            'CSRF_INVALID',
            'A sessão mudou. Atualize os dados antes de salvar.',
          );
      }
      const hasBody =
        Boolean(request.headers['transfer-encoding']) ||
        Number(request.headers['content-length'] ?? 0) > 0;
      if (binary && !/^application\/octet-stream$/i.test(request.headers['content-type'] ?? ''))
        throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Envie o arquivo como application/octet-stream.');
      if (
        (hasBody &&
          !binary &&
          !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(
            request.headers['content-type'] ?? '',
          )) ||
        (request.headers['content-encoding'] && request.headers['content-encoding'] !== 'identity')
      )
        throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Envie o pedido em JSON.');
    };

    const oauthSessionId = hosted
      ? hostedCookieId(request)
      : accountSession
        ? accountSession.locked
          ? undefined
          : accountSession.idHash
        : existingId;
    const oauthHandled = await handleMcpOAuthRequest(request, response, activeStore, {
      publicOrigin: mcpPublicOrigin ?? hosted?.publicOrigin,
      sessionHash: oauthSessionId
        ? createHash('sha256').update(`mcp-oauth:${oauthSessionId}`).digest('hex')
        : null,
    });
    if (oauthHandled) return;

    if (hosted) {
      // Item 6 — superfícies exclusivas do modo hospedado.
      if (url.pathname === '/api/health') {
        if (request.method !== 'GET') throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Use GET.');
        send(response, 200, { status: 'ok' });
        return;
      }
      if (url.pathname.startsWith('/api/auth/')) {
        if (agent || viaTunnel)
          throw new HttpError(403, 'HUMAN_SESSION_REQUIRED', 'A credencial do Dot não autentica pessoas.');
        const routed = await hostedAuthRoute({
          method: request.method ?? 'GET',
          path: url.pathname,
          auth: hosted.auth,
          session: (session as HostedSession | undefined) ?? null,
          client: clientAddress(request, hosted.trustProxy === true),
          readJson: () => readBody(request, true),
          verifyWrite,
          verifyLoginRequest: () => {
            if (requestOrigin !== origin)
              throw new HttpError(403, 'INVALID_ORIGIN', 'A origem do pedido deve ser confirmada.');
            if (url.search) throw new HttpError(400, 'VALIDATION_ERROR', 'Parâmetro inválido.');
            if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers['content-type'] ?? ''))
              throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Envie o pedido em JSON.');
          },
        });
        if (routed.cookie) response.setHeader('Set-Cookie', routed.cookie);
        send(response, routed.status, routed.body);
        return;
      }
      if (url.pathname === '/api/session' && request.method === 'GET') {
        if (agent)
          throw new HttpError(403, 'HUMAN_SESSION_REQUIRED', 'A credencial do Dot não cria uma sessão humana.');
        if (!session) throw new HttpError(401, 'LOGIN_REQUIRED', 'Entre para continuar.');
        send(response, 200, { owner: { ...store.owner }, csrfToken: session.csrfToken, mode: 'hosted' });
        return;
      }
      if (!session && !agent) throw new HttpError(401, 'LOGIN_REQUIRED', 'Entre para continuar.');
      if (!agent && session?.restricted)
        throw new HttpError(403, 'MFA_SETUP_REQUIRED', 'Configure o segundo fator (TOTP) antes de continuar.');
    }
    if (url.pathname === '/api/session' && request.method === 'GET') {
      if (agent)
        throw new HttpError(
          403,
          'HUMAN_SESSION_REQUIRED',
          'A credencial do Dot não cria uma sessão humana.',
        );
      if (accountSession) {
        const body: LocalSession = {
          owner: { id: accountSession.account.id, name: accountSession.account.name },
          csrfToken: accountSession.csrfToken,
          mode: 'local',
        };
        send(response, 200, body);
        return;
      }
      let active = session;
      if (!active) {
        if (sessions.size >= 128)
          throw new HttpError(
            429,
            'SESSION_LIMIT',
            'Há muitas sessões locais abertas. Feche as sessões antigas e tente depois.',
          );
        const id = randomBytes(32).toString('base64url');
        active = {
          csrfToken: randomBytes(32).toString('base64url'),
          expiresAt: now + SESSION_TTL_MS,
        };
        sessions.set(id, active);
        // ARQ-08: persistir para que a sessão sobreviva a um reinício do servidor local.
        void store.persistLocalSessions(Object.fromEntries(sessions.entries())).catch(() => undefined);
        const isHttps =
          String(request.headers['x-forwarded-proto'] ?? '').split(',')[0].trim() === 'https' ||
          process.env.NODE_ENV === 'production';
        response.setHeader(
          'Set-Cookie',
          `${COOKIE_NAME}=${id}; HttpOnly; SameSite=Lax;${isHttps ? ' Secure;' : ''} Path=/api; Max-Age=${SESSION_TTL_MS / 1000}`,
        );
      }
      const body: LocalSession = {
        owner: { ...activeStore.owner },
        csrfToken: active.csrfToken,
        mode: 'local',
      };
      send(response, 200, body);
      return;
    }
    if (!session && !agent)
      throw new HttpError(401, 'SESSION_REQUIRED', 'Abra novamente a sessão local para continuar.');
    if (url.pathname.startsWith('/api/atena/') || url.pathname.startsWith('/api/agents/') || url.pathname.startsWith('/api/activity/')) {
      if (agent)
        throw new HttpError(403, 'HUMAN_SESSION_REQUIRED', 'Somente a sessão humana conversa com a Atena e gere credenciais.');
      if (request.method !== 'GET') verifyWrite();
      const routed = await humanRoute(request, url, activeStore, accountSession);
      send(response, routed.status, routed.body);
      return;
    }
    if (isLibraryFileRoute(url.pathname)) {
      authorizeAgentRoute(request.method ?? 'GET', url.pathname);
      // G3: arquivos privados — upload com teto próprio (streaming) e download binário com cabeçalhos seguros.
      const upload = request.method === 'POST' && /\/files$/.test(url.pathname);
      if (request.method !== 'GET') verifyWrite(upload);
      await libraryFileRoute({ request, response, url, store: activeStore, actor, storage: objectStorage ?? null, readJson: () => readBody(request, true) });
      return;
    }
    if (url.pathname.startsWith('/api/v1/')) {
      authorizeAgentRoute(request.method ?? 'GET', url.pathname);
      if (request.method !== 'GET') verifyWrite();
      const routed = await semanticRoute({
        request,
        url,
        store: activeStore,
        actor,
        agentGrants,
        mode: hosted ? 'hosted' : 'local',
        runtime: localPort ? 'process' : 'serverless',
        readJson: () => readBody(request, true),
      });
      for (const [key, value] of Object.entries(routed.headers ?? {}))
        response.setHeader(key, value);
      send(response, routed.status, routed.body);
      return;
    }
    if (url.pathname === '/api/state' && request.method === 'GET') {
      authorizeAgentRoute('GET', url.pathname);
      const scope = parseScope(url.searchParams.get('scope'));
      send(response, 200, await activeStore.getState(activeStore.owner.id, scope));
      return;
    }
    if (url.pathname === '/api/onboarding' && request.method === 'GET') {
      authorizeAgentRoute('GET', url.pathname);
      send(
        response,
        200,
        await activeStore.getOnboarding(activeStore.owner.id, parseScope(url.searchParams.get('scope'))),
      );
      return;
    }
    const receiptRoute = /^\/api\/receipts\/([^/]+)$/.exec(url.pathname);
    if (receiptRoute && request.method === 'GET') {
      authorizeAgentRoute('GET', url.pathname);
      const scope = parseScope(url.searchParams.get('scope'));
      const receipt = await activeStore.getReceipt(activeStore.owner.id, scope, receiptRoute[1]);
      if (!receipt)
        throw new HttpError(
          404,
          'RECEIPT_NOT_FOUND',
          'Ainda não há recibo confirmado para esta operação neste âmbito.',
        );
      send(response, 200, receipt);
      return;
    }
    if (
      (url.pathname === '/api/commands' || url.pathname === '/api/onboarding/actions') &&
      request.method === 'POST'
    ) {
      verifyWrite();
      if (url.pathname === '/api/onboarding/actions') {
        if (actor.source !== 'user')
          throw new HttpError(
            403,
            'HUMAN_ACTION_REQUIRED',
            'Somente a sessão humana pode conduzir ou finalizar o percurso.',
          );
        send(response, 200, await activeStore.actOnboarding(activeStore.owner.id, await readBody(request)));
        return;
      }
      const result = await activeStore.execute(activeStore.owner.id, await readBody(request), actor);
      send(response, result.receipt.replayed ? 200 : 201, result);
      return;
    }
    throw new HttpError(404, 'ROUTE_NOT_FOUND', 'Este endereço não existe na API local.');
  }

  async function humanRoute(
    request: IncomingMessage,
    url: URL,
    activeStore: Store,
    accountSession: AccountSessionInfo | null,
  ): Promise<{ status: number; body: unknown }> {
    const path = url.pathname;
    const owner = activeStore.owner.id;
    const method = (expected: string) => {
      if (request.method !== expected) throw new HttpError(405, 'METHOD_NOT_ALLOWED', `Use ${expected}.`);
    };
    const params = (allowed: string[]) => {
      for (const key of url.searchParams.keys())
        if (!allowed.includes(key) || url.searchParams.getAll(key).length !== 1)
          throw new DomainError('VALIDATION_ERROR', 'Parâmetro ausente, repetido ou inválido.');
    };
    if (path === '/api/atena/usage') {
      method('GET');
      params([]);
      return { status: 200, body: await activeStore.getAtenaUsage(owner) };
    }
    if (path === '/api/atena/settings') {
      params([]);
      if (request.method === 'GET') return { status: 200, body: await activeStore.getAtenaSettings(owner) };
      method('PUT');
      return { status: 200, body: await activeStore.saveAtenaSettings(owner, await readBody(request)) };
    }
    if (path === '/api/atena/context') {
      method('GET');
      params(['scope']);
      return { status: 200, body: await activeStore.getAtenaContext(owner, parseScope(url.searchParams.get('scope'))) };
    }
    if (path === '/api/atena/messages') {
      params(['scope', 'before']);
      const scope = parseScope(url.searchParams.get('scope'));
      if (request.method === 'GET') {
        const raw = url.searchParams.get('before');
        if (raw !== null && !/^[1-9]\d{0,15}$/.test(raw)) throw new DomainError('VALIDATION_ERROR', 'Cursor inválido.');
        return { status: 200, body: await activeStore.getAtenaConversation(owner, scope, raw === null ? null : Number(raw)) };
      }
      method('POST');
      if (url.searchParams.has('before')) throw new DomainError('VALIDATION_ERROR', 'Parâmetro inválido.');
      return { status: 200, body: await activeStore.sendAtenaMessage(owner, scope, await readBody(request)) };
    }
    const proposal = /^\/api\/atena\/proposals\/([^/]+)\/(accept|dismiss)$/.exec(path);
    if (proposal) {
      method('POST');
      params(['scope']);
      record(await readBody(request, true), []);
      return {
        status: 200,
        body: await activeStore.decideAtenaProposal(owner, parseScope(url.searchParams.get('scope')), proposal[1], proposal[2] as 'accept' | 'dismiss'),
      };
    }
    if (path === '/api/agents/governance') {
      method('GET'); params([]);
      return { status: 200, body: await readAgentGovernance(activeStore) };
    }
    if (path === '/api/agents/dot/credentials') {
      params([]);
      if (request.method === 'GET') return { status: 200, body: await listDotCredentialsDetailed(activeStore) };
      method('POST');
      const body = record(await readBody(request, true), ['scopes', 'grants'], [
        'replacesId',
        'expiresInDays',
        'revokeOthers',
      ]);
      if (
        body.expiresInDays !== undefined &&
        (!Number.isInteger(body.expiresInDays) ||
          (body.expiresInDays as number) < 1 ||
          (body.expiresInDays as number) > 3650)
      )
        throw new DomainError('VALIDATION_ERROR', 'expiresInDays deve ser um inteiro entre 1 e 3650.');
      const issued = await issueDotCredentialScoped(activeStore, {
        replacesId: body.replacesId as string | undefined,
        scopes: body.scopes,
        grants: body.grants,
        expiresInDays: body.expiresInDays as number | undefined,
        revokeOthers: body.revokeOthers === true,
      });
      if (multiUser && accountSession && typeof issued.token === 'string') {
        await multiUser.registerMcpToken(issued.token, accountSession.account.id);
      }
      return { status: 201, body: issued };
    }
    const updateGrants = /^\/api\/agents\/dot\/credentials\/([^/]+)\/grants$/.exec(path);
    if (updateGrants) {
      method('PATCH');
      params([]);
      const body = record(await readBody(request, true), ['scopes', 'grants'], ['note']);
      const credential = await updateDotCredentialGrants(activeStore, updateGrants[1], {
        scopes: body.scopes,
        grants: body.grants,
        note: typeof body.note === 'string' ? body.note : null,
      });
      return { status: 200, body: credential };
    }
    const revoke = /^\/api\/agents\/dot\/credentials\/([^/]+)\/revoke$/.exec(path);
    if (revoke) {
      method('POST');
      params([]);
      const body = record(await readBody(request, true), [], ['reason']);
      const credential = await revokeDotCredentialScoped(
        activeStore,
        revoke[1],
        typeof body.reason === 'string' ? body.reason : null,
      );
      return { status: 200, body: credential };
    }
    if (path === '/api/activity/audit') {
      method('GET');
      params(['scope', 'after', 'limit']);
      const rawAfter = url.searchParams.get('after');
      const rawLimit = url.searchParams.get('limit');
      if (rawAfter !== null && !/^[1-9]\d{0,15}$/.test(rawAfter))
        throw new DomainError('VALIDATION_ERROR', 'Cursor de auditoria inválido.');
      if (rawLimit !== null && !/^[1-9]\d{0,2}$/.test(rawLimit))
        throw new DomainError('VALIDATION_ERROR', 'Limite de auditoria inválido.');
      return {
        status: 200,
        body: await activeStore.getMutationAudit(
          owner,
          parseScope(url.searchParams.get('scope')),
          rawAfter === null ? 0 : Number(rawAfter),
          rawLimit === null ? 50 : Number(rawLimit),
        ),
      };
    }
    throw new HttpError(404, 'ROUTE_NOT_FOUND', 'Este endereço não existe na API local.');
  }

  return Object.assign(listener, { dispose: () => sessions.clear() });
}
