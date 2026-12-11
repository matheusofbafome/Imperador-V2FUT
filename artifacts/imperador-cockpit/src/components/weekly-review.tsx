import { useState } from "react";
import { Link } from "wouter";
import type {
  Goal,
  GoalDefinition,
  GoalMetric,
  GoalProgress,
  ReviewMeasure,
  WeeklyReview,
} from "@imperador/contracts";
import { useV1, useV1Query } from "@/lib/v1-context";
import {
  addDays,
  fmtDate,
  fmtMinutes,
  fmtMoney,
  isoDate,
  messageOf,
  parseDate,
} from "@/lib/v1-api";
import {
  DarkSelect,
  DatePicker,
  ErrorState,
  Field,
  Modal,
  Skeleton,
} from "@/components/kit";
import { AdaptivePlanning } from "./adaptive-planning";
import { goalFormDefinition } from "@/lib/goal-form";

const metricLabels: Record<GoalMetric, string> = {
  tasks: "Tarefas concluídas",
  focus_minutes: "Minutos de foco encerrado",
  study_minutes: "Minutos efetivos de estudo",
  study_confirmed_minutes: "Minutos de estudo confirmados",
  milestones: "Marcos alcançados",
};
const amount = (measure: ReviewMeasure) =>
  measure.value === null
    ? "Indisponível"
    : measure.unit === "minutes"
      ? fmtMinutes(Math.round(measure.value))
      : String(measure.value);
function Measure({
  title,
  measure,
}: {
  title: string;
  measure: ReviewMeasure;
}) {
  return (
    <section className="c-card c-pad">
      <div className="c-panel-sub" style={{ marginBottom: 6 }}>
        {title}
      </div>
      <div className="c-stat-val" style={{ marginBottom: 6 }}>
        {amount(measure)}
      </div>
      <p className="c-note">{measure.reason}</p>
      {measure.status === "available" && measure.value === 0 && (
        <p className="c-note">Nenhum registro elegível neste período.</p>
      )}
      {!!measure.evidence.length && (
        <details className="c-disclosure">
          <summary>
            <span>Ver fontes</span>
            <span className="c-panel-sub">{measure.evidence.length}</span>
          </summary>
          <div className="c-disclosure-body">
            {measure.evidence.map((e) => (
              <div className="c-sync" key={`${e.kind}:${e.id}`}>
                <Link href={e.href}>{e.label}</Link> · {fmtDate(e.date)} ·{" "}
                {measure.unit === "minutes"
                  ? fmtMinutes(Math.round(e.value))
                  : e.value}
              </div>
            ))}
          </div>
        </details>
      )}
    </section>
  );
}
function GoalEditor({
  goal,
  from,
  to,
  onClose,
}: {
  goal: Goal | null;
  from: string;
  to: string;
  onClose: () => void;
}) {
  const { scope, state, run, pending } = useV1();
  const [form, setForm] = useState<GoalDefinition>(
    goal
      ? goalFormDefinition(goal)
      : {
          name: "",
          metric: "tasks",
          from,
          to,
          target: 1,
          projectId: null,
          subjectId: null,
        },
  );
  const [error, setError] = useState("");
  const update = <K extends keyof GoalDefinition>(
    key: K,
    value: GoalDefinition[K],
  ) => setForm((f) => ({ ...f, [key]: value }));
  return (
    <Modal
      open
      onClose={() => !pending && onClose()}
      title={goal ? "Editar meta" : "Nova meta"}
      kicker="Resultado mensurável"
      footer={
        <>
          <button className="c-secondary" disabled={pending} onClick={onClose}>
            Cancelar
          </button>
          <button
            className="c-primary"
            disabled={
              pending ||
              !form.name.trim() ||
              !form.from ||
              !form.to ||
              form.to < form.from ||
              !Number.isInteger(form.target) ||
              form.target < 1
            }
            onClick={async () => {
              setError("");
              const result = await run(
                {
                  type: "goal.save",
                  scope,
                  id: goal?.id ?? null,
                  expectedVersion: goal?.version ?? 0,
                  definition: form,
                },
                "Meta salva.",
                { onError: (e) => setError(messageOf(e)) },
              );
              if (result) onClose();
            }}
          >
            Salvar meta
          </button>
        </>
      }
    >
      <p className="c-note">
        A meta acompanha os registros existentes. Salvar não cria tarefas nem
        altera sua agenda.
      </p>
      <Field label="Nome da meta">
        <input
          className="c-input"
          maxLength={120}
          value={form.name}
          onChange={(e) => update("name", e.target.value)}
        />
      </Field>
      <Field label="Métrica">
        <DarkSelect
          value={form.metric}
          options={(Object.keys(metricLabels) as GoalMetric[])
            .filter((m) => scope === "pessoal" || !m.startsWith("study_"))
            .map((m) => ({ value: m, label: metricLabels[m] }))}
          onChange={(value) => {
            const metric = value as GoalMetric;
            setForm((f) => ({
              ...f,
              metric,
              subjectId: metric.startsWith("study_") ? f.subjectId : null,
            }));
          }}
        />
      </Field>
      <Field
        label={
          form.metric.endsWith("minutes")
            ? "Meta em minutos"
            : "Quantidade desejada"
        }
      >
        <input
          className="c-input"
          type="number"
          min="1"
          max="1000000"
          step="1"
          value={form.target}
          onChange={(e) => update("target", Number(e.target.value))}
        />
      </Field>
      <div className="c-row">
        <Field label="Início da meta">
          <DatePicker value={form.from} onChange={(v) => update("from", v)} />
        </Field>
        <Field label="Fim da meta">
          <DatePicker value={form.to} onChange={(v) => update("to", v)} />
        </Field>
      </div>
      <Field label="Projeto (opcional)">
        <DarkSelect
          value={form.projectId ?? ""}
          options={[
            { value: "", label: "Todo o âmbito" },
            ...(state?.projects
              .filter((p) => !p.archivedAt || p.id === form.projectId)
              .map((p) => ({ value: p.id, label: p.name })) ?? []),
          ]}
          onChange={(value) =>
            setForm((f) => ({
              ...f,
              projectId: value || null,
              subjectId: null,
            }))
          }
        />
      </Field>
      {scope === "pessoal" && form.metric.startsWith("study_") && (
        <Field label="Matéria (opcional)">
          <DarkSelect
            value={form.subjectId ?? ""}
            options={[
              { value: "", label: "Todas as matérias" },
              ...(state?.subjects
                .filter((s) => !s.archivedAt || s.id === form.subjectId)
                .map((s) => ({ value: s.id, label: s.name })) ?? []),
            ]}
            onChange={(value) =>
              setForm((f) => ({
                ...f,
                subjectId: value || null,
                projectId: null,
              }))
            }
          />
        </Field>
      )}
      <p className="c-note">
        O tempo confirmado é parte do estudo efetivo. As duas métricas não devem
        ser somadas. O progresso pode mudar após retificações na fonte.
      </p>
      {error && (
        <div className="c-error" role="alert">
          {error}
        </div>
      )}
    </Modal>
  );
}

export function WeeklyReviewPanel() {
  const { scope, run, pending } = useV1();
  const [from, setFrom] = useState("");
  const [editor, setEditor] = useState<Goal | null | undefined>(undefined);
  const [planning, setPlanning] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [error, setError] = useState("");
  const review = useV1Query<WeeklyReview>(
    `/api/v1/weekly-review?scope=${scope}${from ? `&from=${from}` : ""}`,
  );
  const goals = useV1Query<{ items: GoalProgress[] }>(
    `/api/v1/goals?scope=${scope}`,
  );
  const data = review.data;
  return (
    <>
      <div className="c-toolbar">
        <div>
          <h3 className="c-subhead">Revisão semanal e metas</h3>
          <p className="c-note">
            Registros, limites e próximos resultados. Sem pontuar descanso.
          </p>
        </div>
      </div>
      {review.isLoading ? (
        <Skeleton rows={5} />
      ) : review.isError ? (
        <ErrorState
          error={review.error}
          onRetry={() => void review.refetch()}
        />
      ) : (
        data && (
          <>
            <div className="c-toolbar">
              <button
                className="c-secondary"
                onClick={() =>
                  setFrom(isoDate(addDays(parseDate(data.from), -7)))
                }
              >
                Semana anterior
              </button>
              <Field label="Início da revisão">
                <DatePicker
                  value={data.from}
                  onChange={(value) => {
                    if (value) setFrom(value);
                  }}
                />
              </Field>
              <span>
                {fmtDate(data.from)} a {fmtDate(data.to)} · {data.timeZone}
              </span>
              <button
                className="c-secondary"
                onClick={() =>
                  setFrom(isoDate(addDays(parseDate(data.from), 7)))
                }
              >
                Semana seguinte
              </button>
              <button className="c-secondary" onClick={() => setFrom("")}>
                Semana atual
              </button>
              <button className="c-primary" onClick={() => setPlanning(true)}>
                Propor próxima semana
              </button>
            </div>
            <p className="c-note">
              A proposta abrirá para revisão. Nenhuma mudança é aplicada por
              esta leitura.
            </p>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))",
                gap: 12,
                marginBottom: 14,
              }}
            >
              <Measure title="Planejamento registrado" measure={data.planned} />
              <Measure title="Conclusões vigentes" measure={data.completed} />
              <Measure
                title="Adiamentos por planejamento"
                measure={data.postponed}
              />
              <Measure title="Marcos alcançados" measure={data.milestones} />
              <Measure title="Foco encerrado" measure={data.focus} />
              <Measure title="Estudo efetivo" measure={data.study} />
              <Measure
                title="Estudo confirmado"
                measure={data.studyConfirmed}
              />
            </div>
            {(data.excluded.activeFocus > 0 ||
              data.excluded.unfinishedStudy > 0) && (
              <p role="status" className="c-note">
                Fora dos totais: {data.excluded.activeFocus} execução(ões) de
                foco ativa(s) e {data.excluded.unfinishedStudy} sessão(ões) de
                estudo em andamento ou recuperação.
              </p>
            )}
            <section className="c-card c-pad c-section">
              <div className="c-panel-title">
                <h3>Capacidade da agenda atual</h3>
              </div>
              <p className="c-note">
                Reservas estimadas do período com a política atual. O tempo
                efetivo aparece separadamente acima; não reconstruímos uma
                ocupação histórica.
              </p>
              {data.capacity.length > 0 && data.capacity.every((d) => d.state === "unconfigured") ? (
                <p className="c-note" data-testid="weekly-capacity-unconfigured">
                  Capacidade indisponível nos {data.capacity.length} dias: a política de programação ainda não foi confirmada.{" "}
                  <Link href="/configuracoes">Ajustar em Configurações</Link>
                </p>
              ) : (
              <div className="c-list">
                {data.capacity.map((day) => (
                  <div className="c-item" key={day.day}>
                    <div className="c-item-main">
                      <div className="c-item-title">{fmtDate(day.day)}</div>
                      <div className="c-item-sub">
                        {day.state === "rest"
                          ? "Descanso"
                          : day.state === "unconfigured"
                            ? "Indisponível: confirme sua política"
                            : `${fmtMinutes(day.reservedMinutes)} reservados · ${!day.estimateCertain || day.breakMinutes === null ? "Capacidade inconclusiva" : `${fmtMinutes(Math.max(0, day.unallocatedMinutes ?? 0))} sem alocação`}`}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              )}
            </section>
            <section className="c-card c-pad c-section">
              <div className="c-panel-title">
                <h3>Pendências atuais</h3>
                <span className="c-panel-sub">{data.pending.length}</span>
              </div>
              {data.pending.length === 0 ? (
                <p className="c-note">Nenhuma tarefa pendente registrada.</p>
              ) : (
                <div className="c-list" style={{ marginBottom: 14 }}>
                  {data.pending.map((t) => (
                    <div className="c-item" key={t.id}>
                      <div className="c-item-main">
                        <div className="c-item-title">
                          <Link href={`/tarefas?id=${t.id}`}>{t.title}</Link>
                        </div>
                        <div className="c-item-sub">
                          {[
                            t.waiting ? "Aguardando" : "",
                            t.blocked ? "Dependência pendente" : "",
                            t.overdue ? "Prazo vencido" : "",
                          ]
                            .filter(Boolean)
                            .join(" · ") || "Em aberto"}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <div className="c-panel-title" style={{ marginTop: 12 }}>
                <h3>Projetos</h3>
                <span className="c-panel-sub">{data.projects.length}</span>
              </div>
              {!data.projects.length ? (
                <p className="c-note">Nenhum projeto registrado.</p>
              ) : (
                <div className="c-list">
                  {data.projects.map((p) => (
                    <div className="c-item" key={p.id}>
                      <div className="c-item-main">
                        <div className="c-item-title">
                          <Link href={`/projetos?id=${p.id}`}>{p.name}</Link>
                        </div>
                        <div className="c-item-sub">
                          {p.pending} pendentes · {p.completed} concluídas no
                          total
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
            <section className="c-card c-pad c-section">
              <div className="c-panel-title">
                <h3>Obrigações com vencimento no período</h3>
              </div>
              <p className="c-note">
                Saldo pendente atual de cada obrigação, com a moeda original.
              </p>
              {!data.obligations.length ? (
                <p>Nenhuma obrigação registrada no período.</p>
              ) : (
                <ul>
                  {data.obligations.map((o) => (
                    <li key={o.id}>
                      <Link href={`/financeiro?id=${o.id}`}>
                        {o.description}
                      </Link>{" "}
                      · {fmtDate(o.dueDate)} ·{" "}
                      {o.direction === "pay" ? "A pagar" : "A receber"} ·{" "}
                      {fmtMoney(o.remainingCents, o.currency)} pendentes
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <details className="c-card c-pad">
              <summary>Como interpretar esta revisão</summary>
              <ul>
                {data.notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            </details>
          </>
        )
      )}
      <section className="c-card c-pad">
        <div className="c-toolbar">
          <h2>Metas mensuráveis</h2>
          <button
            className="c-primary"
            disabled={!data}
            onClick={() => setEditor(null)}
          >
            Nova meta
          </button>
          <label>
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
            />{" "}
            Mostrar arquivadas
          </label>
        </div>
        {goals.isLoading ? (
          <Skeleton rows={2} />
        ) : goals.isError ? (
          <ErrorState
            error={goals.error}
            onRetry={() => void goals.refetch()}
          />
        ) : !goals.data?.items.some(
            ({ goal }) => showArchived || !goal.archivedAt,
          ) ? (
          <p>
            Nenhuma meta neste filtro. Defina um resultado que possa ser
            conferido pelos registros.
          </p>
        ) : (
          goals.data.items
            .filter(({ goal }) => showArchived || !goal.archivedAt)
            .map(({ goal, progress }) => (
              <div
                className="c-card c-pad"
                key={goal.id}
                data-testid={`goal-${goal.id}`}
              >
                <h3>
                  {goal.name}
                  {goal.archivedAt ? " · Arquivada" : ""}
                </h3>
                <p>
                  {metricLabels[goal.metric]} · {fmtDate(goal.from)} a{" "}
                  {fmtDate(goal.to)}
                </p>
                <p>
                  <strong>
                    {amount(progress)} /{" "}
                    {goal.metric.endsWith("minutes")
                      ? fmtMinutes(goal.target)
                      : goal.target}
                  </strong>
                </p>
                <p className="c-panel-sub">{progress.reason}</p>
                {!!progress.evidence.length && (
                  <details>
                    <summary>
                      Fontes do progresso ({progress.evidence.length})
                    </summary>
                    <ul>
                      {progress.evidence.map((e) => (
                        <li key={`${e.kind}:${e.id}`}>
                          <Link href={e.href}>{e.label}</Link> ·{" "}
                          {fmtDate(e.date)}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                <div className="c-toolbar">
                  {!goal.archivedAt && (
                    <button
                      className="c-secondary"
                      disabled={pending}
                      onClick={() => setEditor(goal)}
                    >
                      Editar meta
                    </button>
                  )}
                  <button
                    className="c-secondary"
                    disabled={pending}
                    onClick={async () => {
                      setError("");
                      await run(
                        {
                          type: "goal.archive",
                          scope,
                          id: goal.id,
                          expectedVersion: goal.version,
                          archived: !goal.archivedAt,
                        },
                        goal.archivedAt
                          ? "Meta restaurada."
                          : "Meta arquivada.",
                        { onError: (e) => setError(messageOf(e)) },
                      );
                    }}
                  >
                    {goal.archivedAt ? "Restaurar meta" : "Arquivar meta"}
                  </button>
                </div>
              </div>
            ))
        )}
        {error && (
          <div className="c-error" role="alert">
            {error}
          </div>
        )}
      </section>
      {editor !== undefined && data && (
        <GoalEditor
          key={editor?.id ?? "new"}
          goal={editor}
          from={data.from}
          to={data.to}
          onClose={() => setEditor(undefined)}
        />
      )}
      {planning && data && (
        <AdaptivePlanning
          today={data.today}
          configured={data.policyConfigured}
          initialFrom={
            data.nextPeriod.from < data.today
              ? data.today
              : data.nextPeriod.from
          }
          initialPeriod="week"
          onClose={() => setPlanning(false)}
        />
      )}
    </>
  );
}
