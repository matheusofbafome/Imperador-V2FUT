import type { Transaction } from '@electric-sql/pglite';
import type { FollowupMode, FollowupUnit } from '@imperador/contracts';
import { DomainError } from '@imperador/domain';
import { followupExt } from './followups';

/**
 * ACO-01/02: grava unidade, valor, modo e horário depois do INSERT/UPDATE legado (que mantém
 * interval_days). Comando antigo (só intervalDays) preserva a configuração já salva quando o número
 * de dias não mudou; se mudou, volta a "dias" simples.
 */
export async function applyFollowupExtras(
  tx: Transaction,
  followupId: string,
  command: {
    intervalDays: number;
    intervalUnit?: FollowupUnit;
    intervalValue?: number;
    recurrenceMode?: FollowupMode;
    nextCheckTime?: string | null;
    status?: string;
  },
  previous: { interval_days: number } | null,
  now: string,
) {
  if (!(await followupExt(tx))) {
    if (command.intervalUnit || command.recurrenceMode || command.nextCheckTime)
      throw new DomainError('INVALID_STATE', 'Os intervalos livres exigem a atualização do banco (045).');
    return;
  }
  const sets: string[] = [];
  const values: unknown[] = [followupId];
  const add = (column: string, value: unknown) => {
    values.push(value);
    sets.push(`${column}=$${values.length}`);
  };
  if (command.intervalUnit) {
    add('interval_unit', command.intervalUnit);
    add('interval_value', command.intervalValue ?? null);
  } else if (!previous || previous.interval_days !== command.intervalDays) {
    add('interval_unit', 'days');
    add('interval_value', null);
  }
  if (command.recurrenceMode) add('recurrence_mode', command.recurrenceMode);
  if (command.nextCheckTime !== undefined) add('next_check_time', command.nextCheckTime);
  if (command.status === 'resolved')
    sets.push("resolved_date=COALESCE(resolved_date,(updated_at AT TIME ZONE 'UTC')::date)");
  if (command.status === 'active' || command.status === 'resolved') sets.push('paused_reason=NULL');
  if (command.status === 'active') sets.push('resolved_date=NULL');
  if (!sets.length) return;
  values.push(now);
  await tx.query(`UPDATE followups SET ${sets.join(',')},updated_at=$${values.length} WHERE id=$1`, values);
}
