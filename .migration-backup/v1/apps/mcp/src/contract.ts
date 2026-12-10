// Ponte MCP — carregamento e agrupamento do contrato Dot (packages/contracts/openapi.json).
// O contrato já é a superfície agent:dot (rotas da sessão humana não constam); aqui as 291
// operações são agrupadas em ~12 domínios pelo prefixo do caminho para caber no limite de
// ferramentas do ChatGPT, e é montado o conjunto de operações permitidas (allow-list) usado
// pelo proxy para recusar qualquer caminho fora do contrato.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;
export type Method = (typeof METHODS)[number];

/** Caminhos que não começam com /api/v1/ e pertencem ao domínio Geral. */
const ROOT_GENERAL_PATHS = new Set<string>([
  '/api/state',
  '/api/commands',
  '/api/receipts/{operationId}',
  '/api/onboarding',
]);

interface DomainSpec {
  name: string;
  title: string;
  prefixes: readonly string[];
}

// Agrupamento semântico: primeiro segmento após /api/v1/ → um domínio.
const DOMAIN_SPECS: readonly DomainSpec[] = [
  { name: 'central', title: 'Central e capacidade', prefixes: ['day', 'day-plan', 'scheduling-policy', 'search'] },
  { name: 'calendar', title: 'Calendário e avisos', prefixes: ['calendar', 'calendar-events', 'calendar-imports', 'activity', 'notices', 'notice-settings'] },
  { name: 'projects', title: 'Projetos', prefixes: ['projects', 'project-stages', 'project-milestones', 'project-relations', 'project-templates'] },
  { name: 'tasks', title: 'Tarefas', prefixes: ['tasks', 'task-activities', 'task-batches', 'task-views'] },
  { name: 'followups', title: 'Acompanhamentos', prefixes: ['followups', 'followup-checks'] },
  { name: 'studies', title: 'Estudos', prefixes: ['study', 'study-subjects', 'study-programs', 'references'] },
  { name: 'finance', title: 'Financeiro', prefixes: ['finance'] },
  { name: 'focus', title: 'Foco', prefixes: ['focus'] },
  { name: 'general', title: 'Geral e identidade', prefixes: ['identity', 'export', 'settings', 'receipts'] },
];

export interface OperationRef {
  path: string;
  method: Method;
  operationId: string;
  /** O contrato declara `scope` obrigatório na query: a ponte nunca escolhe um âmbito por conta própria. */
  scopeRequired: boolean;
}

export interface Domain {
  name: string;
  title: string;
  description: string;
  operations: OperationRef[];
}

export interface Contract {
  version: string;
  domains: Domain[];
  /** Allow-list: `${method} ${path}` → operationId. Tudo que não estiver aqui é recusado pelo proxy. */
  allowed: ReadonlyMap<string, string>;
  /** Mesma chave da allow-list, com os metadados da operação. */
  operations: ReadonlyMap<string, OperationRef>;
  totalOperations: number;
}

interface OpenApiOperation {
  operationId?: string;
  summary?: string;
  parameters?: Array<{ name?: string; in?: string; required?: boolean }>;
}

type OpenApiPathItem = Partial<Record<Method, OpenApiOperation>>;

interface OpenApiDoc {
  info: { version?: string };
  paths: Record<string, OpenApiPathItem>;
}

function domainForPath(path: string): string | undefined {
  if (path.startsWith('/api/v1/')) {
    const prefix = path.split('/')[3] ?? '';
    return DOMAIN_SPECS.find((spec) => spec.prefixes.includes(prefix))?.name;
  }
  return ROOT_GENERAL_PATHS.has(path) ? 'general' : undefined;
}

const METHOD_LABEL: Record<Method, string> = {
  get: 'GET',
  post: 'POST',
  put: 'PUT',
  patch: 'PATCH',
  delete: 'DELETE',
};

export function buildDescription(domain: Domain): string {
  const lines = domain.operations.map((op) => `${METHOD_LABEL[op.method]} ${op.path}`);
  return [
    `${domain.title} da API V1 (operador Dot).`,
    'Chame passando o caminho e o método; pathParams substitui {param} no caminho, query é o objeto de',
    'parâmetros de consulta, body é o JSON das escritas e version (inteiro opcional) vira If-Match.',
    'Caminhos disponíveis:',
    ...lines,
  ].join('\n');
}

/** Lê o contrato Dot: ao lado do código-fonte e, no bundle da Function (api/mcp.js), a partir da raiz do pacote. */
function readContractFile(): string {
  const candidates = [
    new URL('../../../packages/contracts/openapi.json', import.meta.url),
    resolve(process.cwd(), 'packages/contracts/openapi.json'),
  ];
  for (const candidate of candidates) {
    try {
      return readFileSync(candidate, 'utf8');
    } catch {
      /* tenta o próximo local */
    }
  }
  throw new Error('Contrato Dot (packages/contracts/openapi.json) não encontrado.');
}

export function loadContract(source?: string): Contract {
  const raw = source ?? readContractFile();
  const doc = JSON.parse(raw) as OpenApiDoc;

  const operations: OperationRef[] = [];
  for (const [path, item] of Object.entries(doc.paths)) {
    for (const method of METHODS) {
      const op = item[method];
      if (!op) continue;
      operations.push({
        path,
        method,
        operationId: op.operationId ?? `${method} ${path}`,
        scopeRequired: (op.parameters ?? []).some((p) => p.name === 'scope' && p.in === 'query' && p.required === true),
      });
    }
  }

  const grouped = new Map<string, OperationRef[]>();
  for (const op of operations) {
    const name = domainForPath(op.path);
    if (!name)
      throw new Error(`Operação sem domínio mapeado no contrato Dot: ${METHOD_LABEL[op.method]} ${op.path}`);
    const list = grouped.get(name) ?? [];
    list.push(op);
    grouped.set(name, list);
  }

  const domains: Domain[] = DOMAIN_SPECS.map((spec) => {
    const ops = grouped.get(spec.name) ?? [];
    const domain: Domain = { name: spec.name, title: spec.title, description: '', operations: ops };
    domain.description = buildDescription(domain);
    return domain;
  });

  const allowed = new Map<string, string>();
  const byKey = new Map<string, OperationRef>();
  for (const op of operations) {
    allowed.set(`${op.method} ${op.path}`, op.operationId);
    byKey.set(`${op.method} ${op.path}`, op);
  }

  return {
    version: doc.info.version ?? 'desconhecida',
    domains,
    allowed,
    operations: byKey,
    totalOperations: operations.length,
  };
}
