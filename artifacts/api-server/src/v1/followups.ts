import { createHash, randomUUID } from 'node:crypto';
import type { Transaction } from '@electric-sql/pglite';
import type {
  FollowupCheckCommand,
  FollowupMode,
  FollowupUnit,
  OperationSource,
  Scope,
  TaskStatus,
} from '@imperador/contracts';
import {
  DomainError,
  civilDateInTimeZone,
  isRestDay,
  nextFollowupCheck,
} from '@imperador/domain';
import { studyPolicy } from './study-calendar';
import { effectiveTimeZoneName } from './timezone';
import { civilTime } from './calendar-sources';

/**
 * Migração 045 (ACO). Enquanto o banco não a tiver, tudo cai no comportamento antigo (intervalo em dias,
 * após o último contato). Verificado na hora, sem cache: bancos diferentes convivem no mesmo processo.
 */
export async function followupExt(tx: Pick<Transaction, 'query'>): Promise<boolean> {
  const { rows } = await tx.query(
    "SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('public.followups') AND attname = 'recurrence_mode' AND NOT attisdropped",
  );
  return rows.length > 0;
}
export const followupExtColumns = (ext: boolean, alias = 'f') =>
  ext
    ? `${alias}.interval_unit,${alias}.interval_value,${alias}.recurrence_mode,${alias}.next_check_time`
    : "'days'::text AS interval_unit,NULL::integer AS interval_value,'after_contact'::text AS recurrence_mode,NULL::text AS next_check_time";

/** Caller holds the workspace revision lock; the partial unique index is a second guard. */
export async function assertFollowupReopen(
  tx: Transaction,
  owner: string,
  scope: Scope,
  taskId: string,
) {
  const { rows } = await tx.query<{
    id: string;
    status: string;
    deleted_at: string | null;
    generation: number;
    occurrence: number;
    other: boolean;
  }>(
    `SELECT f.id,f.status,f.deleted_at,f.generation,t.followup_occurrence AS occurrence,
      EXISTS(SELECT 1 FROM tasks x WHERE x.owner_id=$1 AND x.scope=$2 AND x.followup_id=f.id AND x.id<>t.id AND x.status NOT IN ('completed','cancelled') AND x.archived_at IS NULL AND x.deleted_at IS NULL) AS other
      FROM tasks t JOIN followups f ON f.owner_id=t.owner_id AND f.scope=t.scope AND f.id=t.followup_id WHERE t.owner_id=$1 AND t.scope=$2 AND t.id=$3`,
    [owner, scope, taskId],
  );
  const row = rows[0];
  if (
    row &&
    (row.status === 'resolved' || row.deleted_at || row.other || row.occurrence !== row.generation)
  )
    throw new DomainError(
      'DEPENDENCY_CONFLICT',
      'Esta checagem já tem uma ocorrência posterior ou um acompanhamento encerrado. Preserve o histórico e revise o acompanhamento.',
    );
}
export async function settleFollowupTask(
  tx: Transaction,
  owner: string,
  scope: Scope,
  taskId: string,
  previous: TaskStatus,
  now: Date,
) {
  const ext = await followupExt(tx);
  const { rows } = await tx.query<{
    followup_id: string | null;
    status: TaskStatus;
    interval_days: number;
    interval_unit: FollowupUnit;
    interval_value: number | null;
    recurrence_mode: FollowupMode;
    next_check_time: string | null;
    anchor: string | null;
  }>(
    `SELECT t.followup_id,t.status,f.interval_days,${followupExtColumns(ext)},to_char(f.next_check_date,'YYYY-MM-DD') AS anchor FROM tasks t LEFT JOIN followups f ON f.id=t.followup_id WHERE t.owner_id=$1 AND t.scope=$2 AND t.id=$3`,
    [owner, scope, taskId],
  );
  const row = rows[0];
  if (!row?.followup_id) return;
  const zone = await effectiveTimeZoneName(tx, owner);
  if (previous === 'completed' && row.status !== 'completed') {
    await tx.query(
      `UPDATE followups SET last_checked_date=(SELECT (max(a.created_at) AT TIME ZONE $5::text)::date FROM task_activity a JOIN tasks t ON t.id=a.task_id AND t.owner_id=a.owner_id AND t.scope=a.scope WHERE t.followup_id=$3 AND t.owner_id=$1 AND t.scope=$2 AND t.status='completed' AND t.deleted_at IS NULL AND a.deleted_at IS NULL AND a.kind='complete'),version=version+1,updated_at=$4 WHERE owner_id=$1 AND scope=$2 AND id=$3`,
      [owner, scope, row.followup_id, now.toISOString(), zone],
    );
    return;
  }
  if (row.status !== 'completed' || previous === 'completed') return;
  const day = civilDateInTimeZone(now, zone);
  const next = nextFollowupCheck({
    mode: row.recurrence_mode,
    unit: row.interval_unit,
    value: row.interval_value ?? row.interval_days,
    anchor: { date: row.anchor ?? day, time: row.next_check_time },
    now: { date: day, time: civilTime(now, zone) },
  });
  if (!ext) {
    await tx.query(
      `UPDATE followups SET last_checked_date=$4,next_check_date=$5,version=version+1,updated_at=$6 WHERE owner_id=$1 AND scope=$2 AND id=$3`,
      [owner, scope, row.followup_id, day, next!.date, now.toISOString()],
    );
    return;
  }
  // Data única: sem próxima checagem, o assunto se encerra com a data real.
  await tx.query(
    `UPDATE followups SET last_checked_date=$4,next_check_date=COALESCE($5::date,next_check_date),next_check_time=CASE WHEN $5::date IS NULL THEN next_check_time ELSE $6 END,
      status=CASE WHEN $5::date IS NULL THEN 'resolved' ELSE status END,resolved_date=CASE WHEN $5::date IS NULL THEN $4::date ELSE resolved_date END,version=version+1,updated_at=$7 WHERE owner_id=$1 AND scope=$2 AND id=$3`,
    [owner, scope, row.followup_id, day, next?.date ?? null, next?.time ?? null, now.toISOString()],
  );
}
export async function pauseDeletedCheck(
  tx: Transaction,
  owner: string,
  scope: Scope,
  taskId: string,
  now: string,
) {
  await tx.query(
    `UPDATE followups f SET status=CASE WHEN f.status='resolved' THEN 'resolved' ELSE 'paused' END,
      last_checked_date=(SELECT (max(a.created_at) AT TIME ZONE $5::text)::date FROM task_activity a JOIN tasks checked ON checked.id=a.task_id AND checked.owner_id=a.owner_id AND checked.scope=a.scope WHERE checked.followup_id=f.id AND checked.owner_id=f.owner_id AND checked.scope=f.scope AND checked.status='completed' AND checked.deleted_at IS NULL AND a.deleted_at IS NULL AND a.kind='complete'),
      version=f.version+1,updated_at=$4 FROM tasks t WHERE t.owner_id=$1 AND t.scope=$2 AND t.id=$3 AND f.id=t.followup_id AND f.owner_id=t.owner_id AND f.scope=t.scope AND f.deleted_at IS NULL`,
    [owner, scope, taskId, now, await effectiveTimeZoneName(tx, owner)],
  );
  // ACO-03: a pausa por exclusão/cancelamento nunca é silenciosa; o motivo fica visível no acompanhamento.
  if (await followupExt(tx))
    await tx.query(
      "UPDATE followups f SET paused_reason='A checagem foi excluída ou cancelada; escolha retomar, pular ou resolver.' FROM tasks t WHERE t.owner_id=$1 AND t.scope=$2 AND t.id=$3 AND f.id=t.followup_id AND f.owner_id=t.owner_id AND f.scope=t.scope AND f.status='paused' AND f.deleted_at IS NULL",
      [owner, scope, taskId],
    );
}
/** Local scheduler: no inference, elapsed-time completion or retroactive queue. */
export async function reconcileFollowups(
  tx: Transaction,
  owner: string,
  scope: Scope,
  now: Date,
): Promise<number> {
  // Calendário único: dia e descanso vêm só da política salva (fuso + restDays); sem política,
  // nenhum dia é descanso. Gerador automático: exceção manual não autoriza (sem `manual`).
  const policy = await studyPolicy(tx, owner);
  const zone = await effectiveTimeZoneName(tx, owner);
  const day = civilDateInTimeZone(now, zone);
  if (isRestDay(policy, day)) return 0;
  const ext = await followupExt(tx);
  const clock = civilTime(now, zone);
  await tx.query(
    'SELECT revision FROM workspace_revisions WHERE owner_id=$1 AND scope=$2 FOR UPDATE',
    [owner, scope],
  );
  const { rows } = await tx.query<{
    id: string;
    project_id: string | null;
    title: string;
    generation: number;
    original: string;
    source: OperationSource;
    time: string | null;
  }>(
    `SELECT f.id,f.project_id,f.title,f.generation,to_char(f.next_check_date,'YYYY-MM-DD') AS original,f.source,${ext ? 'f.next_check_time' : 'NULL::text'} AS time
     FROM followups f WHERE f.owner_id=$1 AND f.scope=$2 AND f.status='active' AND f.deleted_at IS NULL AND ${ext ? '(f.next_check_date < $3 OR (f.next_check_date = $3 AND (f.next_check_time IS NULL OR f.next_check_time <= $4)))' : 'f.next_check_date <= $3 AND $4::text IS NOT NULL'} AND NOT EXISTS(SELECT 1 FROM projects p WHERE p.id=f.project_id AND p.owner_id=f.owner_id AND p.scope=f.scope AND (p.archived_at IS NOT NULL OR p.deleted_at IS NOT NULL OR p.lifecycle IN ('paused','abandoned','completed')))
     AND NOT EXISTS(SELECT 1 FROM tasks t WHERE t.owner_id=f.owner_id AND t.scope=f.scope AND t.followup_id=f.id AND t.status NOT IN ('completed','cancelled') AND t.archived_at IS NULL AND t.deleted_at IS NULL)
     ORDER BY f.next_check_date,f.id LIMIT 50 FOR UPDATE`,
    [owner, scope, day, clock],
  );
  for (const rule of rows) {
    const taskId = randomUUID(),
      operation = randomUUID(),
      generation = rule.generation + 1;
    const stamp = now.toISOString();
    const revision = (
      await tx.query<{ revision: number }>(
        'UPDATE workspace_revisions SET revision=revision+1 WHERE owner_id=$1 AND scope=$2 RETURNING revision',
        [owner, scope],
      )
    ).rows[0].revision;
    await tx.query(
      `INSERT INTO tasks(id,owner_id,scope,project_id,title,due_date,created_at,updated_at,position,followup_id,followup_occurrence,followup_original_date,due_time)
      VALUES($1,$2,$3,$4,$5,$6,$7,$7,(SELECT count(*) FROM tasks WHERE owner_id=$2 AND scope=$3 AND project_id IS NOT DISTINCT FROM $4::uuid AND deleted_at IS NULL),$8,$9,$10,$11)`,
      [
        taskId,
        owner,
        scope,
        rule.project_id,
        Array.from(`Verificar: ${rule.title}`).slice(0, 180).join(''),
        day,
        stamp,
        rule.id,
        generation,
        rule.original,
        rule.original === day ? rule.time : null,
      ],
    );
    await tx.query(
      'UPDATE followups SET generation=$2,version=version+1,updated_at=$3 WHERE id=$1',
      [rule.id, generation, stamp],
    );
    const hash = createHash('sha256')
      .update(JSON.stringify({ followupId: rule.id, generation, dueDate: day }))
      .digest('hex');
    await tx.query(
      `INSERT INTO command_receipts(owner_id,scope,operation_id,request_hash,command_type,entity_id,revision,created_at,source,actor_id) VALUES($1,$2,$3,$4,'task.create',$5,$6,$7,$8,'automation:followup')`,
      [owner, scope, operation, hash, taskId, revision, stamp, rule.source],
    );
    await tx.query(
      `INSERT INTO domain_events(id,owner_id,scope,operation_id,event_type,entity_id,project_id,revision,occurred_at,source,actor_id) VALUES($1,$2,$3,$4,'task.created',$5,$6,$7,$8,$9,'automation:followup')`,
      [
        randomUUID(),
        owner,
        scope,
        operation,
        taskId,
        rule.project_id,
        revision,
        stamp,
        rule.source,
      ],
    );
    await tx.query(
      `INSERT INTO mutation_audit(owner_id,operation_id,target_type,before_state,after_state) VALUES($1,$2,'task',NULL,$3)`,
      [
        owner,
        operation,
        JSON.stringify({
          id: taskId,
          version: 1,
          followupId: rule.id,
          occurrence: generation,
          originalDate: rule.original,
          dueDate: day,
        }),
      ],
    );
  }
  return rows.length;
}

/**
 * ACO-03: decide a checagem diretamente (verificado, aguardando, lembrar, adiar, pular, pausar, resolver).
 * Uma única transação: tarefa da ocorrência, regra do acompanhamento e histórico. O chamador segura o
 * bloqueio de revisão do espaço. Nunca pausa a série em silêncio: pausar é uma ação explícita.
 */
export async function executeFollowupCheck(
  tx: Transaction,
  owner: string,
  command: FollowupCheckCommand,
  now: string,
  revision: number,
  operationId: string,
): Promise<{ entityId: string; projectId: string | null; eventType: 'followup.checked'; before: unknown; after: unknown }> {
  if (!(await followupExt(tx)))
    throw new DomainError('INVALID_STATE', 'Os acompanhamentos ainda não receberam a atualização do banco (045).');
  const scope = command.scope;
  const rule = (
    await tx.query<{
      id: string;
      project_id: string | null;
      title: string;
      version: number;
      status: string;
      interval_days: number;
      interval_unit: FollowupUnit;
      interval_value: number | null;
      recurrence_mode: FollowupMode;
      next_check_time: string | null;
      next: string;
      generation: number;
    }>(
      `SELECT id,project_id,title,version,status,interval_days,interval_unit,interval_value,recurrence_mode,next_check_time,to_char(next_check_date,'YYYY-MM-DD') AS next,generation FROM followups WHERE owner_id=$1 AND scope=$2 AND id=$3 AND deleted_at IS NULL FOR UPDATE`,
      [owner, scope, command.followupId],
    )
  ).rows[0];
  if (!rule) throw new DomainError('NOT_FOUND', 'Acompanhamento não encontrado neste âmbito.');
  if (rule.version !== command.expectedVersion)
    throw new DomainError('VERSION_CONFLICT', 'O acompanhamento mudou. Revise a versão atual.');
  if (rule.status === 'resolved')
    throw new DomainError('INVALID_STATE', 'Este acompanhamento já foi resolvido.');
  if (rule.status === 'paused' && command.action !== 'resolve')
    throw new DomainError('INVALID_STATE', 'Retome o acompanhamento antes de decidir uma checagem.');
  const zone = await effectiveTimeZoneName(tx, owner);
  const today = civilDateInTimeZone(now, zone);
  const clock = civilTime(now, zone);
  const open = (
    await tx.query<{ id: string; version: number; occurrence: number | null; original: string | null; due: string | null }>(
      `SELECT id,version,followup_occurrence AS occurrence,to_char(followup_original_date,'YYYY-MM-DD') AS original,to_char(due_date,'YYYY-MM-DD') AS due FROM tasks WHERE owner_id=$1 AND scope=$2 AND followup_id=$3 AND status NOT IN ('completed','cancelled') AND archived_at IS NULL AND deleted_at IS NULL FOR UPDATE`,
      [owner, scope, rule.id],
    )
  ).rows[0];
  const until = command.until;
  if (until && until < today)
    throw new DomainError('VALIDATION_ERROR', 'Escolha hoje ou uma data futura.');
  const closeTask = async (kind: 'completed' | 'cancelled', note: string) => {
    if (!open) return;
    await tx.query(
      kind === 'completed'
        ? 'UPDATE tasks SET status=$4,version=version+1,updated_at=$5 WHERE owner_id=$1 AND scope=$2 AND id=$3'
        : 'UPDATE tasks SET status=$4,state_status=$4,state_revision=$6,version=version+1,updated_at=$5 WHERE owner_id=$1 AND scope=$2 AND id=$3',
      kind === 'completed' ? [owner, scope, open.id, kind, now] : [owner, scope, open.id, kind, now, revision],
    );
    if (kind === 'completed')
      await tx.query(
        'INSERT INTO task_activity(id,owner_id,scope,task_id,operation_id,kind,note,created_at,updated_at,recorded_revision) VALUES($1,$2,$3,$4,$5,\'complete\',$6,$7,$7,$8)',
        [randomUUID(), owner, scope, open.id, operationId, note, now, revision],
      );
  };
  const schedule = { mode: rule.recurrence_mode, unit: rule.interval_unit, value: rule.interval_value ?? rule.interval_days };
  const nextOf = (base: 'contact' | 'skip') => {
    const next = nextFollowupCheck({ ...schedule, anchor: { date: rule.next, time: rule.next_check_time }, now: { date: today, time: base === 'contact' || schedule.unit === 'hours' ? clock : null } });
    return next;
  };
  const patch: { status: string; next: string; time: string | null; last: boolean; resolved: boolean; reason: string | null } = {
    status: rule.status,
    next: rule.next,
    time: rule.next_check_time,
    last: false,
    resolved: false,
    reason: null,
  };
  const note = command.note.trim();
  const setNext = (next: { date: string; time: string | null } | null, fallbackRequiresDate: boolean) => {
    if (until) {
      patch.next = until;
      patch.time = command.untilTime;
    } else if (next) {
      patch.next = next.date;
      patch.time = next.time;
    } else if (fallbackRequiresDate)
      throw new DomainError('VALIDATION_ERROR', 'Este acompanhamento é de data única: informe a nova data da checagem.');
  };
  const actual = today;
  switch (command.action) {
    case 'verified':
    case 'waiting': {
      await closeTask('completed', note || (command.action === 'verified' ? 'Verificado.' : 'Ainda aguardando.'));
      const next = nextOf('contact');
      if (!next && !until && command.action === 'verified') {
        patch.status = 'resolved';
        patch.resolved = true;
      } else setNext(next, true);
      patch.last = true;
      break;
    }
    case 'remind_later':
    case 'postpone': {
      if (!open) throw new DomainError('INVALID_STATE', 'Não há checagem aberta para adiar.');
      if (command.action === 'postpone' && !until)
        throw new DomainError('VALIDATION_ERROR', 'Informe a nova data da checagem.');
      const target = until ?? tomorrow(today);
      await tx.query('UPDATE tasks SET due_date=$4,due_time=$5,version=version+1,updated_at=$6 WHERE owner_id=$1 AND scope=$2 AND id=$3', [
        owner, scope, open.id, target, command.untilTime, now,
      ]);
      break;
    }
    case 'skip': {
      if (!open) throw new DomainError('INVALID_STATE', 'Não há checagem aberta para pular.');
      await closeTask('cancelled', note);
      setNext(nextOf('skip'), true);
      break;
    }
    case 'pause': {
      await closeTask('cancelled', note);
      patch.status = 'paused';
      patch.reason = note || 'Pausado por você na checagem.';
      break;
    }
    case 'resolve': {
      await closeTask('completed', note || 'Assunto resolvido.');
      patch.status = 'resolved';
      patch.resolved = true;
      patch.last = true;
      break;
    }
  }
  const taskUntil = command.action === 'remind_later' || command.action === 'postpone' ? (until ?? tomorrow(today)) : null;
  await tx.query(
    `UPDATE followups SET status=$4,next_check_date=$5,next_check_time=$6,last_checked_date=CASE WHEN $7 THEN $9::date ELSE last_checked_date END,
      resolved_date=CASE WHEN $8 THEN $9::date ELSE resolved_date END,paused_reason=$10,version=version+1,updated_at=$11 WHERE owner_id=$1 AND scope=$2 AND id=$3`,
    [owner, scope, rule.id, patch.status, patch.next, patch.time, patch.last, patch.resolved, actual, patch.reason, now],
  );
  await tx.query(
    `INSERT INTO followup_checks(id,owner_id,scope,followup_id,task_id,occurrence,action,scheduled_date,actual_date,until_date,note,operation_id,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
    [randomUUID(), owner, scope, rule.id, open?.id ?? null, open?.occurrence ?? null, command.action, open?.original ?? rule.next, actual, taskUntil ?? (patch.next !== rule.next ? patch.next : null), note, operationId, now],
  );
  return {
    entityId: rule.id,
    projectId: rule.project_id,
    eventType: 'followup.checked',
    before: { id: rule.id, version: rule.version, status: rule.status, nextCheckDate: rule.next, taskId: open?.id ?? null },
    after: { id: rule.id, version: rule.version + 1, status: patch.status, nextCheckDate: patch.next, action: command.action, originalDate: open?.original ?? rule.next, actualDate: actual },
  };
}
function tomorrow(day: string): string {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}
