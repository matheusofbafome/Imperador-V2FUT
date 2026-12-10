// Item 6 — Configuração centralizada, TOTP (RFC 6238) e regras de senha. Somente dados fictícios.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import { ConfigError, loadServerConfig } from '../apps/api/src/config';
import { hashPassword, parsePasswordHash, passwordProblem, verifyPassword } from '../apps/api/src/hosted-auth';
import { base32Decode, base32Encode, hotp, otpauthUri, totpAt, verifyTotp } from '../apps/api/src/totp';

const DEFAULT_DIR = '/tmp/[ficticio]-dados-v1';
const SECRET = randomBytes(32).toString('base64');
const HASH_FICTICIO = `scrypt$131072$8$1$${'A'.repeat(22)}$${'B'.repeat(43)}`;
const hostedEnv = {
  V1_MODE: 'hosted',
  V1_PUBLIC_ORIGIN: 'https://imperador.exemplo.invalid',
  DATABASE_URL: 'postgresql://imperador_app:[FICTICIA]@db.exemplo.invalid/imperador_v1?sslmode=verify-full',
  V1_SECRET_KEY: SECRET,
  V1_HOSTED_INITIAL_PASSWORD_HASH: HASH_FICTICIO,
  V1_REQUIRE_MFA: 'true',
};

test('modo local por padrão: mesmos valores de antes (porta, origem, PGlite)', () => {
  const config = loadServerConfig({}, DEFAULT_DIR);
  assert.equal(config.mode, 'local');
  assert.equal(config.port, 8762);
  assert.equal(config.webOrigin, 'http://127.0.0.1:8761');
  assert.deepEqual(config.database, { kind: 'pglite', dataDir: DEFAULT_DIR });
  assert.equal(config.hosted, undefined);
  assert.equal(config.agentPublicOrigin, undefined);
  assert.deepEqual(loadServerConfig({ V1_DATA_DIR: '/tmp/x', V1_WEB_ORIGIN: 'http://127.0.0.1:9000' }, DEFAULT_DIR).database, {
    kind: 'pglite',
    dataDir: '/tmp/x',
  });
  assert.equal(loadServerConfig({ V1_DATA_DIR: '' }, DEFAULT_DIR).database.kind, 'pglite');
  assert.equal((loadServerConfig({ V1_DATA_DIR: '' }, DEFAULT_DIR).database as { dataDir: string }).dataDir, '', 'vazio não cai no banco padrão');
  assert.throws(() => loadServerConfig({ V1_WEB_ORIGIN: 'https://exemplo.invalid' }, DEFAULT_DIR), ConfigError);
  assert.throws(() => loadServerConfig({ V1_API_PORT: '99999' }, DEFAULT_DIR), /V1_API_PORT/);
  assert.throws(() => loadServerConfig({ V1_AGENT_PUBLIC_ORIGIN: 'http://tunel.exemplo.invalid' }, DEFAULT_DIR), /https/);
  assert.match(loadServerConfig({ V1_SECRET_KEY: SECRET }, DEFAULT_DIR).warnings.join(), /ignorado no modo local/);
});

test('modo hospedado: reúne todos os problemas numa mensagem, sem ecoar segredos', () => {
  try {
    loadServerConfig({ V1_MODE: 'hosted', V1_SECRET_KEY: 'curta-[FICTICIA]', OPENAI_API_KEY: 'x' }, DEFAULT_DIR);
    assert.fail('deveria falhar');
  } catch (error) {
    assert.ok(error instanceof ConfigError);
    const text = error.message;
    for (const expected of ['V1_PUBLIC_ORIGIN', 'DATABASE_URL', 'V1_SECRET_KEY', 'OPENAI_API_KEY'])
      assert.match(text, new RegExp(expected));
    assert.ok(!text.includes('curta-[FICTICIA]'), 'segredo não aparece');
    assert.ok(error.problems.length >= 4);
  }
  assert.throws(() => loadServerConfig({ ...hostedEnv, V1_PUBLIC_ORIGIN: 'http://imperador.exemplo.invalid' }, DEFAULT_DIR), /https/);
  assert.throws(() => loadServerConfig({ ...hostedEnv, V1_PUBLIC_ORIGIN: 'https://127.0.0.1' }, DEFAULT_DIR), /loopback/);
  assert.throws(() => loadServerConfig({ ...hostedEnv, DATABASE_URL: hostedEnv.DATABASE_URL.replace('verify-full', 'require') }, DEFAULT_DIR), /verify-full/);
  assert.throws(() => loadServerConfig({ ...hostedEnv, V1_HOSTED_INITIAL_PASSWORD_HASH: 'senha-em-claro' }, DEFAULT_DIR), /hash-password/);
  assert.throws(() => loadServerConfig({ ...hostedEnv, V1_AGENT_PUBLIC_ORIGIN: hostedEnv.V1_PUBLIC_ORIGIN }, DEFAULT_DIR), /não pode ser igual/);
  assert.throws(() => loadServerConfig({ ...hostedEnv, V1_SECRET_KEY: Buffer.alloc(32).toString('base64') }, DEFAULT_DIR), /aleatória/);
  assert.throws(() => loadServerConfig({ ...hostedEnv, V1_MODE: 'producao' }, DEFAULT_DIR), /V1_MODE/);
});

test('modo hospedado válido: PostgreSQL com TLS, sessão e MFA configurados', () => {
  const config = loadServerConfig(hostedEnv, DEFAULT_DIR);
  assert.equal(config.mode, 'hosted');
  assert.equal(config.webOrigin, 'https://imperador.exemplo.invalid');
  assert.equal(config.database.kind, 'postgres');
  assert.equal(config.hosted?.requireMfa, true);
  assert.equal(config.hosted?.sessionIdleMinutes, 30);
  assert.equal(config.hosted?.sessionAbsoluteHours, 12);
  assert.equal(config.hosted?.secretKey.length, 32);
  assert.deepEqual(config.warnings, []);
  const noMfa = loadServerConfig({ ...hostedEnv, V1_REQUIRE_MFA: undefined }, DEFAULT_DIR);
  assert.match(noMfa.warnings.join(), /V1_REQUIRE_MFA=true/);
  assert.throws(() => loadServerConfig({ ...hostedEnv, V1_SESSION_ABSOLUTE_HOURS: '48' }, DEFAULT_DIR), /V1_SESSION_ABSOLUTE_HOURS/);
});

test('TOTP: vetores do RFC 6238 (SHA-1), janela ±1, Base32 e URI sem dados pessoais', () => {
  const secret = base32Encode(Buffer.from('12345678901234567890'));
  assert.equal(secret, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  assert.deepEqual(base32Decode(secret), Buffer.from('12345678901234567890'));
  // RFC 6238, Apêndice B (8 dígitos).
  for (const [seconds, code] of [
    [59, '94287082'],
    [1111111109, '07081804'],
    [1111111111, '14050471'],
    [1234567890, '89005924'],
    [2000000000, '69279037'],
  ] as const)
    assert.equal(totpAt(secret, new Date(seconds * 1000), 8), code);
  assert.equal(hotp(Buffer.from('12345678901234567890'), 0), '755224', 'RFC 4226 contador 0');
  const at = new Date(1_900_000_000_000);
  const now = totpAt(secret, at);
  assert.notEqual(verifyTotp(secret, now, at), null);
  assert.notEqual(verifyTotp(secret, totpAt(secret, new Date(at.getTime() - 30_000)), at), null, 'passo anterior aceito');
  assert.equal(verifyTotp(secret, totpAt(secret, new Date(at.getTime() - 90_000)), at), null, 'fora da janela');
  assert.equal(verifyTotp(secret, '12345', at), null);
  assert.equal(verifyTotp(secret, 123456, at), null);
  assert.match(otpauthUri(secret), /^otpauth:\/\/totp\/Imperador%20V1%3Aproprietario\?secret=/);
});

test('senha forte com scrypt: regras, formato, verificação e recusa de parâmetros fracos', async () => {
  assert.match(passwordProblem('curta')!, /14/);
  assert.match(passwordProblem('aaaaaaaaaaaaaaaaaaaaaa')!, /repete/);
  assert.match(passwordProblem('somenteminusculas')!, /3 tipos/);
  assert.equal(passwordProblem('[Fictício] Frase-Longa 2030'), null);
  assert.equal(passwordProblem('uma frase longa sem simbolos para teste'), null, '20+ caracteres');
  await assert.rejects(hashPassword('fraca'), /14/);
  const hash = await hashPassword('[Fictício] Frase-Longa 2030');
  assert.match(hash, /^scrypt\$131072\$8\$1\$/);
  assert.ok(!hash.includes('Frase'));
  assert.equal(await verifyPassword('[Fictício] Frase-Longa 2030', hash), true);
  assert.equal(await verifyPassword('[Fictício] Frase-Longa 2031', hash), false);
  assert.equal(await verifyPassword(undefined, hash), false);
  assert.equal(await verifyPassword('[Fictício] Frase-Longa 2030', null), false);
  assert.equal(parsePasswordHash(`scrypt$1024$8$1$${'A'.repeat(22)}$${'B'.repeat(43)}`), null, 'N baixo recusado');
  assert.equal(parsePasswordHash(`scrypt$131072$1$1$${'A'.repeat(22)}$${'B'.repeat(43)}`), null, 'r baixo recusado');
  assert.ok(parsePasswordHash(HASH_FICTICIO));
});

test('.env.example cobre todas as variáveis e seus segredos fictícios são recusados', async () => {
  const { readFile } = await import('node:fs/promises');
  const text = await readFile(new URL('../.env.example', import.meta.url), 'utf8');
  const source = await readFile(new URL('../apps/api/src/config.ts', import.meta.url), 'utf8');
  const documented = new Set([...text.matchAll(/^#?\s?([A-Z][A-Z0-9_]+)=/gm)].map((m) => m[1]));
  const used = new Set([...source.matchAll(/env\.([A-Z][A-Z0-9_]+)|'([A-Z][A-Z0-9_]+)'/g)].map((m) => m[1] ?? m[2]).filter((v) => /^(V1_|DATABASE_|OPENAI_)/.test(v)));
  for (const name of used) assert.ok(documented.has(name), `${name} ausente do .env.example`);
  const env = Object.fromEntries([...text.matchAll(/^([A-Z][A-Z0-9_]+)=(.*)$/gm)].map((m) => [m[1], m[2]]));
  assert.throws(
    () => loadServerConfig({ ...env, V1_MODE: 'hosted' }, DEFAULT_DIR),
    (error: Error) => /V1_SECRET_KEY/.test(error.message) && /V1_HOSTED_INITIAL_PASSWORD_HASH/.test(error.message),
  );
});
