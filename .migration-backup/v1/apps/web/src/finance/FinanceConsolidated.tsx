// FIN-10 — visão consolidada: converte cada moeda para a moeda-base só com cotação observada em transferência real
// ou informada pela pessoa; sem cotação, a moeda fica separada e o total não é calculado. Nada é buscado na internet.
import { useState } from 'react';
import type { FinanceCurrency, FinanceOverview } from '@imperador/contracts';
import { convertCents, invertRateMicros, parseRateMicros } from '@imperador/domain';
import { SelectField, TextField } from '@imperador/interface-engine/controls';
import { DataGrid, SectionHeader, Surface } from '@imperador/interface-engine/primitives';
import { civilLabel, civilToday, currencyOptions, money } from './shared';

const microsText = (value: number) => `${Math.floor(value / 1_000_000)},${String(value % 1_000_000).padStart(6, '0').replace(/0+$/, '') || '0'}`;

export function Consolidated({ overview }: { overview: FinanceOverview }) {
  const currencies = overview.totals.map((t) => t.currency);
  const [base, setBase] = useState<FinanceCurrency>(currencies[0] ?? 'EUR');
  const [typed, setTyped] = useState<Record<string, string>>({});
  if (currencies.length < 2) return null;
  const rates = overview.rates ?? [];
  const today = civilToday();
  const lines = overview.totals.map((t) => {
    if (t.currency === base) return { currency: t.currency, balance: t.balanceCents, rate: 1_000_000 as number | null, origin: 'Moeda-base', date: null as string | null, error: '' };
    const declared = (typed[t.currency] ?? '').trim();
    if (declared) {
      const rate = parseRateMicros(declared);
      return { currency: t.currency, balance: t.balanceCents, rate, origin: 'Informada por você', date: today, error: rate ? '' : 'Use o formato 5,50 (até 6 casas).' };
    }
    const direct = rates.find((r) => r.fromCurrency === t.currency && r.toCurrency === base);
    if (direct) return { currency: t.currency, balance: t.balanceCents, rate: direct.rateMicros, origin: 'Transferência real', date: direct.date, error: '' };
    const opposite = rates.find((r) => r.fromCurrency === base && r.toCurrency === t.currency);
    const inverse = opposite ? invertRateMicros(opposite.rateMicros) : null;
    if (opposite && inverse) return { currency: t.currency, balance: t.balanceCents, rate: inverse, origin: 'Inversa de transferência real', date: opposite.date, error: '' };
    return { currency: t.currency, balance: t.balanceCents, rate: null, origin: 'Sem cotação', date: null, error: '' };
  });
  const converted = lines.map((l) => (l.rate ? convertCents(l.balance, l.rate) : null));
  const complete = converted.every((c) => c !== null);
  return (
    <Surface label="Visão consolidada">
      <SectionHeader
        title="Visão consolidada do saldo"
        description="Converte só com cotação de uma transferência real ou informada por você. Sem cotação, a moeda fica de fora do total: nenhuma taxa é inventada ou buscada."
      />
      <label className="finance-window-field">
        Moeda-base
        <SelectField aria-label="Moeda-base" value={base} options={currencyOptions.filter((o) => currencies.includes(o.value as FinanceCurrency))} onValueChange={(value) => setBase(value as FinanceCurrency)} />
      </label>
      <DataGrid
        caption={`Saldo registrado em ${base}`}
        rows={lines}
        rowKey={(row) => row.currency}
        columns={[
          { key: 'currency', label: 'Moeda', mono: true, render: (row) => row.currency },
          { key: 'balance', label: 'Saldo na moeda', align: 'end', mono: true, render: (row) => money(row.balance, row.currency) },
          {
            key: 'rate',
            label: `Cotação (1 moeda = ? ${base})`,
            render: (row) =>
              row.currency === base ? (
                '—'
              ) : (
                <div>
                  <TextField
                    aria-label={`Cotação de ${row.currency} para ${base}`}
                    size="compact"
                    inputMode="decimal"
                    placeholder={row.rate && !typed[row.currency] ? microsText(row.rate) : 'Informar'}
                    maxLength={14}
                    value={typed[row.currency] ?? ''}
                    onChange={(event) => setTyped({ ...typed, [row.currency]: event.target.value })}
                  />
                  {row.error && <small role="alert">{row.error}</small>}
                </div>
              ),
          },
          { key: 'origin', label: 'Origem da cotação', render: (row) => row.origin },
          { key: 'date', label: 'Data de referência', mono: true, render: (row) => (row.date ? civilLabel(row.date) : '—') },
          { key: 'converted', label: `Em ${base}`, align: 'end', mono: true, render: (row) => { const c = converted[lines.indexOf(row)]; return c === null ? 'Sem cotação' : money(c, base); } },
        ]}
      />
      <p role="status">
        {complete
          ? `Total em ${base}: ${money(converted.reduce<number>((s, c) => s + (c ?? 0), 0), base)} (moeda-base ${base}; cotações e datas acima).`
          : 'Total indisponível: falta cotação para pelo menos uma moeda. Informe a taxa ou registre uma transferência entre as moedas.'}
      </p>
    </Surface>
  );
}
