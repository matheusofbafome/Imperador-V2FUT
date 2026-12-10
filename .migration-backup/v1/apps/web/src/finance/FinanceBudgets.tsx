// Item 4 — orçamento mensal por categoria e moeda: realizado, comprometido, projeção e margem.
import { useState } from 'react';
import type { FinanceBudgetLine } from '@imperador/contracts';
import { Button, DialogModal, TextField } from '@imperador/interface-engine/controls';
import { DataGrid, EmptyState, SectionHeader, Surface } from '@imperador/interface-engine/primitives';
import { EnvironmentBoundary, useEnvironmentRead } from '../environment-ui';
import { useApp } from '../state';
import { SliceControls, centsText, money, moneyInput, shiftMonth, useFinanceSave, useFinanceSlice } from './shared';

export function Budgets() {
  const { scope } = useApp();
  const { month, currency } = useFinanceSlice();
  const read = useEnvironmentRead<FinanceBudgetLine[]>(`/api/v1/finance/budgets?scope=${scope}&month=${month}&currency=${currency}`);
  const previous = useEnvironmentRead<FinanceBudgetLine[]>(`/api/v1/finance/budgets?scope=${scope}&month=${shiftMonth(month, -1)}&currency=${currency}`);
  const before = (id: string) => previous.data?.find((l) => l.categoryId === id);
  const { run, busy, error, setError } = useFinanceSave();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  // FIN-08: ajuste consciente — mostra de/para e pede confirmação quando o novo valor fica abaixo do que já foi gasto ou comprometido.
  const [pendingChange, setPendingChange] = useState<{ line: FinanceBudgetLine; cents: number } | null>(null);
  async function save(line: FinanceBudgetLine, confirmed = false) {
    const raw = drafts[line.categoryId] ?? (line.budget ? centsText(line.budget.amountCents) : '');
    const value = moneyInput(raw);
    if (value.cents == null) return setError(`${line.categoryName}: ${value.error}`);
    const committedOrSpent = line.realizedCents + line.committedCents;
    if (!confirmed && line.nature === 'expense' && value.cents < committedOrSpent) return setPendingChange({ line, cents: value.cents });
    setPendingChange(null);
    const result = await run({ type: 'financeBudget.save', scope, categoryId: line.categoryId, month, currency, amountCents: value.cents, expectedVersion: line.budget?.version ?? 0 });
    if (result) setDrafts(({ [line.categoryId]: _, ...rest }) => rest);
  }
  const copyable = (read.data ?? []).filter((l) => !l.budget && before(l.categoryId)?.budget);
  async function copyPrevious() {
    for (const line of copyable) {
      const old = before(line.categoryId)!.budget!;
      if (!(await run({ type: 'financeBudget.save', scope, categoryId: line.categoryId, month, currency, amountCents: old.amountCents, expectedVersion: 0 }))) return;
    }
    read.refresh();
  }
  return (
    <Surface label="Orçamento">
      <SectionHeader
        title="Orçamento do mês"
        description="Despesas têm limite; receitas, meta. Realizado usa a data efetiva das baixas; comprometido, o restante dos títulos que vencem no mês. Vazio é “Não definido”, diferente de zero."
        actions={
          <div className="actions">
            <Button size="compact" variant="secondary" disabled={busy || !copyable.length} onClick={() => void copyPrevious()}>
              Copiar do mês anterior ({copyable.length})
            </Button>
            <SliceControls />
          </div>
        }
      />
      <EnvironmentBoundary data={read.data} error={read.error} refresh={read.refresh}>
        {read.data && read.data.length === 0 ? (
          <EmptyState title="Nenhuma categoria" description="Cadastre categorias para definir limites e metas." />
        ) : (
          <DataGrid
            caption={`Orçamento em ${currency}`}
            rows={read.data ?? []}
            rowKey={(row) => row.categoryId}
            columns={[
              { key: 'cat', label: 'Categoria', size: 'flex', render: (row) => `${row.categoryName} · ${row.nature === 'expense' ? 'limite' : 'meta'}` },
              {
                key: 'budget',
                label: 'Valor',
                render: (row) => (
                  <div className="finance-budget-input">
                    <TextField
                      aria-label={`Valor para ${row.categoryName}`}
                      size="compact"
                      inputMode="decimal"
                      placeholder="Não definido"
                      maxLength={18}
                      value={drafts[row.categoryId] ?? (row.budget ? centsText(row.budget.amountCents) : '')}
                      onChange={(event) => setDrafts({ ...drafts, [row.categoryId]: event.target.value })}
                    />
                    <Button size="compact" variant="secondary" disabled={busy || drafts[row.categoryId] === undefined} onClick={() => void save(row)}>
                      Salvar
                    </Button>
                    {row.budget && (
                      <Button size="compact" variant="text" disabled={busy} aria-label={`Remover orçamento de ${row.categoryName}`} onClick={() => void run({ type: 'financeBudget.delete', scope, budgetId: row.budget!.id, expectedVersion: row.budget!.version })}>
                        Remover
                      </Button>
                    )}
                  </div>
                ),
              },
              { key: 'real', label: 'Realizado', align: 'end', mono: true, render: (row) => money(row.realizedCents, currency) },
              { key: 'comm', label: 'Comprometido', align: 'end', mono: true, render: (row) => money(row.committedCents, currency) },
              { key: 'proj', label: 'Projeção', align: 'end', mono: true, render: (row) => money(row.projectedCents, currency) },
              { key: 'avail', label: 'Disponível', align: 'end', mono: true, render: (row) => money(row.availableCents ?? null, currency) },
              { key: 'excess', label: 'Excesso', align: 'end', mono: true, render: (row) => (row.excessCents ? money(row.excessCents, currency) : '—') },
              { key: 'prev', label: 'Mês anterior', align: 'end', mono: true, render: (row) => (previous.data ? money(before(row.categoryId)?.realizedCents ?? 0, currency) : '…') },
              { key: 'margin', label: 'Margem', align: 'end', mono: true, render: (row) => money(row.marginCents, currency) },
            ]}
          />
        )}
      </EnvironmentBoundary>
      {error && <p role="alert">{error}</p>}
      <DialogModal
        open={pendingChange !== null}
        onOpenChange={(open) => !open && setPendingChange(null)}
        title="Confirmar ajuste do orçamento"
        description={pendingChange ? `${pendingChange.line.categoryName}: de ${pendingChange.line.budget ? money(pendingChange.line.budget.amountCents, currency) : 'Não definido'} para ${money(pendingChange.cents, currency)}. Já há ${money(pendingChange.line.realizedCents, currency)} realizados e ${money(pendingChange.line.committedCents, currency)} comprometidos: o novo limite ficará ${money(pendingChange.line.realizedCents + pendingChange.line.committedCents - pendingChange.cents, currency)} abaixo do previsto e o excesso aparecerá na revisão. Isso não altera nenhum lançamento.` : ''}
      >
        <div className="form-actions">
          <Button variant="primary" disabled={busy} onClick={() => pendingChange && void save(pendingChange.line, true)}>
            Confirmar ajuste
          </Button>
          <Button variant="text" onClick={() => setPendingChange(null)}>
            Manter como estava
          </Button>
        </div>
      </DialogModal>
    </Surface>
  );
}
