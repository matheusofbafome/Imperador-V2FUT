// TAR-08: recorrência geral de tarefas comuns. Cada ocorrência é uma tarefa normal ligada à série
// (tasks.recurrence_*). A próxima ocorrência nasce na MESMA transação em que a atual é concluída ou
// cancelada, então não há fila retroativa nem agendador separado. Datas passadas são puladas.
import { randomUUID } from 'node:crypto';
import type { Transaction } from '@electric-sql/pglite';
import type { Scope } from '@imperador/contracts';
import { DomainError, policyToday } from '@imperador/domain';
import type {
  TaskDepthCommand,
  TaskRecurrence,
  TaskRecurrenceRule,
} from '../../../packages/contracts/src/task-depth';
import { nextRecurrenceDate } from '../../../packages/domain/src/task-recurrence';
import { studyPolicy } from './study-calendar';
import type { TaskDepthResult } from './task-depth';

type Queryable = Pick<Transaction, 'query'>;
export type RecurrenceCommand = Extract<TaskDepthCommand, { type: `task.recurrence.${string}` }>;
export const isRecurrenceCommand = (command: TaskDepthCommand): command is RecurrenceCommand =>
  command.type.startsWith('task.recurrence.');
interface SeriesRow extends Record<string, unknown> {
  id: string;
  title: string;
  rule: TaskRecurrenceRule;
  anchor_date: unknown;
  exceptions: unknown[];
  until_date: unknown;
  max_occurrences: number | null;
  status: 'active' | 'paused' | 'ended';
  ended_reason: '' | 'manual' | 'until' | 'limit';
  generation: number;
  version: number;
  created_at: unknown;
  updated_at: unknown;
}
interface OccurrenceRow extends Record<string, unknown> {
  id: string;
  project_id: string | null;
  stage_id: string | null;
  title: string;
  status: string;
  version: number;
  priority: string;
  estimate_minutes: number | null;
  due_date: unknown;
  due_time: string | null;
  due_kind: string;
  due_source: string;
  planned_date: unknown;
  parent_task_id: string | null;
  followup_id: string | null;
  study_program_id: string | null;
  archived_at: unknown;
  deleted_at: unknown;
  recurrence_id: string | null;
  recurrence_occurrence: number | null;
  recurrence_original_date: unknown;
}
const conflict = (message: string): never => {
  throw new DomainError('DEPENDENCY_CONFLICT', message);
};
const civil = (value: unknown): string | null =>
  value === null || value === undefined
    ? null
    : value instanceof Date
      ? value.toISOString().slice(0, 10)
      : String(value).slice(0, 10);
const instant = (value: unknown): string =>
  value instanceof Date ? value.toISOString() : String(value);
const finished = (status: string) => status === 'completed' || status === 'cancelled';
const OPEN = `status NOT IN ('completed','cancelled') AND archived_at IS NULL AND deleted_at IS NULL`;

function view(row: SeriesRow, scope: Scope, openTaskId: string | null): TaskRecurrence {
  return {
    id: row.id,
    scope,
    title: row.title,
    rule: row.rule,
    anchorDate: civil(row.anchor_date),
    exceptions: (row.exceptions ?? []).map((d) => civil(d)!),
    untilDate: civil(row.until_date),
    maxOccurrences: row.max_occurrences,
    status: row.status,
    endedReason: row.ended_reason,
    generation: row.generation,
    openTaskId,
    version: row.version,
    createdAt: instant(row.created_at),
    updatedAt: instant(row.updated_at),
  };
}
async function openTask(tx: Queryable, owner: string, scope: Scope, id: string) {
  return (
    (
      await tx.query<{ id: string }>(
        `SELECT id FROM tasks WHERE owner_id=$1 AND scope=$2 AND recurrence_id=$3 AND ${OPEN} LIMIT 1`,
        [owner, scope, id],
      )
    ).rows[0]?.id ?? null
  );
}
async function loadSeries(tx: Queryable, owner: string, scope: Scope, id: string): Promise<SeriesRow> {
  const row = (
    await tx.query<SeriesRow>(
      'SELECT * FROM task_recurrences WHERE owner_id=$1 AND scope=$2 AND id=$3 FOR UPDATE',
      [owner, scope, id],
    )
  ).rows[0];
  if (!row) throw new DomainError('NOT_FOUND', 'Recorrência não encontrada neste âmbito.');
  return row;
}
const expect = (row: { version: number }, expected: number) => {
  if (row.version !== expected)
    throw new DomainError(
      'VERSION_CONFLICT',
      'O registro mudou. Releia a versão atual antes de alterar.',
    );
};
async function snapshot(tx: Queryable, owner: string, scope: Scope, id: string) {
  const row = (
    await tx.query<SeriesRow>(
      'SELECT * FROM task_recurrences WHERE owner_id=$1 AND scope=$2 AND id=$3',
      [owner, scope, id],
    )
  ).rows[0];
  return view(row, scope, await openTask(tx, owner, scope, id)) as unknown as Record<string, unknown>;
}
async function today(tx: Queryable, owner: string, now: Date): Promise<string> {
  return policyToday(await studyPolicy(tx, owner), now);
}
/** Próxima data da série a partir da ocorrência anterior, sem fila retroativa. */
function planNext(
  series: SeriesRow,
  previousDate: string,
  day: string,
): { date: string | null; ended: 'until' | 'limit' | null } {
  if (series.max_occurrences !== null && series.generation >= series.max_occurrences)
    return { date: null, ended: 'limit' };
  const exceptions = (series.exceptions ?? []).map((d) => civil(d)!);
  const anchor = civil(series.anchor_date);
  let next: string | null;
  if (series.rule.mode === 'after_completion')
    next = nextRecurrenceDate(series.rule, null, day, exceptions);
  else {
    next = nextRecurrenceDate(series.rule, anchor, previousDate, exceptions);
    for (let guard = 0; next && next < day && guard < 1000; guard++)
      next = nextRecurrenceDate(series.rule, anchor, next, exceptions);
  }
  const until = civil(series.until_date);
  if (!next || (until && next > until)) return { date: null, ended: 'until' };
  return { date: next, ended: null };
}
async function endSeries(tx: Queryable, series: SeriesRow, reason: 'manual' | 'until' | 'limit', now: string) {
  await tx.query(
    "UPDATE task_recurrences SET status='ended',ended_reason=$3,version=version+1,updated_at=$4 WHERE id=$1 AND version=$2",
    [series.id, series.version, reason, now],
  );
}
/** Cria a próxima ocorrência a partir de `from`, copiando o modelo da tarefa (sem horário reservado). */
async function generate(
  tx: Queryable,
  owner: string,
  scope: Scope,
  series: SeriesRow,
  from: OccurrenceRow | null,
  previousDate: string,
  now: Date,
): Promise<boolean> {
  const stamp = now.toISOString();
  const plan = planNext(series, previousDate, await today(tx, owner, now));
  if (!plan.date) {
    await endSeries(tx, series, plan.ended ?? 'until', stamp);
    return false;
  }
  const template =
    from ??
    (
      await tx.query<OccurrenceRow>(
        'SELECT * FROM tasks WHERE owner_id=$1 AND scope=$2 AND recurrence_id=$3 AND deleted_at IS NULL ORDER BY recurrence_occurrence DESC LIMIT 1',
        [owner, scope, series.id],
      )
    ).rows[0];
  if (!template) return false;
  const hasDue = template.due_date !== null && template.due_date !== undefined;
  const hasPlan = template.planned_date !== null && template.planned_date !== undefined;
  const due = hasDue || !hasPlan ? plan.date : null;
  const planned = !hasDue && hasPlan ? plan.date : null;
  const id = randomUUID();
  const occurrence = series.generation + 1;
  await tx.query(
    `INSERT INTO tasks(id,owner_id,scope,project_id,stage_id,title,priority,estimate_minutes,due_date,due_time,due_kind,due_source,planned_date,
      recurrence_id,recurrence_occurrence,recurrence_original_date,created_at,updated_at,position)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$17,
      (SELECT count(*) FROM tasks WHERE owner_id=$2 AND scope=$3 AND project_id IS NOT DISTINCT FROM $4::uuid AND deleted_at IS NULL))`,
    [
      id,
      owner,
      scope,
      template.project_id,
      template.stage_id,
      series.title,
      template.priority,
      template.estimate_minutes,
      due,
      due ? template.due_time : null,
      due ? template.due_kind : 'unspecified',
      due ? template.due_source : '',
      planned,
      series.id,
      occurrence,
      plan.date,
      stamp,
    ],
  );
  // O checklist volta zerado: cada ocorrência recomeça sem itens concluídos.
  await tx.query(
    `INSERT INTO task_checklist(id,owner_id,scope,task_id,text,done,required,position)
     SELECT gen_random_uuid(),owner_id,scope,$4,text,false,required,position FROM task_checklist
     WHERE owner_id=$1 AND scope=$2 AND task_id=$3 AND subtask_id IS NULL`,
    [owner, scope, template.id, id],
  );
  await tx.query(
    'UPDATE task_recurrences SET generation=$3,version=version+1,updated_at=$4 WHERE id=$1 AND version=$2',
    [series.id, series.version, occurrence, stamp],
  );
  return true;
}
/** Chame depois que o estado de uma tarefa mudou: conclusão ou cancelamento geram a próxima ocorrência. */
export async function settleRecurrenceTask(
  tx: Queryable,
  owner: string,
  scope: Scope,
  taskId: string,
  previous: string,
  now: Date,
): Promise<void> {
  const task = (
    await tx.query<OccurrenceRow>('SELECT * FROM tasks WHERE owner_id=$1 AND scope=$2 AND id=$3', [
      owner,
      scope,
      taskId,
    ])
  ).rows[0];
  if (!task?.recurrence_id || !finished(task.status) || finished(previous)) return;
  const series = (
    await tx.query<SeriesRow>(
      'SELECT * FROM task_recurrences WHERE owner_id=$1 AND scope=$2 AND id=$3 FOR UPDATE',
      [owner, scope, task.recurrence_id],
    )
  ).rows[0];
  if (!series || series.status !== 'active' || (await openTask(tx, owner, scope, series.id))) return;
  const previousDate =
    civil(task.recurrence_original_date) ??
    civil(task.due_date) ??
    civil(task.planned_date) ??
    (await today(tx, owner, now));
  await generate(tx, owner, scope, series, task, previousDate, now);
}
/**
 * Reabrir (ou restaurar) uma ocorrência: remove a sucessora gerada se ainda estiver intocada;
 * se ela já foi trabalhada, preserva o histórico e bloqueia. Reabrir a última ocorrência de uma
 * série encerrada por limite ou data reativa a série.
 */
export async function releaseRecurrenceSuccessor(
  tx: Queryable,
  owner: string,
  scope: Scope,
  taskId: string,
  now: string,
): Promise<void> {
  const task = (
    await tx.query<OccurrenceRow>('SELECT * FROM tasks WHERE owner_id=$1 AND scope=$2 AND id=$3', [
      owner,
      scope,
      taskId,
    ])
  ).rows[0];
  if (!task?.recurrence_id) return;
  const series = await loadSeries(tx, owner, scope, task.recurrence_id);
  const later = (
    await tx.query<OccurrenceRow & { activity: boolean }>(
      `SELECT t.*,EXISTS(SELECT 1 FROM task_activity a WHERE a.task_id=t.id AND a.owner_id=t.owner_id AND a.scope=t.scope AND a.deleted_at IS NULL) AS activity
       FROM tasks t WHERE t.owner_id=$1 AND t.scope=$2 AND t.recurrence_id=$3 AND t.recurrence_occurrence>$4 AND t.deleted_at IS NULL ORDER BY t.recurrence_occurrence`,
      [owner, scope, series.id, task.recurrence_occurrence],
    )
  ).rows;
  const untouched =
    later.length === 1 &&
    later[0].recurrence_occurrence === (task.recurrence_occurrence ?? 0) + 1 &&
    later[0].status === 'open' &&
    later[0].version === 1 &&
    !later[0].activity &&
    !later[0].archived_at;
  if (later.length && !untouched)
    conflict(
      'Esta ocorrência já tem uma ocorrência posterior em andamento. Preserve o histórico e trate a série.',
    );
  if (untouched) {
    await tx.query(
      'UPDATE tasks SET deleted_at=$4,updated_at=$4,version=version+1 WHERE owner_id=$1 AND scope=$2 AND id=$3',
      [owner, scope, later[0].id, now],
    );
    await tx.query(
      'UPDATE task_recurrences SET generation=$3,version=version+1,updated_at=$4 WHERE id=$1 AND version=$2',
      [series.id, series.version, task.recurrence_occurrence, now],
    );
  }
  const refreshed = await loadSeries(tx, owner, scope, series.id);
  if (refreshed.status === 'ended' && ['until', 'limit'].includes(refreshed.ended_reason))
    await tx.query(
      "UPDATE task_recurrences SET status='active',ended_reason='',version=version+1,updated_at=$3 WHERE id=$1 AND version=$2",
      [refreshed.id, refreshed.version, now],
    );
}

export async function executeTaskRecurrence(
  tx: Transaction,
  owner: string,
  command: RecurrenceCommand,
  now: string,
): Promise<TaskDepthResult> {
  const scope = command.scope;
  const date = new Date(now);
  if (command.type === 'task.recurrence.set') {
    const task = (
      await tx.query<OccurrenceRow>(
        'SELECT * FROM tasks WHERE owner_id=$1 AND scope=$2 AND id=$3 AND deleted_at IS NULL FOR UPDATE',
        [owner, scope, command.taskId],
      )
    ).rows[0];
    if (!task) throw new DomainError('NOT_FOUND', 'Tarefa não encontrada neste âmbito.');
    expect(task, command.expectedVersion);
    if (task.recurrence_id) conflict('Esta tarefa já pertence a uma recorrência.');
    if (task.archived_at || finished(task.status))
      conflict('Reabra e restaure a tarefa antes de torná-la recorrente.');
    if (task.parent_task_id) conflict('Subtarefas não se repetem. Torne recorrente a tarefa principal.');
    if (task.followup_id || task.study_program_id)
      conflict('Acompanhamentos e práticas de estudo já geram suas próprias repetições.');
    const anchor = civil(task.due_date) ?? civil(task.planned_date);
    if (command.rule.mode === 'calendar' && !anchor)
      throw new DomainError(
        'VALIDATION_ERROR',
        'Defina o prazo ou a data planejada para repetir por calendário, ou use repetir após a conclusão.',
      );
    if (command.untilDate && anchor && command.untilDate < anchor)
      throw new DomainError('VALIDATION_ERROR', 'A data final não pode ser anterior à tarefa.');
    const id = randomUUID();
    await tx.query(
      `INSERT INTO task_recurrences(id,owner_id,scope,title,rule,anchor_date,exceptions,until_date,max_occurrences,created_at,updated_at)
       VALUES($1,$2,$3,$4,$5,$6,$7::date[],$8,$9,$10,$10)`,
      [
        id,
        owner,
        scope,
        task.title,
        JSON.stringify(command.rule),
        command.rule.mode === 'calendar' ? anchor : null,
        command.exceptions,
        command.untilDate,
        command.maxOccurrences,
        now,
      ],
    );
    await tx.query(
      'UPDATE tasks SET recurrence_id=$4,recurrence_occurrence=1,recurrence_original_date=$5,version=version+1,updated_at=$6 WHERE owner_id=$1 AND scope=$2 AND id=$3',
      [owner, scope, task.id, id, anchor, now],
    );
    return {
      entityId: id,
      projectId: task.project_id,
      eventType: 'task.recurrence_set',
      before: { taskId: task.id, version: task.version },
      after: await snapshot(tx, owner, scope, id),
    };
  }
  const series = await loadSeries(tx, owner, scope, command.recurrenceId);
  expect(series, command.expectedVersion);
  const before = await snapshot(tx, owner, scope, series.id);
  const result = (eventType: TaskDepthResult['eventType']) =>
    snapshot(tx, owner, scope, series.id).then((after) => ({
      entityId: series.id,
      projectId: null,
      eventType,
      before,
      after,
    }));
  if (command.type === 'task.recurrence.update') {
    if (series.status === 'ended') conflict('A recorrência encerrada não pode ser editada.');
    const open = await openTask(tx, owner, scope, series.id);
    let anchor = civil(series.anchor_date);
    if (command.rule.mode === 'calendar' && !anchor) {
      const base = open
        ? (
            await tx.query<OccurrenceRow>('SELECT * FROM tasks WHERE id=$1', [open])
          ).rows[0]
        : null;
      anchor = base ? (civil(base.due_date) ?? civil(base.planned_date)) : null;
      if (!anchor)
        throw new DomainError(
          'VALIDATION_ERROR',
          'Defina o prazo ou a data planejada da tarefa aberta para repetir por calendário.',
        );
    }
    await tx.query(
      `UPDATE task_recurrences SET rule=$4,anchor_date=$5,exceptions=$6::date[],until_date=$7,max_occurrences=$8,version=version+1,updated_at=$9
       WHERE owner_id=$1 AND scope=$2 AND id=$3`,
      [
        owner,
        scope,
        series.id,
        JSON.stringify(command.rule),
        command.rule.mode === 'calendar' ? anchor : null,
        command.exceptions,
        command.untilDate,
        command.maxOccurrences,
        now,
      ],
    );
    return result('task.recurrence_updated');
  }
  if (command.type === 'task.recurrence.pause') {
    if (series.status !== 'active') conflict('Só uma recorrência ativa pode ser pausada.');
    await tx.query(
      "UPDATE task_recurrences SET status='paused',version=version+1,updated_at=$2 WHERE id=$1",
      [series.id, now],
    );
    return result('task.recurrence_paused');
  }
  if (command.type === 'task.recurrence.resume') {
    const open = await openTask(tx, owner, scope, series.id);
    if (series.status === 'ended') conflict('A recorrência encerrada não pode ser retomada.');
    if (series.status === 'active' && open) conflict('A recorrência já está ativa.');
    if (series.status === 'paused')
      await tx.query(
        "UPDATE task_recurrences SET status='active',version=version+1,updated_at=$2 WHERE id=$1",
        [series.id, now],
      );
    // Sem ocorrência aberta, gera a próxima a partir da última, sem fila retroativa.
    if (!open) {
      const fresh = await loadSeries(tx, owner, scope, series.id);
      const last = (
        await tx.query<OccurrenceRow>(
          'SELECT * FROM tasks WHERE owner_id=$1 AND scope=$2 AND recurrence_id=$3 AND deleted_at IS NULL ORDER BY recurrence_occurrence DESC LIMIT 1',
          [owner, scope, series.id],
        )
      ).rows[0];
      await generate(
        tx,
        owner,
        scope,
        fresh,
        last ?? null,
        civil(last?.recurrence_original_date) ?? (await today(tx, owner, date)),
        date,
      );
    }
    return result('task.recurrence_resumed');
  }
  if (series.status === 'ended') conflict('Esta recorrência já foi encerrada.');
  await endSeries(tx, series, 'manual', now);
  return result('task.recurrence_ended');
}

export async function readTaskRecurrences(
  tx: Queryable,
  owner: string,
  scope: Scope,
): Promise<TaskRecurrence[]> {
  const rows = (
    await tx.query<SeriesRow & { open_task_id: string | null }>(
      `SELECT r.*,(SELECT t.id FROM tasks t WHERE t.owner_id=r.owner_id AND t.scope=r.scope AND t.recurrence_id=r.id AND t.status NOT IN ('completed','cancelled') AND t.archived_at IS NULL AND t.deleted_at IS NULL LIMIT 1) AS open_task_id
       FROM task_recurrences r WHERE r.owner_id=$1 AND r.scope=$2 ORDER BY r.created_at,r.id`,
      [owner, scope],
    )
  ).rows;
  return rows.map((row) => view(row, scope, row.open_task_id));
}
