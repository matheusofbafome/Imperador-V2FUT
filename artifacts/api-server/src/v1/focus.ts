// Item 4 — persistência, leituras e comandos do Pomodoro / Lazer. Contrato: design/v1/Demais ambientes.md
import { randomUUID } from 'node:crypto';
import type {
  DomainEvent,
  FocusActive,
  FocusActivity,
  FocusCommand,
  FocusExecution,
  FocusReport,
  FocusPomodoro,
  FocusReportDay,
  FocusReportProject,
  FocusReportTask,
  FocusSegmentKind,
  OperationSource,
  Scope,
  TimedModality,
} from '@imperador/contracts';
import {
  DomainError,
  addDays,
  confirmGap,
  cycleInfo,
  emptyTotals,
  focusModality,
  reclassifySegment,
  restartCycle,
  splitByCivilDay,
  firstSegment,
  focusGapSeconds,
  focusSegments,
  focusSegmentsFor,
  focusTotals,
  parseCivilDate,
  record,
  switchSegment,
  type StoredSegment,
} from '@imperador/domain';
import { effectiveTimeZoneName, effectiveToday } from './timezone';
import { iso, type Queryable } from './read-model';
import { civil } from './studies-storage';
import type { SubCommandRunner } from './task-subcommand';

type Row = Record<string, unknown>;
const fail = (code: ConstructorParameters<typeof DomainError>[0], message: string): never => {
  throw new DomainError(code, message);
};
const MAX_REPORT_DAYS = 62;
const segmentLabels: Record<string, string> = { focus: 'foco', short_break: 'pausa curta', long_break: 'pausa longa', interruption: 'interrupção', leisure: 'lazer' };

function executionOf(row: Row, now: string): FocusExecution {
  const stored = row.segments as StoredSegment[];
  const lastSignalAt = iso(row.last_signal_at as string | Date);
  const active = row.status === 'active';
  const segments = focusSegments(stored, lastSignalAt, now);
  const open = active ? stored.find((s) => s.endedAt === null) ?? null : null;
  return {
    id: row.id as string,
    scope: row.scope as Scope,
    activity: row.activity as FocusExecution['activity'],
    taskId: (row.task_id as string | null) ?? null,
    label: row.label as string,
    focusMinutes: row.focus_minutes as number,
    breakMinutes: row.break_minutes as number,
    pomodoro: (row.config as FocusPomodoro | null | undefined) ?? null,
    ...cycleInfo(stored, (row.config as FocusPomodoro | null | undefined) ?? null),
    manual: Boolean(row.manual),
    status: row.status as FocusExecution['status'],
    startedAt: iso(row.started_at as string | Date),
    endedAt: row.ended_at ? iso(row.ended_at as string | Date) : null,
    date: civil(row.date)!,
    current: open?.kind ?? null,
    currentStartedAt: open?.startedAt ?? null,
    lastSignalAt,
    gapSeconds: active ? focusGapSeconds(lastSignalAt, now) : 0,
    segments,
    totals: focusTotals(segments),
    version: row.version as number,
  };
}
async function todayOf(tx: Queryable, owner: string, now: Date) {
  return effectiveToday(tx, owner, now);
}
const timezoneOf = async (tx: Queryable, owner: string) => effectiveTimeZoneName(tx, owner);
const bucket = (totals: ReturnType<typeof emptyTotals>, kind: FocusSegmentKind, seconds: number) => {
  if (kind === 'focus') totals.focusSeconds += seconds;
  else if (kind === 'short_break' || kind === 'long_break') totals.breakSeconds += seconds;
  else if (kind === 'interruption') totals.interruptionSeconds += seconds;
  else if (kind === 'leisure') totals.leisureSeconds += seconds;
  else totals.unmeasuredSeconds += seconds;
};
const activeStudy = async (tx: Queryable, owner: string) =>
  (await tx.query("SELECT 1 FROM study_sessions WHERE owner_id=$1 AND status IN ('active','paused','recovery_required') AND deleted_at IS NULL", [owner])).rows.length > 0;
const activeStudyRef = async (tx: Queryable, owner: string) => {
  const row = (await tx.query<{ id: string; version: number; status: 'active' | 'paused' | 'recovery_required' }>("SELECT id, version, status FROM study_sessions WHERE owner_id=$1 AND status IN ('active','paused','recovery_required') AND deleted_at IS NULL", [owner])).rows[0];
  return row ? { id: row.id, version: row.version, status: row.status } : null;
};
const checkDate = (value: unknown, label: string, field = 'date') => {
  const parsed = parseCivilDate(value ?? null, field);
  if (!parsed) throw new DomainError('VALIDATION_ERROR', `${label}: use AAAA-MM-DD.`, { field, retryable: false });
  return parsed;
};

export async function readFocus(tx: Queryable, owner: string, scope: Scope, input: unknown, now: Date): Promise<unknown> {
  const q = record(input, ['view'], ['id', 'from', 'to', 'projectId', 'taskId', 'activity']);
  const nowIso = now.toISOString();
  switch (q.view) {
    case 'active': {
      const row = (await tx.query<Row>("SELECT * FROM focus_executions WHERE owner_id=$1 AND status='active'", [owner])).rows[0];
      // Content never crosses scopes: the other scope only learns that something is running.
      const studyActive = await activeStudy(tx, owner);
      return {
        execution: row && row.scope === scope ? executionOf(row, nowIso) : null,
        focus: row ? { id: row.id as string, scope: row.scope as Scope, version: row.version as number } : null,
        otherScope: Boolean(row && row.scope !== scope),
        studySession: studyActive,
        study: studyActive ? await activeStudyRef(tx, owner) : null,
        // EST-15: no máximo uma execução cronometrada por pessoa; a modalidade resolve do que está ativo.
        modality: studyActive ? 'study' : row && row.scope === scope ? focusModality(row.activity as FocusActivity) : null,
        serverNow: nowIso,
      } satisfies FocusActive;
    }
    case 'execution': {
      if (typeof q.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(q.id)) fail('VALIDATION_ERROR', 'Identificador inválido.');
      const row = (await tx.query<Row>('SELECT * FROM focus_executions WHERE owner_id=$1 AND scope=$2 AND id=$3', [owner, scope, String(q.id).toLowerCase()])).rows[0];
      return row ? executionOf(row, nowIso) : fail('NOT_FOUND', 'Execução não encontrada neste âmbito.');
    }
    case 'report': {
      const today = await todayOf(tx, owner, now);
      const to = q.to === undefined ? today : checkDate(q.to, 'Fim');
      const from = q.from === undefined ? addDays(to, -6) : checkDate(q.from, 'Início');
      if (to < from) fail('VALIDATION_ERROR', 'O fim do período vem antes do início.');
      if (addDays(from, MAX_REPORT_DAYS - 1) < to) fail('VALIDATION_ERROR', `Consulte no máximo ${MAX_REPORT_DAYS} dias por vez.`);
      const filters: string[] = [];
      const params: unknown[] = [owner, scope, from, to, `${addDays(from, -1)}T00:00:00Z`, `${addDays(to, 2)}T00:00:00Z`];
      const uuid = (value: unknown) => (typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value) ? value.toLowerCase() : fail('VALIDATION_ERROR', 'Identificador inválido.'));
      if (q.projectId !== undefined) (params.push(uuid(q.projectId)), filters.push(`AND t.project_id=$${params.length}`));
      if (q.taskId !== undefined) (params.push(uuid(q.taskId)), filters.push(`AND e.task_id=$${params.length}`));
      if (q.activity !== undefined) {
        if (!['task', 'free', 'leisure'].includes(String(q.activity))) fail('VALIDATION_ERROR', 'Tipo de execução inválido.');
        params.push(q.activity);
        filters.push(`AND e.activity=$${params.length}`);
      }
      // Inclui qualquer sessão que cruza o período, mesmo iniciada vários dias antes.
      // As margens UTC só selecionam candidatas; a divisão abaixo usa os dias civis exatos.
      const rows = (
        await tx.query<Row>(
          `SELECT e.*, t.title AS task_title, t.project_id AS task_project, t.estimate_minutes AS task_estimate
           FROM focus_executions e LEFT JOIN tasks t ON t.owner_id=e.owner_id AND t.scope=e.scope AND t.id=e.task_id
           WHERE e.owner_id=$1 AND e.scope=$2 AND e.status='finished'
           AND ((e.manual AND e.date BETWEEN $3::date AND $4::date)
             OR (NOT e.manual AND e.ended_at >= $5::timestamptz AND e.started_at < $6::timestamptz)) ${filters.join(' ')}
           ORDER BY e.started_at DESC`,
          params,
        )
      ).rows;
      const tz = await timezoneOf(tx, owner);
      const dayTotals = new Map<string, ReturnType<typeof emptyTotals>>();
      const dayCount = new Map<string, number>();
      const executions: FocusExecution[] = [];
      const taskSeconds = new Map<string, FocusReportTask>();
      const projectSeconds = new Map<string, number>();
      for (const row of rows) {
        const execution = executionOf(row, nowIso);
        let touched = false;
        const days = new Set<string>();
        let focusInRange = 0;
        for (const segment of execution.segments) {
          if (segment.seconds <= 0) continue;
          const parts = execution.manual
            ? [{ date: execution.date, seconds: segment.seconds }]
            : splitByCivilDay(segment.startedAt, segment.endedAt ?? nowIso, tz);
          for (const part of parts) {
            if (part.date < from || part.date > to) continue;
            touched = true;
            days.add(part.date);
            bucket((dayTotals.get(part.date) ?? dayTotals.set(part.date, emptyTotals()).get(part.date)!), segment.kind, part.seconds);
            if (segment.kind === 'focus') focusInRange += part.seconds;
          }
        }
        if (!touched) continue;
        for (const d of days) dayCount.set(d, (dayCount.get(d) ?? 0) + 1);
        executions.push(execution);
        if (execution.taskId) {
          const entry = taskSeconds.get(execution.taskId) ?? {
            taskId: execution.taskId,
            title: (row.task_title as string | null) ?? execution.label,
            projectId: (row.task_project as string | null) ?? null,
            focusSeconds: 0,
            estimateMinutes: (row.task_estimate as number | null) ?? null,
          };
          entry.focusSeconds += focusInRange;
          taskSeconds.set(execution.taskId, entry);
          if (entry.projectId) projectSeconds.set(entry.projectId, (projectSeconds.get(entry.projectId) ?? 0) + focusInRange);
        }
      }
      const days: FocusReportDay[] = [];
      const totals = emptyTotals();
      for (let day = from; day <= to; day = addDays(day, 1)) {
        const own = dayTotals.get(day) ?? emptyTotals();
        days.push({ date: day, executions: dayCount.get(day) ?? 0, ...own });
        for (const key of Object.keys(totals) as (keyof typeof totals)[]) totals[key] += own[key];
      }
      const byTask: FocusReportTask[] = [...taskSeconds.values()].sort((a, b) => b.focusSeconds - a.focusSeconds);
      const byProject: FocusReportProject[] = [...projectSeconds].map(([projectId, focusSeconds]) => ({ projectId, focusSeconds })).sort((a, b) => b.focusSeconds - a.focusSeconds);
      return { from, to, days, totals, executions, byTask, byProject } satisfies FocusReport;
    }
    default:
      return fail('VALIDATION_ERROR', 'Consulta do Pomodoro desconhecida.');
  }
}

type Result = { entityId: string; projectId: string | null; eventType: DomainEvent['type']; before: unknown; after: unknown };
export async function executeFocus(
  tx: Queryable,
  owner: string,
  command: FocusCommand,
  now: string,
  source: OperationSource,
  sub?: SubCommandRunner,
): Promise<Result> {
  const scope = command.scope;
  const load = async (id: string) =>
    (await tx.query<Row>('SELECT * FROM focus_executions WHERE owner_id=$1 AND scope=$2 AND id=$3 FOR UPDATE', [owner, scope, id])).rows[0] ??
    fail('NOT_FOUND', 'Execução não encontrada neste âmbito.');
  const after = async (id: string) => executionOf(await load(id), now);
  if (command.type === 'focus.record') {
    // FOC-06: tempo lançado à mão; nunca no futuro; não ocupa a execução ativa nem dobra tempo (um único registro).
    const today = await todayOf(tx, owner, new Date(now));
    if (command.date > today) fail('VALIDATION_ERROR', 'Registre somente tempo já realizado.');
    let label = command.label;
    let projectId: string | null = null;
    if (command.taskId) {
      const task = (await tx.query<Row>('SELECT title, project_id FROM tasks WHERE owner_id=$1 AND scope=$2 AND id=$3 AND deleted_at IS NULL', [owner, scope, command.taskId])).rows[0];
      if (!task) fail('NOT_FOUND', 'Tarefa não encontrada neste âmbito.');
      label = label || Array.from(task.title as string).slice(0, 80).join('');
      projectId = (task.project_id as string | null) ?? null;
    }
    const id = randomUUID();
    const startedAt = `${command.date}T12:00:00.000Z`;
    const endedAt = new Date(Date.parse(startedAt) + command.minutes * 60_000).toISOString();
    const segments: StoredSegment[] = [{ kind: firstSegment(command.activity), startedAt, endedAt, note: command.note }];
    await tx.query(
      `INSERT INTO focus_executions(id,owner_id,scope,activity,task_id,label,focus_minutes,break_minutes,status,date,started_at,ended_at,last_signal_at,segments,source,created_at,updated_at,manual)
       VALUES($1,$2,$3,$4,$5,$6,25,5,'finished',$7::date,$8,$9,$10,$11::jsonb,$12,$10,$10,true)`,
      [id, owner, scope, command.activity, command.taskId, label, command.date, startedAt, endedAt, now, JSON.stringify(segments), source],
    );
    return { entityId: id, projectId, eventType: 'focus.recorded', before: null, after: await after(id) };
  }
  if (command.type === 'focus.start') {
    const running = (await tx.query<Row>("SELECT scope FROM focus_executions WHERE owner_id=$1 AND status='active' FOR UPDATE", [owner])).rows[0];
    if (running)
      fail('INVALID_STATE', running.scope === scope ? 'Já há uma execução ativa. Finalize ou descarte antes de começar outra.' : 'Há uma execução ativa em outro âmbito.');
    if (command.endStudy) {
      // EST-15: troca simples de modalidade. O estudo termina pelo próprio comando de Estudos (recibo, evento e
      // auditoria próprios) e o tempo estudado fica; só então a nova execução começa. Uma execução cronometrada por pessoa.
      if (!sub) fail('INVALID_STATE', 'Esta troca precisa do executor de operações.');
      await sub!({ type: 'studySession.finish', scope: 'pessoal', id: command.endStudy.sessionId, expectedVersion: command.endStudy.expectedVersion, note: command.endStudy.note } as never);
    }
    if (await activeStudy(tx, owner)) fail('INVALID_STATE', 'Há uma sessão de estudo em andamento. Finalize-a ou troque de modalidade para iniciar outra execução.');
    let label = command.label;
    let projectId: string | null = null;
    if (command.taskId) {
      const task = (
        await tx.query<Row>('SELECT title, status, archived_at, project_id FROM tasks WHERE owner_id=$1 AND scope=$2 AND id=$3 AND deleted_at IS NULL', [owner, scope, command.taskId])
      ).rows[0];
      if (!task) fail('NOT_FOUND', 'Tarefa não encontrada neste âmbito.');
      if (task.archived_at || task.status === 'completed' || task.status === 'cancelled') fail('INVALID_STATE', 'Escolha uma tarefa aberta.');
      label = label || Array.from(task.title as string).slice(0, 80).join('');
      projectId = (task.project_id as string | null) ?? null;
    }
    const id = randomUUID();
    const date = await todayOf(tx, owner, new Date(now));
    const segments: StoredSegment[] = [{ kind: firstSegment(command.activity), startedAt: now, endedAt: null, note: '' }];
    try {
      await tx.query(
        `INSERT INTO focus_executions(id,owner_id,scope,activity,task_id,label,focus_minutes,break_minutes,status,date,started_at,last_signal_at,segments,source,created_at,updated_at,config)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,'active',$9::date,$10,$10,$11::jsonb,$12,$10,$10,$13::jsonb)`,
        [id, owner, scope, command.activity, command.taskId, label, command.focusMinutes, command.breakMinutes, date, now, JSON.stringify(segments), source, command.pomodoro ? JSON.stringify(command.pomodoro) : null],
      );
    } catch (error) {
      if ((error as { code?: string })?.code === '23505') fail('INVALID_STATE', 'Já há uma execução ativa.');
      throw error;
    }
    return { entityId: id, projectId, eventType: 'focus.started', before: null, after: await after(id) };
  }
  const row = await load(command.executionId);
  const before = executionOf(row, now);
  if (before.version !== command.expectedVersion) fail('VERSION_CONFLICT', 'A execução mudou depois da leitura. Reabra para conferir.');
  if (command.type === 'focus.reclassify') {
    // FOC-05: corrigir o tipo de um trecho (ativo ou já finalizado); a duração nunca muda.
    if (before.status === 'discarded') fail('INVALID_STATE', 'Execução descartada não se corrige.');
    const stored = row.segments as StoredSegment[];
    if (before.status === 'active' && before.gapSeconds > 0) fail('INVALID_STATE', 'Confirme o intervalo sem sinal antes de corrigir.');
    const kinds = focusSegmentsFor(before.activity);
    if (command.to !== 'unmeasured' && !kinds.includes(command.to)) fail('VALIDATION_ERROR', 'Este tipo não existe nesta modalidade.');
    const next = reclassifySegment(stored, command.segmentIndex, command.to, command.note);
    await tx.query('UPDATE focus_executions SET segments=$4::jsonb,version=version+1,source=$5,updated_at=$6 WHERE owner_id=$1 AND scope=$2 AND id=$3', [owner, scope, command.executionId, JSON.stringify(next), source, now]);
    return { entityId: command.executionId, projectId: null, eventType: 'focus.reclassified', before, after: await after(command.executionId) };
  }
  if (before.status !== 'active') fail('INVALID_STATE', 'Esta execução já foi encerrada.');
  const stored = row.segments as StoredSegment[];
  const gap = before.gapSeconds > 0;
  const mustConfirm = () => gap && fail('INVALID_STATE', 'Houve um intervalo sem sinal. Confirme quanto dele conta antes de continuar.');
  let segments = stored,
    status = 'active',
    endedAt: string | null = null,
    eventType: DomainEvent['type'];
  switch (command.type) {
    case 'focus.transition': {
      mustConfirm();
      if (!focusSegmentsFor(before.activity).includes(command.to))
        fail('VALIDATION_ERROR', before.activity === 'leisure' ? 'Lazer alterna só entre lazer e interrupção.' : 'Foco alterna entre foco, pausas e interrupção.');
      if (command.restart) {
        if (before.current !== command.to) fail('VALIDATION_ERROR', 'Reiniciar vale para o ciclo atual: escolha o mesmo tipo.');
        segments = restartCycle(stored, now, command.restart.keepElapsed);
        eventType = 'focus.transitioned';
        break;
      }
      if (before.current === command.to) fail('INVALID_STATE', `Já está em ${segmentLabels[command.to]}. Para recomeçar o ciclo, use reiniciar.`);
      segments = switchSegment(stored, now, command.to, command.note);
      eventType = 'focus.transitioned';
      break;
    }
    case 'focus.heartbeat':
      mustConfirm();
      eventType = 'focus.heartbeat';
      break;
    case 'focus.confirmGap':
      segments = confirmGap(stored, before.lastSignalAt, now, command.countedMinutes, command.note, command.classify ?? 'same');
      eventType = 'focus.gap_confirmed';
      break;
    case 'focus.finish':
      mustConfirm();
      if ((command.completeTask || command.recordProgress) && (before.activity !== 'task' || !before.taskId))
        fail('VALIDATION_ERROR', 'Só uma sessão de foco em tarefa pode concluir a tarefa vinculada ou registrar avanço nela.');
      segments = switchSegment(stored, now, null);
      status = 'finished';
      endedAt = now;
      eventType = 'focus.finished';
      break;
    case 'focus.discard':
      // Discarded executions never count in reports; the stored segments stay as history.
      segments = switchSegment(stored, gap ? before.lastSignalAt : now, null);
      status = 'discarded';
      endedAt = now;
      eventType = 'focus.discarded';
      break;
  }
  await tx.query(
    `UPDATE focus_executions SET segments=$4::jsonb,status=$5,ended_at=$6,last_signal_at=$7,version=version+$9::integer,source=$8,updated_at=$7
     WHERE owner_id=$1 AND scope=$2 AND id=$3`,
    // ARQ-03: o pulso renova só o sinal; não muda a versão, então não invalida ações em outra aba.
    [owner, scope, command.executionId, JSON.stringify(segments), status, endedAt, now, source, command.type === 'focus.heartbeat' ? 0 : 1],
  );
  let completedTask: { taskId: string; operationId: string; activityId: string | null; kind: 'complete' | 'progress' } | null = null;
  let complementFailed: { kind: 'complete' | 'progress'; code: string; message: string } | null = null;
  const complement = command.type === 'focus.finish' ? (command.completeTask ? ({ kind: 'complete', ...command.completeTask } as const) : command.recordProgress ? ({ kind: 'progress', ...command.recordProgress } as const) : null) : null;
  if (complement) {
    // Same command, audit and invariants as the direct task.progress. FOC-04: if the complement fails the temporal
    // fact stays saved (savepoint) and the failure is reported, so the person can retry the task update.
    if (!sub) fail('INVALID_STATE', 'Esta finalização precisa do executor de operações.');
    await tx.query('SAVEPOINT focus_complement');
    try {
      const result = await sub!({ type: 'task.progress', scope, taskId: before.taskId!, expectedVersion: complement.expectedVersion, kind: complement.kind, note: complement.note });
      await tx.query('RELEASE SAVEPOINT focus_complement');
      completedTask = { taskId: before.taskId!, operationId: result.receipt.operationId, activityId: result.receipt.activityId ?? null, kind: complement.kind };
    } catch (error) {
      if (!(error instanceof DomainError)) throw error;
      await tx.query('ROLLBACK TO SAVEPOINT focus_complement');
      await tx.query('RELEASE SAVEPOINT focus_complement');
      complementFailed = { kind: complement.kind, code: error.code, message: error.message };
    }
  }
  const finished = await after(command.executionId);
  return {
    entityId: command.executionId,
    projectId: null,
    eventType: eventType!,
    before,
    after: completedTask ? { ...finished, completedTask } : complementFailed ? { ...finished, complementFailed } : finished,
  };
}
