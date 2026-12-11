// Item 5 — Atena generativa no servidor: contexto autorizado do âmbito ativo, reserva de orçamento antes da
// chamada, contabilização persistente, fallback local determinístico e propostas confirmadas pelo humano.
import { randomUUID } from 'node:crypto';
import type { Transaction } from '@electric-sql/pglite';
import type {
  AtenaContext,
  AtenaConversation,
  AtenaMessage,
  AtenaProposal,
  AtenaProposalKind,
  AtenaSettings,
  AtenaUsage,
  CommandResult,
  Scope,
} from '@imperador/contracts';
import {
  ATENA_HISTORY_PAIRS,
  ATENA_MAX_OUTPUT_TOKENS,
  DomainError,
  addDays,
  atenaCost,
  atenaInputEstimate,
  localAtenaIntent,
  parseAtenaReply,
  parseAtenaSettings,
  parseAtenaText,
  parseCommandRequest,
  parseId,
  record,
  taskPriorities,
  type AtenaRawProposal,
} from '@imperador/domain';
import type { AtenaChatMessage } from './atena-openai';
import { loadPolicy, readDayOverview, readReplanPreview } from './day-plan';
import { executeCommand, type TrustedActor } from './executor';
import { iso, readState, type Queryable } from './read-model';
import { routineDailyCounts } from './routine';

export const atenaActor: TrustedActor = Object.freeze({ source: 'atena', actorId: 'agent:atena' });
/** A pending exchange older than this was interrupted (crash/restart); its reservation is charged. */
const STALE_MS = 120_000;
const usd = (micro: number) => `US$ ${(micro / 1_000_000).toFixed(2).replace('.', ',')}`;
const monthOf = (now: Date) => now.toISOString().slice(0, 7);

// ---------- Settings & usage ----------
export async function readAtenaSettings(tx: Queryable, owner: string): Promise<AtenaSettings> {
  const row = (
    await tx.query<{
      enabled: boolean;
      model: string;
      cap: number;
      input: number | null;
      output: number | null;
      version: number;
    }>(
      'SELECT enabled, model, monthly_cap_micro_usd::float8 AS cap, input_price_micro_usd::float8 AS input, output_price_micro_usd::float8 AS output, version FROM atena_settings WHERE owner_id=$1',
      [owner],
    )
  ).rows[0];
  return row
    ? {
        enabled: row.enabled,
        model: row.model,
        monthlyCapMicroUsd: row.cap,
        inputPriceMicroUsd: row.input,
        outputPriceMicroUsd: row.output,
        version: row.version,
      }
    : { enabled: false, model: '', monthlyCapMicroUsd: 20_000_000, inputPriceMicroUsd: null, outputPriceMicroUsd: null, version: 0 };
}
export async function saveAtenaSettings(tx: Queryable, owner: string, input: unknown, now: Date): Promise<AtenaSettings> {
  const { expectedVersion, ...next } = parseAtenaSettings(input);
  const current = await readAtenaSettings(tx, owner);
  if (current.version !== expectedVersion)
    throw new DomainError('VERSION_CONFLICT', 'As configurações da Atena mudaram. Releia antes de salvar.');
  await tx.query(
    `INSERT INTO atena_settings(owner_id,enabled,model,monthly_cap_micro_usd,input_price_micro_usd,output_price_micro_usd,version,updated_at)
     VALUES($1,$2,$3,$4,$5,$6,1,$7)
     ON CONFLICT(owner_id) DO UPDATE SET enabled=$2,model=$3,monthly_cap_micro_usd=$4,input_price_micro_usd=$5,output_price_micro_usd=$6,version=atena_settings.version+1,updated_at=$7`,
    [owner, next.enabled, next.model, next.monthlyCapMicroUsd, next.inputPriceMicroUsd, next.outputPriceMicroUsd, now.toISOString()],
  );
  return readAtenaSettings(tx, owner);
}
async function monthTotals(tx: Queryable, owner: string, month: string) {
  return (
    await tx.query<{ spent: number; reserved: number; calls: number; input: number; output: number }>(
      `SELECT coalesce(sum(cost_micro_usd),0)::float8 AS spent,
              coalesce(sum(reserved_micro_usd) FILTER (WHERE status='pending'),0)::float8 AS reserved,
              count(*) FILTER (WHERE mode='generative' OR cost_micro_usd>0)::integer AS calls,
              coalesce(sum(input_tokens),0)::float8 AS input, coalesce(sum(output_tokens),0)::float8 AS output
         FROM atena_messages WHERE owner_id=$1 AND month=$2`,
      [owner, month],
    )
  ).rows[0];
}
function unavailableReason(settings: AtenaSettings, spent: number, configured: boolean): string | null {
  if (!configured) return 'A chave OPENAI_API_KEY não está configurada no servidor.';
  if (!settings.enabled) return 'A conversa generativa está desligada em Configurações / Atena.';
  if (!settings.model) return 'Informe o modelo em Configurações / Atena.';
  if (settings.inputPriceMicroUsd === null || settings.outputPriceMicroUsd === null)
    return 'Informe os preços por milhão de tokens conforme a tabela oficial do provedor.';
  if (spent >= settings.monthlyCapMicroUsd)
    return `O teto mensal de ${usd(settings.monthlyCapMicroUsd)} foi atingido. A Atena responde em modo local até o próximo mês.`;
  return null;
}
export async function readAtenaUsage(tx: Queryable, owner: string, now: Date, configured: boolean): Promise<AtenaUsage> {
  const month = monthOf(now);
  const settings = await readAtenaSettings(tx, owner);
  const totals = await monthTotals(tx, owner, month);
  const reason = unavailableReason(settings, totals.spent + totals.reserved, configured);
  return {
    month,
    spentMicroUsd: totals.spent,
    reservedMicroUsd: totals.reserved,
    capMicroUsd: settings.monthlyCapMicroUsd,
    calls: totals.calls,
    inputTokens: totals.input,
    outputTokens: totals.output,
    generative: { available: reason === null, reason },
  };
}

// ---------- Authorized context (active scope only) ----------
const OPEN = new Set(['inbox', 'open', 'in_progress', 'waiting']);
const cut = (value: string, max = 120) => Array.from(value).slice(0, max).join('');
export async function readAtenaContext(tx: Queryable, owner: string, scope: Scope, now: Date): Promise<AtenaContext> {
  const state = await readState(tx, owner, scope, now);
  const overview = await readDayOverview(tx, owner, scope, now);
  const today = overview.day;
  const names = new Map(state.projects.map((p) => [p.id, p.name]));
  const openTasks = state.tasks.filter((t) => OPEN.has(t.status) && !t.archivedAt);
  const tasks = openTasks
    .sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || a.title.localeCompare(b.title))
    .slice(0, 25)
    .map((t) => ({
      id: t.id,
      title: cut(t.title),
      status: t.status,
      priority: t.priority,
      dueDate: t.dueDate,
      project: t.projectId ? cut(names.get(t.projectId) ?? '', 80) || null : null,
    }));
  const active = state.followups.filter((f) => f.status === 'active');
  let routine: AtenaContext['routine'] = null;
  if (scope === 'pessoal') {
    const policy = (await loadPolicy(tx, owner)).policy;
    const counts = (await routineDailyCounts(tx, owner, today, today, policy)).get(today);
    routine = { plannedToday: counts?.planned ?? 0, doneToday: counts?.done ?? 0 };
  }
  return {
    scope,
    today,
    openTotal: openTasks.length,
    projects: state.projects.slice(0, 15).map((p) => ({ id: p.id, name: cut(p.name, 80) })),
    tasks,
    followups: { active: active.length, dueToday: active.filter((f) => f.nextCheckDate <= today).length },
    day: {
      state: overview.capacity.state,
      remainingMinutes: overview.capacity.remainingMinutes,
      priorities: overview.priorities.slice(0, 5).map((p) => cut(p.title)),
    },
    routine,
    excluded: ['Saúde (dados sensíveis)', 'Financeiro', 'Notas e conteúdo da Biblioteca', `Âmbito ${scope === 'pessoal' ? 'profissional' : 'pessoal'}`],
  };
}

// ---------- Proposals ----------
const priorityLabel: Record<string, string> = { none: 'Sem prioridade', low: 'Baixa', normal: 'Normal', high: 'Alta', urgent: 'Urgente' };
const date = /^\d{4}-\d{2}-\d{2}$/;
interface Built {
  kind: AtenaProposalKind;
  summary: string;
  details: Array<{ label: string; value: string }>;
  command: Record<string, unknown>;
}
/** Validates a candidate against the real command parser; anything invalid is dropped (never executed). */
async function buildProposal(tx: Queryable, owner: string, scope: Scope, raw: AtenaRawProposal, context: AtenaContext, now: Date): Promise<Built | null> {
  const projects = new Map(context.projects.map((p) => [p.id, p.name]));
  const projectId = typeof raw.projectId === 'string' && projects.has(raw.projectId) ? raw.projectId : null;
  const valid = (command: Record<string, unknown>) => {
    try {
      return parseCommandRequest({ operationId: randomUUID(), command }).command as unknown as Record<string, unknown>;
    } catch {
      return null;
    }
  };
  if (raw.kind === 'task.create') {
    if (typeof raw.title !== 'string' || !raw.title.trim()) return null;
    const command: Record<string, unknown> = { type: 'task.create', scope, projectId, title: cut(raw.title.trim(), 180) };
    // The executor requires a deadline; without a valid one the card shows today as an explicit default.
    const defaulted = !(typeof raw.dueDate === 'string' && date.test(raw.dueDate) && raw.dueDate >= context.today);
    command.dueDate = defaulted ? context.today : raw.dueDate;
    if (typeof raw.priority === 'string' && taskPriorities.includes(raw.priority as never)) command.priority = raw.priority;
    if (Number.isInteger(raw.estimateMinutes) && (raw.estimateMinutes as number) > 0) command.estimateMinutes = raw.estimateMinutes;
    const parsed = valid(command);
    if (!parsed) return null;
    return {
      kind: 'task.create',
      summary: `Criar tarefa “${parsed.title as string}”`,
      details: [
        { label: 'Âmbito', value: scope === 'pessoal' ? 'Pessoal' : 'Profissional' },
        { label: 'Projeto', value: projectId ? projects.get(projectId)! : 'Sem projeto' },
        { label: 'Prazo', value: defaulted ? `${context.today} (padrão: hoje; ajuste depois se preciso)` : (parsed.dueDate as string) },
        { label: 'Prioridade', value: priorityLabel[(parsed.priority as string | undefined) ?? 'none'] ?? 'Sem prioridade' },
        ...(parsed.estimateMinutes ? [{ label: 'Estimativa', value: `${parsed.estimateMinutes as number} min` }] : []),
      ],
      command: parsed,
    };
  }
  if (raw.kind === 'followup.create') {
    if (typeof raw.title !== 'string' || !raw.title.trim()) return null;
    const intervalDays = [3, 5, 7, 15, 30].includes(raw.intervalDays as number) ? (raw.intervalDays as number) : 7;
    const nextCheckDate =
      typeof raw.nextCheckDate === 'string' && date.test(raw.nextCheckDate) && raw.nextCheckDate >= context.today
        ? raw.nextCheckDate
        : addDays(context.today, intervalDays);
    const parsed = valid({ type: 'followup.create', scope, title: cut(raw.title.trim(), 180), projectId, intervalDays, nextCheckDate, externalDueDate: null });
    if (!parsed) return null;
    return {
      kind: 'followup.create',
      summary: `Registrar acompanhamento “${parsed.title as string}”`,
      details: [
        { label: 'Projeto', value: projectId ? projects.get(projectId)! : 'Sem projeto' },
        { label: 'Próxima verificação', value: nextCheckDate },
        { label: 'Intervalo', value: `${intervalDays} dias` },
      ],
      command: parsed,
    };
  }
  // dayPlan.replan: the server computes the preview; the model only names tasks from the context.
  const known = new Set(context.tasks.map((t) => t.id));
  const day = typeof raw.day === 'string' && date.test(raw.day) && raw.day >= context.today ? raw.day : context.today;
  const taskIds = Array.isArray(raw.taskIds)
    ? [...new Set(raw.taskIds.filter((id): id is string => typeof id === 'string' && known.has(id)))].slice(0, 10)
    : [];
  if (!taskIds.length) return null;
  const preview = await readReplanPreview(tx, owner, scope, { day, taskIds }, now);
  if (!preview.moves.length) return null;
  const parsed = valid({
    type: 'dayPlan.replan',
    scope,
    day,
    fingerprint: preview.fingerprint,
    moves: preview.moves.map((m) => ({ taskId: m.taskId, expectedVersion: m.expectedVersion, plannedDate: m.after.plannedDate, plannedTime: m.after.plannedTime })),
  });
  if (!parsed) return null;
  return {
    kind: 'dayPlan.replan',
    summary: `Replanejar ${preview.moves.length} ${preview.moves.length === 1 ? 'tarefa' : 'tarefas'} para ${day}`,
    details: [
      ...preview.moves.map((m) => ({
        label: cut(m.title, 80),
        value: `${m.before.plannedDate ?? 'sem data'}${m.before.plannedTime ? ` ${m.before.plannedTime}` : ''} → ${m.after.plannedDate}${m.after.plannedTime ? ` ${m.after.plannedTime}` : ''}`,
      })),
      ...(preview.skipped.length ? [{ label: 'Não incluídas', value: `${preview.skipped.length} (estado ou prazo impedem)` }] : []),
    ],
    command: parsed,
  };
}
async function storeProposals(tx: Queryable, owner: string, scope: Scope, messageId: string, raws: AtenaRawProposal[], context: AtenaContext, now: Date) {
  let position = 0;
  for (const raw of raws) {
    const built = await buildProposal(tx, owner, scope, raw, context, now);
    if (!built) continue;
    await tx.query(
      'INSERT INTO atena_proposals(id,owner_id,scope,message_id,position,kind,summary,details,command,operation_id,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
      [randomUUID(), owner, scope, messageId, position++, built.kind, cut(built.summary, 200), JSON.stringify(built.details), JSON.stringify(built.command), randomUUID(), now.toISOString()],
    );
    if (position > 2) break;
  }
}

// ---------- Local deterministic mode ----------
function localAnswer(text: string, context: AtenaContext): { reply: string; proposals: AtenaRawProposal[] } {
  const intent = localAtenaIntent(text);
  if (intent.kind === 'task.create' || intent.kind === 'followup.create')
    return { reply: 'Modo local: preparei a proposta abaixo a partir do seu pedido. Confira antes de confirmar.', proposals: [intent as AtenaRawProposal] };
  if (intent.kind === 'dayPlan.replan') {
    const overdue = context.tasks.filter((t) => t.dueDate !== null && t.dueDate < context.today).map((t) => t.id);
    return overdue.length
      ? { reply: 'Modo local: proponho trazer para hoje as tarefas com prazo vencido. A prévia foi calculada pelo planejamento.', proposals: [{ kind: 'dayPlan.replan', day: context.today, taskIds: overdue }] }
      : { reply: 'Modo local: não há tarefas com prazo vencido para replanejar hoje.', proposals: [] };
  }
  const openTotal = context.openTotal ?? context.tasks.length;
  const due = context.tasks.filter((t) => t.dueDate !== null && t.dueDate <= context.today).length;
  const lines = [
    `Modo local (sem IA generativa). Hoje, ${context.today}: ${openTotal} ${openTotal === 1 ? 'tarefa aberta' : 'tarefas abertas'} neste âmbito${openTotal > context.tasks.length ? ` (considerei as ${context.tasks.length} de prazo mais próximo; ${due} com prazo até hoje)` : `, ${due} com prazo até hoje`}.`,
    context.day.priorities.length ? `Prioridades do dia: ${context.day.priorities.slice(0, 3).join('; ')}.` : 'Nenhuma prioridade calculada para hoje.',
    context.followups.dueToday ? `${context.followups.dueToday} acompanhamento(s) para verificar.` : '',
    'Pedidos que entendo neste modo: “Criar tarefa: título”, “Acompanhar: assunto” e “Replanejar o dia”.',
  ];
  return { reply: lines.filter(Boolean).join(' '), proposals: [] };
}

// ---------- Messages ----------
interface MessageRow {
  id: string;
  seq: number;
  scope: Scope;
  user_text: string;
  status: AtenaMessage['status'];
  reply: string | null;
  mode: AtenaMessage['mode'];
  notice: string | null;
  cost: number;
  created_at: string | Date;
}
const messageColumns = 'id, seq::float8 AS seq, scope, user_text, status, reply, mode, notice, cost_micro_usd::float8 AS cost, created_at';
async function withProposals(tx: Queryable, owner: string, rows: MessageRow[]): Promise<AtenaMessage[]> {
  if (!rows.length) return [];
  const proposals = await tx.query<{
    id: string;
    message_id: string;
    kind: AtenaProposalKind;
    summary: string;
    details: AtenaProposal['details'];
    status: AtenaProposal['status'];
    operation_id: string;
    decided_at: string | Date | null;
  }>(
    'SELECT id, message_id, kind, summary, details, status, operation_id, decided_at FROM atena_proposals WHERE owner_id=$1 AND message_id = ANY($2::uuid[]) ORDER BY position',
    [owner, rows.map((r) => r.id)],
  );
  return rows.map((r) => ({
    id: r.id,
    scope: r.scope,
    text: r.user_text,
    status: r.status,
    reply: r.reply,
    mode: r.mode,
    notice: r.notice,
    costMicroUsd: r.cost,
    createdAt: iso(r.created_at),
    proposals: proposals.rows
      .filter((p) => p.message_id === r.id)
      .map((p) => ({
        id: p.id,
        kind: p.kind,
        summary: p.summary,
        details: p.details,
        status: p.status,
        operationId: p.operation_id,
        decidedAt: p.decided_at ? iso(p.decided_at) : null,
      })),
  }));
}
async function readMessage(tx: Queryable, owner: string, id: string): Promise<AtenaMessage> {
  const rows = await tx.query<MessageRow>(`SELECT ${messageColumns} FROM atena_messages WHERE owner_id=$1 AND id=$2`, [owner, id]);
  return (await withProposals(tx, owner, rows.rows))[0];
}
export async function readAtenaConversation(tx: Queryable, owner: string, scope: Scope, before: number | null): Promise<AtenaConversation> {
  const limit = 30;
  const rows = await tx.query<MessageRow>(
    `SELECT ${messageColumns} FROM atena_messages WHERE owner_id=$1 AND scope=$2 AND ($3::bigint IS NULL OR seq < $3) ORDER BY seq DESC LIMIT ${limit + 1}`,
    [owner, scope, before],
  );
  const page = rows.rows.slice(0, limit).reverse();
  return { scope, messages: await withProposals(tx, owner, page), before: rows.rows.length > limit ? page[0].seq : null };
}

export type AtenaPrepared =
  | { done: AtenaMessage }
  | {
      call: {
        id: string;
        model: string;
        messages: AtenaChatMessage[];
        reserve: number;
        prices: Pick<AtenaSettings, 'inputPriceMicroUsd' | 'outputPriceMicroUsd'>;
      };
    };
function systemPrompt(today: string) {
  return [
    'Você é a Atena, assistente do Imperador (organização pessoal e profissional). Responda em português do Brasil, de forma breve e prática.',
    'Use somente o contexto fornecido; não invente registros, números ou normas. Não ofereça diagnóstico, conduta clínica, prescrição nem aconselhamento jurídico ou financeiro definitivo.',
    'Você não executa nada. Pode sugerir até 3 propostas que a pessoa confirmará ou descartará.',
    'Responda SOMENTE com um objeto JSON: {"reply": string, "proposals": [...]}. Cada proposta é uma destas formas:',
    `{"kind":"task.create","title":string,"dueDate":"AAAA-MM-DD"|null,"priority":${JSON.stringify(taskPriorities)},"projectId":id do contexto|null,"estimateMinutes":inteiro|null}`,
    '{"kind":"followup.create","title":string,"intervalDays":3|5|7|15|30,"nextCheckDate":"AAAA-MM-DD","projectId":id do contexto|null}',
    `{"kind":"dayPlan.replan","day":"AAAA-MM-DD (hoje ou depois)","taskIds":[ids de tarefas do contexto]}`,
    `Hoje é ${today}. Sem proposta, use "proposals": [].`,
  ].join('\n');
}

/** Phase 1 (transaction): idempotency, budget reservation or immediate local answer. */
export async function prepareAtenaMessage(
  tx: Queryable,
  owner: string,
  scope: Scope,
  input: unknown,
  now: Date,
  configured: boolean,
): Promise<AtenaPrepared> {
  const body = record(input, ['operationId', 'text']);
  const operationId = parseId(body.operationId, 'Operação');
  const text = parseAtenaText(body.text);
  await tx.query(
    `UPDATE atena_messages SET status='failed', cost_micro_usd=reserved_micro_usd, reserved_micro_usd=0, answered_at=$2,
       notice='Resposta interrompida; o custo máximo estimado foi contabilizado por segurança.'
     WHERE owner_id=$1 AND status='pending' AND created_at < $3`,
    [owner, now.toISOString(), new Date(now.getTime() - STALE_MS).toISOString()],
  );
  const existing = (
    await tx.query<{ id: string; scope: Scope; user_text: string; status: string }>(
      'SELECT id, scope, user_text, status FROM atena_messages WHERE owner_id=$1 AND operation_id=$2',
      [owner, operationId],
    )
  ).rows[0];
  if (existing) {
    if (existing.scope !== scope || existing.user_text !== text)
      throw new DomainError('IDEMPOTENCY_CONFLICT', 'Esta operação já identifica outra mensagem.');
    if (existing.status === 'pending') throw new DomainError('INVALID_STATE', 'Esta mensagem ainda está sendo respondida.');
    return { done: await readMessage(tx, owner, existing.id) };
  }
  const month = monthOf(now);
  const settings = await readAtenaSettings(tx, owner);
  const totals = await monthTotals(tx, owner, month);
  const context = await readAtenaContext(tx, owner, scope, now);
  let reason = unavailableReason(settings, totals.spent + totals.reserved, configured);
  const id = randomUUID();
  let messages: AtenaChatMessage[] = [];
  let reserve = 0;
  if (!reason) {
    const history = (
      await tx.query<{ user_text: string; reply: string }>(
        `SELECT user_text, reply FROM atena_messages WHERE owner_id=$1 AND scope=$2 AND status='answered' AND reply IS NOT NULL ORDER BY seq DESC LIMIT ${ATENA_HISTORY_PAIRS}`,
        [owner, scope],
      )
    ).rows.reverse();
    messages = [
      { role: 'system', content: systemPrompt(context.today) },
      { role: 'system', content: `Contexto autorizado (âmbito ${scope}): ${JSON.stringify(context)}` },
      ...history.flatMap((h): AtenaChatMessage[] => [
        { role: 'user', content: h.user_text },
        { role: 'assistant', content: cut(h.reply, 1500) },
      ]),
      { role: 'user', content: text },
    ];
    reserve = atenaCost(atenaInputEstimate(messages), ATENA_MAX_OUTPUT_TOKENS, settings);
    if (totals.spent + totals.reserved + reserve > settings.monthlyCapMicroUsd)
      reason = `Esta conversa ultrapassaria o teto mensal de ${usd(settings.monthlyCapMicroUsd)}. A Atena responde em modo local.`;
  }
  await tx.query(
    `INSERT INTO atena_messages(id,owner_id,scope,operation_id,user_text,status,month,model,reserved_micro_usd,created_at)
     VALUES($1,$2,$3,$4,$5,'pending',$6,$7,$8,$9)`,
    [id, owner, scope, operationId, text, month, reason ? null : settings.model, reason ? 0 : reserve, now.toISOString()],
  );
  if (reason) {
    const local = localAnswer(text, context);
    await finish(tx, owner, scope, id, { reply: local.reply, mode: 'local', notice: reason, cost: 0, inputTokens: 0, outputTokens: 0 }, now);
    await storeProposals(tx, owner, scope, id, local.proposals, context, now);
    return { done: await readMessage(tx, owner, id) };
  }
  return { call: { id, model: settings.model, messages, reserve, prices: settings } };
}
async function finish(
  tx: Queryable,
  owner: string,
  scope: Scope,
  id: string,
  result: { reply: string; mode: 'generative' | 'local'; notice: string | null; cost: number; inputTokens: number; outputTokens: number },
  now: Date,
) {
  const changed = await tx.query(
    `UPDATE atena_messages SET status='answered', reply=$4, mode=$5, notice=$6, cost_micro_usd=$7, input_tokens=$8, output_tokens=$9, reserved_micro_usd=0, answered_at=$10
     WHERE owner_id=$1 AND scope=$2 AND id=$3 AND status='pending'`,
    [owner, scope, id, result.reply, result.mode, result.notice ? cut(result.notice, 300) : null, result.cost, result.inputTokens, result.outputTokens, now.toISOString()],
  );
  return changed.affectedRows === 1;
}
/** Phase 2 (transaction): record actual usage, or the conservative charge on failure, plus proposals. */
export async function completeAtenaMessage(
  tx: Queryable,
  owner: string,
  scope: Scope,
  call: Extract<AtenaPrepared, { call: unknown }>['call'],
  outcome: { ok: true; content: string; inputTokens: number; outputTokens: number } | { ok: false; message: string; possiblyBilled: boolean },
  now: Date,
): Promise<AtenaMessage> {
  const context = await readAtenaContext(tx, owner, scope, now);
  if (outcome.ok) {
    const parsed = parseAtenaReply(outcome.content);
    const cost = atenaCost(outcome.inputTokens, outcome.outputTokens, call.prices);
    if (await finish(tx, owner, scope, call.id, { reply: parsed.reply, mode: 'generative', notice: null, cost, inputTokens: outcome.inputTokens, outputTokens: outcome.outputTokens }, now))
      await storeProposals(tx, owner, scope, call.id, parsed.proposals, context, now);
  } else {
    const text = (await tx.query<{ user_text: string }>('SELECT user_text FROM atena_messages WHERE owner_id=$1 AND id=$2', [owner, call.id])).rows[0].user_text;
    const local = localAnswer(text, context);
    const notice = `${outcome.message}${outcome.possiblyBilled ? ' O custo máximo estimado foi contabilizado por segurança.' : ''} Resposta em modo local.`;
    if (await finish(tx, owner, scope, call.id, { reply: local.reply, mode: 'local', notice, cost: outcome.possiblyBilled ? call.reserve : 0, inputTokens: 0, outputTokens: 0 }, now))
      await storeProposals(tx, owner, scope, call.id, local.proposals, context, now);
  }
  return readMessage(tx, owner, call.id);
}

/** Explicit human decision. Accepting runs the stored, re-validated command as source 'atena'. */
export async function decideAtenaProposal(
  tx: Transaction,
  owner: string,
  scope: Scope,
  proposalId: string,
  decision: 'accept' | 'dismiss',
  now: Date,
): Promise<{ proposal: AtenaProposal; result: CommandResult | null }> {
  const row = (
    await tx.query<{ message_id: string; status: AtenaProposal['status']; command: unknown; operation_id: string }>(
      'SELECT message_id, status, command, operation_id FROM atena_proposals WHERE owner_id=$1 AND scope=$2 AND id=$3 FOR UPDATE',
      [owner, scope, parseId(proposalId, 'Proposta')],
    )
  ).rows[0];
  if (!row) throw new DomainError('NOT_FOUND', 'Proposta não encontrada neste âmbito.');
  const wanted = decision === 'accept' ? 'accepted' : 'dismissed';
  let result: CommandResult | null = null;
  if (row.status !== 'pending') {
    if (row.status !== wanted) throw new DomainError('INVALID_STATE', 'Esta proposta já foi decidida.');
  } else {
    if (decision === 'accept')
      result = await executeCommand(tx, owner, parseCommandRequest({ operationId: row.operation_id, command: row.command }), atenaActor, now);
    await tx.query('UPDATE atena_proposals SET status=$3, decided_at=$4 WHERE owner_id=$1 AND id=$2', [owner, proposalId, wanted, now.toISOString()]);
  }
  const message = await readMessage(tx, owner, row.message_id);
  return { proposal: message.proposals.find((p) => p.id === proposalId.toLowerCase())!, result };
}
