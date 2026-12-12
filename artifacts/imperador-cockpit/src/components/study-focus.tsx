import { useEffect, useState } from "react";
import { useSearch } from "wouter";
import { AlertTriangle, BookOpen, Coffee, Play, Square } from "lucide-react";
import {
  Alert,
  AlertDescription,
} from "@workspace/imperador-design-system/components/ui/alert";
import { Button } from "@workspace/imperador-design-system/components/ui/button";
import { Input } from "@workspace/imperador-design-system/components/ui/input";
import { Textarea } from "@workspace/imperador-design-system/components/ui/textarea";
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
import {
  Checkbox,
  DarkSelect,
  Empty,
  ErrorState,
  Field,
  Modal,
  Skeleton,
} from "./kit";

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
        icon={<BookOpen className="h-4 w-4" />}
        title="Estudos pertence ao âmbito Pessoal"
        action={
          <Button type="button" onClick={() => setScope("pessoal")}>
            Abrir Pessoal
          </Button>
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
    <div className="mx-auto grid max-w-[540px] gap-4">
      <div className="flex items-center gap-2">
        <BookOpen className="h-4 w-4 text-chart-2" />
        <h3 className="text-sm font-semibold text-foreground">
          Foco de estudo
        </h3>
      </div>

      {savedMessage && (
        <Alert
          role="status"
          className="border-chart-2/30 bg-chart-2/10 py-2.5"
        >
          <AlertDescription className="font-mono text-xs text-foreground tabular-nums">
            {savedMessage}
          </AlertDescription>
        </Alert>
      )}

      {active ? (
        <>
          <div className="grid gap-1.5 py-6 text-center">
            <h3 className="break-words text-base font-semibold tracking-tight text-foreground">
              {active.topic || "Estudo livre"}
            </h3>
            <div className="font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
              {focus.studyUncertain
                ? "Intervalo a confirmar"
                : active.status === "paused"
                  ? "Pausa"
                  : "Estudo em andamento"}
            </div>
            <div
              className="my-2 font-mono text-5xl font-semibold tracking-tight text-foreground tabular-nums"
              data-testid="text-study-clock"
            >
              {fmtClock(focus.studyElapsed)}
            </div>
            <p className="font-mono text-xs text-muted-foreground tabular-nums">
              Tempo já salvo: {fmtClock(active.effectiveSeconds)} ·{" "}
              {active.measurementMode === "measured"
                ? "medido e confirmado"
                : "informado"}
            </p>
            {!!phaseTarget && !focus.studyUncertain && (
              <p className="font-mono text-xs text-muted-foreground tabular-nums">
                {remaining > 0
                  ? `${fmtClock(remaining)} até a meta ${active.status === "paused" ? "da pausa" : "do ciclo"}`
                  : "Meta do ciclo atingida. Escolha como continuar."}
              </p>
            )}
          </div>
          {focus.studyUncertain ? (
            <div className="grid gap-3 rounded-xl border border-chart-3/40 bg-chart-3/10 p-4">
              <p className="text-xs leading-relaxed text-foreground">
                Há um intervalo sem confirmação. Informe somente os segundos
                realmente estudados; zero preserva o tempo já salvo.
              </p>
              {active.status !== "recovery_required" ? (
                <div>
                  <Button
                    type="button"
                    variant="outline"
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
                  </Button>
                </div>
              ) : (
                <div className="grid gap-3">
                  <Field
                    label={`Segundos estudados no intervalo (0–${recoveryMax})`}
                  >
                    <Input
                      aria-label="Segundos confirmados"
                      type="number"
                      className="font-mono tabular-nums"
                      min={0}
                      max={recoveryMax}
                      value={recoverySeconds}
                      onChange={(e) => setRecoverySeconds(e.target.value)}
                    />
                  </Field>
                  <div>
                    <Button
                      type="button"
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
                    </Button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={pending}
                onClick={() => void focus.toggle()}
                data-testid="button-study-pause-resume"
              >
                {active.status === "active" ? (
                  <Coffee className="h-4 w-4" />
                ) : (
                  <Play className="h-4 w-4" />
                )}
                {active.status === "active" ? "Pausar" : "Retomar"}
              </Button>
              <Button
                type="button"
                disabled={pending}
                onClick={() => openResult(active)}
                data-testid="button-study-finish"
              >
                <Square className="h-3.5 w-3.5" /> Encerrar e registrar
                resultado
              </Button>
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
        <div className="grid gap-3.5">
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
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Ciclo de estudo (min)">
              <Input
                type="number"
                className="font-mono tabular-nums"
                min={1}
                max={240}
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
              />
            </Field>
            <Field label="Pausa sugerida (min)">
              <Input
                type="number"
                className="font-mono tabular-nums"
                min={1}
                max={120}
                value={breakMinutes}
                onChange={(e) => setBreakMinutes(e.target.value)}
              />
            </Field>
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            A sessão preserva os vínculos no servidor. Pausas e resultados
            dependem da sua escolha; terminar um ciclo não conclui conteúdo.
          </p>
          <Button
            type="button"
            size="lg"
            className="w-full"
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
            <Play className="h-4 w-4 fill-current" /> Iniciar estudo
          </Button>
        </div>
      )}

      {pendingQ.isError && (
        <ErrorState
          error={pendingQ.error}
          onRetry={() => void pendingQ.refetch()}
        />
      )}
      {(pendingQ.data ?? []).map((s) => (
        <div
          className="grid gap-2 rounded-xl border border-chart-3/40 bg-chart-3/10 p-4"
          key={s.id}
          role="status"
        >
          <strong className="text-sm font-semibold text-foreground">
            Resultado pendente · {s.topic}
          </strong>
          <p className="text-xs text-muted-foreground">
            <span className="font-mono tabular-nums">
              {fmtSeconds(s.effectiveSeconds)}
            </span>{" "}
            salvos em{" "}
            <span className="font-mono tabular-nums">{fmtDate(s.date)}</span>.{" "}
            {s.outcome?.error?.message}
          </p>
          <div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => openResult(s)}
            >
              Revisar resultado
            </Button>
          </div>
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
          <div className="flex w-full flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => setDialogSession(null)}
            >
              Voltar
            </Button>
            <Button
              type="button"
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
            </Button>
          </div>
        }
      >
        <p className="text-xs leading-relaxed text-muted-foreground">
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
                <Textarea
                  className="min-h-[80px]"
                  value={form.completedPart}
                  onChange={(e) =>
                    setForm({ ...form, completedPart: e.target.value })
                  }
                />
              </Field>
            )}
            {form.status !== "done" && (
              <Field label="Parte pendente">
                <Textarea
                  className="min-h-[80px]"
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
          <Textarea
            className="min-h-[80px]"
            value={form.note}
            onChange={(e) => setForm({ ...form, note: e.target.value })}
          />
        </Field>
        {finishError && (
          <Alert
            variant="destructive"
            role="alert"
            className="border-destructive/40 bg-destructive/10 py-2.5"
          >
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <AlertDescription className="text-xs text-foreground">
              {finishError} O resultado não foi confirmado; seus campos foram
              preservados.
            </AlertDescription>
          </Alert>
        )}
        {linkedTask &&
          form.status !== "none" &&
          form.status !== "not_done" &&
          linkedTask.status !== "completed" && (
            <Checkbox
              checked={form.updateTask}
              onChange={(checked) => setForm({ ...form, updateTask: checked })}
              label={`${
                form.status === "done"
                  ? "Também concluir"
                  : "Também registrar avanço em"
              } “${linkedTask.title}”. Checklist e dependências continuam obrigatórios.`}
            />
          )}
        {currentDialogSession?.outcome?.status === "pending" && (
          <Alert
            variant="destructive"
            role="alert"
            className="border-chart-3/40 bg-chart-3/10 py-2.5"
          >
            <AlertDescription className="text-xs text-foreground">
              Tempo salvo. {currentDialogSession.outcome.error?.message} A
              tarefa só mudará após nova confirmação.
            </AlertDescription>
          </Alert>
        )}
      </Modal>
    </div>
  );
}
