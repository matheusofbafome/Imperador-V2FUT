// Item 5 — derives the Dot import file (packages/contracts/openapi.json) from openapi.local.json.
// Deterministic and offline: no network, no credentials. Usage:
//   node scripts/export-dot-openapi.mjs [--server https://seu-endereco.exemplo] [--check]
// The default server is loopback; a remote agent needs the tunnel/hosted HTTPS address (see Configurações / Agentes).
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const METHODS = ['get', 'post', 'put', 'patch', 'delete'];
/** Operations the agent:dot bearer can never use (human session / guided tour). */
export const HUMAN_ONLY = new Set([
  'getLocalHumanSession',
  'actOnboarding',
  // Autenticação hospedada (F4): exclusivamente humana, nunca exposta ao Dot.
  'hostedLogin',
  'hostedLogout',
  'getHostedSecurity',
  'startHostedMfaSetup',
  'enableHostedMfa',
  'disableHostedMfa',
  'changeHostedPassword',
]);
const LOOPBACK = 'http://127.0.0.1:8762';

/** Módulos descontinuados (V1.1): fora da superfície pública do Dot, preservando dados internos. */
export const DISCONTINUED_PREFIXES = new Set(['knowledge', 'routines', 'health']);
/** Caminhos exatos descontinuados (ex.: exportação seletiva da Saúde). */
export const DISCONTINUED_EXACT_PATHS = new Set(['/api/v1/export/health']);
/** Comandos/eventos descontinuados: removidos dos enums do contrato (endpoint genérico não os expõe). */
export const DISCONTINUED_TYPE_PREFIXES = ['knowledge.', 'routine.', 'healthFactor.', 'healthCheckin.'];

/** Remove de enums quaisquer valores de comandos/eventos descontinuados. */
function filterDiscontinuedEnums(node) {
  if (Array.isArray(node)) {
    if (node.length && node.every((v) => typeof v === 'string'))
      return node.filter((v) => !DISCONTINUED_TYPE_PREFIXES.some((p) => v.startsWith(p)));
    return node.map(filterDiscontinuedEnums);
  }
  if (node && typeof node === 'object') {
    const out = {};
    for (const [key, value] of Object.entries(node)) out[key] = filterDiscontinuedEnums(value);
    return out;
  }
  return node;
}

export function validateServer(value) {
  const url = new URL(value);
  const local = url.protocol === 'http:' && url.hostname === '127.0.0.1';
  if ((!local && url.protocol !== 'https:') || url.username || url.password || url.search || url.hash || url.pathname !== '/')
    throw new Error('Informe a origem HTTPS do túnel/ambiente hospedado (sem caminho, credenciais ou parâmetros).');
  return url.origin;
}

/** Schema names reachable from paths and from other reachable schemas. */
export function reachableSchemas(doc) {
  const reached = new Set();
  const visit = (node) => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node || typeof node !== 'object') return;
    if (typeof node.$ref === 'string') {
      const name = node.$ref.match(/^#\/components\/schemas\/(.+)$/)?.[1];
      if (name && !reached.has(name)) {
        reached.add(name);
        visit(doc.components.schemas[name]);
      }
    }
    for (const [key, child] of Object.entries(node)) if (key !== '$ref') visit(child);
  };
  visit(doc.paths);
  return reached;
}

export function exportDotOpenApi(local, server = LOOPBACK) {
  const doc = structuredClone(local);
  const origin = validateServer(server);
  doc.info = {
    title: 'Imperador V1 — Operador Dot',
    version: local.info.version,
    description:
      'Superfície agent:dot da API V1 (paridade com a interface). Autoria (source dot) é atribuída pelo servidor; escritas exigem Idempotency-Key e, em alterações, If-Match. Conflito exige releitura. Rotas exclusivas da sessão humana não constam.',
  };
  doc.servers = [{ url: origin, description: origin === LOOPBACK ? 'Somente computador local' : 'Túnel seguro ou ambiente hospedado' }];
  doc.security = [{ DotBearer: [] }];
  doc.components.securitySchemes = {
    DotBearer: { type: 'http', scheme: 'bearer', description: 'Token agent:dot emitido em Configurações / Agentes; revogável.' },
  };
  for (const [path, item] of Object.entries(doc.paths)) {
    if (DISCONTINUED_EXACT_PATHS.has(path) || (path.startsWith('/api/v1/') && DISCONTINUED_PREFIXES.has(path.split('/')[3]))) {
      delete doc.paths[path];
      continue;
    }
    for (const method of Object.keys(item)) {
      if (!METHODS.includes(method)) continue;
      const operation = item[method];
      if (HUMAN_ONLY.has(operation.operationId)) {
        delete item[method];
        continue;
      }
      delete operation.security;
      if (operation.parameters)
        operation.parameters = operation.parameters.filter((p) => !(p.in === 'header' && p.name === 'X-CSRF-Token'));
    }
    if (!METHODS.some((m) => item[m])) delete doc.paths[path];
  }
  doc.components.schemas = filterDiscontinuedEnums(doc.components.schemas);
  const keep = reachableSchemas(doc);
  doc.components.schemas = Object.fromEntries(Object.entries(doc.components.schemas).filter(([name]) => keep.has(name)));
  return doc;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const at = args.indexOf('--server');
  const server = at >= 0 ? args[at + 1] : LOOPBACK;
  const localUrl = new URL('../packages/contracts/openapi.local.json', import.meta.url);
  const outUrl = new URL('../packages/contracts/openapi.json', import.meta.url);
  const text = JSON.stringify(exportDotOpenApi(JSON.parse(readFileSync(localUrl, 'utf8')), server), null, 2) + '\n';
  if (args.includes('--check')) {
    if (readFileSync(outUrl, 'utf8') !== text) {
      console.error('openapi.json desatualizado: rode node scripts/export-dot-openapi.mjs');
      process.exit(1);
    }
  } else writeFileSync(outUrl, text);
  const doc = JSON.parse(text);
  const ops = Object.values(doc.paths).reduce((n, item) => n + METHODS.filter((m) => item[m]).length, 0);
  console.log(`openapi.json ${doc.info.version}: ${ops} operações, ${Object.keys(doc.components.schemas).length} schemas, servidor ${doc.servers[0].url}`);
}
