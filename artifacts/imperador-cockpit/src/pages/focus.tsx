import { useEffect, useMemo, useState } from "react";
import { useSearch } from "wouter";
import {
  AlertTriangle,
  Coffee,
  History,
  Pause,
  PenLine,
  Play,
  Square,
  Timer,
  Trash2,
  Zap,
} from "lucide-react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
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
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@workspace/imperador-design-system/components/ui/chart";
import { Input } from "@workspace/imperador-design-system/components/ui/input";
import { cn } from "@workspace/imperador-design-system/lib/utils";
import type {
  FocusActivity,
  FocusReport,
  FocusSegmentKind,
} from "@imperador/contracts";
import { useV1, useV1Query } from "@/lib/v1-context";
import { useFocusControls } from "@/components/shell";
import { segmentLabel } from "@/lib/use-focus";
import { fmtClock, fmtDate, fmtSeconds, isoDate } from "@/lib/v1-api";
import { isOpen } from "@/lib/tasks";
import {
  DarkSelect,
  DatePicker,
  Empty,
  ErrorState,
  Field,
  Modal,
  PageHead,
  Skeleton,
  Stat,
  ToneBadge,
} from "@/components/kit";
import { StudyFocusPanel } from "@/components/study-focus";

type FocusMode = FocusActivity | "study";

const activityLabel: Record<FocusActivity, string> = {
  task: "Tarefa",
  free: "Foco livre",
  leisure: "Lazer",
};
const modeLabel: Record<FocusMode, string> = {
  study: "Estudo (Cronograma)",
  task: "Tarefa",
  free: "Foco livre",
  leisure: "Lazer",
};

const focusChartConfig = {
  minutes: {
    label: "Foco (min)",
    color: "hsl(var(--chart-2))",
  },
} satisfies ChartConfig;

export default function Focus() {
  const { scope, setScope, state, run, pending } = useV1();
  const focus = useFocusControls();
  const search = useSearch();
  const report = useV1Query<FocusReport>(`/api/v1/focus/report?scope=${scope}`);

  const ex = focus.execution;
  const [mode, setMode] = useState<FocusMode>("free");
  const [cfg, setCfg] = useState({
    taskId: "",
    label: "",
    focus: "25",
    brk: "5",
  });

  const [manual, setManual] = useState(false);
  const [m, setM] = useState({
    activity: "free" as FocusActivity,
    taskId: "",
    label: "",
    date: isoDate(),
    minutes: "25",
    note: "",
  });
  const tasks = (state?.tasks ?? []).filter(isOpen);

  useEffect(() => {
    const params = new URLSearchParams(search);
    if (params.get("tarefa") && params.get("modo") !== "estudo") {
      setMode("task");
      setCfg((c) => ({ ...c, taskId: params.get("tarefa")! }));
    }
    if (params.get("atividade") || params.get("modo") === "estudo") {
      setScope("pessoal");
      setMode("study");
    }
  }, [search, setScope]);

  const start = async () => {
    if (mode === "study") return;
    const task = tasks.find((t) => t.id === cfg.taskId);
    await run(
      {
        type: "focus.start",
        scope,
        activity: mode,
        taskId: mode === "task" ? cfg.taskId || null : null,
        label: cfg.label.trim() || task?.title || activityLabel[mode],
        focusMinutes: Number(cfg.focus),
        breakMinutes: Number(cfg.brk),
      },
      mode === "leisure" ? "Lazer iniciado." : "Foco iniciado.",
    );
  };

  const transition = (to: Exclude<FocusSegmentKind, "unmeasured">) =>
    ex &&
    void run(
      {
        type: "focus.transition",
        scope,
        executionId: ex.id,
        expectedVersion: ex.version,
        to,
        note: "",
      },
      `${segmentLabel[to]} iniciada.`,
    );

  const target = ex
    ? ex.current === "focus"
      ? ex.focusMinutes * 60
      : ex.current === "short_break"
        ? ex.breakMinutes * 60
        : ex.current === "long_break"
          ? (ex.pomodoro?.longBreakMinutes ?? ex.breakMinutes * 3) * 60
          : 0
    : 1500;
  const progress = target ? Math.min(1, focus.elapsed / target) : 0;
  const R = 114;
  const C = 2 * Math.PI * R;

  const dailyChartData = useMemo(
    () =>
      (report.data?.days ?? []).map((d) => ({
        day: fmtDate(d.date, { weekday: "short" }).slice(0, 3),
        date: fmtDate(d.date),
        minutes: Math.round(d.focusSeconds / 60),
      })),
    [report.data?.days],
  );

  const ringStroke =
    focus.kind === "break"
      ? "hsl(var(--chart-4))"
      : focus.kind === "interruption"
        ? "hsl(var(--chart-3))"
        : "hsl(var(--chart-2))";

  return (
    <div className="grid gap-5">
      <PageHead
        kicker="Ambiente · Pomodoro e Lazer"
        title="Foco e Lazer"
        sub="Cronometre a execução e registre o resultado ao encerrar. O tempo, por si só, não conclui uma atividade."
      >
        <Button
          type="button"
          variant="outline"
          onClick={() => setManual(true)}
          data-testid="button-manual-record"
        >
          <PenLine className="h-4 w-4" /> Lançar tempo
        </Button>
      </PageHead>

      {!ex && !focus.active?.studySession && (
        <div
          className="inline-flex w-fit flex-wrap items-center gap-1 rounded-xl border border-border bg-muted/40 p-1"
          role="group"
          aria-label="Modalidade de foco"
        >
          {(["study", "task", "free", "leisure"] as FocusMode[]).map(
            (value) => (
              <button
                key={value}
                type="button"
                data-active={mode === value}
                aria-pressed={mode === value}
                onClick={() => setMode(value)}
                data-testid={`button-activity-${value}`}
                className={cn(
                  "rounded-lg px-3.5 py-2 text-xs font-medium transition-colors",
                  mode === value
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {modeLabel[value]}
              </button>
            ),
          )}
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Card>
          <CardContent className="p-6 md:p-8">
            {(!ex && mode === "study") || focus.active?.studySession ? (
              <StudyFocusPanel />
            ) : focus.query.isLoading ? (
              <Skeleton rows={1} h={280} />
            ) : focus.query.isError ? (
              <ErrorState
                error={focus.query.error}
                onRetry={() => focus.query.refetch()}
              />
            ) : focus.active?.otherScope ? (
              <Empty
                icon={<AlertTriangle className="h-4 w-4" />}
                title="Execução ativa no outro âmbito"
              >
                Há uma execução cronometrada em andamento no outro âmbito.
                Alterne o âmbito no topo para controlá-la.
              </Empty>
            ) : (
              <div className="mx-auto grid max-w-[520px] gap-6">
                <div className="relative mx-auto flex h-[260px] w-[260px] items-center justify-center">
                  <svg
                    width="260"
                    height="260"
                    viewBox="0 0 260 260"
                    aria-hidden="true"
                    className="-rotate-90"
                  >
                    <circle
                      cx="130"
                      cy="130"
                      r={R}
                      fill="none"
                      stroke="hsl(var(--border))"
                      strokeWidth="6"
                    />
                    <circle
                      cx="130"
                      cy="130"
                      r={R}
                      fill="none"
                      stroke={ringStroke}
                      strokeWidth="6"
                      strokeLinecap="round"
                      strokeDasharray={C}
                      strokeDashoffset={C * (1 - progress)}
                      style={{ transition: "stroke-dashoffset 1s linear" }}
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
                    <div
                      className="font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-muted-foreground"
                      data-testid="text-focus-kind"
                    >
                      {ex?.current
                        ? segmentLabel[ex.current]
                        : "Pronto para começar"}
                    </div>
                    <div
                      className="mt-1.5 font-mono text-5xl font-semibold tracking-tight text-foreground tabular-nums"
                      data-testid="text-focus-clock"
                    >
                      {focus.overdue ? "+" : ""}
                      {fmtClock(
                        focus.overdue ? -(focus.remaining ?? 0) : focus.display,
                      )}
                    </div>
                    <div className="mt-2 font-mono text-[11px] text-muted-foreground tabular-nums">
                      {ex
                        ? `${ex.cyclesCompleted} ciclos · ${activityLabel[ex.activity]}`
                        : `${cfg.focus} / ${cfg.brk} min`}
                    </div>
                  </div>
                </div>

                {ex && (
                  <div className="text-center">
                    <div
                      className="break-words text-base font-semibold tracking-tight text-foreground"
                      data-testid="text-focus-label"
                    >
                      {ex.label}
                    </div>
                  </div>
                )}

                {ex && ex.gapSeconds > 0 && (
                  <Alert className="flex flex-wrap items-center gap-3 border-chart-3/40 bg-chart-3/10">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-chart-3" />
                    <AlertDescription className="min-w-0 flex-1 text-xs text-foreground">
                      <span className="font-mono font-semibold tabular-nums">
                        {fmtSeconds(ex.gapSeconds)}
                      </span>{" "}
                      sem sinal. Confirme como contar esse trecho.
                    </AlertDescription>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        onClick={() =>
                          void run(
                            {
                              type: "focus.confirmGap",
                              scope,
                              executionId: ex.id,
                              expectedVersion: ex.version,
                              countedMinutes: Math.round(ex.gapSeconds / 60),
                              note: "",
                            },
                            "Lacuna contada.",
                          )
                        }
                        data-testid="button-gap-count"
                      >
                        Contar
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          void run(
                            {
                              type: "focus.confirmGap",
                              scope,
                              executionId: ex.id,
                              expectedVersion: ex.version,
                              countedMinutes: 0,
                              note: "",
                            },
                            "Lacuna descartada.",
                          )
                        }
                        data-testid="button-gap-ignore"
                      >
                        Não contar
                      </Button>
                    </div>
                  </Alert>
                )}

                {ex ? (
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {ex.current !== "focus" && (
                      <Button
                        type="button"
                        onClick={() => transition("focus")}
                        disabled={pending}
                        data-testid="button-to-focus"
                      >
                        <Play className="h-4 w-4" /> Foco
                      </Button>
                    )}
                    {ex.current !== "short_break" &&
                      ex.activity !== "leisure" && (
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => transition("short_break")}
                          disabled={pending}
                          data-testid="button-to-short"
                        >
                          <Coffee className="h-4 w-4" /> Pausa curta
                        </Button>
                      )}
                    {ex.current !== "long_break" &&
                      ex.activity !== "leisure" && (
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => transition("long_break")}
                          disabled={pending}
                          data-testid="button-to-long"
                        >
                          <Coffee className="h-4 w-4" /> Pausa longa
                        </Button>
                      )}
                    {ex.current !== "interruption" && (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => transition("interruption")}
                        disabled={pending}
                        data-testid="button-to-interruption"
                      >
                        <Pause className="h-4 w-4" /> Interrupção
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => void focus.finish()}
                      disabled={pending}
                      data-testid="button-finish-focus"
                    >
                      <Square className="h-3.5 w-3.5" /> Encerrar
                    </Button>
                    {ex.taskId && (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={pending}
                        onClick={() => {
                          const t = state?.tasks.find(
                            (x) => x.id === ex.taskId,
                          );
                          if (t)
                            void run(
                              {
                                type: "focus.finish",
                                scope,
                                executionId: ex.id,
                                expectedVersion: ex.version,
                                completeTask: {
                                  expectedVersion: t.version,
                                  note: "",
                                },
                              },
                              "Foco encerrado e tarefa concluída.",
                            );
                        }}
                        data-testid="button-finish-complete"
                      >
                        <Zap className="h-3.5 w-3.5" /> Encerrar e concluir
                        tarefa
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      className="text-destructive hover:text-destructive"
                      onClick={() =>
                        void run(
                          {
                            type: "focus.discard",
                            scope,
                            executionId: ex.id,
                            expectedVersion: ex.version,
                          },
                          "Execução descartada.",
                        )
                      }
                      disabled={pending}
                      data-testid="button-discard-focus"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Descartar
                    </Button>
                  </div>
                ) : (
                  <div className="grid gap-3.5">
                    {mode === "task" && (
                      <Field label="Tarefa">
                        <DarkSelect
                          value={cfg.taskId}
                          onChange={(v) => setCfg({ ...cfg, taskId: v })}
                          options={[
                            { value: "", label: "Escolha uma tarefa" },
                            ...tasks.map((t) => ({
                              value: t.id,
                              label: t.title,
                            })),
                          ]}
                          testId="select-focus-task"
                        />
                      </Field>
                    )}

                    <Field label="Rótulo personalizado (opcional)">
                      <Input
                        value={cfg.label}
                        onChange={(e) =>
                          setCfg({ ...cfg, label: e.target.value })
                        }
                        placeholder="Ex.: Revisão de arquitetura, Leitura profunda..."
                        data-testid="input-focus-label"
                      />
                    </Field>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <Field
                        label={
                          mode === "leisure" ? "Lazer (min)" : "Foco (min)"
                        }
                      >
                        <Input
                          type="number"
                          min={1}
                          className="font-mono tabular-nums"
                          value={cfg.focus}
                          onChange={(e) =>
                            setCfg({ ...cfg, focus: e.target.value })
                          }
                          data-testid="input-focus-minutes"
                        />
                      </Field>
                      <Field label="Pausa (min)">
                        <Input
                          type="number"
                          min={1}
                          className="font-mono tabular-nums"
                          value={cfg.brk}
                          onChange={(e) =>
                            setCfg({ ...cfg, brk: e.target.value })
                          }
                          data-testid="input-break-minutes"
                        />
                      </Field>
                    </div>

                    <Button
                      type="button"
                      size="lg"
                      className="mt-1 w-full"
                      onClick={() => void start()}
                      disabled={
                        pending ||
                        (mode === "task" && !cfg.taskId) ||
                        !(Number(cfg.focus) > 0) ||
                        !(Number(cfg.brk) > 0)
                      }
                      data-testid="button-start-execution"
                    >
                      <Play className="h-4 w-4 fill-current" />
                      {`Iniciar ${modeLabel[mode].toLowerCase()}`}
                    </Button>
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        <aside className="grid gap-4">
          <div className="grid grid-cols-2 gap-3">
            <Stat
              tone="mint"
              icon={<Timer className="h-3.5 w-3.5" />}
              label="Foco 7 dias"
              value={
                report.data ? fmtSeconds(report.data.totals.focusSeconds) : "··"
              }
              testid="stat-focus-week"
            />
            <Stat
              tone="sky"
              icon={<Coffee className="h-3.5 w-3.5" />}
              label="Pausas"
              value={
                report.data ? fmtSeconds(report.data.totals.breakSeconds) : "··"
              }
              testid="stat-break-week"
            />
            <Stat
              tone="gold"
              icon={<Pause className="h-3.5 w-3.5" />}
              label="Interrupções"
              value={
                report.data
                  ? fmtSeconds(report.data.totals.interruptionSeconds)
                  : "··"
              }
              testid="stat-interruptions"
            />
            <Stat
              tone="violet"
              icon={<Zap className="h-3.5 w-3.5" />}
              label="Lazer"
              value={
                report.data
                  ? fmtSeconds(report.data.totals.leisureSeconds)
                  : "··"
              }
              testid="stat-leisure"
            />
          </div>

          <Card>
            <CardHeader className="flex flex-row items-center gap-2 pb-2">
              <Timer className="h-4 w-4 text-chart-2" />
              <CardTitle className="text-sm font-semibold">
                Foco por dia
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 pt-0">
              {report.isLoading ? (
                <Skeleton rows={1} h={130} />
              ) : report.isError ? (
                <ErrorState
                  error={report.error}
                  onRetry={() => report.refetch()}
                />
              ) : (
                <ChartContainer
                  config={focusChartConfig}
                  className="h-[140px] w-full"
                >
                  <BarChart
                    data={dailyChartData}
                    margin={{ top: 8, right: 4, left: -24, bottom: 0 }}
                  >
                    <CartesianGrid
                      vertical={false}
                      strokeDasharray="3 3"
                      className="stroke-border/60"
                    />
                    <XAxis
                      dataKey="day"
                      tickLine={false}
                      axisLine={false}
                      tickMargin={6}
                      className="font-mono text-[10px]"
                    />
                    <YAxis
                      tickLine={false}
                      axisLine={false}
                      allowDecimals={false}
                      className="font-mono text-[10px]"
                    />
                    <ChartTooltip content={<ChartTooltipContent />} />
                    <Bar
                      dataKey="minutes"
                      fill="var(--color-minutes)"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={28}
                    />
                  </BarChart>
                </ChartContainer>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
              <div className="flex items-center gap-2">
                <History className="h-4 w-4 text-chart-4" />
                <CardTitle className="text-sm font-semibold">
                  Execuções recentes
                </CardTitle>
              </div>
              <ToneBadge tone="neutral">
                {(report.data?.executions ?? []).length}
              </ToneBadge>
            </CardHeader>
            <CardContent>
              {(report.data?.executions ?? []).length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Nenhuma execução no período.
                </p>
              ) : (
                <div className="divide-y divide-border/60">
                  {report.data!.executions.slice(0, 6).map((e) => (
                    <div
                      className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                      key={e.id}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-medium text-foreground">
                          {e.label}
                        </div>
                        <div className="truncate font-mono text-[11px] text-muted-foreground tabular-nums">
                          {fmtDate(e.date)} · {activityLabel[e.activity]}
                          {e.manual ? " · manual" : ""}
                        </div>
                      </div>
                      <strong className="shrink-0 font-mono text-xs font-semibold text-foreground tabular-nums">
                        {fmtSeconds(
                          e.totals.focusSeconds + e.totals.leisureSeconds,
                        )}
                      </strong>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </aside>
      </div>

      <Modal
        open={manual}
        onClose={() => setManual(false)}
        kicker="Registro manual"
        title="Lançar tempo"
        footer={
          <div className="flex w-full flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setManual(false)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              disabled={
                pending ||
                !(Number(m.minutes) > 0) ||
                (m.activity === "task" && !m.taskId)
              }
              onClick={async () => {
                const t = tasks.find((x) => x.id === m.taskId);
                const r = await run(
                  {
                    type: "focus.record",
                    scope,
                    activity: m.activity,
                    taskId: m.activity === "task" ? m.taskId : null,
                    label:
                      m.label.trim() || t?.title || activityLabel[m.activity],
                    date: m.date,
                    minutes: Number(m.minutes),
                    note: m.note,
                  },
                  "Tempo lançado.",
                );
                if (r) setManual(false);
              }}
              data-testid="button-submit-record"
            >
              Lançar
            </Button>
          </div>
        }
      >
        <div className="inline-flex w-fit items-center gap-1 rounded-lg border border-border bg-muted/40 p-1">
          {(Object.keys(activityLabel) as FocusActivity[]).map((a) => (
            <button
              key={a}
              type="button"
              data-active={m.activity === a}
              onClick={() => setM({ ...m, activity: a })}
              className={cn(
                "rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                m.activity === a
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {activityLabel[a]}
            </button>
          ))}
        </div>
        {m.activity === "task" && (
          <Field label="Tarefa">
            <DarkSelect
              value={m.taskId}
              onChange={(v) => setM({ ...m, taskId: v })}
              options={[
                { value: "", label: "Escolha" },
                ...tasks.map((t) => ({ value: t.id, label: t.title })),
              ]}
              testId="select-record-task"
            />
          </Field>
        )}
        <Field label="Rótulo">
          <Input
            value={m.label}
            onChange={(e) => setM({ ...m, label: e.target.value })}
            data-testid="input-record-label"
          />
        </Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Data">
            <DatePicker
              value={m.date}
              onChange={(v) => setM({ ...m, date: v })}
              clearable={false}
              testId="input-record-date"
            />
          </Field>
          <Field label="Minutos">
            <Input
              type="number"
              min={1}
              className="font-mono tabular-nums"
              value={m.minutes}
              onChange={(e) => setM({ ...m, minutes: e.target.value })}
              data-testid="input-record-minutes"
            />
          </Field>
        </div>
        <Field label="Nota">
          <Input
            value={m.note}
            onChange={(e) => setM({ ...m, note: e.target.value })}
            data-testid="input-record-note"
          />
        </Field>
      </Modal>
    </div>
  );
}
