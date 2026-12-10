import { useState } from "react";
import type {
  FinanceAccount,
  FinanceCashflow,
  FinanceCurrency,
} from "@imperador/contracts";
import { useV1, useV1Query } from "@/lib/v1-context";
import { formatFinanceMoney as money } from "@/lib/finance-money";
import { DarkSelect, Empty, ErrorState, Field, Skeleton } from "./kit";

export function FinanceCashflowPanel({
  currency,
  month,
  accounts,
}: {
  currency: FinanceCurrency;
  month: string;
  accounts: FinanceAccount[];
}) {
  const { scope } = useV1();
  const [accountId, setAccountId] = useState("");
  const query = useV1Query<FinanceCashflow>(
    month
      ? `/api/v1/finance/cashflow?scope=${scope}&month=${month}&currency=${currency}${accountId ? `&accountId=${encodeURIComponent(accountId)}` : ""}`
      : null,
  );
  const data = query.data;
  const value = (amount: number | null) =>
    amount === null ? "Indisponível" : money(amount, currency);
  return (
    <section>
      <h2>
        Fluxo de caixa · {month} · {currency}
      </h2>
      <Field label="Conta do fluxo">
        <DarkSelect
          value={accountId}
          onChange={setAccountId}
          options={[
            { value: "", label: `Todas as contas em ${currency}` },
            ...accounts
              .filter((a) => a.currency === currency)
              .map((a) => ({
                value: a.id,
                label: `${a.name}${a.archivedAt ? " · arquivada" : ""}`,
              })),
          ]}
        />
      </Field>
      {query.isLoading || !month ? (
        <Skeleton rows={4} />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : (
        data && (
          <>
            <dl className="c-finance-totals c-card c-pad">
              <div>
                <dt>Saldo inicial registrado</dt>
                <dd>{value(data.openingBalanceCents)}</dd>
              </div>
              <div>
                <dt>Saldo ao fim do mês com movimentos conhecidos</dt>
                <dd>{value(data.closingRecordedCents)}</dd>
              </div>
              <div>
                <dt>A receber no mês · sem conta prevista</dt>
                <dd>{money(data.expectedInCents, currency)}</dd>
              </div>
              <div>
                <dt>A pagar no mês · sem conta prevista</dt>
                <dd>{money(data.expectedOutCents, currency)}</dd>
              </div>
              <div>
                <dt>Saldo projetado após obrigações do mês</dt>
                <dd>{value(data.projectedClosingCents)}</dd>
              </div>
            </dl>
            {data.projectedClosingCents !== null &&
              data.projectedClosingCents < 0 && (
                <p className="c-finance-warning">
                  As obrigações em aberto do mês projetam saldo negativo. Nenhum
                  lançamento foi alterado.
                </p>
              )}
            {accountId && (
              <p className="c-item-sub">
                A projeção por conta fica indisponível: os títulos ainda não
                indicam qual conta será usada.
              </p>
            )}
            {!data.accounts.length ? (
              <Empty title="Sem conta nesta moeda">
                Movimentos sem conta aparecem abaixo, sem compor saldo.
              </Empty>
            ) : (
              <div className="c-finance-preview">
                <table>
                  <caption>
                    Movimentação por conta · transferências separadas · estornos
                    na data efetiva
                  </caption>
                  <thead>
                    <tr>
                      <th>Conta / base</th>
                      <th>Inicial</th>
                      <th>Entradas</th>
                      <th>Saídas</th>
                      <th>Transferências recebidas</th>
                      <th>Transferências enviadas</th>
                      <th>Saldo registrado ao fim</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.accounts.map((account) => (
                      <tr key={account.accountId}>
                        <td>
                          {account.accountName}
                          {account.archived ? " · arquivada" : ""}
                          <p>
                            Base em {account.baseDate}:{" "}
                            {money(account.baseCents, currency)}
                          </p>
                        </td>
                        <td>{value(account.openingBalanceCents)}</td>
                        <td>{money(account.realizedInCents, currency)}</td>
                        <td>{money(account.realizedOutCents, currency)}</td>
                        <td>{money(account.transferInCents, currency)}</td>
                        <td>{money(account.transferOutCents, currency)}</td>
                        <td>{value(account.closingRecordedCents)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {!!(
              data.unassigned.realizedInCents ||
              data.unassigned.realizedOutCents ||
              data.unassigned.transferInCents ||
              data.unassigned.transferOutCents
            ) && (
              <article className="c-card c-pad">
                <h3>Sem conta vinculada · fora dos saldos</h3>
                <p>
                  Entradas {money(data.unassigned.realizedInCents, currency)} ·
                  saídas {money(data.unassigned.realizedOutCents, currency)} ·
                  transferências recebidas{" "}
                  {money(data.unassigned.transferInCents, currency)} · enviadas{" "}
                  {money(data.unassigned.transferOutCents, currency)}.
                </p>
              </article>
            )}
            <ul className="c-item-sub">
              {data.notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          </>
        )
      )}
    </section>
  );
}
