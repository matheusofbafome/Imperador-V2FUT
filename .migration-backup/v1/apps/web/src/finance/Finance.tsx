// Item 4 — Financeiro: Visão geral, títulos (pagar/receber), contas, categorias e orçamento.
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import type { FinanceOverview, FinanceReviewKind } from '@imperador/contracts';
import { Button } from '@imperador/interface-engine/controls';
import { DataGrid, EngineGrid, SectionHeader, StatBlock, Surface } from '@imperador/interface-engine/primitives';
import { EnvironmentBoundary, EnvironmentNav, useEnvironmentRead } from '../environment-ui';
import { PageTitle } from '../ui';
import { useApp } from '../state';
import { ObligationDetail, ObligationEditor, Obligations } from './FinanceObligations';
import { AccountDetail, Accounts, Categories } from './FinanceAccounts';
import { Budgets } from './FinanceBudgets';
import { Classify, QuickEntry } from './FinanceEntries';
import { FinanceImport } from './FinanceImport';
import { FinanceScenarios } from './FinanceScenarios';
import { Consolidated } from './FinanceConsolidated';
import { SliceControls, civilLabel, money, obligationStatusText, useFinanceSlice } from './shared';
import './finance.css';

const nav = [
  { label: 'Visão geral', path: '/financeiro/visao-geral' },
  { label: 'Lançar', path: '/financeiro/lancar' },
  { label: 'Classificar', path: '/financeiro/classificar' },
  { label: 'Pagar e receber', path: '/financeiro/titulos', matches: ['/financeiro/titulos/'] },
  { label: 'Contas', path: '/financeiro/contas', matches: ['/financeiro/contas/'] },
  { label: 'Categorias', path: '/financeiro/categorias' },
  { label: 'Orçamento', path: '/financeiro/orcamento' },
  { label: 'Importar extrato', path: '/financeiro/importar' },
  { label: 'Cenários', path: '/financeiro/cenarios' },
];
export function FinanceRoutes() {
  const { pathname } = useLocation();
  const { scope } = useApp();
  return (
    <>
      <PageTitle
        eyebrow={`Imperador / Financeiro · ${scope === 'pessoal' ? 'Livro pessoal' : 'Livro profissional'}`}
        title="Financeiro"
        description="O que se espera pagar e receber, o que foi informado como realizado e quanto cabe no orçamento. Registrar uma baixa não executa operação bancária."
      />
      <EnvironmentNav label="Módulos do Financeiro" items={nav} path={pathname} />
      <Routes>
        <Route index element={<Navigate to="visao-geral" replace />} />
        <Route path="visao-geral" element={<Overview />} />
        <Route path="lancar" element={<QuickEntry />} />
        <Route path="classificar" element={<Classify />} />
        <Route path="titulos" element={<Obligations />} />
        <Route path="titulos/novo" element={<ObligationEditor />} />
        <Route path="titulos/:id" element={<ObligationDetail />} />
        <Route path="contas" element={<Accounts />} />
        <Route path="contas/:id" element={<AccountDetail />} />
        <Route path="categorias" element={<Categories />} />
        <Route path="orcamento" element={<Budgets />} />
        <Route path="importar" element={<FinanceImport />} />
        <Route path="cenarios" element={<FinanceScenarios />} />
        <Route path="*" element={<Navigate to="visao-geral" replace />} />
      </Routes>
    </>
  );
}
const reviewLabels: Record<FinanceReviewKind, string> = {
  overdue: 'Vencido e pendente',
  no_compatible_account: 'Sem conta na moeda do título',
  no_budget: 'Categoria sem orçamento no mês',
  over_limit: 'Acima do limite',
  unclassified: 'Movimentos sem categoria',
};
function Overview() {
  const { scope } = useApp();
  const { month, query } = useFinanceSlice();
  const read = useEnvironmentRead<FinanceOverview>(`/api/v1/finance/overview?scope=${scope}&month=${month}`);
  const data = read.data;
  return (
    <EnvironmentBoundary data={data} error={read.error} refresh={read.refresh}>
      {data && (
        <div className="finance-stack">
          <Surface label="Como está o mês">
            <SectionHeader
              eyebrow="Recorte"
              title="Como está o mês"
              description="Saldo registrado inclui todas as datas; a pagar e a receber usam o vencimento; o caixa realizado usa a data efetiva. Moedas nunca se somam."
              actions={<SliceControls withCurrency={false} />}
            />
            {data.totals.length === 0 && (
              <p className="field-help">
                Nenhuma conta ou título neste livro ainda.{' '}
                <Link to="/financeiro/contas">Cadastre uma conta</Link> ou{' '}
                <Link to="/financeiro/titulos/novo">um lançamento</Link>.
              </p>
            )}
          </Surface>
          {data.totals.map((t) => (
            <section key={t.currency} aria-label={`Totais em ${t.currency}`}>
              <EngineGrid variant="stats">
                <Surface>
                  <StatBlock label={`Saldo registrado · ${t.currency}`} value={money(t.balanceCents, t.currency)} detail="Contas ativas nesta moeda" />
                </Surface>
                <Surface>
                  <StatBlock label="A pagar no mês" value={money(t.payableCents, t.currency)} detail={t.overdueCount ? `${t.overdueCount} vencido(s) pendente(s)` : 'Restante dos títulos'} />
                </Surface>
                <Surface>
                  <StatBlock label="A receber no mês" value={money(t.receivableCents, t.currency)} detail="Restante dos títulos" />
                </Surface>
                <Surface>
                  <StatBlock label="Caixa realizado" value={money(t.realizedInCents - t.realizedOutCents, t.currency)} detail={`Entradas ${money(t.realizedInCents, t.currency)} · saídas ${money(t.realizedOutCents, t.currency)}`} />
                </Surface>
              </EngineGrid>
              {(t.unclassifiedCount ?? 0) > 0 && (
                <p className="field-help">
                  {t.unclassifiedCount} movimento(s) em {t.currency} sem categoria: já contam nos totais acima. <Link to="/financeiro/classificar">Classificar</Link>
                </p>
              )}
            </section>
          ))}
          <Consolidated overview={data} />
          <div className="finance-columns">
            <Surface label="Próximos vencimentos">
              <SectionHeader
                title="Próximos vencimentos"
                actions={
                  <Button asChild variant="primary" size="compact">
                    <Link to="/financeiro/titulos/novo">Novo lançamento</Link>
                  </Button>
                }
              />
              <DataGrid
                caption="Títulos com restante no recorte"
                rows={data.upcoming}
                rowKey={(row) => row.id}
                columns={[
                  { key: 'due', label: 'Vencimento', mono: true, render: (row) => civilLabel(row.dueDate) },
                  { key: 'title', label: 'Título', size: 'flex', render: (row) => <Link to={`/financeiro/titulos/${row.id}?${query}`}>{row.description}</Link> },
                  { key: 'status', label: 'Situação', render: (row) => obligationStatusText(row) },
                  { key: 'rest', label: 'Restante', align: 'end', mono: true, render: (row) => `${row.direction === 'pay' ? '−' : '+'} ${money(row.remainingCents, row.currency)}` },
                ]}
              />
            </Surface>
            <Surface label="Revisão">
              <SectionHeader title="Revisão" description="Regras determinísticas, sem IA. Abrir não registra baixa nem presume pagamento." />
              {data.review.length ? (
                <ul className="day-list">
                  {data.review.map((item) => (
                    <li key={`${item.kind}-${item.refId}`}>
                      <Link to={item.kind === 'no_budget' || item.kind === 'over_limit' ? `/financeiro/orcamento?${query}` : `/financeiro/titulos/${item.refId}`}>
                        {item.title}
                      </Link>
                      <span className="field-help">
                        {reviewLabels[item.kind]}
                        {item.amountCents != null ? ` · ${money(item.amountCents, item.currency)}` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="field-help">Nada a revisar neste recorte.</p>
              )}
            </Surface>
          </div>
        </div>
      )}
    </EnvironmentBoundary>
  );
}
