// Item 4 — títulos a pagar/receber: lista, novo lançamento (avulso/fixo/parcelado), detalhe com baixa e estorno.
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type {
  FinanceBook,
  FinanceCurrency,
  FinanceDirection,
  FinanceMovement,
  FinanceObligation,
  FinanceSeries,
  FinanceSeriesMode,
  FinanceSeriesPreviewItem,
} from '@imperador/contracts';
import { Button, CheckboxField, DialogModal, Disclosure, SelectField, TabGroup, TextField } from '@imperador/interface-engine/controls';
import { DataGrid, EmptyState, SectionHeader, Surface } from '@imperador/interface-engine/primitives';
import { EnvironmentBoundary, useEnvironmentRead } from '../environment-ui';
import { messageOf, request } from '../api';
import { useApp } from '../state';
import {
  SliceControls,
  centsText,
  civilInput,
  civilLabel,
  currencyOptions,
  civilToday,
  money,
  moneyInput,
  obligationStatusText,
  useFinanceSave,
  useFinanceSlice,
} from './shared';

export function Obligations() {
  const { scope } = useApp();
  const { month, currency, query } = useFinanceSlice();
  const [direction, setDirection] = useState<FinanceDirection>('pay');
  const read = useEnvironmentRead<FinanceObligation[]>(`/api/v1/finance/obligations?scope=${scope}&month=${month}&currency=${currency}&direction=${direction}`);
  return (
    <Surface label="Pagar e receber">
      <SectionHeader
        title={direction === 'pay' ? 'A pagar' : 'A receber'}
        description="Títulos pelo vencimento do mês. A situação deriva do restante e da data; vencimento sozinho nunca liquida."
        actions={
          <div className="actions">
            <SliceControls />
            <Button asChild variant="primary" size="compact">
              <Link to={`/financeiro/titulos/novo?${query}`}>Novo lançamento</Link>
            </Button>
          </div>
        }
      />
      <TabGroup<FinanceDirection>
        label="Natureza"
        value={direction}
        options={[
          { value: 'pay', label: 'Pagar' },
          { value: 'receive', label: 'Receber' },
        ]}
        onValueChange={setDirection}
      >
        <EnvironmentBoundary data={read.data} error={read.error} refresh={read.refresh}>
          {read.data && read.data.length === 0 ? (
            <EmptyState title="Nenhum título neste recorte" description="Troque o mês, a moeda ou registre um lançamento." />
          ) : (
            <DataGrid
              caption="Títulos do recorte"
              rows={read.data ?? []}
              rowKey={(row) => row.id}
              columns={[
                { key: 'due', label: 'Vencimento', mono: true, render: (row) => civilLabel(row.dueDate) },
                {
                  key: 'title',
                  label: 'Descrição',
                  size: 'flex',
                  render: (row) => (
                    <Link to={`/financeiro/titulos/${row.id}?${query}`}>
                      {row.description}
                      {row.position ? ` (${row.position}/${row.count})` : ''}
                    </Link>
                  ),
                },
                { key: 'status', label: 'Situação', render: (row) => obligationStatusText(row) },
                { key: 'total', label: 'Total', align: 'end', mono: true, render: (row) => money(row.amountCents, row.currency) },
                { key: 'rest', label: 'Restante', align: 'end', mono: true, render: (row) => money(row.remainingCents, row.currency) },
              ]}
            />
          )}
        </EnvironmentBoundary>
      </TabGroup>
    </Surface>
  );
}

type Kind = 'single' | FinanceSeriesMode;
export function ObligationEditor() {
  const { scope, state, session } = useApp();
  const navigate = useNavigate();
  const { currency: sliceCurrency, query } = useFinanceSlice();
  const book = useEnvironmentRead<FinanceBook>(`/api/v1/finance/book?scope=${scope}`);
  const { run, busy, error, setError } = useFinanceSave();
  const [direction, setDirection] = useState<FinanceDirection>('pay');
  const [kind, setKind] = useState<Kind>('single');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState<FinanceCurrency>(sliceCurrency);
  const [due, setDue] = useState('');
  const [count, setCount] = useState(kind === 'monthly' ? '12' : '3');
  const [categoryId, setCategoryId] = useState('');
  const [competence, setCompetence] = useState('');
  const [projects, setProjects] = useState<string[]>([]);
  const [preview, setPreview] = useState<FinanceSeriesPreviewItem[] | null>(null);
  const nature = direction === 'pay' ? 'expense' : 'income';
  const categories = (book.data?.categories ?? []).filter((c) => c.nature === nature && !c.archivedAt);
  const projectOptions = (state?.projects ?? []).filter((p) => !p.archivedAt);
  function draft() {
    const value = moneyInput(amount);
    if (value.cents == null) throw new Error(value.error);
    const firstDue = civilInput(due);
    if (!categoryId) throw new Error(direction === 'pay' ? 'Escolha uma categoria de despesa.' : 'Escolha uma categoria de receita.');
    const n = Number(count);
    return { cents: value.cents, firstDue, n };
  }
  async function loadPreview() {
    setError('');
    setPreview(null);
    try {
      const d = draft();
      setPreview(
        await request<FinanceSeriesPreviewItem[]>(`/api/v1/finance/series/preview?scope=${scope}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session!.csrfToken },
          body: JSON.stringify({
            mode: kind,
            monthlyCents: kind === 'monthly' ? d.cents : null,
            totalCents: kind === 'installments' ? d.cents : null,
            count: d.n,
            firstDueDate: d.firstDue,
          }),
        }),
      );
    } catch (cause) {
      setError(cause instanceof Error && !('status' in cause) ? cause.message : messageOf(cause));
    }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    let d;
    try {
      d = draft();
    } catch (cause) {
      return setError((cause as Error).message);
    }
    if (kind !== 'single' && !preview) return setError('Confira a prévia das ocorrências antes de salvar.');
    const result =
      kind === 'single'
        ? await run({ type: 'financeObligation.create', scope, direction, currency, description, amountCents: d.cents, dueDate: d.firstDue, competence: competence.trim() || null, categoryId, projectIds: projects })
        : await run({
            type: 'financeSeries.create',
            scope,
            mode: kind,
            direction,
            description,
            currency,
            monthlyCents: kind === 'monthly' ? d.cents : null,
            totalCents: kind === 'installments' ? d.cents : null,
            count: d.n,
            firstDueDate: d.firstDue,
            categoryId,
            projectIds: projects,
          });
    if (result)
      navigate(kind === 'single' ? `/financeiro/titulos/${result.receipt.entityId}?${query}` : `/financeiro/titulos?${query}`);
  }
  const reset = () => setPreview(null);
  return (
    <Surface label="Novo lançamento">
      <SectionHeader title="Novo lançamento" description="Salvar gera apenas títulos previstos: nenhuma baixa, movimento ou mudança de saldo." />
      <form className="record-form" onSubmit={(event) => void submit(event)}>
        <div className="task-plan-row">
          <label>
            Natureza
            <SelectField
              aria-label="Natureza"
              value={direction}
              options={[
                { value: 'pay', label: 'Despesa (pagar)' },
                { value: 'receive', label: 'Receita (receber)' },
              ]}
              onValueChange={(value) => {
                setDirection(value as FinanceDirection);
                setCategoryId('');
                reset();
              }}
            />
          </label>
          <label>
            Tipo
            <SelectField
              aria-label="Tipo"
              value={kind}
              options={[
                { value: 'single', label: 'Avulso' },
                { value: 'monthly', label: 'Fixo mensal' },
                { value: 'installments', label: 'Parcelado' },
              ]}
              onValueChange={(value) => {
                setKind(value as Kind);
                setCount(value === 'monthly' ? '12' : '3');
                reset();
              }}
            />
          </label>
        </div>
        <label>
          Descrição
          <TextField value={description} maxLength={140} required onChange={(event) => setDescription(event.target.value)} />
        </label>
        <div className="task-plan-row finance-money-row" data-series={kind !== 'single'}>
          <label>
            {kind === 'monthly' ? 'Valor por mês' : kind === 'installments' ? 'Valor total' : 'Valor'}
            <TextField value={amount} inputMode="decimal" placeholder="0,00" maxLength={18} required onChange={(event) => { setAmount(event.target.value); reset(); }} />
          </label>
          <label>
            Moeda
            <SelectField aria-label="Moeda" value={currency} options={currencyOptions} onValueChange={(value) => setCurrency(value as FinanceCurrency)} />
          </label>
          <label>
            {kind === 'single' ? 'Vencimento' : 'Primeiro vencimento'}
            <TextField value={due} placeholder="dd/mm/aaaa" maxLength={10} required onChange={(event) => { setDue(event.target.value); reset(); }} />
          </label>
          {kind !== 'single' && (
            <label>
              {kind === 'monthly' ? 'Quantidade de meses (1 a 120)' : 'Parcelas (1 a 120)'}
              <TextField value={count} inputMode="numeric" maxLength={3} required onChange={(event) => { setCount(event.target.value); reset(); }} />
            </label>
          )}
        </div>
        <label>
          Categoria
          <SelectField
            aria-label="Categoria"
            value={categoryId}
            placeholder={categories.length ? 'Escolha' : 'Cadastre uma categoria primeiro'}
            options={categories.map((c) => ({ value: c.id, label: c.name }))}
            onValueChange={setCategoryId}
          />
        </label>
        {!categories.length && book.data && (
          <p className="field-help">
            <Link to="/financeiro/categorias">Cadastrar categoria de {nature === 'expense' ? 'despesa' : 'receita'}</Link>
          </p>
        )}
        <Disclosure label="Mais opções">
          {kind === 'single' && (
            <label>
              Competência (AAAA-MM, opcional; nunca inferida do vencimento)
              <TextField value={competence} placeholder="AAAA-MM" maxLength={7} onChange={(event) => setCompetence(event.target.value)} />
            </label>
          )}
          <fieldset className="finance-projects">
            <legend>Vincular a projetos (mesmo valor, sem rateio)</legend>
            {projectOptions.length ? (
              projectOptions.map((p) => (
                <CheckboxField
                  key={p.id}
                  label={p.name}
                  checked={projects.includes(p.id)}
                  onCheckedChange={(checked) => setProjects(checked === true ? [...projects, p.id] : projects.filter((id) => id !== p.id))}
                />
              ))
            ) : (
              <p className="field-help">Nenhum projeto ativo neste âmbito.</p>
            )}
          </fieldset>
        </Disclosure>
        {kind !== 'single' && (
          <div className="form-actions">
            <Button variant="secondary" onClick={() => void loadPreview()}>
              Ver prévia das ocorrências
            </Button>
          </div>
        )}
        {preview && (
          <DataGrid
            caption={`Prévia: ${preview.length} ocorrência(s), total ${money(preview.reduce((s, p) => s + p.amountCents, 0), currency)}`}
            rows={preview}
            rowKey={(row) => String(row.position)}
            columns={[
              { key: 'n', label: 'Nº', mono: true, size: 'numeric', render: (row) => `${row.position}/${preview.length}` },
              { key: 'due', label: 'Vencimento', mono: true, render: (row) => civilLabel(row.dueDate) },
              { key: 'value', label: 'Valor', align: 'end', mono: true, render: (row) => money(row.amountCents, currency) },
            ]}
          />
        )}
        {error && <p role="alert">{error}</p>}
        <div className="form-actions">
          <Button type="submit" variant="primary" disabled={busy}>
            Salvar lançamento
          </Button>
          <Button asChild variant="text">
            <Link to={`/financeiro/titulos?${query}`}>Cancelar</Link>
          </Button>
        </div>
      </form>
    </Surface>
  );
}

const movementLabels: Record<FinanceMovement['kind'], string> = { settlement: 'Baixa', transfer: 'Transferência', reversal: 'Estorno', statement: 'Extrato importado', direct: 'Lançamento direto' };
export function ObligationDetail() {
  const { id = '' } = useParams();
  const { scope } = useApp();
  const { query } = useFinanceSlice();
  const read = useEnvironmentRead<{ obligation: FinanceObligation; movements: FinanceMovement[] }>(`/api/v1/finance/obligations/${id}?scope=${scope}`);
  const book = useEnvironmentRead<FinanceBook>(`/api/v1/finance/book?scope=${scope}`);
  const { run, busy, error } = useFinanceSave();
  const [account, setAccount] = useState('');
  const [date, setDate] = useState(civilLabel(civilToday()));
  const [amount, setAmount] = useState('');
  const [reverse, setReverse] = useState<FinanceMovement | null>(null);
  const [reason, setReason] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [localError, setLocalError] = useState('');
  const [editing, setEditing] = useState(false);
  const [edit, setEdit] = useState({ description: '', amount: '', due: '', competence: '', categoryId: '' });
  const [seriesAction, setSeriesAction] = useState<'cancel' | 'adjust' | null>(null);
  const [from, setFrom] = useState(civilLabel(civilToday()));
  const [adjust, setAdjust] = useState({ amount: '', description: '', categoryId: '' });
  const o = read.data?.obligation;
  const seriesRead = useEnvironmentRead<FinanceSeries[]>(o?.seriesId ? `/api/v1/finance/series?scope=${scope}` : null);
  const series = o?.seriesId ? seriesRead.data?.find((s) => s.id === o.seriesId) : undefined;
  const categoryOptions = (book.data?.categories ?? [])
    .filter((c) => o && c.nature === (o.direction === 'pay' ? 'expense' : 'income') && (!c.archivedAt || c.id === o.categoryId))
    .map((c) => ({ value: c.id, label: c.name }));
  function openEdit() {
    if (!o) return;
    setEdit({ description: o.description, amount: centsText(o.amountCents), due: civilLabel(o.dueDate), competence: o.competence ?? '', categoryId: o.categoryId });
    setLocalError('');
    setEditing(true);
  }
  async function saveEdit(event: FormEvent) {
    event.preventDefault();
    if (!o) return;
    const value = moneyInput(edit.amount);
    if (value.cents == null) return setLocalError(value.error);
    const result = await run({
      type: 'financeObligation.update',
      scope,
      obligationId: o.id,
      expectedVersion: o.version,
      description: edit.description.trim(),
      amountCents: value.cents,
      dueDate: civilInput(edit.due),
      competence: edit.competence.trim() || null,
      categoryId: edit.categoryId,
      projectIds: o.projectIds,
    });
    if (result) setEditing(false);
  }
  function openSeries(kind: 'cancel' | 'adjust') {
    if (!o || !series) return;
    setAdjust({ amount: series.monthlyCents ? centsText(series.monthlyCents) : '', description: series.description, categoryId: series.categoryId });
    setLocalError('');
    setSeriesAction(kind);
  }
  async function confirmSeries(event: FormEvent) {
    event.preventDefault();
    if (!series || !seriesAction) return;
    setLocalError('');
    if (seriesAction === 'cancel') {
      const result = await run({ type: 'financeSeries.cancelFuture', scope, seriesId: series.id, expectedVersion: series.version, from: civilInput(from) });
      if (result) setSeriesAction(null);
      return;
    }
    let amountCents: number | null = null;
    if (series.mode === 'monthly' && adjust.amount.trim()) {
      const value = moneyInput(adjust.amount);
      if (value.cents == null) return setLocalError(value.error);
      amountCents = value.cents;
    }
    const result = await run({ type: 'financeSeries.adjustFuture', scope, seriesId: series.id, expectedVersion: series.version, from: civilInput(from), amountCents, description: adjust.description.trim(), categoryId: adjust.categoryId });
    if (result) setSeriesAction(null);
  }
  const compatible = (book.data?.accounts ?? []).filter((a) => o && a.currency === o.currency && !a.archivedAt);
  async function settle(event: FormEvent) {
    event.preventDefault();
    if (!o) return;
    setLocalError('');
    const value = moneyInput(amount || centsText(o.remainingCents));
    if (value.cents == null) return setLocalError(value.error);
    if (!account) return setLocalError('Escolha a conta da baixa.');
    const result = await run({ type: 'financeSettlement.record', scope, obligationId: o.id, expectedVersion: o.version, accountId: account, date: civilInput(date), amountCents: value.cents });
    if (result) setAmount('');
  }
  async function confirmReverse() {
    if (!reverse) return;
    const result = await run({ type: 'financeMovement.reverse', scope, movementId: reverse.id, date: civilInput(date), reason });
    if (result) {
      setReverse(null);
      setReason('');
    }
  }
  async function confirmCancel() {
    if (!o) return;
    const result = await run({ type: 'financeObligation.cancel', scope, obligationId: o.id, expectedVersion: o.version, reason });
    if (result) {
      setCancelling(false);
      setReason('');
    }
  }
  return (
    <EnvironmentBoundary data={read.data} error={read.error} refresh={read.refresh}>
      {o && (
        <div className="finance-stack">
          <Surface label={o.description}>
            <SectionHeader
              eyebrow={`${o.direction === 'pay' ? 'A pagar' : 'A receber'} · ${obligationStatusText(o)}${o.position ? ` · parcela ${o.position}/${o.count}` : ''}`}
              title={o.description}
              description={`Vencimento ${civilLabel(o.dueDate)}${o.competence ? ` · competência ${o.competence}` : ' · competência não informada'}`}
              actions={
                <div className="actions">
                  {!o.cancelledAt && (
                    <Button variant="secondary" size="compact" disabled={busy} onClick={openEdit}>
                      Editar título
                    </Button>
                  )}
                  <Button asChild variant="text">
                    <Link to={`/financeiro/titulos?${query}`}>Voltar aos títulos</Link>
                  </Button>
                </div>
              }
            />
            <dl className="finance-facts">
              <div><dt>Total</dt><dd>{money(o.amountCents, o.currency)}</dd></div>
              <div><dt>Baixado</dt><dd>{money(o.settledCents, o.currency)}</dd></div>
              <div><dt>Restante</dt><dd>{money(o.remainingCents, o.currency)}</dd></div>
            </dl>
          </Surface>
          {o.remainingCents > 0 && !o.cancelledAt && (
            <Surface label="Registrar baixa">
              <SectionHeader title={o.direction === 'pay' ? 'Registrar pagamento informado' : 'Registrar recebimento informado'} description="Baixa parcial mantém o restante pendente. O movimento entra na conta escolhida na mesma gravação." />
              <form className="record-form" onSubmit={(event) => void settle(event)}>
                <div className="task-plan-row">
                  <label>
                    Conta ({o.currency})
                    <SelectField aria-label="Conta" value={account} placeholder={compatible.length ? 'Escolha' : `Nenhuma conta em ${o.currency}`} options={compatible.map((a) => ({ value: a.id, label: `${a.name} — ${money(a.balanceCents, a.currency)}` }))} onValueChange={setAccount} />
                  </label>
                  <label>
                    Data efetiva
                    <TextField value={date} placeholder="dd/mm/aaaa" maxLength={10} required onChange={(event) => setDate(event.target.value)} />
                  </label>
                  <label>
                    Valor (vazio = restante)
                    <TextField value={amount} inputMode="decimal" placeholder={centsText(o.remainingCents)} maxLength={18} onChange={(event) => setAmount(event.target.value)} />
                  </label>
                </div>
                {(localError || error) && <p role="alert">{localError || error}</p>}
                <div className="form-actions">
                  <Button type="submit" variant="primary" disabled={busy || !compatible.length}>
                    Registrar baixa
                  </Button>
                  {o.settledCents === 0 && (
                    <Button variant="text" onClick={() => setCancelling(true)}>
                      Cancelar título
                    </Button>
                  )}
                </div>
              </form>
            </Surface>
          )}
          {series && !o.cancelledAt && (
            <Surface label="Série">
              <SectionHeader
                title={`Série: ${series.mode === 'monthly' ? 'mensal' : 'parcelada'} · ${series.count} ocorrência(s)`}
                description={`${series.cancelledFrom ? `Cancelada a partir de ${civilLabel(series.cancelledFrom)}. ` : ''}Ocorrências já baixadas nunca são alteradas ou canceladas: só as futuras, sem baixa.`}
              />
              <div className="form-actions">
                <Button variant="secondary" size="compact" disabled={busy} onClick={() => openSeries('adjust')}>
                  Ajustar ocorrências futuras
                </Button>
                <Button variant="secondary" size="compact" disabled={busy} onClick={() => openSeries('cancel')}>
                  Cancelar parcelas futuras
                </Button>
              </div>
            </Surface>
          )}
          <DialogModal open={editing} onOpenChange={setEditing} title="Editar título" description="O que já foi baixado permanece: o total não pode ficar abaixo do baixado e os movimentos não são reescritos.">
            <form className="record-form" onSubmit={(event) => void saveEdit(event)}>
              <label>
                Descrição
                <TextField value={edit.description} maxLength={140} required onChange={(event) => setEdit({ ...edit, description: event.target.value })} />
              </label>
              <div className="task-plan-row">
                <label>
                  Total {o.seriesId ? '(fixo em série; ajuste pela série)' : ''}
                  <TextField value={edit.amount} inputMode="decimal" maxLength={18} required disabled={Boolean(o.seriesId)} onChange={(event) => setEdit({ ...edit, amount: event.target.value })} />
                </label>
                <label>
                  Vencimento
                  <TextField value={edit.due} placeholder="dd/mm/aaaa" maxLength={10} required onChange={(event) => setEdit({ ...edit, due: event.target.value })} />
                </label>
                <label>
                  Competência (AAAA-MM, opcional)
                  <TextField value={edit.competence} placeholder="2030-02" maxLength={7} onChange={(event) => setEdit({ ...edit, competence: event.target.value })} />
                </label>
              </div>
              <label>
                Categoria
                <SelectField aria-label="Categoria do título" value={edit.categoryId} options={categoryOptions} onValueChange={(value) => setEdit({ ...edit, categoryId: value })} />
              </label>
              {(localError || error) && editing && <p role="alert">{localError || error}</p>}
              <div className="form-actions">
                <Button type="submit" variant="primary" disabled={busy || !edit.description.trim() || !edit.categoryId}>
                  Salvar título
                </Button>
              </div>
            </form>
          </DialogModal>
          <DialogModal
            open={seriesAction !== null}
            onOpenChange={(open) => !open && setSeriesAction(null)}
            title={seriesAction === 'cancel' ? 'Cancelar parcelas futuras' : 'Ajustar ocorrências futuras'}
            description={seriesAction === 'cancel' ? 'Cancela, a partir da data, as ocorrências sem baixa. As baixadas ficam como estão.' : 'Altera as ocorrências sem baixa a partir da data. As já baixadas não mudam.'}
          >
            <form className="record-form" onSubmit={(event) => void confirmSeries(event)}>
              <label>
                A partir de (hoje ou futuro)
                <TextField value={from} placeholder="dd/mm/aaaa" maxLength={10} required onChange={(event) => setFrom(event.target.value)} />
              </label>
              {seriesAction === 'adjust' && series && (
                <>
                  {series.mode === 'monthly' ? (
                    <label>
                      Novo valor de cada ocorrência
                      <TextField value={adjust.amount} inputMode="decimal" maxLength={18} onChange={(event) => setAdjust({ ...adjust, amount: event.target.value })} />
                    </label>
                  ) : (
                    <p className="field-help">Série parcelada: o total fica preservado; só descrição e categoria mudam.</p>
                  )}
                  <label>
                    Descrição
                    <TextField value={adjust.description} maxLength={140} required onChange={(event) => setAdjust({ ...adjust, description: event.target.value })} />
                  </label>
                  <label>
                    Categoria
                    <SelectField aria-label="Categoria da série" value={adjust.categoryId} options={categoryOptions} onValueChange={(value) => setAdjust({ ...adjust, categoryId: value })} />
                  </label>
                </>
              )}
              {(localError || error) && seriesAction !== null && <p role="alert">{localError || error}</p>}
              <div className="form-actions">
                <Button type="submit" variant="primary" disabled={busy}>
                  {seriesAction === 'cancel' ? 'Cancelar parcelas futuras' : 'Aplicar ajuste'}
                </Button>
              </div>
            </form>
          </DialogModal>
          <Surface label="Movimentos do título">
            <SectionHeader title="Movimentos" description="Fatos imutáveis. Corrigir é estornar: um novo lançamento contrário com motivo; o original permanece." />
            {read.data!.movements.length ? (
              <DataGrid
                caption="Baixas e estornos"
                rows={read.data!.movements}
                rowKey={(row) => row.id}
                columns={[
                  { key: 'date', label: 'Data', mono: true, render: (row) => civilLabel(row.date) },
                  { key: 'kind', label: 'Tipo', render: (row) => `${movementLabels[row.kind]}${row.reversedById ? ' (estornada)' : ''}` },
                  { key: 'value', label: 'Valor', align: 'end', mono: true, render: (row) => money(row.amountCents, row.currency) },
                  { key: 'reason', label: 'Motivo', size: 'flex', render: (row) => row.reason ?? '' },
                  {
                    key: 'action',
                    label: 'Ação',
                    render: (row) =>
                      row.kind !== 'reversal' && !row.reversedById ? (
                        <Button size="compact" variant="text" onClick={() => setReverse(row)}>
                          Estornar
                        </Button>
                      ) : (
                        ''
                      ),
                  },
                ]}
              />
            ) : (
              <p className="field-help">Nenhuma baixa registrada.</p>
            )}
          </Surface>
          <DialogModal
            open={Boolean(reverse) || cancelling}
            onOpenChange={(open) => {
              if (!open) {
                setReverse(null);
                setCancelling(false);
              }
            }}
            title={reverse ? 'Estornar movimento' : 'Cancelar título'}
            description={reverse ? 'Cria um lançamento contrário e recompõe o restante e o saldo uma única vez.' : 'Só títulos sem baixa ativa podem ser cancelados. O histórico permanece.'}
          >
            <form
              className="record-form"
              onSubmit={(event) => {
                event.preventDefault();
                void (reverse ? confirmReverse() : confirmCancel());
              }}
            >
              <label>
                Motivo
                <TextField value={reason} maxLength={300} required onChange={(event) => setReason(event.target.value)} />
              </label>
              {error && <p role="alert">{error}</p>}
              <div className="form-actions">
                <Button type="submit" variant="primary" disabled={busy || !reason.trim()}>
                  {reverse ? 'Estornar' : 'Cancelar título'}
                </Button>
              </div>
            </form>
          </DialogModal>
        </div>
      )}
    </EnvironmentBoundary>
  );
}
