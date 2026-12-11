import { useState } from "react";
import { Link } from "wouter";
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
    <div className="c-item" data-testid={`planning-capacity-${capacity.day}`}>
      <div className="c-item-main">
        <strong>{fmtDate(capacity.day)}</strong>
        <div className="c-item-sub">
          {capacity.state === "rest"
            ? "Descanso"
            : capacity.state === "closed"
              ? "Janela encerrada"
              : capacity.state === "unconfigured"
                ? "Capacidade não configurada"
                : `${fmtMinutes(capacity.reservedMinutes)} reservados (inclui ${fmtMinutes(capacity.workReserveBalance)} de trabalho) · ${capacity.breakMinutes === null ? "pausas não informadas" : `${fmtMinutes(capacity.breakMinutes)} de pausas`}`}
        </div>
        {!unavailable && (
          <div className="c-item-sub">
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
        <>
          <button className="c-secondary" disabled={busy} onClick={onClose}>
            Fechar
          </button>
          <button
            className="c-primary"
            disabled={busy || !hasMoves || (uncertainReplan && !acknowledged)}
            onClick={() => void apply()}
            data-testid="planning-confirm"
          >
            Confirmar{" "}
            {prepared?.kind === "suggest"
              ? `seleção (${approved.length})`
              : "replanejamento"}
          </button>
        </>
      }
    >
      <p>
        As propostas usam a disponibilidade confirmada, as estimativas e os
        compromissos registrados. Horários futuros já planejados permanecem como
        estão até você selecionar um replanejamento.
      </p>
      <p>
        <Link href="/configuracoes" onClick={onClose}>
          Ajustar capacidade, pausas e descanso
        </Link>
      </p>
      {!configured && (
        <div className="c-error" role="status">
          Confirme a disponibilidade e a reserva de pausas em{" "}
          <Link href="/configuracoes" onClick={onClose}>
            Configurações
          </Link>{" "}
          para calcular uma proposta.
        </div>
      )}
      <div className="c-filter" role="group" aria-label="Tipo de planejamento">
        <button
          disabled={busy}
          aria-pressed={mode === "suggest"}
          data-active={mode === "suggest"}
          onClick={() => {
            setMode("suggest");
            invalidate();
          }}
        >
          Propor plano
        </button>
        <button
          disabled={busy}
          aria-pressed={mode === "replan"}
          data-active={mode === "replan"}
          onClick={() => {
            setMode("replan");
            invalidate();
          }}
        >
          Replanejar tarefas
        </button>
      </div>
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
        <div className="c-filter" role="group" aria-label="Período da proposta">
          <button
            disabled={busy}
            aria-pressed={period === "day"}
            data-active={period === "day"}
            onClick={() => {
              setPeriod("day");
              invalidate();
            }}
          >
            Um dia
          </button>
          <button
            disabled={busy}
            aria-pressed={period === "week"}
            data-active={period === "week"}
            onClick={() => {
              setPeriod("week");
              invalidate();
            }}
          >
            Próximos 7 dias
          </button>
        </div>
      )}
      {mode === "replan" && (
        <>
          <Field label="Buscar tarefa">
            <input
              className="c-input"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </Field>
          <p>
            Selecionadas: {selected.length} · até 50 por confirmação. Tarefas de
            estudo vinculadas são reagendadas pelo cronograma.
          </p>
          <div className="c-list" style={{ maxHeight: 230, overflowY: "auto" }}>
            {filtered.map((task) => (
              <div className="c-item" key={task.id}>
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
        </>
      )}
      <button
        className="c-secondary"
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
      </button>
      {from && from < today && (
        <p role="alert">Escolha hoje ou um dia futuro.</p>
      )}
      {error && (
        <div className="c-error" role="alert">
          {error}
        </div>
      )}
      {loading && <Skeleton rows={3} />}
      {prepared?.kind === "suggest" && (
        <section
          aria-label="Proposta calculada"
          data-testid="planning-proposal"
        >
          <h3>
            {fmtDate(prepared.value.from)} a {fmtDate(prepared.value.to)}
          </h3>
          <div className="c-list">
            {prepared.value.days.map((day) => (
              <Capacity
                key={day.capacity.day}
                capacity={day.capacity}
                proposed={day.proposedMinutes}
              />
            ))}
          </div>
          <p>
            Propostas: {prepared.value.items.length} · Selecionadas:{" "}
            {approved.length}. Confirme no máximo 50 por vez.
          </p>
          <div className="c-list">
            {prepared.value.items.map((item) => (
              <div className="c-item" key={item.taskId}>
                <div className="c-item-main">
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
                  <div className="c-item-sub">{item.why}</div>
                </div>
                <Link
                  href={`/tarefas?id=${item.taskId}`}
                  onClick={onClose}
                  className="c-secondary c-sm"
                  aria-label={`Abrir tarefa: ${item.title ?? item.taskId}`}
                >
                  Abrir
                </Link>
              </div>
            ))}
          </div>
          <h4>Não alocadas ({prepared.value.unplaced.length})</h4>
          {prepared.value.unplaced.length === 0 ? (
            <p>Nenhuma tarefa elegível ficou sem janela.</p>
          ) : (
            <div className="c-list">
              {prepared.value.unplaced.map((item) => (
                <div className="c-item" key={item.taskId}>
                  <div className="c-item-main">
                    <strong>{item.title}</strong>
                    <div className="c-item-sub">
                      {reasons[item.reason]}
                      {item.missingMinutes !== null
                        ? ` · ${fmtMinutes(item.missingMinutes)} necessários`
                        : ""}
                    </div>
                  </div>
                  <Link
                    href={`/tarefas?id=${item.taskId}`}
                    onClick={onClose}
                    className="c-secondary c-sm"
                  >
                    Rever
                  </Link>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
      {prepared?.kind === "replan" && (
        <section
          aria-label="Prévia de replanejamento"
          data-testid="planning-replan"
        >
          <h3>Capacidade após as mudanças</h3>
          <Capacity capacity={prepared.value.capacityAfter} />
          <div className="c-list">
            {prepared.value.moves.map((move) => (
              <div className="c-item" key={move.taskId}>
                <div className="c-item-main">
                  <strong>{move.title}</strong>
                  <div className="c-item-sub">
                    {move.before.plannedDate
                      ? `${fmtDate(move.before.plannedDate)} ${move.before.plannedTime ?? "sem horário"}`
                      : "Sem dia"}{" "}
                    → {fmtDate(move.after.plannedDate)}{" "}
                    {move.after.plannedTime ?? "sem horário reservado"}
                  </div>
                </div>
              </div>
            ))}
          </div>
          {prepared.value.skipped.map((item) => (
            <p key={item.taskId}>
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
      <details>
        <summary>Histórico e desfazer</summary>
        {history.isLoading ? (
          <Skeleton rows={2} />
        ) : history.isError ? (
          <ErrorState
            error={history.error}
            onRetry={() => void history.refetch()}
          />
        ) : !history.data?.items.length ? (
          <p>Nenhum planejamento aplicado neste âmbito.</p>
        ) : (
          history.data.items.map((batch) => (
            <div className="c-item" key={batch.id}>
              <div className="c-item-main">
                <strong>
                  Tarefas: {batch.items.length} · {fmtDateTime(batch.createdAt)}
                </strong>
                <div className="c-item-sub">
                  {batch.status === "undone" ? "Desfeito" : "Aplicado"} ·
                  Desfazer só é permitido se as tarefas continuarem na versão
                  resultante.
                </div>
              </div>
              {batch.status === "applied" && (
                <button
                  className="c-secondary c-sm"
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
                  Desfazer
                </button>
              )}
            </div>
          ))
        )}
      </details>
    </Modal>
  );
}
