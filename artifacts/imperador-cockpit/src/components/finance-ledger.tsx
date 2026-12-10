import { useState } from "react";
import type {
  FinanceAccount,
  FinanceMovement,
  FinanceObligation,
} from "@imperador/contracts";
import { useV1, useV1Query } from "@/lib/v1-context";
import { fmtDate, messageOf } from "@/lib/v1-api";
import {
  formatFinanceMoney as money,
  readFinanceMoney,
} from "@/lib/finance-money";
import {
  DarkSelect,
  DatePicker,
  Empty,
  ErrorState,
  Field,
  Modal,
  Skeleton,
} from "./kit";

const movementNames: Record<FinanceMovement["kind"], string> = {
  settlement: "Baixa",
  transfer: "Transferência",
  reversal: "Estorno",
  statement: "Extrato importado",
  direct: "Movimento direto",
};

export function FinanceMovementList({
  movements,
  accounts,
  today,
}: {
  movements: FinanceMovement[];
  accounts: FinanceAccount[];
  today: string;
}) {
  const { scope, run, pending } = useV1();
  const [target, setTarget] = useState<FinanceMovement | null>(null);
  const [date, setDate] = useState(today);
  const [reason, setReason] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  return (
    <>
      {!movements.length ? (
        <Empty title="Nenhum movimento registrado">
          As baixas, transferências e importações confirmadas aparecem aqui.
        </Empty>
      ) : (
        <div className="c-list">
          {movements.map((movement) => (
            <article
              className="c-item c-finance-item"
              key={movement.id}
              data-testid={`row-finance-movement-${movement.id}`}
            >
              <div className="c-item-main">
                <strong className="c-item-title">{movement.description}</strong>
                <div className="c-item-sub">
                  {fmtDate(movement.date)} · {movementNames[movement.kind]} ·{" "}
                  {accounts.find((account) => account.id === movement.accountId)
                    ?.name ??
                    (movement.accountId ? "Conta vinculada" : "Sem conta")}{" "}
                  · {movement.currency}
                </div>
                {movement.reversedById && (
                  <p className="c-item-sub">
                    Estornado; o movimento original foi preservado.
                  </p>
                )}
                {movement.reason && (
                  <p className="c-item-sub">Motivo: {movement.reason}</p>
                )}
                {movement.transferId && (
                  <p className="c-item-sub">
                    {movement.kind === "direct"
                      ? "Tarifa vinculada à transferência, registrada como despesa."
                      : "Transferência vinculada às contrapartidas. O valor transferido não representa receita ou despesa."}
                  </p>
                )}
              </div>
              <span className="c-mono">
                {movement.flow === "in" ? "+" : "−"}{" "}
                {money(movement.amountCents, movement.currency)}
              </span>
              {movement.kind !== "reversal" && !movement.reversedById && (
                <button
                  className="c-secondary c-sm"
                  onClick={() => {
                    setTarget(movement);
                    setDate(today);
                    setReason("");
                    setErrorMessage("");
                  }}
                  data-testid={`button-reverse-${movement.id}`}
                >
                  Registrar estorno
                </button>
              )}
            </article>
          ))}
        </div>
      )}
      <Modal
        open={!!target}
        onClose={() => {
          if (!pending) setTarget(null);
        }}
        title="Confirmar estorno"
        kicker="Financeiro · Histórico preservado"
        footer={
          <div className="c-finance-actions">
            <button
              className="c-secondary"
              disabled={pending}
              onClick={() => setTarget(null)}
            >
              Cancelar
            </button>
            <button
              className="c-primary"
              disabled={
                pending ||
                !target ||
                !reason.trim() ||
                !date ||
                date > today ||
                date < target.date
              }
              onClick={async () => {
                if (!target) return;
                setErrorMessage("");
                const result = await run(
                  {
                    type: "financeMovement.reverse",
                    scope,
                    movementId: target.id,
                    date,
                    reason: reason.trim(),
                  },
                  "Estorno registrado no livro financeiro.",
                  { onError: (error) => setErrorMessage(messageOf(error)) },
                );
                if (result) setTarget(null);
              }}
              data-testid="button-confirm-finance-reversal"
            >
              Confirmar estorno ocorrido
            </button>
          </div>
        }
      >
        {target && (
          <p>
            {target.description} · {money(target.amountCents, target.currency)}.{" "}
            {target.transferId
              ? "O estorno abrange as contrapartidas e a tarifa vinculada da transferência."
              : "Uma nova movimentação contrária será registrada; a obrigação vinculada voltará a refletir o valor em aberto."}
          </p>
        )}
        <Field label="Data do estorno">
          <DatePicker value={date} clearable={false} onChange={setDate} />
        </Field>
        <Field label="Motivo *">
          <textarea
            className="c-input"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            data-testid="input-reversal-reason"
          />
        </Field>
        {errorMessage && (
          <p role="alert">{errorMessage} Seus campos foram preservados.</p>
        )}
      </Modal>
    </>
  );
}

export function FinanceLedger({
  accounts,
  today,
}: {
  accounts: FinanceAccount[];
  today: string;
}) {
  const { scope, run, pending } = useV1();
  const [accountId, setAccountId] = useState("");
  const account = accounts.find((item) => item.id === accountId);
  const details = useV1Query<{
    account: FinanceAccount;
    movements: FinanceMovement[];
  }>(account ? `/api/v1/finance/accounts/${account.id}?scope=${scope}` : null);
  const [transfer, setTransfer] = useState(false);
  const blank = {
    from: "",
    to: "",
    amount: "",
    destination: "",
    fee: "0",
    date: today,
    description: "",
  };
  const [form, setForm] = useState(blank);
  const [errorMessage, setErrorMessage] = useState("");
  const from = accounts.find((item) => item.id === form.from),
    to = accounts.find((item) => item.id === form.to);
  const cross = !!from && !!to && from.currency !== to.currency;
  const amount = readFinanceMoney(form.amount),
    destination = readFinanceMoney(form.destination),
    fee = readFinanceMoney(form.fee);
  const valid =
    !!from &&
    !!to &&
    from.id !== to.id &&
    amount.cents !== null &&
    amount.cents > 0 &&
    fee.cents !== null &&
    fee.cents >= 0 &&
    (!cross || (destination.cents !== null && destination.cents > 0)) &&
    !!form.date &&
    form.date <= today;
  return (
    <>
      <div className="c-toolbar">
        <Field label="Movimentos da conta">
          <DarkSelect
            value={accountId}
            onChange={setAccountId}
            options={[
              { value: "", label: "Escolha uma conta" },
              ...accounts.map((item) => ({
                value: item.id,
                label: `${item.name} · ${item.currency}`,
              })),
            ]}
            testId="select-finance-ledger-account"
          />
        </Field>
        <button
          className="c-secondary"
          disabled={accounts.filter((item) => !item.archivedAt).length < 2}
          onClick={() => {
            setForm(blank);
            setErrorMessage("");
            setTransfer(true);
          }}
          data-testid="button-finance-transfer"
        >
          Registrar transferência
        </button>
      </div>
      {!account ? (
        <Empty title="Escolha a conta para consultar o histórico">
          Movimentos e contrapartidas são exibidos na moeda original.
        </Empty>
      ) : details.isLoading ? (
        <Skeleton rows={3} />
      ) : details.isError ? (
        <ErrorState error={details.error} onRetry={() => details.refetch()} />
      ) : (
        details.data && (
          <>
            <p className="c-panel-sub">
              Saldo atual:{" "}
              {money(
                details.data.account.balanceCents,
                details.data.account.currency,
              )}{" "}
              · histórico completo da conta
            </p>
            <FinanceMovementList
              movements={details.data.movements}
              accounts={accounts}
              today={today}
            />
          </>
        )
      )}
      <Modal
        open={transfer}
        onClose={() => {
          if (!pending) setTransfer(false);
        }}
        title="Registrar transferência entre contas"
        kicker="Financeiro · Valores efetivos"
        footer={
          <div className="c-finance-actions">
            <button
              className="c-secondary"
              disabled={pending}
              onClick={() => setTransfer(false)}
            >
              Cancelar
            </button>
            <button
              className="c-primary"
              disabled={!valid || pending}
              onClick={async () => {
                if (!valid) return;
                setErrorMessage("");
                const result = await run(
                  {
                    type: "financeTransfer.record",
                    scope,
                    fromAccountId: form.from,
                    toAccountId: form.to,
                    date: form.date,
                    amountCents: amount.cents!,
                    description: form.description.trim(),
                    destinationCents: cross ? destination.cents : null,
                    feeCents: fee.cents!,
                  },
                  "Transferência registrada com as duas contrapartidas.",
                  { onError: (error) => setErrorMessage(messageOf(error)) },
                );
                if (result) {
                  setTransfer(false);
                  setAccountId(form.from);
                }
              }}
              data-testid="button-confirm-finance-transfer"
            >
              Confirmar transferência ocorrida
            </button>
          </div>
        }
      >
        <p className="c-item-sub">
          Informe os valores que efetivamente saíram e chegaram. Este registro
          não realiza transferência bancária nem usa cotação automática.
        </p>
        <div className="c-row">
          <Field label="Conta de origem">
            <DarkSelect
              value={form.from}
              onChange={(from) => setForm({ ...form, from, destination: "" })}
              options={[
                { value: "", label: "Escolha" },
                ...accounts
                  .filter((item) => !item.archivedAt)
                  .map((item) => ({
                    value: item.id,
                    label: `${item.name} · ${item.currency}`,
                  })),
              ]}
            />
          </Field>
          <Field label="Conta de destino">
            <DarkSelect
              value={form.to}
              onChange={(to) => setForm({ ...form, to, destination: "" })}
              options={[
                { value: "", label: "Escolha" },
                ...accounts
                  .filter((item) => !item.archivedAt && item.id !== form.from)
                  .map((item) => ({
                    value: item.id,
                    label: `${item.name} · ${item.currency}`,
                  })),
              ]}
            />
          </Field>
        </div>
        <div className="c-row">
          <Field label={`Valor transferido (${from?.currency ?? "origem"})`}>
            <input
              className="c-input"
              inputMode="decimal"
              value={form.amount}
              onChange={(event) =>
                setForm({ ...form, amount: event.target.value })
              }
            />
          </Field>
          <Field label={`Tarifa adicional (${from?.currency ?? "origem"})`}>
            <input
              className="c-input"
              inputMode="decimal"
              value={form.fee}
              onChange={(event) =>
                setForm({ ...form, fee: event.target.value })
              }
            />
          </Field>
        </div>
        {cross && (
          <Field label={`Valor recebido (${to!.currency})`}>
            <input
              className="c-input"
              inputMode="decimal"
              value={form.destination}
              onChange={(event) =>
                setForm({ ...form, destination: event.target.value })
              }
            />
          </Field>
        )}
        <Field label="Data efetiva">
          <DatePicker
            value={form.date}
            clearable={false}
            onChange={(date) => setForm({ ...form, date })}
          />
        </Field>
        <Field label="Descrição">
          <input
            className="c-input"
            value={form.description}
            onChange={(event) =>
              setForm({ ...form, description: event.target.value })
            }
          />
        </Field>
        {from && to && valid && (
          <p className="c-item-sub">
            Origem: {money(amount.cents!, from.currency)} + tarifa{" "}
            {money(fee.cents!, from.currency)}. Destino:{" "}
            {money(cross ? destination.cents! : amount.cents!, to.currency)}.
          </p>
        )}
        {[
          form.amount && amount.error,
          fee.error,
          cross && form.destination && destination.error,
          errorMessage,
        ]
          .filter(Boolean)
          .map((error, index) => (
            <p key={index} role="alert">
              {error}
            </p>
          ))}
      </Modal>
    </>
  );
}

export function FinanceObligationDetails({
  id,
  accounts,
  today,
  onClose,
  onSettle,
}: {
  id: string;
  accounts: FinanceAccount[];
  today: string;
  onClose: () => void;
  onSettle: (obligation: FinanceObligation) => void;
}) {
  const { scope } = useV1();
  const query = useV1Query<{
    obligation: FinanceObligation;
    movements: FinanceMovement[];
  }>(`/api/v1/finance/obligations/${encodeURIComponent(id)}?scope=${scope}`);
  const item = query.data?.obligation;
  return (
    <Modal
      open
      onClose={onClose}
      title={item?.description ?? "Histórico da obrigação"}
      kicker="Financeiro · Baixas e estornos"
      footer={
        <div className="c-finance-actions">
          <button className="c-secondary" onClick={onClose}>
            Fechar
          </button>
          {item && item.remainingCents > 0 && item.status !== "cancelled" && (
            <button className="c-primary" onClick={() => onSettle(item)}>
              Registrar baixa
            </button>
          )}
        </div>
      }
    >
      {query.isLoading ? (
        <Skeleton rows={3} />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : (
        item && (
          <>
            <p>
              Total {money(item.amountCents, item.currency)} · baixado{" "}
              {money(item.settledCents, item.currency)} · restante{" "}
              {money(item.remainingCents, item.currency)}
            </p>
            <p className="c-item-sub">
              Vencimento {fmtDate(item.dueDate)} · competência{" "}
              {item.competence ?? "não informada"}
            </p>
            <FinanceMovementList
              movements={query.data!.movements}
              accounts={accounts}
              today={today}
            />
          </>
        )
      )}
    </Modal>
  );
}
