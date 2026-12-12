import { useState } from "react";
import { Link } from "wouter";
import { AlertTriangle, RotateCcw } from "lucide-react";
import {
  Alert,
  AlertDescription,
} from "@workspace/imperador-design-system/components/ui/alert";
import { Button } from "@workspace/imperador-design-system/components/ui/button";
import { Input } from "@workspace/imperador-design-system/components/ui/input";
import { cn } from "@workspace/imperador-design-system/lib/utils";
import type {
  DayCapacity,
  DayPlanBatchList,
  PlanProposal,
  ProposalReason,
  ReplanPreview,
  ReplanSkipReason,
} from "@imperador/contracts";
import {
  Checkbox,
  DatePicker,
  ErrorState,
  Field,
  Modal,
  Skeleton,
  ToneBadge,
} from "@/components/kit";
import { useV1, useV1Query } from "@/lib/v1-context";
import {
  addDays,
  fmtDate,
  fmtDateTime,
  fmtMinutes,
  isoDate,
  messageOf,
  parseDate,
  postJson,
  request,
} from "@/lib/v1-api";
import {
  replanFromPreview,
  scheduleFromProposal,
} from "@/lib/planning-command";

const reasons: Record<ProposalReason, string> = {
  NO_ESTIMATE: "Falta estimativa de duração",
  NO_WINDOW: "Sem janela disponível no período",
  UNKNOWN_CAPACITY: "Capacidade incompleta: faltam durações ou pausas",
  FIXED_PLANNING: "Planejamento fixo preservado",
  BEYOND_DEADLINE: "Não cabe antes do prazo externo",
  REST_DAY: "Dia de descanso",
  BLOCKED: "Aguardando ou bloqueada por dependência",
  PARTIAL: "Parte ficou sem janela",
};
const skipReasons: Record<ReplanSkipReason, string> = {
  NOT_FOUND: "Não encontrada neste âmbito",
  CLOSED: "Encerrada ou arquivada",
  WAITING: "Aguardando",
  BLOCKED: "Dependência pendente",
  STUDY_LINKED: "Reagende pelo cronograma de Estudos",
  FIXED_PLANNING: "Planejamento fixo preservado",
  BEYOND_EXTERNAL_DEADLINE: "Destino posterior ao prazo externo",
  UNCHANGED: "Já está nesse dia",
};
type Prepared =
  | { kind: "suggest"; value: PlanProposal }
  | { kind: "replan"; value: ReplanPreview };

function Capacity({
  capacity,
  proposed = 0,
}: {
  capacity: DayCapacity;
  proposed?: number;
}) {
  const unavailable =
    capacity.state === "unconfigured" ||
    capacity.state === "rest" ||
    capacity.state === "closed";
  const uncertain = !capacity.estimateCertain || capacity.breakMinutes === null;
  return (
    <div
      className="grid gap-1 rounded-lg border border-border bg-muted/25 px-3.5 py-2.5 text-xs"
      data-testid={`planning-capacity-${capacity.day}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong className="font-mono font-semibold text-foreground tabular-nums">
          {fmtDate(capacity.day)}
        </strong>
        {capacity.overloadMinutes > 0 && (
          <ToneBadge tone="rose">
            Sobrecarga {fmtMinutes(capacity.overloadMinutes)}
          </ToneBadge>
        )}
      </div>
      <div className="text-muted-foreground">
        {capacity.state === "rest"
          ? "Descanso"
          : capacity.state === "closed"
            ? "Janela encerrada"
            : capacity.state === "unconfigured"
              ? "Capacidade não configurada"
              : `${fmtMinutes(capacity.reservedMinutes)} reservados (inclui ${fmtMinutes(capacity.workReserveBalance)} de trabalho) · ${capacity.breakMinutes === null ? "pausas não informadas" : `${fmtMinutes(capacity.breakMinutes)} de pausas`}`}
      </div>
      {!unavailable && (
        <div className="font-mono text-[11px] text-muted-foreground tabular-nums">
          {uncertain
            ? "Capacidade inconclusiva; faltam durações ou pausas."
            : `${fmtMinutes(Math.max(0, capacity.unallocatedMinutes ?? 0))} disponíveis antes da proposta`}
          {proposed > 0 ? ` · ${fmtMinutes(proposed)} propostos` : ""}
          {capacity.overloadMinutes > 0
            ? ` · ${fmtMinutes(capacity.overloadMinutes)} de sobrecarga`
            : ""}
        </div>
      )}
    </div>
  );
}

/** Proposals remain local until explicit confirmation through the existing domain command. */
export function AdaptivePlanning({
  today,
  configured,
  onClose,
  initialFrom,
  initialPeriod = "day",
}: {
  today: string;
  configured: boolean;
  onClose: () => void;
  initialFrom?: string;
  initialPeriod?: "day" | "week";
}) {
  const { scope, state, session, run, pending } = useV1();
  const [mode, setMode] = useState<"suggest" | "replan">("suggest");
  const [period, setPeriod] = useState<"day" | "week">(initialPeriod);
  const [from, setFrom] = useState(initialFrom ?? today);
  const [selected, setSelected] = useState<string[]>([]);
  const [approved, setApproved] = useState<string[]>([]);
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);
  const [query, setQuery] = useState("");
  const history = useV1Query<DayPlanBatchList>(
    `/api/v1/day-plan/replans?scope=${scope}`,
  );
  const busy = loading || pending;
  const to = period === "week" ? isoDate(addDays(parseDate(from), 6)) : from;
  const available = (state?.tasks ?? []).filter(
    (task) =>
      !task.archivedAt && !["completed", "cancelled"].includes(task.status),
  );
  const filtered = available.filter((task) =>
    task.title
      .toLocaleLowerCase("pt-BR")
      .includes(query.toLocaleLowerCase("pt-BR")),
  );
  const invalidate = () => {
    setPrepared(null);
    setApproved([]);
    setAcknowledged(false);
    setError("");
  };
  const preview = async () => {
    invalidate();
    setLoading(true);
    try {
      if (mode === "suggest") {
        const value = await request<PlanProposal>(
          `/api/v1/day-plan/proposal?scope=${scope}&from=${from}&to=${to}`,
        );
        if (
          value.scope !== scope ||
          value.from !== from ||
          value.to !== to ||
          !value.fingerprint
        )
          throw new Error("Invalid proposal");
        setPrepared({ kind: "suggest", value });
        setApproved(value.items.slice(0, 50).map((item) => item.taskId));
      } else {
        const value = await postJson<ReplanPreview>(
          session.csrfToken,
          `/api/v1/day-plan/preview?scope=${scope}`,
          { day: from, taskIds: selected },
        );
        if (value.scope !== scope || value.day !== from || !value.fingerprint)
          throw new Error("Invalid preview");
        setPrepared({ kind: "replan", value });
      }
    } catch (problem) {
      setError(messageOf(problem));
    } finally {
      setLoading(false);
    }
  };
  const apply = async () => {
    if (!prepared) return;
    setError("");
    const result = await run(
      prepared.kind === "suggest"
        ? scheduleFromProposal(prepared.value, approved)
        : replanFromPreview(prepared.value),
      "Planejamento confirmado. Prazos e registros de execução preservados.",
      { onError: (problem) => setError(messageOf(problem)) },
    );
    setPrepared(null);
    setApproved([]);
    if (result) {
      setSelected([]);
      await history.refetch();
    }
  };
  const uncertainReplan =
    prepared?.kind === "replan" &&
    (!prepared.value.capacityAfter.estimateCertain ||
      prepared.value.capacityAfter.breakMinutes === null ||
      prepared.value.capacityAfter.overloadMinutes > 0);
  const hasMoves =
    prepared?.kind === "suggest"
      ? approved.length > 0
      : prepared?.kind === "replan" && prepared.value.moves.length > 0;
  return (
    <Modal
      open
      onClose={() => !busy && onClose()}
      title="Planejamento do dia e da semana"
      kicker="Prévia e confirmação"
      footer={
        <div className="flex w-full flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={onClose}
          >
            Fechar
          </Button>
          <Button
            type="button"
            disabled={busy || !hasMoves || (uncertainReplan && !acknowledged)}
            onClick={() => void apply()}
            data-testid="planning-confirm"
          >
            Confirmar{" "}
            {prepared?.kind === "suggest"
              ? `seleção (${approved.length})`
              : "replanejamento"}
          </Button>
        </div>
      }
    >
      <p className="text-xs leading-relaxed text-muted-foreground">
        As propostas usam a disponibilidade confirmada, as estimativas e os
        compromissos registrados. Horários futuros já planejados permanecem como
        estão até você selecionar um replanejamento.{" "}
        <Link
          href="/configuracoes"
          onClick={onClose}
          className="font-medium text-primary hover:underline"
        >
          Ajustar capacidade, pausas e descanso
        </Link>
      </p>
      {!configured && (
        <Alert
          variant="destructive"
          role="status"
          className="border-chart-3/40 bg-chart-3/10 text-foreground"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-chart-3" />
          <AlertDescription className="text-xs">
            Confirme a disponibilidade e a reserva de pausas em{" "}
            <Link
              href="/configuracoes"
              onClick={onClose}
              className="font-medium text-primary hover:underline"
            >
              Configurações
            </Link>{" "}
            para calcular uma proposta.
          </AlertDescription>
        </Alert>
      )}
      <div
        className="inline-flex w-fit items-center gap-1 rounded-lg border border-border bg-muted/50 p-1"
        role="group"
        aria-label="Tipo de planejamento"
      >
        {(
          [
            ["suggest", "Propor plano"],
            ["replan", "Replanejar tarefas"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            disabled={busy}
            aria-pressed={mode === value}
            data-active={mode === value}
            onClick={() => {
              setMode(value);
              invalidate();
            }}
            className={cn(
              "rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
              mode === value
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:items-end">
        <Field label={mode === "replan" ? "Dia de destino" : "Início do período"}>
          <DatePicker
            value={from}
            onChange={(value) => {
              if (!busy) {
                setFrom(value);
                invalidate();
              }
            }}
            testId="planning-start"
          />
        </Field>
        {mode === "suggest" && (
          <div
            className="inline-flex w-fit items-center gap-1 rounded-lg border border-border bg-muted/50 p-1"
            role="group"
            aria-label="Período da proposta"
          >
            {(
              [
                ["day", "Um dia"],
                ["week", "Próximos 7 dias"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                disabled={busy}
                aria-pressed={period === value}
                data-active={period === value}
                onClick={() => {
                  setPeriod(value);
                  invalidate();
                }}
                className={cn(
                  "rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                  period === value
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
      {mode === "replan" && (
        <div className="grid gap-2.5">
          <Field label="Buscar tarefa">
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </Field>
          <p className="text-xs text-muted-foreground">
            Selecionadas:{" "}
            <span className="font-mono font-medium text-foreground tabular-nums">
              {selected.length}
            </span>{" "}
            · até 50 por confirmação. Tarefas de estudo vinculadas são
            reagendadas pelo cronograma.
          </p>
          <div className="grid max-h-[230px] gap-1.5 overflow-y-auto rounded-lg border border-border bg-muted/20 p-2">
            {filtered.map((task) => (
              <div
                className="rounded-md border border-border/60 bg-card px-3 py-2"
                key={task.id}
              >
                <Checkbox
                  checked={selected.includes(task.id)}
                  label={`${task.title} · ${task.plannedDate ? `planejada ${fmtDate(task.plannedDate)}${task.plannedTime ? ` às ${task.plannedTime}` : ""}` : "sem dia planejado"}${task.dueDate ? ` · prazo ${fmtDate(task.dueDate)}` : " · sem prazo"}`}
                  disabled={
                    busy ||
                    (!selected.includes(task.id) && selected.length >= 50)
                  }
                  onChange={(checked) => {
                    setSelected(
                      checked
                        ? [...selected, task.id]
                        : selected.filter((id) => id !== task.id),
                    );
                    invalidate();
                  }}
                />
              </div>
            ))}
          </div>
        </div>
      )}
      <div>
        <Button
          type="button"
          variant="secondary"
          disabled={
            busy ||
            !configured ||
            !from ||
            from < today ||
            (mode === "replan" && !selected.length)
          }
          onClick={() => void preview()}
          data-testid="planning-preview"
        >
          {loading ? "Calculando…" : "Calcular prévia"}
        </Button>
      </div>
      {from && from < today && (
        <Alert
          variant="destructive"
          role="alert"
          className="border-destructive/40 bg-destructive/10 py-2.5"
        >
          <AlertDescription className="text-xs text-foreground">
            Escolha hoje ou um dia futuro.
          </AlertDescription>
        </Alert>
      )}
      {error && (
        <Alert
          variant="destructive"
          role="alert"
          className="border-destructive/40 bg-destructive/10 py-2.5"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <AlertDescription className="text-xs text-foreground">
            {error}
          </AlertDescription>
        </Alert>
      )}
      {loading && <Skeleton rows={3} />}
      {prepared?.kind === "suggest" && (
        <section
          className="grid gap-3"
          aria-label="Proposta calculada"
          data-testid="planning-proposal"
        >
          <h3 className="font-mono text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground tabular-nums">
            {fmtDate(prepared.value.from)} a {fmtDate(prepared.value.to)}
          </h3>
          <div className="grid gap-2">
            {prepared.value.days.map((day) => (
              <Capacity
                key={day.capacity.day}
                capacity={day.capacity}
                proposed={day.proposedMinutes}
              />
            ))}
          </div>
          <p className="font-mono text-xs text-muted-foreground tabular-nums">
            Propostas: {prepared.value.items.length} · Selecionadas:{" "}
            {approved.length}. Confirme no máximo 50 por vez.
          </p>
          <div className="grid gap-2">
            {prepared.value.items.map((item) => (
              <div
                className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border bg-card p-3"
                key={item.taskId}
              >
                <div className="min-w-0 flex-1 grid gap-1">
                  <Checkbox
                    checked={approved.includes(item.taskId)}
                    label={`${item.title} · ${fmtDate(item.date)} às ${item.time} · ${fmtMinutes(item.minutes)}`}
                    disabled={
                      busy ||
                      (!approved.includes(item.taskId) && approved.length >= 50)
                    }
                    onChange={(checked) =>
                      setApproved(
                        checked
                          ? [...approved, item.taskId]
                          : approved.filter((id) => id !== item.taskId),
                      )
                    }
                  />
                  <div className="pl-6 text-xs text-muted-foreground">
                    {item.why}
                  </div>
                </div>
                <Button variant="outline" size="sm" asChild>
                  <Link
                    href={`/tarefas?id=${item.taskId}`}
                    onClick={onClose}
                    aria-label={`Abrir tarefa: ${item.title ?? item.taskId}`}
                  >
                    Abrir
                  </Link>
                </Button>
              </div>
            ))}
          </div>
          <h4 className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
            Não alocadas ({prepared.value.unplaced.length})
          </h4>
          {prepared.value.unplaced.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Nenhuma tarefa elegível ficou sem janela.
            </p>
          ) : (
            <div className="grid gap-2">
              {prepared.value.unplaced.map((item) => (
                <div
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/25 px-3.5 py-2.5"
                  key={item.taskId}
                >
                  <div className="min-w-0 flex-1">
                    <strong className="break-words text-xs font-semibold text-foreground">
                      {item.title}
                    </strong>
                    <div className="text-xs text-muted-foreground">
                      {reasons[item.reason]}
                      {item.missingMinutes !== null
                        ? ` · ${fmtMinutes(item.missingMinutes)} necessários`
                        : ""}
                    </div>
                  </div>
                  <Button variant="outline" size="sm" asChild>
                    <Link href={`/tarefas?id=${item.taskId}`} onClick={onClose}>
                      Rever
                    </Link>
                  </Button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
      {prepared?.kind === "replan" && (
        <section
          className="grid gap-3"
          aria-label="Prévia de replanejamento"
          data-testid="planning-replan"
        >
          <h3 className="font-mono text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
            Capacidade após as mudanças
          </h3>
          <Capacity capacity={prepared.value.capacityAfter} />
          <div className="grid gap-2">
            {prepared.value.moves.map((move) => (
              <div
                className="rounded-lg border border-border bg-card px-3.5 py-2.5 text-xs"
                key={move.taskId}
              >
                <strong className="break-words font-semibold text-foreground">
                  {move.title}
                </strong>
                <div className="mt-0.5 font-mono text-muted-foreground tabular-nums">
                  {move.before.plannedDate
                    ? `${fmtDate(move.before.plannedDate)} ${move.before.plannedTime ?? "sem horário"}`
                    : "Sem dia"}{" "}
                  → {fmtDate(move.after.plannedDate)}{" "}
                  {move.after.plannedTime ?? "sem horário reservado"}
                </div>
              </div>
            ))}
          </div>
          {prepared.value.skipped.map((item) => (
            <p key={item.taskId} className="text-xs text-muted-foreground">
              {item.title ?? "Registro"}: {skipReasons[item.reason]}.
            </p>
          ))}
          {uncertainReplan && (
            <Checkbox
              checked={acknowledged}
              onChange={setAcknowledged}
              label="Revisei a sobrecarga ou capacidade inconclusiva e confirmo mover somente o planejamento."
            />
          )}
        </section>
      )}
      <details className="rounded-xl border border-border bg-muted/20 p-3.5 text-xs">
        <summary className="cursor-pointer font-medium text-foreground">
          Histórico e desfazer
        </summary>
        <div className="mt-3 grid gap-2">
          {history.isLoading ? (
            <Skeleton rows={2} />
          ) : history.isError ? (
            <ErrorState
              error={history.error}
              onRetry={() => void history.refetch()}
            />
          ) : !history.data?.items.length ? (
            <p className="text-muted-foreground">
              Nenhum planejamento aplicado neste âmbito.
            </p>
          ) : (
            history.data.items.map((batch) => (
              <div
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-3 py-2.5"
                key={batch.id}
              >
                <div className="min-w-0 flex-1">
                  <strong className="font-mono font-semibold text-foreground tabular-nums">
                    Tarefas: {batch.items.length} ·{" "}
                    {fmtDateTime(batch.createdAt)}
                  </strong>
                  <div className="mt-0.5 text-muted-foreground">
                    {batch.status === "undone" ? "Desfeito" : "Aplicado"} ·
                    Desfazer só é permitido se as tarefas continuarem na versão
                    resultante.
                  </div>
                </div>
                {batch.status === "applied" && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={async () => {
                      setError("");
                      const result = await run(
                        {
                          type: "dayPlan.undo",
                          scope,
                          id: batch.id,
                          expectedVersion: batch.version,
                        },
                        "Planejamento desfeito.",
                        { onError: (problem) => setError(messageOf(problem)) },
                      );
                      if (result) {
                        invalidate();
                        await history.refetch();
                      }
                    }}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Desfazer
                  </Button>
                )}
              </div>
            ))
          )}
        </div>
      </details>
    </Modal>
  );
}
