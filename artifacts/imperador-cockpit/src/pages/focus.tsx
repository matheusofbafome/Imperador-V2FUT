import { useEffect, useState } from "react";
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
      setMode("task");setCfg(c=>({...c,taskId:params.get("tarefa")!}));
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
  const R = 112;
  const C = 2 * Math.PI * R;
  const maxDay = Math.max(
    1,
    ...(report.data?.days.map((d) => d.focusSeconds) ?? [1]),
  );

  return (
    <>
      <PageHead
        kicker="Ambiente · Pomodoro e Lazer"
        title="Foco e Lazer"
        sub="Cronometre a execução e registre o resultado ao encerrar. O tempo, por si só, não conclui uma atividade."
      >
        <button
          className="c-secondary"
          onClick={() => setManual(true)}
          data-testid="button-manual-record"
        >
          <PenLine size={13} /> Lançar tempo
        </button>
      </PageHead>

      {!ex && !focus.active?.studySession && (
        <div
          className="c-filter"
          role="group"
          aria-label="Modalidade de foco"
          style={{ marginBottom: 16 }}
        >
          {(["study", "task", "free", "leisure"] as FocusMode[]).map(
            (value) => (
              <button
                key={value}
                data-active={mode === value}
                aria-pressed={mode === value}
                onClick={() => setMode(value)}
                data-testid={`button-activity-${value}`}
              >
                {modeLabel[value]}
              </button>
            ),
          )}
        </div>
      )}
      <div className="c-split">
        <section className="c-card c-pad" style={{ paddingBlock: 22 }}>
          {(!ex && mode === "study") || focus.active?.studySession ? (
            <StudyFocusPanel />
          ) : focus.query.isLoading ? (
            <Skeleton rows={1} h={250} />
          ) : focus.query.isError ? (
            <ErrorState
              error={focus.query.error}
              onRetry={() => focus.query.refetch()}
            />
          ) : focus.active?.otherScope ? (
            <Empty
              icon={<AlertTriangle size={18} />}
              title="Execução ativa no outro âmbito"
            >
              Há uma execução cronometrada em andamento no outro âmbito. Alterne
              o âmbito no topo para controlá-la.
            </Empty>
          ) : (
            <>
              <div className="c-timer-ring">
                <svg width="250" height="250" viewBox="0 0 250 250" aria-hidden>
                  <circle
                    cx="125"
                    cy="125"
                    r={R}
                    fill="none"
                    stroke="#1d2a35"
                    strokeWidth="6"
                  />
                  <circle
                    cx="125"
                    cy="125"
                    r={R}
                    fill="none"
                    stroke={
                      focus.kind === "break"
                        ? "var(--sky)"
                        : focus.kind === "interruption"
                          ? "var(--gold)"
                          : "var(--mint)"
                    }
                    strokeWidth="6"
                    strokeLinecap="round"
                    strokeDasharray={C}
                    strokeDashoffset={C * (1 - progress)}
                    style={{ transition: "stroke-dashoffset 1s linear" }}
                  />
                </svg>
                <div>
                  <div className="c-timer-kind" data-testid="text-focus-kind">
                    {ex?.current
                      ? segmentLabel[ex.current]
                      : "Pronto para começar"}
                  </div>
                  <div className="c-timer-value" data-testid="text-focus-clock">
                    {focus.overdue ? "+" : ""}
                    {fmtClock(
                      focus.overdue ? -(focus.remaining ?? 0) : focus.display,
                    )}
                  </div>
                  <div className="c-panel-sub" style={{ textAlign: "center" }}>
                    {ex
                      ? `${ex.cyclesCompleted} ciclos · ${activityLabel[ex.activity]}`
                      : `${cfg.focus} / ${cfg.brk} min`}
                  </div>
                </div>
              </div>

              {ex && (
                <div
                  style={{
                    textAlign: "center",
                    fontWeight: 700,
                    fontSize: 15,
                    marginBottom: 12,
                  }}
                  data-testid="text-focus-label"
                >
                  {ex.label}
                </div>
              )}

              {ex && ex.gapSeconds > 0 && (
                <div
                  className="c-error"
                  style={{
                    marginBottom: 12,
                    borderColor: "#664d33",
                    background: "#2b2117",
                    color: "#e5bf8a",
                  }}
                >
                  <AlertTriangle size={16} />
                  <span style={{ flex: 1 }}>
                    {fmtSeconds(ex.gapSeconds)} sem sinal. Confirme como contar
                    esse trecho.
                  </span>
                  <button
                    className="c-primary c-sm"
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
                  </button>
                  <button
                    className="c-secondary c-sm"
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
                  </button>
                </div>
              )}

              {ex ? (
                <div
                  style={{
                    display: "flex",
                    gap: 8,
                    justifyContent: "center",
                    flexWrap: "wrap",
                  }}
                >
                  {ex.current !== "focus" && (
                    <button
                      className="c-primary"
                      onClick={() => transition("focus")}
                      disabled={pending}
                      data-testid="button-to-focus"
                    >
                      <Play size={13} /> Foco
                    </button>
                  )}
                  {ex.current !== "short_break" &&
                    ex.activity !== "leisure" && (
                      <button
                        className="c-secondary"
                        onClick={() => transition("short_break")}
                        disabled={pending}
                        data-testid="button-to-short"
                      >
                        <Coffee size={13} /> Pausa curta
                      </button>
                    )}
                  {ex.current !== "long_break" && ex.activity !== "leisure" && (
                    <button
                      className="c-secondary"
                      onClick={() => transition("long_break")}
                      disabled={pending}
                      data-testid="button-to-long"
                    >
                      <Coffee size={13} /> Pausa longa
                    </button>
                  )}
                  {ex.current !== "interruption" && (
                    <button
                      className="c-secondary"
                      onClick={() => transition("interruption")}
                      disabled={pending}
                      data-testid="button-to-interruption"
                    >
                      <Pause size={13} /> Interrupção
                    </button>
                  )}
                  <button
                    className="c-secondary"
                    onClick={() => void focus.finish()}
                    disabled={pending}
                    data-testid="button-finish-focus"
                  >
                    <Square size={12} /> Encerrar
                  </button>
                  {ex.taskId && (
                    <button
                      className="c-secondary"
                      disabled={pending}
                      onClick={() => {
                        const t = state?.tasks.find((x) => x.id === ex.taskId);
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
                      <Zap size={12} /> Encerrar e concluir tarefa
                    </button>
                  )}
                  <button
                    className="c-secondary c-danger"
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
                    <Trash2 size={12} /> Descartar
                  </button>
                </div>
              ) : (
                <div
                  style={{
                    display: "grid",
                    gap: 11,
                    maxWidth: 520,
                    margin: "0 auto",
                  }}
                >
                  {mode === "task" && (
                    <DarkSelect
                      value={cfg.taskId}
                      onChange={(v) => setCfg({ ...cfg, taskId: v })}
                      options={[
                        { value: "", label: "Escolha uma tarefa" },
                        ...tasks.map((t) => ({ value: t.id, label: t.title })),
                      ]}
                      testId="select-focus-task"
                    />
                  )}

                  <input
                    className="c-input"
                    value={cfg.label}
                    onChange={(e) => setCfg({ ...cfg, label: e.target.value })}
                    placeholder="Rótulo personalizado (opcional)"
                    data-testid="input-focus-label"
                  />

                  <div className="c-row">
                    <Field label={mode === "leisure" ? "Lazer (min)" : "Foco (min)"}>
                      <input
                        className="c-input"
                        type="number"
                        min={1}
                        value={cfg.focus}
                        onChange={(e) =>
                          setCfg({ ...cfg, focus: e.target.value })
                        }
                        data-testid="input-focus-minutes"
                      />
                    </Field>
                    <Field label="Pausa (min)">
                      <input
                        className="c-input"
                        type="number"
                        min={1}
                        value={cfg.brk}
                        onChange={(e) =>
                          setCfg({ ...cfg, brk: e.target.value })
                        }
                        data-testid="input-break-minutes"
                      />
                    </Field>
                  </div>

                  <button
                    className="c-primary"
                    onClick={() => void start()}
                    disabled={
                      pending ||
                      (mode === "task" && !cfg.taskId) ||
                      !(Number(cfg.focus) > 0) ||
                      !(Number(cfg.brk) > 0)
                    }
                    data-testid="button-start-execution"
                  >
                    <Play size={14} fill="currentColor" />{" "}
                    {`Iniciar ${modeLabel[mode].toLowerCase()}`}
                  </button>
                </div>
              )}
            </>
          )}
        </section>

        <aside style={{ display: "grid", gap: 12 }}>
          <div
            className="c-overview"
            style={{ gridTemplateColumns: "1fr 1fr", margin: 0 }}
          >
            <Stat
              tone="mint"
              icon={<Timer size={13} />}
              label="Foco 7 dias"
              value={
                report.data ? fmtSeconds(report.data.totals.focusSeconds) : "··"
              }
              testid="stat-focus-week"
            />
            <Stat
              tone="sky"
              icon={<Coffee size={13} />}
              label="Pausas"
              value={
                report.data ? fmtSeconds(report.data.totals.breakSeconds) : "··"
              }
              testid="stat-break-week"
            />
            <Stat
              tone="gold"
              icon={<Pause size={13} />}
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
              icon={<Zap size={13} />}
              label="Lazer"
              value={
                report.data
                  ? fmtSeconds(report.data.totals.leisureSeconds)
                  : "··"
              }
              testid="stat-leisure"
            />
          </div>
          <article className="c-card c-pad">
            <div className="c-panel-heading">
              <Timer size={14} color="var(--mint)" />
              <h3>Foco por dia</h3>
            </div>
            {report.isLoading ? (
              <Skeleton rows={1} h={120} />
            ) : report.isError ? (
              <ErrorState
                error={report.error}
                onRetry={() => report.refetch()}
              />
            ) : (
              <div className="c-bar">
                {report.data!.days.map((d) => (
                  <div
                    key={d.date}
                    title={`${fmtDate(d.date)}: ${fmtSeconds(d.focusSeconds)}`}
                  >
                    <i
                      style={{ height: `${(d.focusSeconds / maxDay) * 100}%` }}
                    />
                    <span>
                      {fmtDate(d.date, { weekday: "short" }).slice(0, 3)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </article>
          <article className="c-card c-pad">
            <div className="c-panel-heading">
              <History size={14} color="var(--sky)" />
              <h3>Execuções recentes</h3>
            </div>
            {(report.data?.executions ?? []).length === 0 ? (
              <p style={{ color: "var(--muted-c)", fontSize: 12.5 }}>
                Nenhuma execução no período.
              </p>
            ) : (
              report.data!.executions.slice(0, 6).map((e) => (
                <div className="c-kv" key={e.id}>
                  <span>
                    {e.label}
                    <br />
                    <small style={{ color: "var(--quiet)" }}>
                      {fmtDate(e.date)} · {activityLabel[e.activity]}
                      {e.manual ? " · manual" : ""}
                    </small>
                  </span>
                  <b className="c-mono">
                    {fmtSeconds(
                      e.totals.focusSeconds + e.totals.leisureSeconds,
                    )}
                  </b>
                </div>
              ))
            )}
          </article>
        </aside>
      </div>

      <Modal
        open={manual}
        onClose={() => setManual(false)}
        kicker="Registro manual"
        title="Lançar tempo"
        footer={
          <>
            <button className="c-secondary" onClick={() => setManual(false)}>
              Cancelar
            </button>
            <button
              className="c-primary"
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
            </button>
          </>
        }
      >
        <div className="c-filter" style={{ width: "fit-content" }}>
          {(Object.keys(activityLabel) as FocusActivity[]).map((a) => (
            <button
              key={a}
              data-active={m.activity === a}
              onClick={() => setM({ ...m, activity: a })}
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
          <input
            className="c-input"
            value={m.label}
            onChange={(e) => setM({ ...m, label: e.target.value })}
            data-testid="input-record-label"
          />
        </Field>
        <div className="c-row">
          <Field label="Data">
            <DatePicker
              value={m.date}
              onChange={(v) => setM({ ...m, date: v })}
              clearable={false}
              testId="input-record-date"
            />
          </Field>
          <Field label="Minutos">
            <input
              className="c-input"
              type="number"
              min={1}
              value={m.minutes}
              onChange={(e) => setM({ ...m, minutes: e.target.value })}
              data-testid="input-record-minutes"
            />
          </Field>
        </div>
        <Field label="Nota">
          <input
            className="c-input"
            value={m.note}
            onChange={(e) => setM({ ...m, note: e.target.value })}
            data-testid="input-record-note"
          />
        </Field>
      </Modal>
    </>
  );
}
