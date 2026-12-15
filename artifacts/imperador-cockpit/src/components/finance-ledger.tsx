import { useState } from "react";
import { AlertTriangle, ArrowLeftRight, RotateCcw } from "lucide-react";
import {
  Alert,
  AlertDescription,
} from "@workspace/imperador-design-system/components/ui/alert";
import { Button } from "@workspace/imperador-design-system/components/ui/button";
import { Card } from "@workspace/imperador-design-system/components/ui/card";
import { Input } from "@workspace/imperador-design-system/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/imperador-design-system/components/ui/table";
import { Textarea } from "@workspace/imperador-design-system/components/ui/textarea";
import { cn } from "@workspace/imperador-design-system/lib/utils";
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
  ToneBadge,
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
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Data</TableHead>
                  <TableHead>Descrição / detalhes</TableHead>
                  <TableHead>Tipo</TableHead>
                  <TableHead className="text-right">Valor</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {movements.map((movement) => (
                  <TableRow
                    key={movement.id}
                    data-testid={`row-finance-movement-${movement.id}`}
                  >
                    <TableCell className="whitespace-nowrap align-top font-mono text-xs text-muted-foreground tabular-nums">
                      {fmtDate(movement.date)}
                    </TableCell>
                    <TableCell className="align-top">
                      <div className="break-words text-sm font-medium text-foreground">
                        {movement.description}
                      </div>
                      <div className="mt-0.5 text-xs text-muted-foreground">
                        {accounts.find(
                          (account) => account.id === movement.accountId,
                        )?.name ??
                          (movement.accountId
                            ? "Conta vinculada"
                            : "Sem conta")}{" "}
                        · {movement.currency}
                      </div>
                      {movement.reversedById && (
                        <p className="mt-1 text-xs text-chart-3">
                          Estornado; o movimento original foi preservado.
                        </p>
                      )}
                      {movement.reason && (
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          Motivo: {movement.reason}
                        </p>
                      )}
                      {movement.transferId && (
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {movement.kind === "direct"
                            ? "Tarifa vinculada à transferência, registrada como despesa."
                            : "Transferência vinculada às contrapartidas. O valor transferido não representa receita ou despesa."}
                        </p>
                      )}
                    </TableCell>
                    <TableCell className="align-top">
                      <ToneBadge
                        tone={
                          movement.kind === "reversal"
                            ? "rose"
                            : movement.kind === "transfer"
                              ? "sky"
                              : "neutral"
                        }
                      >
                        {movementNames[movement.kind]}
                      </ToneBadge>
                    </TableCell>
                    <TableCell
                      className={cn(
                        "whitespace-nowrap text-right align-top font-mono text-xs font-semibold tabular-nums",
                        movement.flow === "in"
                          ? "text-chart-2"
                          : "text-foreground",
                      )}
                    >
                      {movement.flow === "in" ? "+" : "−"}{" "}
                      {money(movement.amountCents, movement.currency)}
                    </TableCell>
                    <TableCell className="text-right align-top">
                      {movement.kind !== "reversal" &&
                        !movement.reversedById && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setTarget(movement);
                              setDate(today);
                              setReason("");
                              setErrorMessage("");
                            }}
                            data-testid={`button-reverse-${movement.id}`}
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            Registrar estorno
                          </Button>
                        )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </Card>
      )}

      <Modal
        open={!!target}
        onClose={() => {
          if (!pending) setTarget(null);
        }}
        title="Confirmar estorno"
        kicker="Financeiro · Histórico preservado"
        footer={
          <div className="flex w-full flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => setTarget(null)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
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
            </Button>
          </div>
        }
      >
        {target && (
          <p className="text-xs leading-relaxed text-muted-foreground">
            <strong className="font-medium text-foreground">
              {target.description}
            </strong>{" "}
            ·{" "}
            <span className="font-mono text-foreground tabular-nums">
              {money(target.amountCents, target.currency)}
            </span>
            .{" "}
            {target.transferId
              ? "O estorno abrange as contrapartidas e a tarifa vinculada da transferência."
              : "Uma nova movimentação contrária será registrada; a obrigação vinculada voltará a refletir o valor em aberto."}
          </p>
        )}
        <Field label="Data do estorno">
          <DatePicker value={date} clearable={false} onChange={setDate} />
        </Field>
        <Field label="Motivo *">
          <Textarea
            className="min-h-[84px]"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            data-testid="input-reversal-reason"
          />
        </Field>
        {errorMessage && (
          <Alert
            variant="destructive"
            role="alert"
            className="border-destructive/40 bg-destructive/10 py-2.5"
          >
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <AlertDescription className="text-xs text-foreground">
              {errorMessage} Seus campos foram preservados.
            </AlertDescription>
          </Alert>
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
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="w-full max-w-[320px] min-w-[220px]">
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
        </div>
        <Button
          type="button"
          variant="outline"
          disabled={accounts.filter((item) => !item.archivedAt).length < 2}
          onClick={() => {
            setForm(blank);
            setErrorMessage("");
            setTransfer(true);
          }}
          data-testid="button-finance-transfer"
        >
          <ArrowLeftRight className="h-4 w-4" />
          Registrar transferência
        </Button>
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
          <div className="grid gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-4 py-3">
              <span className="font-mono text-xs uppercase tracking-[0.08em] text-muted-foreground">
                Saldo atual · histórico completo da conta
              </span>
              <strong className="font-mono text-base font-semibold text-foreground tabular-nums">
                {money(
                  details.data.account.balanceCents,
                  details.data.account.currency,
                )}
              </strong>
            </div>
            <FinanceMovementList
              movements={details.data.movements}
              accounts={accounts}
              today={today}
            />
          </div>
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
          <div className="flex w-full flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => setTransfer(false)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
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
            </Button>
          </div>
        }
      >
        <p className="text-xs leading-relaxed text-muted-foreground">
          Informe os valores que efetivamente saíram e chegaram. Este registro
          não realiza transferência bancária nem usa cotação automática.
        </p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label={`Valor transferido (${from?.currency ?? "origem"})`}>
            <Input
              inputMode="decimal"
              className="font-mono tabular-nums"
              value={form.amount}
              onChange={(event) =>
                setForm({ ...form, amount: event.target.value })
              }
            />
          </Field>
          <Field label={`Tarifa adicional (${from?.currency ?? "origem"})`}>
            <Input
              inputMode="decimal"
              className="font-mono tabular-nums"
              value={form.fee}
              onChange={(event) =>
                setForm({ ...form, fee: event.target.value })
              }
            />
          </Field>
        </div>
        {cross && (
          <Field label={`Valor recebido (${to!.currency})`}>
            <Input
              inputMode="decimal"
              className="font-mono tabular-nums"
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
          <Input
            value={form.description}
            onChange={(event) =>
              setForm({ ...form, description: event.target.value })
            }
          />
        </Field>
        {from && to && valid && (
          <p className="rounded-lg border border-border bg-muted/30 px-3 py-2 font-mono text-xs text-muted-foreground tabular-nums">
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
            <Alert
              key={index}
              variant="destructive"
              role="alert"
              className="border-destructive/40 bg-destructive/10 py-2.5"
            >
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <AlertDescription className="text-xs text-foreground">
                {error}
              </AlertDescription>
            </Alert>
          ))}
      </Modal>
    </div>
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
        <div className="flex w-full flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Fechar
          </Button>
          {item && item.remainingCents > 0 && item.status !== "cancelled" && (
            <Button type="button" onClick={() => onSettle(item)}>
              Registrar baixa
            </Button>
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
          <div className="grid gap-3">
            <div className="grid grid-cols-1 gap-2 rounded-lg border border-border bg-muted/30 p-3 sm:grid-cols-3">
              <div>
                <div className="font-mono text-[11px] uppercase text-muted-foreground">
                  Total
                </div>
                <div className="font-mono text-sm font-semibold text-foreground tabular-nums">
                  {money(item.amountCents, item.currency)}
                </div>
              </div>
              <div>
                <div className="font-mono text-[11px] uppercase text-muted-foreground">
                  Baixado
                </div>
                <div className="font-mono text-sm font-semibold text-chart-2 tabular-nums">
                  {money(item.settledCents, item.currency)}
                </div>
              </div>
              <div>
                <div className="font-mono text-[11px] uppercase text-muted-foreground">
                  Restante
                </div>
                <div className="font-mono text-sm font-semibold text-chart-3 tabular-nums">
                  {money(item.remainingCents, item.currency)}
                </div>
              </div>
            </div>
            <p className="font-mono text-xs text-muted-foreground tabular-nums">
              Vencimento {fmtDate(item.dueDate)} · competência{" "}
              {item.competence ?? "não informada"}
            </p>
            <FinanceMovementList
              movements={query.data!.movements}
              accounts={accounts}
              today={today}
            />
          </div>
        )
      )}
    </Modal>
  );
}
