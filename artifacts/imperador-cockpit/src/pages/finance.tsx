import { useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Banknote, Landmark, Plus, Receipt, Tags, Wallet } from 'lucide-react';
import type { FinanceAccountKind, FinanceBook, FinanceBudgetLine, FinanceDirection, FinanceNature, FinanceObligation, FinanceOverview } from '@imperador/contracts';
import { useV1, useV1Query } from '@/lib/v1-context';
import { fmtDate, fmtMoney, isoDate, itemsOf } from '@/lib/v1-api';
import { DarkSelect, DatePicker, Empty, ErrorState, Field, Modal, PageHead, Skeleton, Stat } from '@/components/kit';

type ModalKind = 'account' | 'category' | 'obligation' | 'settle' | null;
const kindLabel: Record<FinanceAccountKind, string> = { checking: 'Conta corrente', savings: 'Poupança', payment: 'Pagamento', cash: 'Dinheiro' };
const statusTone: Record<string, string> = { open: 'sky', partial: 'violet', overdue: 'rose', settled: 'mint', cancelled: '' };
const statusText: Record<string, string> = { open: 'Aberta', partial: 'Parcial', overdue: 'Vencida', settled: 'Quitada', cancelled: 'Cancelada' };
const toCents = (v: string) => Math.round(Number(v.replace(',', '.')) * 100);

export default function Finance() {
  const { scope, run, pending } = useV1();
  const ov = useV1Query<FinanceOverview>(`/api/v1/finance/overview?scope=${scope}`);
  const book = useV1Query<FinanceBook>(`/api/v1/finance/book?scope=${scope}`);
  const obl = useV1Query<unknown>(`/api/v1/finance/obligations?scope=${scope}`);
  const budgets = useV1Query<unknown>(`/api/v1/finance/budgets?scope=${scope}`);
  const [modal, setModal] = useState<ModalKind>(null);
  const [target, setTarget] = useState<FinanceObligation | null>(null);
  const [dirFilter, setDirFilter] = useState<'all' | FinanceDirection>('all');
  const blank = { name: '', institution: '', kind: 'checking' as FinanceAccountKind, opening: '0', date: isoDate(), nature: 'expense' as FinanceNature, direction: 'pay' as FinanceDirection, description: '', amount: '', categoryId: '', accountId: '' };
  const [f, setF] = useState(blank);

  const accounts = (book.data?.accounts ?? []).filter((a) => !a.archivedAt);
  const categories = (book.data?.categories ?? []).filter((c) => !c.archivedAt);
  const obligations = itemsOf<FinanceObligation>(obl.data).filter((o) => dirFilter === 'all' || o.direction === dirFilter);
  const budgetLines = itemsOf<FinanceBudgetLine>(budgets.data);
  const t = ov.data?.totals.find((x) => x.currency === 'BRL') ?? ov.data?.totals[0];
  const cur = t?.currency ?? 'BRL';
  const close = () => { setModal(null); setTarget(null); setF(blank); };

  const submit = async () => {
    let r = null;
    if (modal === 'account') r = await run({ type: 'financeAccount.create', scope, name: f.name.trim(), institution: f.institution, nickname: '', kind: f.kind, currency: 'BRL', openingCents: toCents(f.opening || '0'), openingDate: f.date }, 'Conta criada.');
    if (modal === 'category') r = await run({ type: 'financeCategory.create', scope, name: f.name.trim(), nature: f.nature }, 'Categoria criada.');
    if (modal === 'obligation') r = await run({ type: 'financeObligation.create', scope, direction: f.direction, currency: 'BRL', description: f.description.trim(), amountCents: toCents(f.amount), dueDate: f.date, competence: null, categoryId: f.categoryId, projectIds: [] }, f.direction === 'pay' ? 'Conta a pagar registrada.' : 'Conta a receber registrada.');
    if (modal === 'settle' && target) r = await run({ type: 'financeSettlement.record', scope, obligationId: target.id, expectedVersion: target.version, accountId: f.accountId, date: f.date, amountCents: toCents(f.amount) }, 'Baixa registrada.');
    if (r) close();
  };
  const valid =
    modal === 'account' ? !!f.name.trim()
    : modal === 'category' ? !!f.name.trim()
    : modal === 'obligation' ? !!f.description.trim() && toCents(f.amount) > 0 && !!f.categoryId
    : modal === 'settle' ? !!f.accountId && toCents(f.amount) > 0
    : false;

  if (ov.isError) return (<><PageHead kicker="Ambiente · Financeiro" title="Financeiro" /><ErrorState error={ov.error} onRetry={() => ov.refetch()} /></>);

  return (
    <>
      <PageHead kicker={`Ambiente · Financeiro · ${scope === 'pessoal' ? 'Pessoal' : 'Profissional'}`} title="Financeiro" sub={ov.data ? `Competência ${ov.data.month} · valores em ${cur}` : 'Lendo livro-caixa...'}>
        <button className="c-secondary" onClick={() => setModal('account')} data-testid="button-new-account"><Landmark size={13} /> Conta</button>
        <button className="c-secondary" onClick={() => setModal('category')} data-testid="button-new-category"><Tags size={13} /> Categoria</button>
        <button className="c-primary" onClick={() => setModal('obligation')} data-testid="button-new-obligation"><Plus size={14} /> Obrigação</button>
      </PageHead>

      <section className="c-overview">
        <Stat tone="mint" icon={<Wallet size={13} />} label="Saldo" value={ov.isLoading ? '··' : fmtMoney(t?.balanceCents ?? 0, cur)} detail={`${accounts.length} contas ativas`} testid="stat-balance" />
        <Stat tone="gold" icon={<ArrowUpRight size={13} />} label="A pagar" value={ov.isLoading ? '··' : fmtMoney(t?.payableCents ?? 0, cur)} detail={`${t?.overdueCount ?? 0} vencidas`} testid="stat-payable" />
        <Stat tone="sky" icon={<ArrowDownLeft size={13} />} label="A receber" value={ov.isLoading ? '··' : fmtMoney(t?.receivableCents ?? 0, cur)} detail="em aberto" testid="stat-receivable" />
        <Stat tone="violet" icon={<Banknote size={13} />} label="Realizado no mês" value={ov.isLoading ? '··' : fmtMoney((t?.realizedInCents ?? 0) - (t?.realizedOutCents ?? 0), cur)} detail={`entradas ${fmtMoney(t?.realizedInCents ?? 0, cur)}`} testid="stat-realized" />
      </section>

      <div className="c-split">
        <section>
          <div className="c-panel-title">
            <div className="c-panel-heading"><Receipt size={14} color="var(--gold)" /><h2>Obrigações</h2><span className="c-panel-sub">{obligations.length}</span></div>
            <div className="c-filter">
              <button data-active={dirFilter === 'all'} onClick={() => setDirFilter('all')} data-testid="filter-obl-all">Todas</button>
              <button data-active={dirFilter === 'pay'} onClick={() => setDirFilter('pay')} data-testid="filter-obl-pay">A pagar</button>
              <button data-active={dirFilter === 'receive'} onClick={() => setDirFilter('receive')} data-testid="filter-obl-receive">A receber</button>
            </div>
          </div>
          {obl.isLoading ? <Skeleton rows={4} /> : obl.isError ? <ErrorState error={obl.error} onRetry={() => obl.refetch()} /> : obligations.length === 0 ? (
            <Empty icon={<Receipt size={18} />} title="Nenhuma obrigação" action={categories.length === 0 ? <button className="c-secondary" onClick={() => setModal('category')}>Criar categoria primeiro</button> : <button className="c-secondary" onClick={() => setModal('obligation')}>Registrar obrigação</button>}>
              Contas a pagar e a receber aparecem aqui com vencimento e baixa.
            </Empty>
          ) : (
            <div className="c-list">
              {obligations.map((o) => (
                <div className="c-item" key={o.id} data-testid={`row-obligation-${o.id}`}>
                  {o.direction === 'pay' ? <ArrowUpRight size={15} color="var(--gold)" /> : <ArrowDownLeft size={15} color="var(--sky)" />}
                  <div className="c-item-main">
                    <div className="c-item-title">{o.description}</div>
                    <div className="c-item-sub">Vence {fmtDate(o.dueDate)} · {categories.find((c) => c.id === o.categoryId)?.name ?? 'Sem categoria'} · restante {fmtMoney(o.remainingCents, o.currency)}</div>
                  </div>
                  <span className="c-mono" style={{ fontSize: 14 }}>{fmtMoney(o.amountCents, o.currency)}</span>
                  <span className="c-tag" data-tone={statusTone[o.status]}>{statusText[o.status] ?? o.status}</span>
                  {(o.status === 'open' || o.status === 'partial' || o.status === 'overdue') && (
                    <button className="c-primary c-sm" onClick={() => { setTarget(o); setF({ ...blank, amount: (o.remainingCents / 100).toFixed(2), accountId: accounts[0]?.id ?? '' }); setModal('settle'); }} data-testid={`button-settle-${o.id}`}>Dar baixa</button>
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="c-section">
            <div className="c-panel-title"><div className="c-panel-heading"><Tags size={14} color="var(--violet)" /><h2>Orçamentos do mês</h2></div></div>
            {budgets.isLoading ? <Skeleton rows={2} h={40} /> : budgetLines.length === 0 ? <p style={{ color: 'var(--muted-c)', fontSize: 13 }}>Nenhum orçamento definido para o mês.</p> : (
              <div className="c-list">
                {budgetLines.map((b) => {
                  const lim = b.budget?.amountCents ?? 0;
                  const pct = lim ? Math.min(100, Math.round((b.realizedCents / lim) * 100)) : 0;
                  return (
                    <div className="c-item" key={b.categoryId}><div className="c-item-main"><div className="c-item-title">{b.categoryName}</div><div className="c-progress-track"><div className="c-progress" data-tone={pct > 90 ? 'gold' : 'mint'} style={{ width: `${pct}%` }} /></div></div><span className="c-mono" style={{ fontSize: 12 }}>{fmtMoney(b.realizedCents)} / {b.budget ? fmtMoney(lim) : 'não definido'}</span></div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        <aside style={{ display: 'grid', gap: 12 }}>
          <article className="c-card c-pad">
            <div className="c-panel-title"><div className="c-panel-heading"><Landmark size={14} color="var(--mint)" /><h3>Contas</h3></div><span className="c-panel-sub">{accounts.length}</span></div>
            {book.isLoading ? <Skeleton rows={2} h={36} /> : book.isError ? <ErrorState error={book.error} onRetry={() => book.refetch()} /> : accounts.length === 0 ? <p style={{ color: 'var(--muted-c)', fontSize: 12.5, margin: 0 }}>Nenhuma conta. Crie uma para registrar baixas.</p> : accounts.map((a) => (
              <div className="c-kv" key={a.id} data-testid={`row-account-${a.id}`}><span>{a.name}<br /><small style={{ color: 'var(--quiet)' }}>{kindLabel[a.kind]}{a.institution ? ` · ${a.institution}` : ''}</small></span><b className="c-mono">{fmtMoney(a.balanceCents, a.currency)}</b></div>
            ))}
          </article>
          <article className="c-card c-pad">
            <div className="c-panel-title"><div className="c-panel-heading"><Tags size={14} color="var(--sky)" /><h3>Categorias</h3></div><span className="c-panel-sub">{categories.length}</span></div>
            {categories.length === 0 ? (
              <div style={{ display: 'grid', gap: 8 }}>
                <p style={{ color: 'var(--muted-c)', fontSize: 12.5, margin: 0 }}>Sem categorias ainda.</p>
                <button className="c-secondary c-sm" onClick={() => void run({ type: 'financeCategory.seed', scope }, 'Categorias sugeridas criadas.')} data-testid="button-seed-categories">Criar categorias sugeridas</button>
              </div>
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>{categories.map((c) => <span key={c.id} className="c-tag" data-tone={c.nature === 'income' ? 'sky' : undefined}>{c.name}</span>)}</div>
            )}
          </article>
        </aside>
      </div>

      <Modal open={!!modal} onClose={close} kicker={`Financeiro · ${scope}`} title={modal === 'account' ? 'Nova conta' : modal === 'category' ? 'Nova categoria' : modal === 'obligation' ? 'Nova obrigação' : `Baixa: ${target?.description ?? ''}`} footer={<><button className="c-secondary" onClick={close}>Cancelar</button><button className="c-primary" disabled={!valid || pending} onClick={submit} data-testid="button-submit-finance">Salvar</button></>}>
        {(modal === 'account' || modal === 'category') && <Field label="Nome"><input className="c-input" autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} data-testid="input-finance-name" /></Field>}
        {modal === 'account' && <>
          <div className="c-row">
            <Field label="Instituição"><input className="c-input" value={f.institution} onChange={(e) => setF({ ...f, institution: e.target.value })} data-testid="input-account-institution" /></Field>
            <Field label="Tipo">
              <DarkSelect
                value={f.kind}
                onChange={(v) => setF({ ...f, kind: v as FinanceAccountKind })}
                options={Object.entries(kindLabel).map(([k, v]) => ({ value: k, label: v }))}
                testId="select-account-kind"
              />
            </Field>
          </div>
          <div className="c-row">
            <Field label="Saldo inicial (R$)"><input className="c-input" inputMode="decimal" value={f.opening} onChange={(e) => setF({ ...f, opening: e.target.value })} data-testid="input-account-opening" /></Field>
            <Field label="Data do saldo"><DatePicker value={f.date} onChange={(v) => setF({ ...f, date: v })} clearable={false} testId="input-account-date" /></Field>
          </div>
        </>}
        {modal === 'category' && (
          <Field label="Natureza">
            <DarkSelect
              value={f.nature}
              onChange={(v) => setF({ ...f, nature: v as FinanceNature })}
              options={[{ value: 'expense', label: 'Despesa' }, { value: 'income', label: 'Receita' }]}
              testId="select-category-nature"
            />
          </Field>
        )}
        {modal === 'obligation' && <>
          <div className="c-filter" style={{ width: 'fit-content' }}>
            <button data-active={f.direction === 'pay'} onClick={() => setF({ ...f, direction: 'pay' })} data-testid="button-direction-pay">A pagar</button>
            <button data-active={f.direction === 'receive'} onClick={() => setF({ ...f, direction: 'receive' })} data-testid="button-direction-receive">A receber</button>
          </div>
          <Field label="Descrição"><input className="c-input" autoFocus value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} data-testid="input-obligation-description" /></Field>
          <div className="c-row">
            <Field label="Valor (R$)"><input className="c-input" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} placeholder="187,50" data-testid="input-obligation-amount" /></Field>
            <Field label="Vencimento"><DatePicker value={f.date} onChange={(v) => setF({ ...f, date: v })} clearable={false} testId="input-obligation-due" /></Field>
          </div>
          <Field label="Categoria">
            <DarkSelect
              value={f.categoryId}
              onChange={(v) => setF({ ...f, categoryId: v })}
              options={[
                { value: '', label: categories.length ? 'Escolha' : 'Crie uma categoria antes' },
                ...categories.filter((c) => (f.direction === 'pay' ? c.nature === 'expense' : c.nature === 'income')).map((c) => ({ value: c.id, label: c.name })),
              ]}
              testId="select-obligation-category"
            />
          </Field>
        </>}
        {modal === 'settle' && <>
          <Field label="Conta">
            <DarkSelect
              value={f.accountId}
              onChange={(v) => setF({ ...f, accountId: v })}
              options={[
                { value: '', label: accounts.length ? 'Escolha' : 'Crie uma conta antes' },
                ...accounts.map((a) => ({ value: a.id, label: a.name })),
              ]}
              testId="select-settle-account"
            />
          </Field>
          <div className="c-row">
            <Field label="Valor (R$)"><input className="c-input" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} data-testid="input-settle-amount" /></Field>
            <Field label="Data"><DatePicker value={f.date} onChange={(v) => setF({ ...f, date: v })} clearable={false} testId="input-settle-date" /></Field>
          </div>
        </>}
      </Modal>
    </>
  );
}
