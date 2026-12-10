import type { Transaction } from '@electric-sql/pglite';
import type { FollowupMode, FollowupUnit } from '@imperador/contracts';
import { DomainError } from '@imperador/domain';
import { followupExt } from './followups';

export async function followupContextReady(tx: Pick<Transaction, 'query'>): Promise<boolean> {
  const { rows } = await tx.query(
    "SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('public.followups') AND attname = 'responsible' AND NOT attisdropped",
  );
  return rows.length > 0;
}

/**
 * ACO-01/02 + V2: grava unidade, valor, modo, horário, responsável, contato e próximo passo depois do
 * INSERT/UPDATE legado (que mantém interval_days). Comando antigo (só intervalDays) preserva a
 * configuração já salva quando o número de dias não mudou; se mudou, volta a "dias" simples.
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
    responsible?: string;
    contact?: string;
    nextStep?: string;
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
  if (await followupContextReady(tx)) {
    if (command.responsible !== undefined) add('responsible', command.responsible);
    if (command.contact !== undefined) add('contact', command.contact);
    if (command.nextStep !== undefined) add('next_step', command.nextStep);
  }
  if (command.status === 'resolved')
    sets.push("resolved_date=COALESCE(resolved_date,(updated_at AT TIME ZONE 'UTC')::date)");
  if (command.status === 'active' || command.status === 'resolved') sets.push('paused_reason=NULL');
  if (command.status === 'active') sets.push('resolved_date=NULL');
  if (!sets.length) return;
  values.push(now);
  await tx.query(`UPDATE followups SET ${sets.join(',')},updated_at=$${values.length} WHERE id=$1`, values);
}
