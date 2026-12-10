// FIN-01/02/04 — lançamento direto numa ação e fila de classificação (sugestão ≠ classificação confirmada).
import { useState, type FormEvent } from 'react';
import type { FinanceBook, FinanceClassificationSuggestion, FinanceMovement, FinanceObligation, FinanceNature, FinanceReconciliation, FinanceRule, FinanceRuleMatch } from '@imperador/contracts';
import { Button, CheckboxField, Disclosure, SelectField, TextField } from '@imperador/interface-engine/controls';
import { DataGrid, EmptyState, SectionHeader, Surface } from '@imperador/interface-engine/primitives';
import { EnvironmentBoundary, useEnvironmentRead } from '../environment-ui';
import { useApp } from '../state';
import { civilInput, civilLabel, civilToday, currencyOptions, money, moneyInput, useFinanceSave } from './shared';

const NONE = 'none';
const categoryOptions = (book: FinanceBook | undefined, nature: FinanceNature) => [
  { value: NONE, label: 'Sem categoria (classificar depois)' },
  ...(book?.categories ?? []).filter((c) => c.nature === nature && !c.archivedAt).map((c) => ({ value: c.id, label: c.name })),
];

export function QuickEntry() {
  const { scope } = useApp();
  const book = useEnvironmentRead<FinanceBook>(`/api/v1/finance/book?scope=${scope}`);
  const { run, busy, error, setError } = useFinanceSave();
  const [flow, setFlow] = useState<'out' | 'in'>('out');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(civilLabel(civilToday()));
  const [account, setAccount] = useState('');
  const [category, setCategory] = useState(NONE);
  const [payee, setPayee] = useState('');
  const [newCategory, setNewCategory] = useState('');
  const [newAccount, setNewAccount] = useState('');
  const [newInstitution, setNewInstitution] = useState('');
  const [newCurrency, setNewCurrency] = useState('EUR');
  const [done, setDone] = useState('');
  const accounts = (book.data?.accounts ?? []).filter((a) => !a.archivedAt);
  // FIN-01/02: sem conta é uma escolha real (NONE); nenhuma conta "Carteira" é criada em silêncio.
  const selected = account || accounts[0]?.id || NONE;
  const nature: FinanceNature = flow === 'out' ? 'expense' : 'income';
  async function submit(event: FormEvent) {
    event.preventDefault();
    setDone('');
    const value = moneyInput(amount);
    if (value.cents == null) return setError(value.error);
    const accountId = selected === NONE ? null : selected;
    const result = await run({
      type: 'financeEntry.record',
      scope,
      accountId,
      ...(accountId === null ? { currency: newCurrency as 'EUR' | 'BRL' | 'USD' } : {}),
      flow,
      amountCents: value.cents,
      date: civilInput(date),
      description,
      categoryId: category === NONE ? null : category,
      payee,
      tags: [],
      notes: '',
    });
    if (result) {
      setDone(accountId === null ? 'Registrado sem conta: conta no orçamento e aparece em "Classificar", onde você pode atribuir uma conta depois.' : category === NONE ? 'Registrado sem categoria: ele aparece em "Classificar" e já conta no saldo.' : 'Registrado. Saldo e orçamento já refletem o lançamento.');
      setDescription('');
      setAmount('');
      setPayee('');
    }
  }
  async function createCategory() {
    const result = await run({ type: 'financeCategory.create', scope, name: newCategory, nature });
    if (result) {
      setCategory(result.receipt.entityId ?? NONE);
      setNewCategory('');
    }
  }
  async function createAccount() {
    const result = await run({
      type: 'financeAccount.create',
      scope,
      name: newAccount,
      institution: newInstitution,
      nickname: '',
      kind: 'checking',
      currency: newCurrency as 'EUR' | 'BRL' | 'USD',
      openingCents: 0,
      openingDate: civilToday(),
    });
    if (result) {
      setAccount(result.receipt.entityId ?? '');
      setNewAccount('');
      setNewInstitution('');
    }
  }
  return (
    <div className="finance-stack">
      <Surface label="Lançamento rápido">
        <SectionHeader title="Lançamento rápido" description="Despesa ou receita que já aconteceu. Uma ação registra o movimento, vincula conta e categoria e atualiza saldo e orçamento; nenhum título precisa ser criado antes." />
        <EnvironmentBoundary data={book.data} error={book.error} refresh={book.refresh}>
          <form className="record-form" onSubmit={(event) => void submit(event)}>
            <div className="task-plan-row">
              <label>
                Tipo
                <SelectField aria-label="Tipo" value={flow} options={[{ value: 'out', label: 'Despesa' }, { value: 'in', label: 'Receita' }]} onValueChange={(value) => { setFlow(value as 'out' | 'in'); setCategory(NONE); }} />
              </label>
              <label>
                Valor
                <TextField value={amount} inputMode="decimal" maxLength={19} required placeholder="4,50" onChange={(event) => setAmount(event.target.value)} />
              </label>
            </div>
            <label>
              Descrição
              <TextField value={description} maxLength={140} required placeholder="Café" onChange={(event) => setDescription(event.target.value)} />
            </label>
            <div className="task-plan-row">
              <label>
                Conta
                <SelectField aria-label="Conta" value={selected} options={[{ value: NONE, label: 'Sem conta (atribuo depois)' }, ...accounts.map((a) => ({ value: a.id, label: `${a.name} · ${a.currency}` }))]} onValueChange={setAccount} />
              </label>
              {selected === NONE && (
                <label>
                  Moeda
                  <SelectField aria-label="Moeda do lançamento" value={newCurrency} options={currencyOptions} onValueChange={setNewCurrency} />
                </label>
              )}
              <label>
                Data
                <TextField value={date} placeholder="dd/mm/aaaa" maxLength={10} required onChange={(event) => setDate(event.target.value)} />
              </label>
            </div>
            <label>
              Categoria
              <SelectField aria-label="Categoria" value={category} options={categoryOptions(book.data, nature)} onValueChange={setCategory} />
            </label>
            <Disclosure label="Criar categoria ou conta aqui">
              <div className="task-plan-row">
                <label>
                  Nova categoria de {nature === 'expense' ? 'despesa' : 'receita'}
                  <TextField value={newCategory} maxLength={60} onChange={(event) => setNewCategory(event.target.value)} />
                </label>
                <Button type="button" disabled={busy || !newCategory.trim()} onClick={() => void createCategory()}>
                  Criar categoria
                </Button>
              </div>
              <div className="task-plan-row">
                <label>
                  Nova conta
                  <TextField value={newAccount} maxLength={60} onChange={(event) => setNewAccount(event.target.value)} />
                </label>
                <label>
                  Instituição
                  <TextField value={newInstitution} maxLength={60} onChange={(event) => setNewInstitution(event.target.value)} />
                </label>
                <label>
                  Moeda
                  <SelectField aria-label="Moeda da nova conta" value={newCurrency} options={currencyOptions} onValueChange={setNewCurrency} />
                </label>
                <Button type="button" disabled={busy || !newAccount.trim()} onClick={() => void createAccount()}>
                  Criar conta
                </Button>
              </div>
              <Button type="button" disabled={busy} onClick={() => void run({ type: 'financeCategory.seed', scope })}>
                Adicionar categorias iniciais
              </Button>
            </Disclosure>
            <Disclosure label="Mais opções">
              <label>
                Favorecido ou estabelecimento
                <TextField value={payee} maxLength={80} onChange={(event) => setPayee(event.target.value)} />
              </label>
            </Disclosure>
            {error && <p role="alert">{error}</p>}
            {done && <p className="field-help" role="status">{done}</p>}
            <div className="form-actions">
              <Button type="submit" variant="primary" disabled={busy}>
                Registrar
              </Button>
            </div>
          </form>
        </EnvironmentBoundary>
      </Surface>
    </div>
  );
}

interface Pending {
  movements: FinanceMovement[];
  suggestions: FinanceClassificationSuggestion[];
  rules: FinanceRule[];
  obligationMatches: { movementId: string; obligationId: string | null; candidates: number }[];
  openObligations: FinanceObligation[];
}
const matchLabels: Record<FinanceRuleMatch, string> = { contains: 'contém', equals: 'é igual a', starts: 'começa com' };

export function Classify() {
  const { scope } = useApp();
  const book = useEnvironmentRead<FinanceBook>(`/api/v1/finance/book?scope=${scope}`);
  const read = useEnvironmentRead<Pending>(`/api/v1/finance/unclassified?scope=${scope}`);
  const recon = useEnvironmentRead<FinanceReconciliation>(`/api/v1/finance/reconciliation?scope=${scope}`);
  const { run, busy, error, setError } = useFinanceSave();
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [target, setTarget] = useState(NONE);
  const [pattern, setPattern] = useState('');
  const [ruleCategory, setRuleCategory] = useState(NONE);
  const [matchType, setMatchType] = useState<FinanceRuleMatch>('contains');
  const rows = read.data?.movements ?? [];
  const [detail, setDetail] = useState('');
  const suggestion = (id: string) => read.data?.suggestions.find((s) => s.movementId === id);
  const categoryName = (id: string) => book.data?.categories.find((c) => c.id === id)?.name ?? '—';
  const chosen = rows.filter((m) => picked[m.id]);
  const mixed = new Set(chosen.map((m) => m.flow)).size > 1;
  const batchNature: FinanceNature = chosen[0]?.flow === 'in' ? 'income' : 'expense';
  async function applyBatch(categoryId: string, ids: string[]) {
    if (!ids.length) return;
    setError('');
    const result = await run({ type: 'financeMovement.classifyBatch', scope, movementIds: ids, categoryId });
    if (result) setPicked({});
  }
  async function saveRule(event: FormEvent) {
    event.preventDefault();
    if (ruleCategory === NONE) return setError('Escolha a categoria da regra.');
    await run({ type: 'financeRule.save', scope, ruleId: null, expectedVersion: 0, matchType, pattern, categoryId: ruleCategory, payee: '' });
    setPattern('');
  }
  const flowCategories = (flow: 'in' | 'out') => categoryOptions(book.data, flow === 'out' ? 'expense' : 'income').slice(1);
  return (
    <div className="finance-stack">
      <Surface label="Classificar movimentos">
        <SectionHeader title="Classificar movimentos" description="Movimentos sem categoria já contam no saldo e nos totais, mas ficam aqui até serem classificados. Sugestões vêm das suas regras e só valem depois de confirmadas." />
        <EnvironmentBoundary data={read.data} error={read.error} refresh={read.refresh}>
          {rows.length === 0 ? (
            <EmptyState title="Nada a classificar" description="Todos os movimentos reais já têm categoria, divisão, título ou marca de transferência." />
          ) : (
            <>
              <DataGrid
                caption="Movimentos sem classificação"
                rows={rows}
                rowKey={(row) => row.id}
                columns={[
                  { key: 'pick', label: 'Lote', render: (row) => <CheckboxField aria-label={`Selecionar ${row.description}`} checked={Boolean(picked[row.id])} onCheckedChange={(value) => setPicked({ ...picked, [row.id]: value === true })} /> },
                  { key: 'date', label: 'Data', mono: true, render: (row) => civilLabel(row.date) },
                  { key: 'desc', label: 'Descrição', size: 'flex', render: (row) => row.description },
                  { key: 'amount', label: 'Valor', align: 'end', mono: true, render: (row) => `${row.flow === 'out' ? '−' : '+'} ${money(row.amountCents, row.currency)}` },
                  { key: 'detail', label: 'Detalhar', render: (row) => <Button size="compact" onClick={() => setDetail(row.id)}>Dividir ou vincular</Button> },
                  {
                    key: 'suggest',
                    label: 'Sugestão',
                    render: (row) => {
                      const s = suggestion(row.id);
                      return s ? (
                        <Button size="compact" disabled={busy} onClick={() => void applyBatch(s.categoryId, [row.id])}>
                          Confirmar {categoryName(s.categoryId)}
                        </Button>
                      ) : (
                        <span className="field-help">—</span>
                      );
                    },
                  },
                ]}
              />
              <div className="task-plan-row">
                <label>
                  Categoria para os selecionados
                  <SelectField aria-label="Categoria do lote" value={target} options={[{ value: NONE, label: 'Escolha…' }, ...categoryOptions(book.data, batchNature).slice(1)]} onValueChange={setTarget} />
                </label>
                <Button variant="primary" disabled={busy || !chosen.length || mixed || target === NONE} onClick={() => void applyBatch(target, chosen.map((m) => m.id))}>
                  Classificar {chosen.length || ''} selecionado(s)
                </Button>
              </div>
              {detail && rows.find((m) => m.id === detail) && (
                <Detail movement={rows.find((m) => m.id === detail)!} data={read.data!} book={book.data} run={run} busy={busy} onDone={() => setDetail('')} />
              )}
              {mixed && <p className="field-help">Selecione apenas despesas ou apenas receitas por lote.</p>}
              {rows.length > 0 && flowCategories('out').length === 0 && <p className="field-help">Crie categorias em Lançar ou em Categorias para classificar.</p>}
            </>
          )}
          {error && <p role="alert">{error}</p>}
        </EnvironmentBoundary>
      </Surface>
      <Surface label="Regras">
        <SectionHeader title="Regras reutilizáveis" description="Quando a descrição combina com o padrão, o movimento ganha uma sugestão. A regra nunca classifica sozinha." />
        <form className="record-form" onSubmit={(event) => void saveRule(event)}>
          <div className="task-plan-row">
            <label>
              Descrição
              <SelectField aria-label="Tipo de padrão" value={matchType} options={Object.entries(matchLabels).map(([value, label]) => ({ value, label }))} onValueChange={(value) => setMatchType(value as FinanceRuleMatch)} />
            </label>
            <label>
              Padrão
              <TextField value={pattern} maxLength={80} required onChange={(event) => setPattern(event.target.value)} />
            </label>
            <label>
              Categoria
              <SelectField aria-label="Categoria da regra" value={ruleCategory} options={[{ value: NONE, label: 'Escolha…' }, ...(book.data?.categories ?? []).filter((c) => !c.archivedAt).map((c) => ({ value: c.id, label: c.name }))]} onValueChange={setRuleCategory} />
            </label>
          </div>
          <div className="form-actions">
            <Button type="submit" disabled={busy}>
              Salvar regra
            </Button>
          </div>
        </form>
        {(read.data?.rules ?? []).length > 0 && (
          <DataGrid
            caption="Regras salvas"
            rows={read.data?.rules ?? []}
            rowKey={(row) => row.id}
            columns={[
              { key: 'rule', label: 'Regra', size: 'flex', render: (row) => `Descrição ${matchLabels[row.matchType]} "${row.pattern}"` },
              { key: 'cat', label: 'Categoria', render: (row) => categoryName(row.categoryId) },
              { key: 'del', label: '', render: (row) => <Button size="compact" disabled={busy} onClick={() => void run({ type: 'financeRule.delete', scope, ruleId: row.id, expectedVersion: row.version })}>Excluir</Button> },
            ]}
          />
        )}
      </Surface>
      <Surface label="Conciliação">
        <SectionHeader title="Estado da conciliação" description="Pendente = título aberto compatível aguardando sua confirmação; divergente = mesmo sentido e moeda, mas valor não casa; não classificado = sem título aberto; conciliado = já vinculado. Duplicatas aparecem na prévia de importação. Nada é associado automaticamente." />
        <EnvironmentBoundary data={recon.data} error={recon.error} refresh={recon.refresh}>
          {recon.data && (
            <ul className="finance-reconcile-summary">
              {(
                [
                  ['pending', 'Pendente'],
                  ['divergent', 'Divergente'],
                  ['unclassified', 'Não classificado'],
                  ['reconciled', 'Conciliado'],
                ] as const
              ).map(([state, label]) => (
                <li key={state} data-state={state}>
                  <span className="finance-reconcile-label">{label}</span>
                  <span className="finance-reconcile-count">{recon.data!.items.filter((i) => i.state === state).length}</span>
                </li>
              ))}
            </ul>
          )}
        </EnvironmentBoundary>
      </Surface>
    </div>
  );
}

type Mode = 'split' | 'obligation' | 'transfer' | 'refund';
function Detail({ movement, data, book, run, busy, onDone }: { movement: FinanceMovement; data: Pending; book: FinanceBook | undefined; run: ReturnType<typeof useFinanceSave>['run']; busy: boolean; onDone(): void }) {
  const { scope } = useApp();
  const match = data.obligationMatches.find((m) => m.movementId === movement.id);
  const [mode, setMode] = useState<Mode>(match ? 'obligation' : 'split');
  const { state } = useApp();
  // Divisão em 2 a 12 partes: a última recebe o restante.
  const [parts, setParts] = useState<{ category: string; amount: string }[]>([{ category: NONE, amount: '' }, { category: NONE, amount: '' }]);
  const [payee, setPayee] = useState(movement.classification?.payee ?? '');
  const [tagsText, setTagsText] = useState((movement.classification?.tags ?? []).join(', '));
  const [notes, setNotes] = useState(movement.classification?.notes ?? '');
  const [projectId, setProjectId] = useState(movement.classification?.projectId ?? NONE);
  const projectOptions = (state?.projects ?? []).filter((p) => !p.archivedAt);
  const [obligation, setObligation] = useState(match?.obligationId ?? NONE);
  const [category, setCategory] = useState(NONE);
  const [justification, setJustification] = useState('');
  const [problem, setProblem] = useState('');
  // FIN-01/02: movimento sem conta recebe conta aqui, sem mudar valor, data, moeda nem sentido.
  const [assignAccount, setAssignAccount] = useState(NONE);
  const accountChoices = (book?.accounts ?? []).filter((a) => !a.archivedAt && a.currency === movement.currency);
  const options = categoryOptions(book, movement.flow === 'out' ? 'expense' : 'income');
  const obligations = data.openObligations.filter((o) => o.currency === movement.currency && o.direction === (movement.flow === 'out' ? 'pay' : 'receive'));
  async function apply() {
    setProblem('');
    const base = { type: 'financeMovement.classify' as const, scope, movementId: movement.id, expectedVersion: movement.classification?.version ?? 0, payee: payee.trim(), tags: tagsText.split(',').map((t) => t.trim()).filter(Boolean), notes: notes.trim(), treatment: 'normal' as const, categoryId: null, obligationId: null, projectId: projectId === NONE ? null : projectId, splits: [], ...(movement.accountId === null && assignAccount !== NONE ? { accountId: assignAccount } : {}) };
    let command;
    if (mode === 'split') {
      const splits: { categoryId: string; amountCents: number }[] = [];
      let used = 0;
      for (const [index, part] of parts.slice(0, -1).entries()) {
        const value = moneyInput(part.amount);
        if (value.cents == null || value.cents <= 0) return setProblem(`Parte ${index + 1}: ${value.error || 'informe um valor maior que zero.'}`);
        used += value.cents;
        splits.push({ categoryId: part.category, amountCents: value.cents });
      }
      if (used >= movement.amountCents) return setProblem('As partes informadas já somam o total: a última precisa de um restante maior que zero.');
      splits.push({ categoryId: parts[parts.length - 1].category, amountCents: movement.amountCents - used });
      if (splits.some((s) => s.categoryId === NONE)) return setProblem('Escolha a categoria de cada parte.');
      if (new Set(splits.map((s) => s.categoryId)).size !== splits.length) return setProblem('Cada categoria aparece uma vez na divisão.');
      command = { ...base, splits };
    } else if (mode === 'obligation') {
      if (obligation === NONE) return setProblem('Escolha o título.');
      // FIN-07: associação manual fora da sugestão única exige justificativa.
      if (match?.obligationId !== obligation && !justification.trim()) return setProblem('Associação manual fora da sugestão exige uma justificativa.');
      command = { ...base, obligationId: obligation, ...(justification.trim() ? { notes: justification.trim() } : {}) };
    } else if (mode === 'refund') {
      if (category === NONE) return setProblem('Escolha a categoria reembolsada.');
      command = { ...base, treatment: 'refund' as const, categoryId: category };
    } else command = { ...base, treatment: 'transfer' as const };
    if (await run(command)) onDone();
  }
  return (
    <Surface label="Detalhar movimento">
      <SectionHeader title={`${movement.description} · ${money(movement.amountCents, movement.currency)}`} description="Dividir entre categorias, vincular a um título aberto (integral ou parcial), marcar transferência própria ou reembolso. Nada é vinculado sem sua confirmação." />
      <div className="task-plan-row">
        <label>
          Ação
          <SelectField aria-label="Ação" value={mode} options={[{ value: 'split', label: 'Dividir entre categorias' }, { value: 'obligation', label: 'Vincular a título aberto' }, { value: 'transfer', label: 'Transferência entre contas próprias' }, { value: 'refund', label: 'Estorno ou reembolso' }]} onValueChange={(value) => setMode(value as Mode)} />
        </label>
      </div>
      {mode === 'split' && (
        <>
          {parts.map((part, index) => {
            const last = index === parts.length - 1;
            return (
              <div className="task-plan-row" key={index}>
                <label>Categoria {index + 1}{last ? ' (restante)' : ''}<SelectField aria-label={`Categoria ${index + 1}`} value={part.category} options={options} onValueChange={(value) => setParts(parts.map((p, i) => (i === index ? { ...p, category: value } : p)))} /></label>
                {!last && <label>Valor da parte {index + 1}<TextField aria-label={`Valor da parte ${index + 1}`} value={part.amount} inputMode="decimal" maxLength={19} onChange={(event) => setParts(parts.map((p, i) => (i === index ? { ...p, amount: event.target.value } : p)))} /></label>}
                {parts.length > 2 && <Button size="compact" variant="text" onClick={() => setParts(parts.filter((_, i) => i !== index))}>Remover parte {index + 1}</Button>}
              </div>
            );
          })}
          {parts.length < 12 && <div><Button size="compact" variant="secondary" onClick={() => setParts([...parts.slice(0, -1), { category: NONE, amount: '' }, parts[parts.length - 1]])}>Adicionar parte</Button></div>}
        </>
      )}
      {movement.accountId === null && (
        <label>
          Conta (este movimento está sem conta)
          <SelectField aria-label="Atribuir conta" value={assignAccount} options={[{ value: NONE, label: 'Manter sem conta' }, ...accountChoices.map((a) => ({ value: a.id, label: `${a.name} · ${a.currency}` }))]} onValueChange={setAssignAccount} />
        </label>
      )}
      <Disclosure label="Favorecido, projeto, etiquetas e observações">
        <div className="task-plan-row">
          <label>Favorecido<TextField aria-label="Favorecido" value={payee} maxLength={80} onChange={(event) => setPayee(event.target.value)} /></label>
          <label>Projeto<SelectField aria-label="Projeto" value={projectId} options={[{ value: NONE, label: 'Nenhum' }, ...projectOptions.map((p) => ({ value: p.id, label: p.name }))]} onValueChange={setProjectId} /></label>
        </div>
        <label>Etiquetas (separadas por vírgula, até 10)<TextField aria-label="Etiquetas" value={tagsText} maxLength={200} onChange={(event) => setTagsText(event.target.value)} /></label>
        <label>Observações<TextField aria-label="Observações" value={notes} maxLength={300} onChange={(event) => setNotes(event.target.value)} /></label>
      </Disclosure>
      {mode === 'obligation' && (
        <>
          <label>
            Título {match && !match.obligationId ? '(há mais de um possível: confira)' : match ? '(sugerido: confirme)' : ''}
            <SelectField aria-label="Título" value={obligation} options={[{ value: NONE, label: 'Escolha…' }, ...obligations.map((o) => ({ value: o.id, label: `${o.description} · restante ${money(o.remainingCents, o.currency)} · ${civilLabel(o.dueDate)}` }))]} onValueChange={setObligation} />
          </label>
          {match?.obligationId !== obligation && (
            <label>
              Justificativa (obrigatória para associação manual)
              <TextField value={justification} maxLength={300} required onChange={(event) => setJustification(event.target.value)} />
            </label>
          )}
        </>
      )}
      {mode === 'refund' && <label>Categoria<SelectField aria-label="Categoria do reembolso" value={category} options={categoryOptions(book, movement.flow === 'out' ? 'income' : 'expense')} onValueChange={setCategory} /></label>}
      {problem && <p role="alert">{problem}</p>}
      <div className="form-actions">
        <Button variant="primary" disabled={busy} onClick={() => void apply()}>Aplicar</Button>
        <Button onClick={onDone}>Cancelar</Button>
      </div>
    </Surface>
  );
}
