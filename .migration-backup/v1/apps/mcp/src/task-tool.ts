// Ponte MCP — ferramenta `task`: listar, criar e atualizar tarefas com campos explícitos, espelhando o
// contrato real da API (listTask, createTask, updateTask). É uma ferramenta a mais; a `tasks` genérica
// (caminho + método) continua existindo para os clientes atuais. O âmbito é obrigatório e nunca é inferido.
// Os campos aqui declarados são conferidos contra o openapi.json em tests/mcp.test.ts (sem deriva).
import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { ToolArgs } from './proxy';

export const TASK_TOOL_NAME = 'task';
/** Domínio do contrato ao qual a ferramenta pertence (exclusão por domínio vale para ela também). */
export const TASK_TOOL_DOMAIN = 'tasks';
export const TASK_SCOPES = ['pessoal', 'profissional'] as const;
export const EXTERNAL_SOURCES = ['ticktick'] as const;

const PRIORITIES = ['all', 'none', 'low', 'normal', 'high', 'urgent'] as const;
const STATUSES = ['all', 'inbox', 'open', 'in_progress', 'waiting', 'completed', 'cancelled'] as const;

/** Campos que cada ação aceita; qualquer outro é recusado (nada é ignorado em silêncio). */
const FIELDS_BY_ACTION = {
  list: ['projectId', 'collection', 'query', 'priority', 'records', 'status'],
  create: ['projectId', 'title', 'priority', 'dueDate', 'estimateMinutes', 'parentTaskId', 'dependencyIds', 'idempotencyKey', 'externalRef'],
  update: ['taskId', 'title', 'version', 'idempotencyKey'],
} as const;
const ALL_FIELDS = [
  ...new Set(Object.values(FIELDS_BY_ACTION).flat()),
] as readonly string[];

/**
 * Chave de idempotência determinística para um identificador de origem (ex.: id da tarefa no TickTick) dentro
 * de um âmbito. O mesmo (origem, âmbito, id) gera sempre o mesmo UUID: reimportar a mesma tarefa devolve o
 * resultado já confirmado em vez de criar outra, e o mesmo id em outro âmbito é um registro independente.
 * O título nunca entra na chave. Vale enquanto o recibo da primeira criação existir na API.
 */
export function externalIdempotencyKey(source: string, scope: string, externalId: string): string {
  const bytes = createHash('sha256').update(`imperador-v1:external:${source}:${scope}:${externalId}`).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50; // versão 5 (derivada por hash)
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // variante RFC 4122
  const hex = Buffer.from(bytes).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export const taskToolInput = z
  .object({
    action: z.enum(['list', 'create', 'update']).describe('list = GET /api/v1/tasks · create = POST /api/v1/tasks · update = PATCH /api/v1/tasks/{taskId}.'),
    scope: z
      .enum(TASK_SCOPES)
      .describe('OBRIGATÓRIO. Âmbito dos dados: "pessoal" ou "profissional". Nunca é escolhido automaticamente.'),
    projectId: z.uuid().nullable().optional().describe('list: filtra por projeto. create: projeto da tarefa; null cria tarefa avulsa.'),
    collection: z.enum(['all', 'standalone', 'project']).optional().describe('list: todas, avulsas ou vinculadas a projetos (padrão all).'),
    query: z.string().max(180).optional().describe('list: busca pelo título (sem diferença de caixa/acentos).'),
    priority: z.enum(PRIORITIES).optional().describe('list: filtro (all = todas). create: prioridade; "all" não é válido.'),
    records: z.enum(['active', 'archived', 'all']).optional().describe('list: registros ativos, arquivados ou todos.'),
    status: z.enum(STATUSES).optional().describe('list: filtro por status (all = todos).'),
    title: z.string().min(1).max(180).optional().describe('create/update: título, 1 a 180 caracteres.'),
    dueDate: z.iso.date().optional().describe('create: prazo civil OPCIONAL (AAAA-MM-DD); sem ele a tarefa fica sem prazo. Nenhuma data é inferida.'),
    estimateMinutes: z.number().int().min(1).max(10080).nullable().optional().describe('create: estimativa em minutos (1 a 10080) ou null.'),
    parentTaskId: z.uuid().nullable().optional().describe('create: tarefa pai, ou null.'),
    dependencyIds: z.array(z.uuid()).max(100).optional().describe('create: tarefas das quais esta depende (sem repetição).'),
    taskId: z.uuid().optional().describe('update: identificador da tarefa.'),
    version: z.number().int().min(1).optional().describe('update: versão atual da tarefa (campo version lido na listagem); vira If-Match.'),
    idempotencyKey: z
      .uuid()
      .optional()
      .describe('create/update: UUID estável do pedido. Para repetir a MESMA escrita após timeout, reenvie a mesma chave: não duplica. Mesma chave com conteúdo diferente é rejeitada.'),
    externalRef: z
      .object({
        source: z.enum(EXTERNAL_SOURCES).describe('Sistema de origem.'),
        id: z.string().min(1).max(200).describe('Identificador original da tarefa na origem (nunca o título).'),
      })
      .optional()
      .describe('create: identificador da origem (ex.: TickTick). Gera uma idempotencyKey determinística por (origem, âmbito, id); incompatível com idempotencyKey.'),
  })
  .superRefine((input, ctx) => {
    const allowed: readonly string[] = FIELDS_BY_ACTION[input.action];
    const present = input as Record<string, unknown>;
    for (const field of ALL_FIELDS)
      if (present[field] !== undefined && !allowed.includes(field))
        ctx.addIssue({ code: 'custom', path: [field], message: `O campo "${field}" não se aplica à ação "${input.action}".` });

    const need = (field: string) => {
      if (present[field] === undefined)
        ctx.addIssue({ code: 'custom', path: [field], message: `O campo "${field}" é obrigatório na ação "${input.action}".` });
    };
    if (input.action === 'create') {
      need('title');
      if (input.priority === 'all')
        ctx.addIssue({ code: 'custom', path: ['priority'], message: 'Na criação, priority deve ser none, low, normal, high ou urgent.' });
      if (input.externalRef && input.idempotencyKey)
        ctx.addIssue({ code: 'custom', path: ['externalRef'], message: 'Use externalRef OU idempotencyKey, não os dois.' });
    }
    if (input.action === 'update') {
      need('taskId');
      need('title');
      need('version');
    }
    if (input.action === 'list' && input.projectId === null)
      ctx.addIssue({ code: 'custom', path: ['projectId'], message: 'Na listagem, projectId deve ser um UUID (ou omitido).' });
  });

export type TaskToolInput = z.infer<typeof taskToolInput>;

/** Traduz a entrada explícita para a chamada genérica (a API continua dona das regras). */
export function planTaskCall(input: TaskToolInput): ToolArgs {
  const query: NonNullable<ToolArgs['query']> = { scope: input.scope };
  if (input.action === 'list') {
    for (const field of FIELDS_BY_ACTION.list) {
      const value = input[field];
      if (value !== undefined && value !== null) query[field] = value;
    }
    return { path: '/api/v1/tasks', method: 'get', query };
  }
  if (input.action === 'update')
    return {
      path: '/api/v1/tasks/{id}',
      method: 'patch',
      pathParams: { id: input.taskId as string },
      query,
      body: { title: input.title },
      version: input.version,
      idempotencyKey: input.idempotencyKey,
    };
  const body: Record<string, unknown> = { title: input.title, ...(input.dueDate ? { dueDate: input.dueDate } : {}) };
  for (const field of ['projectId', 'priority', 'estimateMinutes', 'parentTaskId', 'dependencyIds'] as const)
    if (input[field] !== undefined) body[field] = input[field];
  return {
    path: '/api/v1/tasks',
    method: 'post',
    query,
    body,
    idempotencyKey:
      input.idempotencyKey ?? (input.externalRef ? externalIdempotencyKey(input.externalRef.source, input.scope, input.externalRef.id) : undefined),
  };
}

export const TASK_TOOL_DESCRIPTION = [
  'Tarefas com campos explícitos (operador Dot). Escolha action e informe SEMPRE scope ("pessoal" ou "profissional").',
  'Exemplos (dados fictícios):',
  '  listar: {"action":"list","scope":"pessoal","status":"open","query":"relatório"}',
  '  criar: {"action":"create","scope":"profissional","title":"Enviar proposta [Fictício]","dueDate":"2026-12-20","priority":"high","estimateMinutes":45,"idempotencyKey":"3f2b8c1e-5d4a-4b7e-9a10-2c6d8e4f1a70"}',
  '  atualizar: {"action":"update","scope":"profissional","taskId":"<uuid da tarefa>","title":"Novo título","version":3}',
  'Reenvio sem duplicar: repita a mesma escrita com a mesma idempotencyKey (a resposta traz a chave usada e replayed=true quando já estava confirmada).',
  'Importação: em create, externalRef {"source":"ticktick","id":"<id original>"} gera a chave a partir do id e do âmbito (o título nunca é a chave).',
  'Atualizar altera só o título; demais alterações usam as operações específicas da ferramenta tasks. Exclusão não existe nesta ferramenta.',
  'Resultado: structuredContent {ok,status,data|error,idempotencyKey,replayed}; erros vêm com isError=true e error.kind.',
].join('\n');
