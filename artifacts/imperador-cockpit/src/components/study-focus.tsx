import { useEffect, useState } from "react";
import { useSearch } from "wouter";
import { BookOpen, Coffee, Play, Square } from "lucide-react";
import type {
  CurriculumActivity,
  StudyActivityReportInput,
  StudyBlock,
  StudyCurriculum,
  StudyOverview,
  StudySession,
  StudySubject,
} from "@imperador/contracts";
import { useV1, useV1Query } from "@/lib/v1-context";
import { useStudyCollection } from "@/lib/use-study-collection";
import {
  fmtClock,
  fmtDate,
  fmtSeconds,
  messageOf,
  request,
} from "@/lib/v1-api";
import { useFocusControls } from "./shell";
import { DarkSelect, Empty, ErrorState, Field, Modal, Skeleton } from "./kit";

type ResultStatus = "none" | "done" | "partial" | "not_done";
const emptyResult = {
  status: "none" as ResultStatus,
  completedPart: "",
  pendingPart: "",
  note: "",
  updateTask: false,
};

/** A visualização de Pomodoro referencia a sessão canônica de Estudos, inclusive após recarga. */
export function StudyFocusPanel() {
  const { scope, setScope, state, run, pending, toast } = useV1();
  const focus = useFocusControls();
  const search = useSearch();
  const enabled = scope === "pessoal";
  const subjectsQ = useStudyCollection<StudySubject>(
    enabled ? "/api/v1/study-subjects?scope=pessoal" : null,
  );
  const curriculaQ = useStudyCollection<StudyCurriculum>(
    enabled ? "/api/v1/study/curricula?scope=pessoal" : null,
  );
  const activitiesQ = useStudyCollection<CurriculumActivity>(
    enabled ? "/api/v1/study/activities?scope=pessoal" : null,
  );
  const blocksQ = useStudyCollection<StudyBlock>(
    enabled ? "/api/v1/study/blocks?scope=pessoal&status=planned" : null,
  );
  const pendingQ = useStudyCollection<StudySession>(
    enabled
      ? "/api/v1/study/sessions?scope=pessoal&outcomeStatus=pending"
      : null,
  );
  const overviewQ = useV1Query<StudyOverview>(
    enabled ? "/api/v1/study/overview?scope=pessoal" : null,
  );
  const active = focus.study;
  const [subjectId, setSubjectId] = useState("");
  const [activityId, setActivityId] = useState("");
  const [blockId, setBlockId] = useState("");
  const [minutes, setMinutes] = useState("25");
  const [breakMinutes, setBreakMinutes] = useState("5");
  const [recoverySeconds, setRecoverySeconds] = useState("0");
  const [dialogSession, setDialogSession] = useState<StudySession | null>(null);
  const [form, setForm] = useState(emptyResult);
  const [savedMessage, setSavedMessage] = useState("");
  const [finishError, setFinishError] = useState("");

  useEffect(() => {
    const params = new URLSearchParams(search);
    if (params.get("atividade")) setActivityId(params.get("atividade")!);
  }, [search]);

  const subjects = subjectsQ.data ?? [];
  const curricula = curriculaQ.data ?? [];
  const activities = activitiesQ.data ?? [];
  const blocks = blocksQ.data ?? [];
  useEffect(() => {
    const taskId = new URLSearchParams(search).get("tarefa");
    const block = blocksQ.data?.find((b) => b.taskId === taskId);
    if (block) {
      setBlockId(block.id);
      setSubjectId(block.subjectId);
      setActivityId(block.activityIds[0] ?? "");
    }
  }, [search, blocksQ.data]);
  const selectedActivity = activities.find((a) => a.id === activityId);
  const selectedCurriculum = curricula.find(
    (c) => c.id === selectedActivity?.curriculumId,
  );
  const matchingBlocks = blocks.filter((b) =>
    b.activityIds.includes(activityId),
  );
  const chosenBlock =
    matchingBlocks.find((b) => b.id === blockId) ??
    (matchingBlocks.length === 1 ? matchingBlocks[0] : null);
  const currentDialogSession =
    dialogSession?.id === active?.id ? active : dialogSession;
  const dialogCurriculum = curricula.find(
    (c) => c.id === currentDialogSession?.curriculumId,
  );
  const dialogActivities = activities.filter((a) =>
    currentDialogSession?.activityIds.includes(a.id),
  );
  const linkedTask = state?.tasks.find(
    (t) => t.id === currentDialogSession?.taskId,
  );
  const today = overviewQ.data?.today ?? overviewQ.data?.agenda?.today.date;
  const reading = [subjectsQ, curriculaQ, activitiesQ, blocksQ];
  const readError = reading.find((q) => q.isError);

  const openResult = (session: StudySession) => {
    setFinishError("");
    const prior =
      session.outcome?.status === "pending"
        ? session.outcome.request
        : undefined;
    setDialogSession(session);
    setForm(
      prior
        ? {
            status: prior.status,
            completedPart: prior.completedPart,
            pendingPart: prior.pendingPart,
            note: prior.note,
            updateTask: false,
          }
        : emptyResult,
    );
  };

  const finish = async () => {
    const session = currentDialogSession;
    if (!session) return;
    setFinishError("");
    let outcome: StudyActivityReportInput | undefined;
    if (form.status !== "none") {
      if (
        !dialogCurriculum ||
        !today ||
        dialogActivities.length !== session.activityIds.length
      )
        return;
      const needsCorrection = dialogActivities.some(
        (a) =>
          (a.status === "done" && form.status !== "done") ||
          (a.status === "partial" && form.status === "not_done"),
      );
      const reportIds = [
        ...new Set(dialogActivities.map((a) => a.reportId).filter(Boolean)),
      ];
      if (needsCorrection && reportIds.length !== 1) {
        toast(
          "As atividades têm relatos diferentes. Retifique cada uma em Estudos.",
          "error",
        );
        return;
      }
      outcome = {
        curriculumId: dialogCurriculum.id,
        expectedVersion: dialogCurriculum.version,
        activityIds: session.activityIds,
        status: form.status,
        performedOn: session.outcome?.request?.performedOn ?? today,
        completedPart: form.status === "not_done" ? "" : form.completedPart,
        pendingPart: form.status === "done" ? "" : form.pendingPart,
        note: form.note,
        correctsReportId: needsCorrection ? (reportIds[0] ?? null) : null,
        ...(form.updateTask && linkedTask
          ? {
              taskUpdates: [
                {
                  taskId: linkedTask.id,
                  expectedVersion: linkedTask.version,
                  action:
                    form.status === "done"
                      ? ("complete" as const)
                      : ("progress" as const),
                  note: form.note || form.completedPart,
                },
              ],
            }
          : {}),
      };
    }
    const result =
      session.status === "completed"
        ? outcome &&
          (await run(
            {
              type: "studyActivity.report",
              scope: "pessoal",
              ...outcome,
              sessionId: session.id,
            },
            "Resultado registrado.",
            { onError: (error) => setFinishError(messageOf(error)) },
          ))
        : await run(
            {
              type: "studySession.finish",
              scope: "pessoal",
              id: session.id,
              expectedVersion: session.version,
              note: form.note,
              ...(outcome ? { outcome } : {}),
            },
            "Encerramento registrado. Conferindo resultado.",
            { onError: (error) => setFinishError(messageOf(error)) },
          );
    if (!result) return;
    try {
      const saved = await request<StudySession>(
        `/api/v1/study/sessions/${encodeURIComponent(session.id)}?scope=pessoal`,
      );
      if (!saved) throw new Error("Sessão não encontrada na releitura.");
      if (saved.outcome?.status === "pending") {
        setDialogSession(saved);
        toast(
          `Tempo salvo; resultado pendente. ${saved.outcome.error?.message ?? "Revise os dados e tente novamente."}`,
          "error",
        );
      } else {
        setDialogSession(null);
        setForm(emptyResult);
        setSavedMessage(
          `${fmtClock(saved.effectiveSeconds)} de estudo registrados.${outcome ? " Resultado confirmado." : " Nenhuma atividade foi concluída."}`,
        );
      }
      void pendingQ.refetch();
    } catch (error) {
      setDialogSession(null);
      toast(
        `O encerramento foi recebido, mas a releitura falhou. ${messageOf(error)}`,
        "error",
      );
      void pendingQ.refetch();
    }
  };

  if (!enabled)
    return (
      <Empty
        icon={<BookOpen size={18} />}
        title="Estudos pertence ao âmbito Pessoal"
        action={
          <button className="c-primary" onClick={() => setScope("pessoal")}>
            Abrir Pessoal
          </button>
        }
      >
        A sessão mantém a matéria, o currículo e a atividade originais.
      </Empty>
    );
  if (
    focus.query.isLoading ||
    (focus.active?.studySession && focus.studyQuery.isLoading)
  )
    return <Skeleton rows={3} />;
  if (focus.query.isError)
    return (
      <ErrorState
        error={focus.query.error}
        onRetry={() => void focus.query.refetch()}
      />
    );
  if (focus.active?.studySession && focus.studyQuery.isError)
    return (
      <ErrorState
        error={focus.studyQuery.error}
        onRetry={() => void focus.studyQuery.refetch()}
      />
    );
  if (focus.active?.otherScope || focus.execution)
    return (
      <Empty title="Outra execução está em andamento">
        Encerre ou retome a execução existente antes de iniciar um estudo.
      </Empty>
    );

  const phaseStart =
    active?.status === "paused"
      ? active.pausedAt
      : (active?.resumedAt ?? active?.startedAt);
  const phaseSeconds = phaseStart
    ? Math.max(0, (focus.serverNow - Date.parse(phaseStart)) / 1000)
    : 0;
  const phaseTarget =
    (active?.status === "paused"
      ? active.pomodoro?.breakMinutes
      : active?.pomodoro?.focusMinutes) ?? 0;
  const remaining = Math.max(0, phaseTarget * 60 - phaseSeconds);
  const recoveryMax =
    active?.recoveryFrom && active.recoveryTo
      ? Math.max(
          0,
          Math.floor(
            (Date.parse(active.recoveryTo) - Date.parse(active.recoveryFrom)) /
              1000,
          ),
        )
      : 0;

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div className="c-panel-heading">
        <BookOpen size={16} color="var(--mint)" />
        <h3>Foco de estudo</h3>
      </div>
      {savedMessage && (
        <p role="status" className="c-panel-sub">
          {savedMessage}
        </p>
      )}
      {active ? (
        <>
          <div style={{ textAlign: "center", paddingBlock: 20 }}>
            <h3>{active.topic || "Estudo livre"}</h3>
            <div className="c-timer-kind">
              {focus.studyUncertain
                ? "Intervalo a confirmar"
                : active.status === "paused"
                  ? "Pausa"
                  : "Estudo em andamento"}
            </div>
            <div className="c-timer-value" data-testid="text-study-clock">
              {fmtClock(focus.studyElapsed)}
            </div>
            <p className="c-panel-sub">
              Tempo já salvo: {fmtClock(active.effectiveSeconds)} ·{" "}
              {active.measurementMode === "measured"
                ? "medido e confirmado"
                : "informado"}
            </p>
            {!!phaseTarget && !focus.studyUncertain && (
              <p className="c-panel-sub">
                {remaining > 0
                  ? `${fmtClock(remaining)} até a meta ${active.status === "paused" ? "da pausa" : "do ciclo"}`
                  : "Meta do ciclo atingida. Escolha como continuar."}
              </p>
            )}
          </div>
          {focus.studyUncertain ? (
            <div className="c-card c-pad">
              <p>
                Há um intervalo sem confirmação. Informe somente os segundos
                realmente estudados; zero preserva o tempo já salvo.
              </p>
              {active.status !== "recovery_required" ? (
                <button
                  className="c-secondary"
                  disabled={pending}
                  onClick={() =>
                    void run(
                      {
                        type: "studySession.recover",
                        scope: "pessoal",
                        id: active.id,
                        expectedVersion: active.version,
                      },
                      "Intervalo identificado.",
                    )
                  }
                >
                  Revisar intervalo
                </button>
              ) : (
                <>
                  <Field
                    label={`Segundos estudados no intervalo (0–${recoveryMax})`}
                  >
                    <input
                      aria-label="Segundos confirmados"
                      className="c-input"
                      type="number"
                      min={0}
                      max={recoveryMax}
                      value={recoverySeconds}
                      onChange={(e) => setRecoverySeconds(e.target.value)}
                    />
                  </Field>
                  <button
                    className="c-primary"
                    disabled={
                      pending ||
                      !Number.isInteger(Number(recoverySeconds)) ||
                      Number(recoverySeconds) < 0 ||
                      Number(recoverySeconds) > recoveryMax
                    }
                    onClick={() =>
                      void run(
                        {
                          type: "studySession.confirmRecovery",
                          scope: "pessoal",
                          id: active.id,
                          expectedVersion: active.version,
                          seconds: Number(recoverySeconds),
                          note: "Tempo do intervalo confirmado pelo usuário.",
                        },
                        "Intervalo confirmado; sessão pausada.",
                      )
                    }
                  >
                    Confirmar tempo
                  </button>
                </>
              )}
            </div>
          ) : (
            <div
              className="c-row"
              style={{ justifyContent: "center", flexWrap: "wrap" }}
            >
              <button
                className="c-secondary"
                disabled={pending}
                onClick={() => void focus.toggle()}
                data-testid="button-study-pause-resume"
              >
                {active.status === "active" ? (
                  <Coffee size={14} />
                ) : (
                  <Play size={14} />
                )}
                {active.status === "active" ? "Pausar" : "Retomar"}
              </button>
              <button
                className="c-primary"
                disabled={pending}
                onClick={() => openResult(active)}
                data-testid="button-study-finish"
              >
                <Square size={13} /> Encerrar e registrar resultado
              </button>
            </div>
          )}
        </>
      ) : reading.some((q) => q.isLoading) ? (
        <Skeleton rows={4} />
      ) : readError ? (
        <ErrorState
          error={readError.error}
          onRetry={() => {
            for (const q of reading) void q.refetch();
          }}
        />
      ) : (
        <>
          <Field label="Matéria">
            <DarkSelect
              value={subjectId}
              onChange={(value) => {
                setSubjectId(value);
                setActivityId("");
                setBlockId("");
              }}
              options={[
                { value: "", label: "Todas as matérias" },
                ...subjects.map((s) => ({ value: s.id, label: s.name })),
              ]}
              testId="select-focus-subject"
            />
          </Field>
          <Field label="Atividade">
            <DarkSelect
              value={activityId}
              onChange={(value) => {
                setActivityId(value);
                setBlockId("");
              }}
              options={[
                { value: "", label: "Selecione uma atividade" },
                ...activities
                  .filter(
                    (a) =>
                      a.status !== "done" &&
                      (!subjectId ||
                        curricula.find((c) => c.id === a.curriculumId)
                          ?.subjectId === subjectId),
                  )
                  .map((a) => ({
                    value: a.id,
                    label: `${subjects.find((s) => s.id === curricula.find((c) => c.id === a.curriculumId)?.subjectId)?.name ?? "Matéria"} · ${a.title}`,
                  })),
              ]}
              testId="select-focus-study-topic"
            />
          </Field>
          {matchingBlocks.length > 1 && (
            <Field label="Bloco planejado">
              <DarkSelect
                value={blockId}
                onChange={setBlockId}
                options={[
                  { value: "", label: "Escolha o bloco a executar" },
                  ...matchingBlocks.map((b) => ({
                    value: b.id,
                    label: `${fmtDate(b.date)}${b.time ? ` · ${b.time}` : ""}`,
                  })),
                ]}
              />
            </Field>
          )}
          <div className="c-row">
            <Field label="Ciclo de estudo (min)">
              <input
                className="c-input"
                type="number"
                min={1}
                max={240}
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
              />
            </Field>
            <Field label="Pausa sugerida (min)">
              <input
                className="c-input"
                type="number"
                min={1}
                max={120}
                value={breakMinutes}
                onChange={(e) => setBreakMinutes(e.target.value)}
              />
            </Field>
          </div>
          <p className="c-panel-sub">
            A sessão preserva os vínculos no servidor. Pausas e resultados
            dependem da sua escolha; terminar um ciclo não conclui conteúdo.
          </p>
          <button
            className="c-primary"
            disabled={
              pending ||
              !selectedCurriculum ||
              !selectedActivity ||
              (matchingBlocks.length > 1 && !chosenBlock) ||
              !(Number(minutes) > 0) ||
              !(Number(breakMinutes) > 0)
            }
            onClick={async () => {
              if (!selectedCurriculum || !selectedActivity) return;
              await run(
                {
                  type: "studySession.start",
                  scope: "pessoal",
                  subjectId: selectedCurriculum.subjectId,
                  curriculumId: selectedCurriculum.id,
                  activityIds: [selectedActivity.id],
                  taskId: chosenBlock?.taskId ?? null,
                  blockId: chosenBlock?.id ?? null,
                  referenceId: null,
                  topic: selectedActivity.title,
                  pomodoro: {
                    focusMinutes: Number(minutes),
                    breakMinutes: Number(breakMinutes),
                  },
                },
                "Sessão de estudo iniciada.",
              );
            }}
            data-testid="button-start-study"
          >
            <Play size={14} /> Iniciar estudo
          </button>
        </>
      )}
      {pendingQ.isError && (
        <ErrorState
          error={pendingQ.error}
          onRetry={() => void pendingQ.refetch()}
        />
      )}
      {(pendingQ.data ?? []).map((s) => (
        <div className="c-card c-pad" key={s.id} role="status">
          <b>Resultado pendente · {s.topic}</b>
          <p>
            {fmtSeconds(s.effectiveSeconds)} salvos em {fmtDate(s.date)}.{" "}
            {s.outcome?.error?.message}
          </p>
          <button className="c-secondary" onClick={() => openResult(s)}>
            Revisar resultado
          </button>
        </div>
      ))}
      <Modal
        open={!!dialogSession}
        onClose={() => !pending && setDialogSession(null)}
        title={
          currentDialogSession?.status === "completed"
            ? "Retomar resultado pendente"
            : "Encerrar estudo"
        }
        kicker="Resultado confirmado por você"
        footer={
          <>
            <button
              className="c-secondary"
              disabled={pending}
              onClick={() => setDialogSession(null)}
            >
              Voltar
            </button>
            <button
              className="c-primary"
              data-testid="button-save-study-result"
              disabled={
                pending ||
                (form.status !== "none" &&
                  (!dialogCurriculum || !today || !dialogActivities.length)) ||
                (currentDialogSession?.status === "completed" &&
                  form.status === "none")
              }
              onClick={() => void finish()}
            >
              {currentDialogSession?.status === "completed"
                ? "Registrar resultado"
                : "Confirmar encerramento"}
            </button>
          </>
        }
      >
        <p>
          O tempo será preservado. Uma realização não comprova domínio do
          conteúdo.
        </p>
        <Field label="Resultado">
          <DarkSelect
            value={form.status}
            onChange={(status) =>
              setForm({
                ...form,
                status: status as ResultStatus,
                updateTask: false,
              })
            }
            options={[
              ...(currentDialogSession?.status === "completed"
                ? []
                : [{ value: "none", label: "Somente encerrar o tempo" }]),
              { value: "partial", label: "Progresso parcial" },
              { value: "done", label: "Atividade realizada" },
              { value: "not_done", label: "Atividade não realizada" },
            ]}
          />
        </Field>
        {form.status !== "none" && (
          <>
            {form.status !== "not_done" && (
              <Field label="Parte realizada">
                <textarea
                  className="c-input"
                  value={form.completedPart}
                  onChange={(e) =>
                    setForm({ ...form, completedPart: e.target.value })
                  }
                />
              </Field>
            )}
            {form.status !== "done" && (
              <Field label="Parte pendente">
                <textarea
                  className="c-input"
                  value={form.pendingPart}
                  onChange={(e) =>
                    setForm({ ...form, pendingPart: e.target.value })
                  }
                />
              </Field>
            )}
          </>
        )}
        <Field label="Observações">
          <textarea
            className="c-input"
            value={form.note}
            onChange={(e) => setForm({ ...form, note: e.target.value })}
          />
        </Field>
        {finishError && (
          <p role="alert" className="c-error">
            {finishError} O resultado não foi confirmado; seus campos foram
            preservados.
          </p>
        )}
        {linkedTask &&
          form.status !== "none" &&
          form.status !== "not_done" &&
          linkedTask.status !== "completed" && (
            <label style={{ display: "flex", gap: 8 }}>
              <input
                type="checkbox"
                checked={form.updateTask}
                onChange={(e) =>
                  setForm({ ...form, updateTask: e.target.checked })
                }
              />
              {form.status === "done"
                ? "Também concluir"
                : "Também registrar avanço em"}{" "}
              “{linkedTask.title}”. Checklist e dependências continuam
              obrigatórios.
            </label>
          )}
        {currentDialogSession?.outcome?.status === "pending" && (
          <p role="alert">
            Tempo salvo. {currentDialogSession.outcome.error?.message} A tarefa
            só mudará após nova confirmação.
          </p>
        )}
      </Modal>
    </div>
  );
}
