// Item 4 — contas (com extrato e transferência) e categorias.
import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { FinanceAccount, FinanceAccountKind, FinanceBook, FinanceCategory, FinanceCurrency, FinanceMovement, FinanceNature } from '@imperador/contracts';
import { Button, DialogModal, Disclosure, SelectField, TabGroup, TextField } from '@imperador/interface-engine/controls';
import { DataGrid, EmptyState, SectionHeader, Surface } from '@imperador/interface-engine/primitives';
import { EnvironmentBoundary, useEnvironmentRead } from '../environment-ui';
import { convertCents, parseRateMicros } from '@imperador/domain';
import { useApp } from '../state';
import { centsText, civilInput, civilLabel, currencyOptions, civilToday, money, moneyInput, useFinanceSave } from './shared';

const kindLabels: Record<FinanceAccountKind, string> = { checking: 'Conta corrente', savings: 'Poupança', payment: 'Conta de pagamento', cash: 'Dinheiro' };
const movementLabels: Record<FinanceMovement['kind'], string> = { settlement: 'Baixa', transfer: 'Transferência', reversal: 'Estorno', statement: 'Extrato importado', direct: 'Lançamento direto' };

export function Accounts() {
  const { scope } = useApp();
  const read = useEnvironmentRead<FinanceBook>(`/api/v1/finance/book?scope=${scope}`);
  const { run, busy, error, setError } = useFinanceSave();
  const [name, setName] = useState('');
  const [institution, setInstitution] = useState('');
  const [kind, setKind] = useState<FinanceAccountKind>('checking');
  const [currency, setCurrency] = useState<FinanceCurrency>('EUR');
  const [opening, setOpening] = useState('0,00');
  const [openingDate, setOpeningDate] = useState(civilLabel(civilToday()));
  const [nickname, setNickname] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    const value = moneyInput(opening, true);
    if (value.cents == null) return setError(value.error);
    const result = await run({ type: 'financeAccount.create', scope, name, institution, nickname, kind, currency, openingCents: value.cents, openingDate: civilInput(openingDate) });
    if (result) {
      setName('');
      setInstitution('');
      setNickname('');
      setOpening('0,00');
    }
  }
  return (
    <div className="finance-stack">
      <Surface label="Contas">
        <SectionHeader title="Contas" description="Saldo = saldo inicial datado + entradas − saídas ativas. Sem números bancários nem credenciais." />
        <EnvironmentBoundary data={read.data} error={read.error} refresh={read.refresh}>
          {read.data && read.data.accounts.length === 0 ? (
            <EmptyState title="Nenhuma conta neste livro" description="Cadastre a primeira conta abaixo." />
          ) : (
            <DataGrid
              caption="Contas do livro"
              rows={read.data?.accounts ?? []}
              rowKey={(row) => row.id}
              columns={[
                { key: 'name', label: 'Conta', size: 'flex', render: (row) => <Link to={`/financeiro/contas/${row.id}`}>{row.name}{row.archivedAt ? ' (arquivada)' : ''}</Link> },
                { key: 'inst', label: 'Instituição', render: (row) => row.institution || '—' },
                { key: 'kind', label: 'Tipo', render: (row) => kindLabels[row.kind] },
                { key: 'balance', label: 'Saldo', align: 'end', mono: true, render: (row) => money(row.balanceCents, row.currency) },
              ]}
            />
          )}
        </EnvironmentBoundary>
      </Surface>
      <Surface label="Nova conta">
        <SectionHeader title="Nova conta" />
        <form className="record-form" onSubmit={(event) => void submit(event)}>
          <div className="task-plan-row">
            <label>
              Nome
              <TextField value={name} maxLength={60} required onChange={(event) => setName(event.target.value)} />
            </label>
            <label>
              Instituição {kind === 'cash' ? '(opcional)' : ''}
              <TextField value={institution} maxLength={60} required={kind !== 'cash'} onChange={(event) => setInstitution(event.target.value)} />
            </label>
          </div>
          <div className="task-plan-row">
            <label>
              Tipo
              <SelectField aria-label="Tipo" value={kind} options={Object.entries(kindLabels).map(([value, label]) => ({ value, label }))} onValueChange={(value) => setKind(value as FinanceAccountKind)} />
            </label>
            <label>
              Moeda
              <SelectField aria-label="Moeda" value={currency} options={currencyOptions} onValueChange={(value) => setCurrency(value as FinanceCurrency)} />
            </label>
          </div>
          <div className="task-plan-row">
            <label>
              Saldo inicial
              <TextField value={opening} inputMode="decimal" maxLength={19} required onChange={(event) => setOpening(event.target.value)} />
            </label>
            <label>
              Data do saldo inicial
              <TextField value={openingDate} placeholder="dd/mm/aaaa" maxLength={10} required onChange={(event) => setOpeningDate(event.target.value)} />
            </label>
          </div>
          <Disclosure label="Mais opções">
            <label>
              Apelido
              <TextField value={nickname} maxLength={40} onChange={(event) => setNickname(event.target.value)} />
            </label>
          </Disclosure>
          {error && <p role="alert">{error}</p>}
          <div className="form-actions">
            <Button type="submit" variant="primary" disabled={busy}>
              Cadastrar conta
            </Button>
          </div>
        </form>
      </Surface>
    </div>
  );
}

export function AccountDetail() {
  const { id = '' } = useParams();
  const { scope } = useApp();
  const read = useEnvironmentRead<{ account: FinanceAccount; movements: FinanceMovement[] }>(`/api/v1/finance/accounts/${id}?scope=${scope}`);
  const book = useEnvironmentRead<FinanceBook>(`/api/v1/finance/book?scope=${scope}`);
  const { run, busy, error, setError } = useFinanceSave();
  const [target, setTarget] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(civilLabel(civilToday()));
  const [description, setDescription] = useState('');
  const [destAmount, setDestAmount] = useState('');
  const [rateText, setRateText] = useState('');
  const [fee, setFee] = useState('');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ name: '', institution: '', nickname: '', kind: 'checking' as FinanceAccountKind });
  const account = read.data?.account;
  const others = (book.data?.accounts ?? []).filter((a) => account && a.id !== account.id && !a.archivedAt);
  const targetAccount = others.find((a) => a.id === target);
  const cross = Boolean(account && targetAccount && targetAccount.currency !== account.currency);
  const sourceCents = moneyInput(amount).cents;
  const destCents = moneyInput(destAmount).cents;
  const effectiveRate = cross && sourceCents && destCents ? destCents / sourceCents : null;
  function applyRate(text: string) {
    setRateText(text);
    const micros = parseRateMicros(text);
    if (micros && sourceCents) setDestAmount(centsText(convertCents(sourceCents, micros)));
  }
  function openEdit() {
    if (!account) return;
    setDraft({ name: account.name, institution: account.institution, nickname: account.nickname, kind: account.kind });
    setError('');
    setEditing(true);
  }
  async function saveEdit(event: FormEvent) {
    event.preventDefault();
    if (!account) return;
    const result = await run({
      type: 'financeAccount.update',
      scope,
      accountId: account.id,
      expectedVersion: account.version,
      name: draft.name.trim(),
      institution: draft.institution.trim(),
      nickname: draft.nickname.trim(),
      kind: draft.kind,
      currency: account.currency,
      openingCents: account.openingCents,
      openingDate: account.openingDate,
    });
    if (result) setEditing(false);
  }
  async function transfer(event: FormEvent) {
    event.preventDefault();
    if (!account) return;
    const value = moneyInput(amount);
    if (value.cents == null) return setError(value.error);
    if (!target) return setError('Escolha a conta de destino.');
    let destinationCents: number | undefined;
    if (cross) {
      const dest = moneyInput(destAmount);
      if (dest.cents == null) return setError(`Valor no destino: ${dest.error || 'informe quanto chega.'}`);
      destinationCents = dest.cents;
    }
    let feeCents: number | undefined;
    if (fee.trim()) {
      const parsed = moneyInput(fee);
      if (parsed.cents == null) return setError(`Tarifa: ${parsed.error}`);
      feeCents = parsed.cents;
    }
    const result = await run({
      type: 'financeTransfer.record',
      scope,
      fromAccountId: account.id,
      toAccountId: target,
      date: civilInput(date),
      amountCents: value.cents,
      description,
      ...(destinationCents !== undefined ? { destinationCents } : {}),
      ...(feeCents ? { feeCents } : {}),
    });
    if (result) {
      setAmount('');
      setDescription('');
      setDestAmount('');
      setRateText('');
      setFee('');
    }
  }
  async function toggleArchive() {
    if (!account) return;
    await run({ type: account.archivedAt ? 'financeAccount.restore' : 'financeAccount.archive', scope, accountId: account.id, expectedVersion: account.version });
  }
  return (
    <EnvironmentBoundary data={read.data} error={read.error} refresh={read.refresh}>
      {account && (
        <div className="finance-stack">
          <Surface label={account.name}>
            <SectionHeader
              eyebrow={`${kindLabels[account.kind]} · ${account.currency}${account.archivedAt ? ' · arquivada' : ''}`}
              title={account.name}
              description={`${account.institution || 'Sem instituição'} · saldo inicial ${money(account.openingCents, account.currency)} em ${civilLabel(account.openingDate)}${account.baseLocked ? ' (fixo após movimentos)' : ''}`}
              actions={
                <div className="actions">
                  <Button variant="secondary" size="compact" disabled={busy || Boolean(account.archivedAt)} onClick={openEdit}>
                    Editar conta
                  </Button>
                  <Button variant="secondary" size="compact" disabled={busy} onClick={() => void toggleArchive()}>
                    {account.archivedAt ? 'Restaurar' : 'Arquivar'}
                  </Button>
                  <Button asChild variant="text">
                    <Link to="/financeiro/contas">Todas as contas</Link>
                  </Button>
                </div>
              }
            />
            <dl className="finance-facts">
              <div><dt>Saldo registrado</dt><dd>{money(account.balanceCents, account.currency)}</dd></div>
            </dl>
          </Surface>
          {!account.archivedAt && (
            <Surface label="Transferir">
              <SectionHeader title="Transferir entre contas" description="Pernas ligadas; não é receita nem despesa. Entre moedas diferentes, informe o valor de saída e o que chega: a taxa efetiva é calculada e guardada, nunca buscada." />
              <form className="record-form" onSubmit={(event) => void transfer(event)}>
                <div className="task-plan-row">
                  <label>
                    Para
                    <SelectField aria-label="Conta de destino" value={target} placeholder={others.length ? 'Escolha' : 'Nenhuma outra conta ativa'} options={others.map((a) => ({ value: a.id, label: `${a.name} · ${a.currency}` }))} onValueChange={setTarget} />
                  </label>
                  <label>
                    Valor que sai ({account.currency})
                    <TextField value={amount} inputMode="decimal" placeholder="0,00" maxLength={18} required onChange={(event) => setAmount(event.target.value)} />
                  </label>
                  {cross && targetAccount && (
                    <>
                      <label>
                        Taxa (1 {account.currency} = ? {targetAccount.currency}, opcional)
                        <TextField aria-label="Taxa de câmbio" value={rateText} inputMode="decimal" placeholder="5,50" maxLength={14} onChange={(event) => applyRate(event.target.value)} />
                      </label>
                      <label>
                        Valor que chega ({targetAccount.currency})
                        <TextField aria-label="Valor no destino" value={destAmount} inputMode="decimal" placeholder="0,00" maxLength={18} required onChange={(event) => { setDestAmount(event.target.value); setRateText(''); }} />
                      </label>
                    </>
                  )}
                  <label>
                    Data efetiva
                    <TextField value={date} placeholder="dd/mm/aaaa" maxLength={10} required onChange={(event) => setDate(event.target.value)} />
                  </label>
                </div>
                {cross && targetAccount && effectiveRate && (
                  <p className="field-help" role="status">
                    Taxa efetiva: 1 {account.currency} = {effectiveRate.toFixed(6).replace('.', ',')} {targetAccount.currency}
                  </p>
                )}
                <Disclosure label="Tarifa e descrição">
                  <label>
                    Tarifa ({account.currency}, sai da conta de origem além do valor)
                    <TextField aria-label="Tarifa da transferência" value={fee} inputMode="decimal" placeholder="0,00" maxLength={18} onChange={(event) => setFee(event.target.value)} />
                  </label>
                  <label>
                    Descrição
                    <TextField value={description} maxLength={140} onChange={(event) => setDescription(event.target.value)} />
                  </label>
                </Disclosure>
                {error && !editing && <p role="alert">{error}</p>}
                <div className="form-actions">
                  <Button type="submit" variant="primary" disabled={busy || !others.length}>
                    Transferir
                  </Button>
                </div>
              </form>
            </Surface>
          )}
          <Surface label="Extrato">
            <SectionHeader title="Extrato" description="Movimentos imutáveis desta conta; estornos aparecem como lançamentos contrários." />
            {read.data!.movements.length ? (
              <DataGrid
                caption="Movimentos da conta"
                rows={read.data!.movements}
                rowKey={(row) => row.id}
                columns={[
                  { key: 'date', label: 'Data', mono: true, render: (row) => civilLabel(row.date) },
                  { key: 'kind', label: 'Tipo', render: (row) => `${movementLabels[row.kind]}${row.reversedById ? ' (estornado)' : ''}` },
                  { key: 'desc', label: 'Descrição', size: 'flex', render: (row) => (row.obligationId ? <Link to={`/financeiro/titulos/${row.obligationId}`}>{row.description}</Link> : row.description || '—') },
                  { key: 'value', label: 'Valor', align: 'end', mono: true, render: (row) => `${row.flow === 'in' ? '+' : '−'} ${money(row.amountCents, row.currency)}` },
                ]}
              />
            ) : (
              <p className="field-help">Nenhum movimento nesta conta.</p>
            )}
          </Surface>
          <DialogModal open={editing} onOpenChange={setEditing} title="Editar conta" description="Moeda, saldo inicial e data não mudam aqui: ficam fixos depois do primeiro movimento. O histórico de movimentos não é alterado.">
            <form className="record-form" onSubmit={(event) => void saveEdit(event)}>
              <label>
                Nome
                <TextField value={draft.name} maxLength={60} required onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
              </label>
              <label>
                Instituição
                <TextField value={draft.institution} maxLength={60} required={draft.kind !== 'cash'} onChange={(event) => setDraft({ ...draft, institution: event.target.value })} />
              </label>
              <label>
                Tipo
                <SelectField aria-label="Tipo da conta" value={draft.kind} options={Object.entries(kindLabels).map(([value, label]) => ({ value, label }))} onValueChange={(value) => setDraft({ ...draft, kind: value as FinanceAccountKind })} />
              </label>
              <label>
                Apelido
                <TextField value={draft.nickname} maxLength={40} onChange={(event) => setDraft({ ...draft, nickname: event.target.value })} />
              </label>
              {error && editing && <p role="alert">{error}</p>}
              <div className="form-actions">
                <Button type="submit" variant="primary" disabled={busy || !draft.name.trim()}>
                  Salvar conta
                </Button>
              </div>
            </form>
          </DialogModal>
        </div>
      )}
    </EnvironmentBoundary>
  );
}

export function Categories() {
  const { scope } = useApp();
  const read = useEnvironmentRead<FinanceBook>(`/api/v1/finance/book?scope=${scope}`);
  const { run, busy, error } = useFinanceSave();
  const [nature, setNature] = useState<FinanceNature>('expense');
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<FinanceCategory | null>(null);
  const [rename, setRename] = useState('');
  const list = (read.data?.categories ?? []).filter((c) => c.nature === nature);
  async function submit(event: FormEvent) {
    event.preventDefault();
    const result = await run({ type: 'financeCategory.create', scope, name, nature });
    if (result) setName('');
  }
  async function saveRename(event: FormEvent) {
    event.preventDefault();
    if (!editing) return;
    const result = await run({ type: 'financeCategory.update', scope, categoryId: editing.id, expectedVersion: editing.version, name: rename });
    if (result) setEditing(null);
  }
  return (
    <Surface label="Categorias">
      <SectionHeader title="Categorias" description="Despesas e receitas separadas; o mesmo ID aparece nos títulos, no orçamento e nos relatórios." />
      <TabGroup<FinanceNature>
        label="Natureza"
        value={nature}
        options={[
          { value: 'expense', label: 'Despesas' },
          { value: 'income', label: 'Receitas' },
        ]}
        onValueChange={setNature}
      >
        <EnvironmentBoundary data={read.data} error={read.error} refresh={read.refresh}>
          {list.length ? (
            <DataGrid
              caption="Categorias"
              rows={list}
              rowKey={(row) => row.id}
              columns={[
                { key: 'name', label: 'Nome', size: 'flex', render: (row) => `${row.name}${row.archivedAt ? ' (arquivada)' : ''}` },
                {
                  key: 'actions',
                  label: 'Ações',
                  render: (row) => (
                    <div className="actions">
                      <Button size="compact" variant="text" onClick={() => { setEditing(row); setRename(row.name); }}>
                        Renomear
                      </Button>
                      <Button size="compact" variant="text" disabled={busy} onClick={() => void run({ type: row.archivedAt ? 'financeCategory.restore' : 'financeCategory.archive', scope, categoryId: row.id, expectedVersion: row.version })}>
                        {row.archivedAt ? 'Restaurar' : 'Arquivar'}
                      </Button>
                    </div>
                  ),
                },
              ]}
            />
          ) : (
            <p className="field-help">Nenhuma categoria de {nature === 'expense' ? 'despesa' : 'receita'} ainda.</p>
          )}
        </EnvironmentBoundary>
      </TabGroup>
      {editing && (
        <form className="record-form" onSubmit={(event) => void saveRename(event)}>
          <label>
            Novo nome para “{editing.name}”
            <TextField value={rename} maxLength={60} required onChange={(event) => setRename(event.target.value)} />
          </label>
          <div className="form-actions">
            <Button type="submit" variant="primary" disabled={busy}>Salvar nome</Button>
            <Button variant="text" onClick={() => setEditing(null)}>Cancelar</Button>
          </div>
        </form>
      )}
      <form className="record-form" onSubmit={(event) => void submit(event)}>
        <label>
          Nova categoria de {nature === 'expense' ? 'despesa' : 'receita'}
          <TextField value={name} maxLength={60} required onChange={(event) => setName(event.target.value)} />
        </label>
        {error && <p role="alert">{error}</p>}
        <div className="form-actions">
          <Button type="submit" variant="secondary" disabled={busy}>Adicionar categoria</Button>
        </div>
      </form>
    </Surface>
  );
}
