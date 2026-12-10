// Item 4 — utilitários das telas do Financeiro (uma verdade: lê /api/v1/finance).
import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import type { Command, FinanceCurrency, FinanceObligation, FinanceObligationStatus } from '@imperador/contracts';
import { formatCents, parseMoneyText } from '@imperador/domain';
import { Button, SelectField } from '@imperador/interface-engine/controls';
import { messageOf } from '../api';
import { useApp } from '../state';
import { useActionLock } from '../action-lock';

export const currencyOptions = [
  { value: 'EUR', label: 'EUR — euro' },
  { value: 'BRL', label: 'BRL — real' },
  { value: 'USD', label: 'USD — dólar' },
];
export const statusLabels: Record<FinanceObligationStatus, string> = {
  open: 'Aberto',
  partial: 'Parcial',
  overdue: 'Atrasado',
  settled: 'Liquidado',
  cancelled: 'Cancelado',
};
/** FIN-09: vencida e parcialmente paga ao mesmo tempo aparecem juntas (o status único do API prioriza o atraso). */
export const obligationStatusText = (o: Pick<FinanceObligation, 'status' | 'settledCents' | 'remainingCents'>) =>
  o.status === 'overdue' && o.settledCents > 0 && o.remainingCents > 0 ? 'Vencida e parcialmente paga' : statusLabels[o.status];
export const money = (value: number | null, currency: FinanceCurrency) =>
  value == null ? 'Não definido' : formatCents(value, currency);
export const civilLabel = (value: string) => value.split('-').reverse().join('/');
export const civilInput = (value: string) => {
  const clean = value.trim();
  return /^\d{2}\/\d{2}\/\d{4}$/.test(clean) ? clean.split('/').reverse().join('-') : clean;
};
/** Text → integer cents by string parsing; returns null and an error message when invalid. */
export function moneyInput(raw: string, signed = false): { cents: number | null; error: string } {
  try {
    return { cents: parseMoneyText(raw, { signed }), error: '' };
  } catch (error) {
    return { cents: null, error: messageOf(error) };
  }
}
export const centsText = (cents: number) =>
  `${cents < 0 ? '-' : ''}${Math.floor(Math.abs(cents) / 100)},${String(Math.abs(cents) % 100).padStart(2, '0')}`;
export { civilToday } from '../settings/preferences';
import { civilToday } from '../settings/preferences';

/** Month and currency live in the URL so returning keeps the slice. */
export function useFinanceSlice() {
  const [params, setParams] = useSearchParams();
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(params.get('mes') ?? '') ? params.get('mes')! : civilToday().slice(0, 7);
  const currency = (['EUR', 'BRL', 'USD'].includes(params.get('moeda') ?? '') ? params.get('moeda') : 'EUR') as FinanceCurrency;
  const set = (patch: { mes?: string; moeda?: string }) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) if (v) next.set(k, v);
    setParams(next, { replace: true });
  };
  return { month, currency, set, query: `mes=${month}&moeda=${currency}` };
}
export function shiftMonth(month: string, amount: number) {
  const [y, m] = month.split('-').map(Number);
  const index = y * 12 + (m - 1) + amount;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}
export function monthLabel(month: string) {
  const label = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T12:00:00Z`));
  return label.charAt(0).toLocaleUpperCase('pt-BR') + label.slice(1);
}
export function SliceControls({ withCurrency = true }: { withCurrency?: boolean }) {
  const { month, currency, set } = useFinanceSlice();
  return (
    <div className="actions finance-slice">
      <Button size="compact" aria-label="Mês anterior" onClick={() => set({ mes: shiftMonth(month, -1) })}>
        <ChevronLeft size={16} strokeWidth={1.5} aria-hidden />
      </Button>
      <span className="finance-month" aria-live="polite">
        {monthLabel(month)}
      </span>
      <Button size="compact" aria-label="Próximo mês" onClick={() => set({ mes: shiftMonth(month, 1) })}>
        <ChevronRight size={16} strokeWidth={1.5} aria-hidden />
      </Button>
      {withCurrency && (
        <SelectField
          aria-label="Moeda"
          size="compact"
          value={currency}
          options={currencyOptions.map((o) => ({ value: o.value, label: o.value }))}
          onValueChange={(value) => set({ moeda: value })}
        />
      )}
    </div>
  );
}
/** Runs a finance command through the shared executor and keeps the error next to the form. */
export function useFinanceSave() {
  const { save } = useApp();
  const { busy, track } = useActionLock(); // ARQ-01: só esta tela espera a própria gravação
  const [error, setError] = useState('');
  async function run(command: Command) {
    setError('');
    try {
      return await track(() => save(command));
    } catch (cause) {
      setError(messageOf(cause));
      return null;
    }
  }
  return { run, busy, error, setError };
}
