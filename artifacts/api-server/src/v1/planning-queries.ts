// ACO/CEN/CAL — leituras de planejamento (somente leitura, sem efeito colateral).
// Uma porta única (`queryPlanning`) para o histórico de checagens, compromissos, conflitos e proposta do dia.
import type { FollowupCheckRecord, Scope } from '@imperador/contracts';
import { DomainError, parseCivilDate, parseId } from '@imperador/domain';
import { iso, type Queryable } from './read-model';
import { followupExt } from './followups';
import { readAllCalendarEvents, readCalendarEventById, readCalendarEvents, readIcsPreview } from './calendar-events';
import { listDayPlanBatches, readPlanProposal } from './day-plan';

type Row = Record<string, unknown>;
const object = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new DomainError('VALIDATION_ERROR', 'Pedido de consulta inválido.');
  return value as Record<string, unknown>;
};

export async function readFollowupChecks(
  tx: Queryable,
  owner: string,
  scope: Scope,
  followupId: string,
): Promise<FollowupCheckRecord[]> {
  if (!(await followupExt(tx as never))) return [];
  const rows = (
    await tx.query<Row>(
      `SELECT id,followup_id,task_id,occurrence,action,to_char(scheduled_date,'YYYY-MM-DD') AS scheduled_date,to_char(actual_date,'YYYY-MM-DD') AS actual_date,to_char(until_date,'YYYY-MM-DD') AS until_date,note,created_at
       FROM followup_checks WHERE owner_id=$1 AND scope=$2 AND followup_id=$3 ORDER BY created_at DESC,id DESC LIMIT 200`,
      [owner, scope, followupId],
    )
  ).rows;
  return rows.map((row) => ({
    id: row.id as string,
    followupId: row.followup_id as string,
    taskId: (row.task_id as string | null) ?? null,
    occurrence: (row.occurrence as number | null) ?? null,
    action: row.action as FollowupCheckRecord['action'],
    scheduledDate: (row.scheduled_date as string | null) ?? null,
    actualDate: row.actual_date as string,
    untilDate: (row.until_date as string | null) ?? null,
    note: row.note as string,
    createdAt: iso(row.created_at as string | Date),
  }));
}

export async function queryPlanning(
  tx: Queryable,
  owner: string,
  scope: Scope,
  input: unknown,
  _now: Date,
): Promise<unknown> {
  const request = object(input);
  if (request.kind === 'followupChecks')
    return readFollowupChecks(tx, owner, scope, parseId(request.followupId, 'Acompanhamento'));
  if (request.kind === 'calendarEvents') {
    if (request.from == null && request.to == null) {
      return readAllCalendarEvents(tx, owner, scope, request.includeRemoved === true);
    }
    const from = parseCivilDate(request.from ?? null),
      to = parseCivilDate(request.to ?? null);
    if (!from || !to || to < from) throw new DomainError('VALIDATION_ERROR', 'Informe o período.');
    return readCalendarEvents(tx, owner, scope, from, to, request.includeRemoved === true);
  }
  if (request.kind === 'calendarEventById') {
    return readCalendarEventById(tx, owner, scope, parseId(request.eventId, 'Compromisso'));
  }
  if (request.kind === 'icsPreview') {
    if (typeof request.content !== 'string' || !request.content.includes('BEGIN:VCALENDAR') || request.content.length > 1_000_000)
      throw new DomainError('VALIDATION_ERROR', 'Informe o conteúdo ICS (até 1 MB).');
    return readIcsPreview(tx, owner, scope, request.content);
  }
  if (request.kind === 'proposal') {
    const from = parseCivilDate(request.from ?? null),
      to = parseCivilDate(request.to ?? null);
    if (!from || !to) throw new DomainError('VALIDATION_ERROR', 'Informe o período da proposta.');
    const taskIds = Array.isArray(request.taskIds) ? request.taskIds.map((id) => parseId(id, 'Tarefa')) : null;
    return readPlanProposal(tx, owner, scope, { from, to, taskIds }, _now);
  }
  // CEN-07: histórico de replanejamentos (aplicados e desfeitos), do mais recente para o mais antigo.
  if (request.kind === 'replans') return listDayPlanBatches(tx, owner, scope);
  throw new DomainError('VALIDATION_ERROR', 'Consulta de planejamento desconhecida.');
}
