// F3 — cenários: simular saldo e fluxo por N meses sem gravar lançamentos; salvar, abrir e excluir definições.
import { useState } from 'react';
import type {
  FinanceBook,
  FinanceCurrency,
  FinanceScenario,
  FinanceScenarioAdjustment,
  FinanceScenarioDefinition,
  FinanceScenarioProjection,
} from '@imperador/contracts';
import { Button, CheckboxField, SelectField, TextField } from '@imperador/interface-engine/controls';
import { ImperadorChart } from '@imperador/interface-engine/ImperadorChart';
import '@imperador/interface-engine/chart.css';
import { DataGrid, EmptyState, EngineGrid, SectionHeader, StatBlock, Surface } from '@imperador/interface-engine/primitives';
import { EnvironmentBoundary, useEnvironmentRead } from '../environment-ui';
import { messageOf, request } from '../api';
import { useApp } from '../state';
import { centsText, civilInput, civilLabel, currencyOptions, civilToday, money, monthLabel, moneyInput } from './shared';

type Draft =
  | { key: string; kind: 'categoryCut'; categoryId: string; percent: string }
  | { key: string; kind: 'expense' | 'income'; description: string; amount: string; recurring: boolean; startMonth: string };
const kindLabel = { categoryCut: 'Corte em categoria', expense: 'Nova despesa', income: 'Receita extra' } as const;
let sequence = 0;
const nextKey = () => `ajuste-${++sequence}`;
const thisMonth = () => civilToday().slice(0, 7);

function toDrafts(adjustments: FinanceScenarioAdjustment[]): Draft[] {
  return adjustments.map((a) =>
    a.kind === 'categoryCut'
      ? { key: nextKey(), kind: a.kind, categoryId: a.categoryId, percent: String(a.percent) }
      : { key: nextKey(), kind: a.kind, description: a.description, amount: centsText(a.amountCents), recurring: a.recurring, startMonth: a.startMonth },
  );
}
/** Draft → definition with integer cents (string parsing; never floating point). */
type PlanDraft = { basis: 'cash' | 'accrual'; sensitivity: string; rateCurrency: FinanceCurrency | ''; rate: string; rateDate: string };
const emptyPlan = (): PlanDraft => ({ basis: 'cash', sensitivity: '0', rateCurrency: '', rate: '', rateDate: civilLabel(civilToday()) });
/** "5,40" → 5400000 milionésimos (texto, sem ponto flutuante). */
function rateMicros(raw: string): number | null {
  const m = /^(\d{1,4})(?:[,.](\d{1,6}))?$/.exec(raw.trim());
  if (!m) return null;
  const value = Number(m[1]) * 1_000_000 + Number((m[2] ?? '').padEnd(6, '0'));
  return value >= 1 && value <= 1_000_000_000 ? value : null;
}
function toPlanning(plan: PlanDraft): FinanceScenarioDefinition['planning'] {
  if (!/^\d{1,2}$/.test(plan.sensitivity.trim()) || Number(plan.sensitivity) > 50) throw new Error('Sensibilidade: de 0% a 50%.');
  const exchangeRates: NonNullable<FinanceScenarioDefinition['planning']>['exchangeRates'] = [];
  if (plan.rateCurrency) {
    const micros = rateMicros(plan.rate);
    if (micros === null) throw new Error('Câmbio: informe a taxa, por exemplo 5,40.');
    const declaredOn = civilInput(plan.rateDate);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(declaredOn)) throw new Error('Câmbio: data da taxa em DD/MM/AAAA.');
    exchangeRates.push({ currency: plan.rateCurrency, rateMicros: micros, declaredOn });
  }
  const sensitivityPercent = Number(plan.sensitivity);
  if (plan.basis === 'cash' && !sensitivityPercent && !exchangeRates.length) return undefined;
  return { basis: plan.basis, exchangeRates, sensitivityPercent };
}
function toDefinition(currency: FinanceCurrency, months: string, drafts: Draft[], plan: PlanDraft = emptyPlan()): FinanceScenarioDefinition {
  const horizon = Number(months);
  if (!/^\d{1,3}$/.test(months) || horizon < 1 || horizon > 120) throw new Error('Horizonte: de 1 a 120 meses (até 10 anos).');
  if (plan.rateCurrency === currency) throw new Error('Câmbio: escolha uma moeda diferente da moeda do cenário.');
  const adjustments = drafts.map((d, i): FinanceScenarioAdjustment => {
    const label = `Ajuste ${i + 1}`;
    if (d.kind === 'categoryCut') {
      if (!d.categoryId) throw new Error(`${label}: escolha a categoria.`);
      if (!/^\d{1,3}$/.test(d.percent) || Number(d.percent) < 1 || Number(d.percent) > 100) throw new Error(`${label}: corte de 1% a 100%.`);
      return { kind: 'categoryCut', categoryId: d.categoryId, percent: Number(d.percent) };
    }
    const value = moneyInput(d.amount);
    if (value.cents === null || value.cents === 0) throw new Error(`${label}: ${value.error || 'informe um valor maior que zero.'}`);
    if (!d.description.trim()) throw new Error(`${label}: descreva o ajuste.`);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(d.startMonth)) throw new Error(`${label}: mês inicial no formato AAAA-MM.`);
    return { kind: d.kind, description: d.description.trim(), amountCents: value.cents, recurring: d.recurring, startMonth: d.startMonth };
  });
  const planning = toPlanning(plan);
  return planning ? { currency, months: horizon, adjustments, planning } : { currency, months: horizon, adjustments };
}

export function FinanceScenarios() {
  const { scope, session, save, blocked } = useApp();
  const book = useEnvironmentRead<FinanceBook>(`/api/v1/finance/book?scope=${scope}`);
  const saved = useEnvironmentRead<FinanceScenario[]>(`/api/v1/finance/scenarios?scope=${scope}`);
  const [name, setName] = useState('');
  const [currency, setCurrency] = useState<FinanceCurrency>('EUR');
  const [months, setMonths] = useState('12');
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [plan, setPlan] = useState<PlanDraft>(emptyPlan);
  const [projection, setProjection] = useState<FinanceScenarioProjection | null>(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);
  const expenseCategories = (book.data?.categories ?? []).filter((c) => c.nature === 'expense' && !c.archivedAt);
  const changed = () => {
    setProjection(null);
    setStatus('');
  };
  const update = (key: string, patch: Partial<Draft>) => {
    setDrafts(drafts.map((d) => (d.key === key ? ({ ...d, ...patch } as Draft) : d)));
    changed();
  };
  const add = (kind: Draft['kind']) => {
    setDrafts([
      ...drafts,
      kind === 'categoryCut'
        ? { key: nextKey(), kind, categoryId: '', percent: '10' }
        : { key: nextKey(), kind, description: '', amount: '', recurring: kind === 'expense', startMonth: thisMonth() },
    ]);
    changed();
  };
  const headers = () => ({ 'Content-Type': 'application/json', 'X-CSRF-Token': session!.csrfToken });
  async function simulate() {
    setError('');
    setStatus('');
    let definition: FinanceScenarioDefinition;
    try {
      definition = toDefinition(currency, months, drafts, plan);
    } catch (cause) {
      return setError((cause as Error).message);
    }
    setLoading(true);
    try {
      setProjection(await request<FinanceScenarioProjection>(`/api/v1/finance/scenarios/simulate?scope=${scope}`, { method: 'POST', headers: headers(), body: JSON.stringify(definition) }));
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setLoading(false);
    }
  }
  async function store() {
    setError('');
    let definition: FinanceScenarioDefinition;
    try {
      definition = toDefinition(currency, months, drafts, plan);
      if (!name.trim()) throw new Error('Dê um nome ao cenário para salvar.');
    } catch (cause) {
      return setError((cause as Error).message);
    }
    try {
      if (!(await save({ type: 'financeScenario.create', scope, name: name.trim(), ...definition }, undefined, { quiet: true }))) return;
      setStatus('Cenário salvo. Nenhum lançamento real foi criado.');
      saved.refresh();
    } catch (cause) {
      setError(messageOf(cause));
    }
  }
  async function open(scenario: FinanceScenario) {
    setError('');
    setName(scenario.name);
    setCurrency(scenario.currency);
    setMonths(String(scenario.months));
    setDrafts(toDrafts(scenario.adjustments));
    const rate = scenario.planning?.exchangeRates[0];
    setPlan({
      basis: scenario.planning?.basis ?? 'cash',
      sensitivity: String(scenario.planning?.sensitivityPercent ?? 0),
      rateCurrency: rate?.currency ?? '',
      rate: rate ? (rate.rateMicros / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 6 }) : '',
      rateDate: rate ? civilLabel(rate.declaredOn) : civilLabel(civilToday()),
    });
    setLoading(true);
    try {
      const detail = await request<{ scenario: FinanceScenario; projection: FinanceScenarioProjection }>(`/api/v1/finance/scenarios/${scenario.id}?scope=${scope}`);
      setProjection(detail.projection);
      setStatus(`Cenário “${scenario.name}” aberto com os dados atuais.`);
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setLoading(false);
    }
  }
  async function remove(scenario: FinanceScenario) {
    setError('');
    try {
      if (!(await save({ type: 'financeScenario.delete', scope, scenarioId: scenario.id, expectedVersion: scenario.version }, undefined, { quiet: true }))) return;
      setStatus(`Cenário “${scenario.name}” excluído.`);
      saved.refresh();
    } catch (cause) {
      setError(messageOf(cause));
    }
  }
  const p = projection;
  const last = p?.months[p.months.length - 1];
  const major = (cents: number) => cents / 100; // Só para o eixo do gráfico; a tabela mostra centavos exatos.
  return (
    <div className="finance-stack">
      <Surface label="Simular cenário">
        <SectionHeader
          title="Cenários"
          description="Simule cortes, novas despesas e receitas extras sobre os títulos registrados e a média do extrato importado. Simular não grava nada."
        />
        <div className="record-form">
          <div className="task-plan-row finance-scenario-row">
            <label>
              Nome (para salvar)
              <TextField value={name} maxLength={80} placeholder="Ex.: Corte no lazer" onChange={(event) => setName(event.target.value)} />
            </label>
            <label>
              Moeda
              <SelectField aria-label="Moeda do cenário" value={currency} options={currencyOptions} onValueChange={(value) => { setCurrency(value as FinanceCurrency); changed(); }} />
            </label>
            <label>
              Horizonte (meses, 1 a 120)
              <TextField value={months} inputMode="numeric" maxLength={3} onChange={(event) => { setMonths(event.target.value); changed(); }} />
            </label>
          </div>
          <fieldset className="finance-scenario-adjustment">
            <legend>Premissas do planejamento</legend>
            <div className="task-plan-row finance-scenario-row">
              <label>
                Regime
                <SelectField
                  aria-label="Regime do planejamento"
                  value={plan.basis}
                  options={[
                    { value: 'cash', label: 'Caixa (vencimento)' },
                    { value: 'accrual', label: 'Caixa + competência' },
                  ]}
                  onValueChange={(value) => { setPlan({ ...plan, basis: value as PlanDraft['basis'] }); changed(); }}
                />
              </label>
              <label>
                Sensibilidade (±%, 0 a 50)
                <TextField value={plan.sensitivity} inputMode="numeric" maxLength={2} onChange={(event) => { setPlan({ ...plan, sensitivity: event.target.value }); changed(); }} />
              </label>
              <label>
                Câmbio declarado de
                <SelectField
                  aria-label="Moeda convertida pelo câmbio declarado"
                  value={plan.rateCurrency || 'none'}
                  options={[{ value: 'none', label: 'Sem conversão' }, ...currencyOptions.filter((o) => o.value !== currency)]}
                  onValueChange={(value) => { setPlan({ ...plan, rateCurrency: value === 'none' ? '' : (value as FinanceCurrency) }); changed(); }}
                />
              </label>
              {plan.rateCurrency && (
                <>
                  <label>
                    Taxa (1 {plan.rateCurrency} = ? {currency})
                    <TextField value={plan.rate} inputMode="decimal" placeholder="Ex.: 5,40" onChange={(event) => { setPlan({ ...plan, rate: event.target.value }); changed(); }} />
                  </label>
                  <label>
                    Data da taxa
                    <TextField value={plan.rateDate} inputMode="numeric" placeholder="DD/MM/AAAA" onChange={(event) => { setPlan({ ...plan, rateDate: event.target.value }); changed(); }} />
                  </label>
                </>
              )}
            </div>
            <p className="field-help">A taxa é a que você informar: o Imperador nunca busca câmbio na internet. Sem taxa, outras moedas ficam fora e aparecem como lacuna.</p>
          </fieldset>
          {drafts.map((d, i) => (
            <fieldset key={d.key} className="finance-scenario-adjustment">
              <legend>
                {i + 1}. {kindLabel[d.kind]}
              </legend>
              {d.kind === 'categoryCut' ? (
                <div className="task-plan-row finance-scenario-row">
                  <label>
                    Categoria de despesa
                    <SelectField
                      aria-label={`Categoria do ajuste ${i + 1}`}
                      value={d.categoryId}
                      placeholder={expenseCategories.length ? 'Escolha' : 'Nenhuma categoria de despesa'}
                      options={expenseCategories.map((c) => ({ value: c.id, label: c.name }))}
                      onValueChange={(value) => update(d.key, { categoryId: value })}
                    />
                  </label>
                  <label>
                    Corte (%)
                    <TextField value={d.percent} inputMode="numeric" maxLength={3} onChange={(event) => update(d.key, { percent: event.target.value })} />
                  </label>
                </div>
              ) : (
                <div className="task-plan-row finance-scenario-row">
                  <label>
                    Descrição
                    <TextField value={d.description} maxLength={80} onChange={(event) => update(d.key, { description: event.target.value })} />
                  </label>
                  <label>
                    Valor por ocorrência
                    <TextField value={d.amount} inputMode="decimal" placeholder="0,00" maxLength={18} onChange={(event) => update(d.key, { amount: event.target.value })} />
                  </label>
                  <label>
                    Mês inicial (AAAA-MM)
                    <TextField value={d.startMonth} maxLength={7} onChange={(event) => update(d.key, { startMonth: event.target.value })} />
                  </label>
                </div>
              )}
              <div className="actions">
                {d.kind !== 'categoryCut' && (
                  <CheckboxField label="Repete todo mês a partir do mês inicial" checked={d.recurring} onCheckedChange={(checked) => update(d.key, { recurring: checked === true })} />
                )}
                <Button size="compact" variant="text" onClick={() => { setDrafts(drafts.filter((x) => x.key !== d.key)); changed(); }}>
                  Remover ajuste
                </Button>
              </div>
            </fieldset>
          ))}
          <div className="actions">
            <Button size="compact" disabled={drafts.length >= 20} onClick={() => add('categoryCut')}>
              Corte em categoria
            </Button>
            <Button size="compact" disabled={drafts.length >= 20} onClick={() => add('expense')}>
              Nova despesa
            </Button>
            <Button size="compact" disabled={drafts.length >= 20} onClick={() => add('income')}>
              Receita extra
            </Button>
          </div>
          <div className="actions">
            <Button variant="primary" disabled={loading} onClick={() => void simulate()}>
              {loading ? 'Simulando…' : 'Simular'}
            </Button>
            <Button disabled={blocked({ type: 'financeScenario.create', scope }) || loading} onClick={() => void store()}>
              Salvar cenário
            </Button>
          </div>
          <p className="field-help">Simular não grava nada. Salvar guarda só a definição do cenário; nenhum lançamento é criado.</p>
          {error && <p role="alert">{error}</p>}
          {status && <p role="status">{status}</p>}
        </div>
      </Surface>
      {p && last && (
        <Surface label="Projeção">
          <SectionHeader
            title="Projeção"
            description={`A partir de ${monthLabel(p.startMonth)}. Base = títulos registrados (vencidos entram no 1º mês) + média mensal do extrato importado nos 3 meses anteriores, sem os lançamentos que já casam com títulos.`}
          />
          {(p.notes?.length || p.gaps?.length) ? (
            <div className="finance-assumptions">
              {p.notes?.length ? (
                <div>
                  <h3>Premissas usadas</h3>
                  <ul>
                    {p.notes.map((note) => (
                      <li key={note}>{note}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {p.gaps?.length ? (
                <div>
                  <h3>Lacunas conhecidas</h3>
                  <ul>
                    {p.gaps.map((gap) => (
                      <li key={gap}>{gap}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : null}
          <EngineGrid variant="stats">
            <Surface>
              <StatBlock label="Saldo atual" value={money(p.startBalanceCents, p.currency)} detail="Contas ativas nesta moeda" />
            </Surface>
            <Surface>
              <StatBlock label="Saldo final sem mudanças" value={money(last.baselineBalanceCents, p.currency)} detail={monthLabel(last.month)} />
            </Surface>
            <Surface>
              <StatBlock label="Saldo final no cenário" value={money(last.scenarioBalanceCents, p.currency)} detail={`Diferença ${money(p.endDifferenceCents, p.currency)}`} />
            </Surface>
            <Surface>
              <StatBlock label="Menor saldo no cenário" value={money(p.lowest.balanceCents, p.currency)} detail={monthLabel(p.lowest.month)} />
            </Surface>
          </EngineGrid>
          <ImperadorChart
            labels={p.months.map((m) => monthLabel(m.month))}
            unit={p.currency}
            description={`Saldo projetado por mês em ${p.currency}: sem mudanças e com o cenário. Os mesmos valores estão na tabela.`}
            series={[
              { id: 'base', label: 'Sem mudanças', values: p.months.map((m) => major(m.baselineBalanceCents)), tone: 'muted' },
              { id: 'scenario', label: 'Cenário', values: p.months.map((m) => major(m.scenarioBalanceCents)), tone: 'accent' },
            ]}
          />
          <DataGrid
            caption="Fluxo e saldo projetados por mês"
            rows={p.months}
            rowKey={(row) => row.month}
            columns={[
              { key: 'month', label: 'Mês', render: (row) => monthLabel(row.month) },
              { key: 'in', label: 'Entradas (cenário)', align: 'end', mono: true, render: (row) => money(row.scenarioInCents, p.currency) },
              { key: 'out', label: 'Saídas (cenário)', align: 'end', mono: true, render: (row) => money(row.scenarioOutCents, p.currency) },
              { key: 'base', label: 'Saldo sem mudanças', align: 'end', mono: true, render: (row) => money(row.baselineBalanceCents, p.currency) },
              { key: 'scenario', label: 'Saldo no cenário', align: 'end', mono: true, render: (row) => money(row.scenarioBalanceCents, p.currency) },
              { key: 'diff', label: 'Cenário − base', align: 'end', mono: true, render: (row) => money(row.scenarioBalanceCents - row.baselineBalanceCents, p.currency) },
              ...(p.months[0]?.pessimisticBalanceCents !== undefined
                ? [
                    { key: 'low', label: 'Pessimista', align: 'end' as const, mono: true, render: (row: (typeof p.months)[number]) => money(row.pessimisticBalanceCents ?? null, p.currency) },
                    { key: 'high', label: 'Otimista', align: 'end' as const, mono: true, render: (row: (typeof p.months)[number]) => money(row.optimisticBalanceCents ?? null, p.currency) },
                  ]
                : []),
              ...(p.months[0]?.competence
                ? [{ key: 'competence', label: 'Resultado por competência', align: 'end' as const, mono: true, render: (row: (typeof p.months)[number]) => money(row.competence?.resultCents ?? null, p.currency) }]
                : []),
            ]}
          />
        </Surface>
      )}
      <Surface label="Cenários salvos">
        <SectionHeader title="Cenários salvos" description="Abrir recalcula a projeção com os dados de hoje." />
        <EnvironmentBoundary data={saved.data} error={saved.error} refresh={saved.refresh}>
          {saved.data && saved.data.length === 0 ? (
            <EmptyState title="Nenhum cenário salvo" description="Simule e salve para comparar depois." />
          ) : (
            <DataGrid
              caption="Cenários salvos"
              rows={saved.data ?? []}
              rowKey={(row) => row.id}
              columns={[
                { key: 'name', label: 'Nome', size: 'flex', render: (row) => row.name },
                { key: 'currency', label: 'Moeda', render: (row) => row.currency },
                { key: 'months', label: 'Meses', align: 'end', mono: true, render: (row) => row.months },
                { key: 'adjustments', label: 'Ajustes', align: 'end', mono: true, render: (row) => row.adjustments.length },
                {
                  key: 'actions',
                  label: 'Ações',
                  render: (row) => (
                    <div className="actions">
                      <Button size="compact" disabled={loading} onClick={() => void open(row)}>
                        Abrir
                      </Button>
                      <Button size="compact" variant="text" disabled={blocked({ type: 'financeScenario.delete', scope, scenarioId: row.id })} onClick={() => void remove(row)}>
                        Excluir
                      </Button>
                    </div>
                  ),
                },
              ]}
            />
          )}
        </EnvironmentBoundary>
      </Surface>
    </div>
  );
}
