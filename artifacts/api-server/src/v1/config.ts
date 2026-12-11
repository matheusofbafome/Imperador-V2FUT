// Item 6 — Validação centralizada da configuração do servidor.
// Modo local (padrão): comportamento idêntico ao atual (loopback, PGlite, sessão local).
// Modo hospedado (V1_MODE=hosted): exige origem HTTPS, PostgreSQL com TLS verificado, chave secreta
// do servidor e senha inicial em hash. Todos os problemas são reunidos numa única mensagem clara e
// nenhum valor secreto é ecoado.
import { existsSync } from 'node:fs';
import { parsePostgresUrl, type DatabaseTarget } from './db-driver';

export type ServerMode = 'local' | 'hosted';

export interface HostedSettings {
  publicOrigin: string;
  secretKey: Buffer;
  initialPasswordHash: string | null;
  sessionIdleMinutes: number;
  sessionAbsoluteHours: number;
  requireMfa: boolean;
  trustProxy: boolean;
}

export interface ServerConfig {
  mode: ServerMode;
  port: number;
  webOrigin: string;
  agentPublicOrigin?: string;
  database: DatabaseTarget;
  hosted?: HostedSettings;
  /** G7: 'process' (padrão, servidor contínuo) ou 'serverless' (Vercel Function). */
  runtime?: ServerRuntime;
  /** G7: segredo do Cron (somente do ambiente). Ausente → rota interna de Cron desativada (404). */
  cronSecret?: string;
  /** G7: armazenamento de objetos privados no Supabase Storage (todas as variáveis juntas ou nenhuma). */
  objectStorage?: SupabaseStorageSettings;
  /** Avisos não bloqueantes (ex.: MFA não exigido). Nunca contêm segredos. */
  warnings: string[];
}

export type ServerRuntime = 'process' | 'serverless';
export interface SupabaseStorageSettings {
  kind: 'supabase';
  url: string;
  bucket: string;
  serviceRoleKey: string;
}

export class ConfigError extends Error {
  constructor(readonly problems: string[]) {
    super(
      `Configuração inválida do servidor V1:\n${problems.map((p) => `- ${p}`).join('\n')}\n` +
        'Consulte v1/.env.example e docs/Hospedagem.md.',
    );
    this.name = 'ConfigError';
  }
}

type Env = Record<string, string | undefined>;

function originOf(value: string, name: string, problems: string[], https: boolean): string | undefined {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    problems.push(`${name} não é uma URL válida.`);
    return undefined;
  }
  if (parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash) {
    problems.push(`${name} deve ser apenas uma origem, sem caminho, parâmetros ou credenciais.`);
    return undefined;
  }
  if (https && parsed.protocol !== 'https:') {
    problems.push(`${name} deve usar https:// no modo hospedado.`);
    return undefined;
  }
  return parsed.origin;
}

function intInRange(env: Env, name: string, fallback: number, min: number, max: number, problems: string[]) {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  if (!/^\d+$/.test(raw) || Number(raw) < min || Number(raw) > max) {
    problems.push(`${name} deve ser um inteiro entre ${min} e ${max}.`);
    return fallback;
  }
  return Number(raw);
}

function bool(env: Env, name: string, problems: string[]): boolean {
  const raw = env[name];
  if (raw === undefined || raw === '') return false;
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  problems.push(`${name} deve ser "true" ou "false".`);
  return false;
}

export const SCRYPT_HASH_PATTERN = /^scrypt\$\d+\$\d+\$\d+\$[A-Za-z0-9_-]{22,}\$[A-Za-z0-9_-]{43,}$/;

/**
 * Lê e valida o ambiente. `defaultDataDir` só é usado no modo local sem DATABASE_URL.
 * Lança ConfigError com a lista completa de problemas.
 */
export function loadServerConfig(env: Env, defaultDataDir: string): ServerConfig {
  const problems: string[] = [];
  const warnings: string[] = [];
  const rawMode = env.V1_MODE ?? 'local';
  if (rawMode !== 'local' && rawMode !== 'hosted') problems.push('V1_MODE deve ser "local" ou "hosted".');
  const mode: ServerMode = rawMode === 'hosted' ? 'hosted' : 'local';
  const hostedMode = mode === 'hosted';

  const port = intInRange(env, 'V1_API_PORT', 8762, 1, 65535, problems);

  let webOrigin = 'http://127.0.0.1:8761';
  if (hostedMode) {
    if (!env.V1_PUBLIC_ORIGIN) problems.push('V1_PUBLIC_ORIGIN é obrigatório no modo hospedado (ex.: https://imperador.exemplo.invalid).');
    else webOrigin = originOf(env.V1_PUBLIC_ORIGIN, 'V1_PUBLIC_ORIGIN', problems, true) ?? webOrigin;
  } else if (env.V1_WEB_ORIGIN) {
    const parsed = originOf(env.V1_WEB_ORIGIN, 'V1_WEB_ORIGIN', problems, false);
    if (parsed && !/^http:\/\/127\.0\.0\.1(:\d+)?$/.test(parsed))
      problems.push('V1_WEB_ORIGIN deve ser http://127.0.0.1:<porta> no modo local.');
    else if (parsed) webOrigin = parsed;
  }
  if (hostedMode && env.V1_PUBLIC_ORIGIN && /^https:\/\/(127\.|localhost|\[::1\])/i.test(env.V1_PUBLIC_ORIGIN))
    problems.push('V1_PUBLIC_ORIGIN deve ser o domínio público, não um endereço de loopback.');

  let agentPublicOrigin: string | undefined;
  if (env.V1_AGENT_PUBLIC_ORIGIN) {
    agentPublicOrigin = originOf(env.V1_AGENT_PUBLIC_ORIGIN, 'V1_AGENT_PUBLIC_ORIGIN', problems, true);
    if (hostedMode && agentPublicOrigin && agentPublicOrigin === webOrigin)
      problems.push(
        'V1_AGENT_PUBLIC_ORIGIN não pode ser igual a V1_PUBLIC_ORIGIN: no modo hospedado o Dot já usa a origem pública com bearer. Remova a variável.',
      );
  }

  let database: DatabaseTarget = { kind: 'pglite', dataDir: env.V1_DATA_DIR ?? defaultDataDir };
  if (env.DATABASE_URL) {
    try {
      database = parsePostgresUrl(env.DATABASE_URL, {
        requireTls: hostedMode,
        caFile: env.DATABASE_SSL_CA_FILE || undefined,
        poolMax: intInRange(env, 'DATABASE_POOL_MAX', 10, 1, 20, problems),
      });
    } catch (error) {
      problems.push((error as Error).message);
    }
    if (env.DATABASE_SSL_CA_FILE && !existsSync(env.DATABASE_SSL_CA_FILE))
      problems.push('DATABASE_SSL_CA_FILE aponta para um arquivo inexistente.');
    if (env.V1_DATA_DIR) warnings.push('V1_DATA_DIR é ignorado quando DATABASE_URL está definido.');
  } else if (hostedMode) {
    problems.push(
      'DATABASE_URL (PostgreSQL gerenciado com TLS verificado) é obrigatório no modo hospedado: o PGlite local não deve ser exposto à internet.',
    );
  }

  let hosted: HostedSettings | undefined;
  if (hostedMode) {
    let secretKey = Buffer.alloc(0);
    const rawSecret = env.V1_SECRET_KEY ?? '';
    if (!rawSecret) problems.push('V1_SECRET_KEY é obrigatório no modo hospedado (32+ bytes aleatórios em base64).');
    else {
      secretKey = Buffer.from(rawSecret, 'base64');
      if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(rawSecret) || secretKey.length < 32)
        problems.push('V1_SECRET_KEY deve ter pelo menos 32 bytes aleatórios codificados em base64.');
      else if (new Set(secretKey).size < 8) problems.push('V1_SECRET_KEY parece não ser aleatória.');
    }
    const initial = env.V1_HOSTED_INITIAL_PASSWORD_HASH || null;
    if (initial && !SCRYPT_HASH_PATTERN.test(initial))
      problems.push('V1_HOSTED_INITIAL_PASSWORD_HASH deve ser gerado por "node scripts/hash-password.mjs" (formato scrypt$...).');
    const requireMfa = bool(env, 'V1_REQUIRE_MFA', problems);
    if (!requireMfa)
      warnings.push('MFA (TOTP) não é obrigatório: recomenda-se V1_REQUIRE_MFA=true no ambiente hospedado.');
    hosted = {
      publicOrigin: webOrigin,
      secretKey,
      initialPasswordHash: initial,
      sessionIdleMinutes: intInRange(env, 'V1_SESSION_IDLE_MINUTES', 30, 5, 240, problems),
      sessionAbsoluteHours: intInRange(env, 'V1_SESSION_ABSOLUTE_HOURS', 12, 1, 24, problems),
      requireMfa,
      trustProxy: bool(env, 'V1_TRUST_PROXY', problems),
    };
    if (env.OPENAI_API_KEY !== undefined && !/^[\x21-\x7e]{20,300}$/.test(env.OPENAI_API_KEY.trim()))
      problems.push('OPENAI_API_KEY está definido, mas em formato inválido (o valor não é exibido).');
  } else {
    for (const name of ['V1_PUBLIC_ORIGIN', 'V1_SECRET_KEY', 'V1_HOSTED_INITIAL_PASSWORD_HASH', 'V1_REQUIRE_MFA'])
      if (env[name]) warnings.push(`${name} é ignorado no modo local.`);
  }

  const platform = readPlatformSettings(env, mode, database, agentPublicOrigin, problems, warnings);

  if (problems.length) throw new ConfigError(problems);
  return { mode, port, webOrigin, agentPublicOrigin, database, hosted, warnings, ...platform };
}

// G7 — Vercel + Supabase. Todas as variáveis são opcionais no processo contínuo (comportamento local
// inalterado quando ausentes). Nenhum valor secreto é ecoado nas mensagens.
const SECRET_TOKEN = /^[\x21-\x7e]+$/;
function readPlatformSettings(
  env: Env,
  mode: ServerMode,
  database: DatabaseTarget,
  agentPublicOrigin: string | undefined,
  problems: string[],
  warnings: string[],
): Pick<ServerConfig, 'runtime' | 'cronSecret' | 'objectStorage'> {
  const rawRuntime = env.V1_RUNTIME || 'process';
  if (rawRuntime !== 'process' && rawRuntime !== 'serverless')
    problems.push('V1_RUNTIME deve ser "process" ou "serverless".');
  const runtime: ServerRuntime = rawRuntime === 'serverless' ? 'serverless' : 'process';
  if (runtime === 'serverless') {
    if (mode !== 'hosted') problems.push('V1_RUNTIME=serverless exige V1_MODE=hosted.');
    if (database.kind !== 'postgres')
      problems.push('V1_RUNTIME=serverless exige DATABASE_URL (PostgreSQL gerenciado); o PGlite não funciona em Functions.');
    if (agentPublicOrigin) problems.push('V1_AGENT_PUBLIC_ORIGIN não é aceito com V1_RUNTIME=serverless.');
  }

  let cronSecret: string | undefined;
  const rawCron = env.CRON_SECRET;
  if (rawCron) {
    if (rawCron.length < 32 || rawCron.length > 512 || !SECRET_TOKEN.test(rawCron))
      problems.push('CRON_SECRET deve ter de 32 a 512 caracteres visíveis, sem espaços (o valor não é exibido).');
    else cronSecret = rawCron;
  } else if (runtime === 'serverless')
    warnings.push('CRON_SECRET ausente: a rota interna do Cron fica desativada (sem avisos e acompanhamentos com o navegador fechado).');

  let objectStorage: SupabaseStorageSettings | undefined;
  const names = ['SUPABASE_URL', 'SUPABASE_STORAGE_BUCKET', 'SUPABASE_SERVICE_ROLE_KEY'] as const;
  const present = names.filter((name) => env[name]);
  if (present.length && present.length < names.length)
    problems.push(
      `Supabase Storage incompleto: defina ${names.filter((name) => !env[name]).join(', ')} (ou remova ${present.join(', ')}).`,
    );
  else if (present.length) {
    const before = problems.length;
    let url = '';
    try {
      const parsed = new URL(env.SUPABASE_URL!);
      if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash)
        problems.push('SUPABASE_URL deve ser apenas a origem https:// do projeto (ex.: https://<referencia>.supabase.co).');
      else url = parsed.origin;
    } catch {
      problems.push('SUPABASE_URL não é uma URL válida.');
    }
    const bucket = env.SUPABASE_STORAGE_BUCKET!;
    if (!/^[a-z0-9][a-z0-9_-]{1,62}$/.test(bucket))
      problems.push('SUPABASE_STORAGE_BUCKET deve ter de 2 a 63 caracteres: letras minúsculas, números, "-" ou "_".');
    const key = env.SUPABASE_SERVICE_ROLE_KEY!;
    if (key.length < 20 || key.length > 4096 || !SECRET_TOKEN.test(key))
      problems.push('SUPABASE_SERVICE_ROLE_KEY está em formato inválido (o valor não é exibido).');
    if (mode !== 'hosted') warnings.push('Supabase Storage configurado fora do modo hospedado: confira se é intencional.');
    if (problems.length === before) objectStorage = { kind: 'supabase', url, bucket, serviceRoleKey: key };
  } else if (runtime === 'serverless')
    warnings.push('Supabase Storage não configurado: no serverless o disco é efêmero e os arquivos privados ficam indisponíveis.');

  return { runtime, cronSecret, objectStorage };
}
