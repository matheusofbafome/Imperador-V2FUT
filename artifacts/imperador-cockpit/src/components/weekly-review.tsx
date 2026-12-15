import { useState } from "react";
import { Link } from "wouter";
import {
  AlertTriangle,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  Plus,
} from "lucide-react";
import {
  Alert,
  AlertDescription,
} from "@workspace/imperador-design-system/components/ui/alert";
import { Button } from "@workspace/imperador-design-system/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@workspace/imperador-design-system/components/ui/card";
import { Input } from "@workspace/imperador-design-system/components/ui/input";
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
  fmtCount,
  fmtDate,
  fmtMinutes,
  fmtMoney,
  isoDate,
  messageOf,
  parseDate,
} from "@/lib/v1-api";
import {
  Checkbox,
  DarkSelect,
  DatePicker,
  ErrorState,
  Field,
  Modal,
  Skeleton,
  ToneBadge,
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
    <Card className="flex flex-col justify-between">
      <CardContent className="grid gap-1.5 p-4">
        <div className="font-mono text-label font-medium uppercase tracking-label text-muted-foreground">
          {title}
        </div>
        <div className="font-mono text-2xl font-semibold tracking-tight text-foreground tabular-nums">
          {amount(measure)}
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {measure.reason}
        </p>
        {measure.status === "available" && measure.value === 0 && (
          <p className="text-xs text-muted-foreground">
            Nenhum registro elegível neste período.
          </p>
        )}
        {!!measure.evidence.length && (
          <details className="mt-1 rounded-lg border border-border/70 bg-muted/30 px-3 py-2 text-xs">
            <summary className="flex cursor-pointer items-center justify-between font-medium text-foreground">
              <span>Ver fontes</span>
              <span className="font-mono text-micro text-muted-foreground tabular-nums">
                {measure.evidence.length}
              </span>
            </summary>
            <div className="mt-2 grid gap-1 border-t border-border/60 pt-2">
              {measure.evidence.map((e) => (
                <div
                  className="text-xs text-muted-foreground"
                  key={`${e.kind}:${e.id}`}
                >
                  <Link
                    href={e.href}
                    className="font-medium text-primary hover:underline"
                  >
                    {e.label}
                  </Link>{" "}
                  ·{" "}
                  <span className="font-mono tabular-nums">
                    {fmtDate(e.date)}
                  </span>{" "}
                  ·{" "}
                  <span className="font-mono tabular-nums">
                    {measure.unit === "minutes"
                      ? fmtMinutes(Math.round(e.value))
                      : e.value}
                  </span>
                </div>
              ))}
            </div>
          </details>
        )}
      </CardContent>
    </Card>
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
        <div className="flex w-full flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={onClose}
          >
            Cancelar
          </Button>
          <Button
            type="button"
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
          </Button>
        </div>
      }
    >
      <p className="text-xs leading-relaxed text-muted-foreground">
        A meta acompanha os registros existentes. Salvar não cria tarefas nem
        altera sua agenda.
      </p>
      <Field label="Nome da meta">
        <Input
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
        <Input
          type="number"
          min="1"
          max="1000000"
          step="1"
          className="font-mono tabular-nums"
          value={form.target}
          onChange={(e) => update("target", Number(e.target.value))}
        />
      </Field>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
      <p className="text-xs leading-relaxed text-muted-foreground">
        O tempo confirmado é parte do estudo efetivo. As duas métricas não devem
        ser somadas. O progresso pode mudar após retificações na fonte.
      </p>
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
    <div className="grid gap-5">
      <div>
        <h3 className="text-base font-semibold tracking-tight text-foreground">
          Revisão semanal e metas
        </h3>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Registros, limites e próximos resultados. Sem pontuar descanso.
        </p>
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
          <div className="grid gap-4">
            <div className="flex flex-wrap items-end gap-2.5 rounded-xl border border-border bg-card p-4">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setFrom(isoDate(addDays(parseDate(data.from), -7)))
                }
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Semana anterior
              </Button>
              <div className="w-44">
                <Field label="Início da revisão">
                  <DatePicker
                    value={data.from}
                    onChange={(value) => {
                      if (value) setFrom(value);
                    }}
                  />
                </Field>
              </div>
              <span className="pb-1.5 font-mono text-xs text-muted-foreground tabular-nums">
                {fmtDate(data.from)} a {fmtDate(data.to)} · {data.timeZone}
              </span>
              <div className="ml-auto flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setFrom(isoDate(addDays(parseDate(data.from), 7)))
                  }
                >
                  Semana seguinte
                  <ChevronRight className="h-3.5 w-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setFrom("")}
                >
                  Semana atual
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setPlanning(true)}
                >
                  <CalendarRange className="h-3.5 w-3.5" />
                  Propor próxima semana
                </Button>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              A proposta abrirá para revisão. Nenhuma mudança é aplicada por
              esta leitura.
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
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
              <Alert role="status" className="border-border bg-muted/30">
                <AlertDescription className="text-xs text-muted-foreground">
                  Fora dos totais:{" "}
                  {fmtCount(
                    data.excluded.activeFocus,
                    "execução de foco ativa",
                    "execuções de foco ativas",
                  )}{" "}
                  e{" "}
                  {fmtCount(
                    data.excluded.unfinishedStudy,
                    "sessão de estudo em andamento ou recuperação",
                    "sessões de estudo em andamento ou recuperação",
                  )}
                </AlertDescription>
              </Alert>
            )}

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-semibold">
                  Capacidade da agenda atual
                </CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3">
                <p className="text-xs text-muted-foreground">
                  Reservas estimadas do período com a política atual. O tempo
                  efetivo aparece separadamente acima; não reconstruímos uma
                  ocupação histórica.
                </p>
                {data.capacity.length > 0 &&
                data.capacity.every((d) => d.state === "unconfigured") ? (
                  <p
                    className="text-xs text-muted-foreground"
                    data-testid="weekly-capacity-unconfigured"
                  >
                    Capacidade indisponível nos {data.capacity.length} dias: a
                    política de programação ainda não foi confirmada.{" "}
                    <Link
                      href="/configuracoes"
                      className="font-medium text-primary hover:underline"
                    >
                      Ajustar em Configurações
                    </Link>
                  </p>
                ) : (
                  <div className="divide-y divide-border/60 rounded-lg border border-border">
                    {data.capacity.map((day) => (
                      <div
                        className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                        key={day.day}
                      >
                        <strong className="font-mono font-medium text-foreground tabular-nums">
                          {fmtDate(day.day)}
                        </strong>
                        <span className="text-muted-foreground">
                          {day.state === "rest"
                            ? "Descanso"
                            : day.state === "unconfigured"
                              ? "Indisponível: confirme sua política"
                              : `${fmtMinutes(day.reservedMinutes)} reservados · ${!day.estimateCertain || day.breakMinutes === null ? "Capacidade inconclusiva" : `${fmtMinutes(Math.max(0, day.unallocatedMinutes ?? 0))} sem alocação`}`}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <Card>
                <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
                  <CardTitle className="text-sm font-semibold">
                    Pendências atuais
                  </CardTitle>
                  <ToneBadge tone="neutral">{data.pending.length}</ToneBadge>
                </CardHeader>
                <CardContent>
                  {data.pending.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      Nenhuma tarefa pendente registrada.
                    </p>
                  ) : (
                    <div className="divide-y divide-border/60 rounded-lg border border-border">
                      {data.pending.map((t) => (
                        <div className="grid gap-0.5 px-3.5 py-2.5" key={t.id}>
                          <Link
                            href={`/tarefas?id=${t.id}`}
                            className="break-words text-xs font-medium text-foreground hover:text-primary hover:underline"
                          >
                            {t.title}
                          </Link>
                          <div className="text-label text-muted-foreground">
                            {[
                              t.waiting ? "Aguardando" : "",
                              t.blocked ? "Dependência pendente" : "",
                              t.overdue ? "Prazo vencido" : "",
                            ]
                              .filter(Boolean)
                              .join(" · ") || "Em aberto"}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
                  <CardTitle className="text-sm font-semibold">
                    Projetos
                  </CardTitle>
                  <ToneBadge tone="neutral">{data.projects.length}</ToneBadge>
                </CardHeader>
                <CardContent>
                  {!data.projects.length ? (
                    <p className="text-xs text-muted-foreground">
                      Nenhum projeto registrado.
                    </p>
                  ) : (
                    <div className="divide-y divide-border/60 rounded-lg border border-border">
                      {data.projects.map((p) => (
                        <div className="grid gap-0.5 px-3.5 py-2.5" key={p.id}>
                          <Link
                            href={`/projetos?id=${p.id}`}
                            className="break-words text-xs font-medium text-foreground hover:text-primary hover:underline"
                          >
                            {p.name}
                          </Link>
                          <div className="font-mono text-label text-muted-foreground tabular-nums">
                            {fmtCount(p.pending, "tarefa pendente", "tarefas pendentes")} ·{" "}
                            {fmtCount(p.completed, "tarefa concluída", "tarefas concluídas")} no total
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-semibold">
                  Obrigações com vencimento no período
                </CardTitle>
              </CardHeader>
              <CardContent className="grid gap-2.5">
                <p className="text-xs text-muted-foreground">
                  Saldo pendente atual de cada obrigação, com a moeda original.
                </p>
                {!data.obligations.length ? (
                  <p className="text-xs text-muted-foreground">
                    Nenhuma obrigação registrada no período.
                  </p>
                ) : (
                  <ul className="divide-y divide-border/60 rounded-lg border border-border">
                    {data.obligations.map((o) => (
                      <li
                        key={o.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <Link
                            href={`/financeiro?id=${o.id}`}
                            className="font-medium text-foreground hover:text-primary hover:underline"
                          >
                            {o.description}
                          </Link>
                          <span className="ml-2 font-mono text-muted-foreground tabular-nums">
                            · {fmtDate(o.dueDate)} ·{" "}
                            {o.direction === "pay" ? "A pagar" : "A receber"}
                          </span>
                        </div>
                        <span className="font-mono font-semibold text-foreground tabular-nums">
                          {fmtMoney(o.remainingCents, o.currency)} em aberto
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>

            <details className="rounded-xl border border-border bg-card p-4 text-xs">
              <summary className="cursor-pointer font-medium text-foreground">
                Como interpretar esta revisão
              </summary>
              <ul className="mt-2.5 grid gap-1 pl-4 text-muted-foreground list-disc">
                {data.notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            </details>
          </div>
        )
      )}

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 pb-3">
          <CardTitle className="text-base font-semibold">
            Metas mensuráveis
          </CardTitle>
          <div className="flex flex-wrap items-center gap-3">
            <Checkbox
              checked={showArchived}
              onChange={setShowArchived}
              label="Mostrar arquivadas"
            />
            <Button
              type="button"
              size="sm"
              disabled={!data}
              onClick={() => setEditor(null)}
            >
              <Plus className="h-3.5 w-3.5" />
              Nova meta
            </Button>
          </div>
        </CardHeader>
        <CardContent className="grid gap-3">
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
            <p className="text-xs text-muted-foreground">
              Nenhuma meta neste filtro. Defina um resultado que possa ser
              conferido pelos registros.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {goals.data.items
                .filter(({ goal }) => showArchived || !goal.archivedAt)
                .map(({ goal, progress }) => (
                  <div
                    className="grid gap-2 rounded-xl border border-border bg-muted/25 p-4"
                    key={goal.id}
                    data-testid={`goal-${goal.id}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="break-words text-sm font-semibold text-foreground">
                        {goal.name}
                      </h3>
                      {goal.archivedAt && (
                        <ToneBadge tone="neutral">Arquivada</ToneBadge>
                      )}
                    </div>
                    <p className="font-mono text-xs text-muted-foreground tabular-nums">
                      {metricLabels[goal.metric]} · {fmtDate(goal.from)} a{" "}
                      {fmtDate(goal.to)}
                    </p>
                    <p className="font-mono text-lg font-semibold text-foreground tabular-nums">
                      {amount(progress)} /{" "}
                      {goal.metric.endsWith("minutes")
                        ? fmtMinutes(goal.target)
                        : goal.target}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {progress.reason}
                    </p>
                    {!!progress.evidence.length && (
                      <details className="rounded-lg border border-border/70 bg-card px-3 py-2 text-xs">
                        <summary className="cursor-pointer font-medium text-foreground">
                          Fontes do progresso ({progress.evidence.length})
                        </summary>
                        <ul className="mt-2 grid gap-1 pl-4 text-muted-foreground list-disc">
                          {progress.evidence.map((e) => (
                            <li key={`${e.kind}:${e.id}`}>
                              <Link
                                href={e.href}
                                className="text-primary hover:underline"
                              >
                                {e.label}
                              </Link>{" "}
                              ·{" "}
                              <span className="font-mono tabular-nums">
                                {fmtDate(e.date)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {!goal.archivedAt && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={pending}
                          onClick={() => setEditor(goal)}
                        >
                          Editar meta
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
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
                      </Button>
                    </div>
                  </div>
                ))}
            </div>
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
        </CardContent>
      </Card>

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
    </div>
  );
}
