import { useEffect, useState } from "react";
import { Link } from "wouter";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CalendarDays,
  Plus,
  Trash2,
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
import { Textarea } from "@workspace/imperador-design-system/components/ui/textarea";
import type {
  AdvancedStudiesOverview,
  CurriculumActivity,
  StudyCurriculum,
  StudyEvaluation,
  StudyEvaluationInput,
  StudyPath,
  StudyQuestionResponse,
  StudySession,
  StudySubject,
} from "@imperador/contracts";
import { useV1, useV1Query } from "@/lib/v1-context";
import { useStudyCollection } from "@/lib/use-study-collection";
import { fmtCount, fmtDate, fmtMinutes, messageOf } from "@/lib/v1-api";
import {
  Checkbox,
  DarkSelect,
  DatePicker,
  Empty,
  ErrorState,
  Field,
  Modal,
  Skeleton,
  ToneBadge,
} from "./kit";

const percent = (value: number | null) =>
  value === null ? "Inconclusivo" : `${Math.round(value)}%`;
const evaluationInput = (e: StudyEvaluation): StudyEvaluationInput => ({
  subjectId: e.subjectId,
  curriculumId: e.curriculumId,
  referenceId: e.referenceId,
  title: e.title,
  performedOn: e.performedOn,
  result: e.result,
  evidence: e.evidence,
  score: e.score,
  maxScore: e.maxScore,
  reviewTopics: e.reviewTopics,
  phase: e.phase ?? "done",
  kind: e.kind ?? "exam",
  ...(e.topicWeights ? { topicWeights: e.topicWeights } : {}),
  ...(e.targetScore !== undefined ? { targetScore: e.targetScore } : {}),
  ...(e.difficulties ? { difficulties: e.difficulties } : {}),
});

export function AdvancedStudiesPanel({
  subjects,
  curricula,
  onOpenEvaluations,
}: {
  subjects: StudySubject[];
  curricula: StudyCurriculum[];
  onOpenEvaluations: () => void;
}) {
  const { run, pending } = useV1();
  const [subjectId, setSubjectId] = useState(subjects[0]?.id ?? "");
  useEffect(() => {
    if (!subjectId && subjects[0]) setSubjectId(subjects[0].id);
  }, [subjectId, subjects]);
  const query = useV1Query<AdvancedStudiesOverview>(
    subjectId
      ? `/api/v1/study/advanced?scope=pessoal&subjectId=${subjectId}`
      : null,
  );
  const evaluations = useStudyCollection<StudyEvaluation>(
    subjectId
      ? `/api/v1/study/evaluations?scope=pessoal&subjectId=${subjectId}`
      : null,
  );
  const sessions = useStudyCollection<StudySession>(
    subjectId
      ? `/api/v1/study/sessions?scope=pessoal&subjectId=${subjectId}&status=completed`
      : null,
  );
  const activities = useStudyCollection<CurriculumActivity>(
    subjectId
      ? `/api/v1/study/activities?scope=pessoal&subjectId=${subjectId}`
      : null,
  );
  const [pathEditor, setPathEditor] = useState<StudyPath | "new" | null>(null);
  const [pathTitle, setPathTitle] = useState("");
  const [pathCurricula, setPathCurricula] = useState<string[]>([]);
  const [prerequisites, setPrerequisites] = useState<string[]>([]);
  const [editing, setEditing] = useState<StudyEvaluation | null>(null);
  const [responses, setResponses] = useState<StudyQuestionResponse[]>([]);
  const [sessionId, setSessionId] = useState("");
  const [practice, setPractice] = useState("");
  const [reviewMinutes, setReviewMinutes] = useState("");
  const [error, setError] = useState("");
  const [review, setReview] = useState<{
    evaluationId: string;
    questionId: string;
    activityId: string | null;
    topic: string;
    prompt: string;
    answer: string;
    date: string;
  } | null>(null);
  const fail = (e: unknown) => setError(messageOf(e));
  const openPath = (path: StudyPath | "new") => {
    setPathEditor(path);
    setPathTitle(path === "new" ? "" : path.title);
    setPathCurricula(path === "new" ? [] : path.curriculumIds);
    setPrerequisites(path === "new" ? [] : path.prerequisiteSubjectIds);
    setError("");
  };
  const savePath = async () => {
    if (!pathEditor) return;
    setError("");
    const input = {
      scope: "pessoal" as const,
      subjectId,
      title: pathTitle,
      curriculumIds: pathCurricula,
      prerequisiteSubjectIds: prerequisites,
    };
    const result = await run(
      pathEditor === "new"
        ? { type: "studyPath.create", ...input }
        : {
            type: "studyPath.update",
            id: pathEditor.id,
            expectedVersion: pathEditor.version,
            ...input,
          },
      "Trilha salva.",
      { onError: fail },
    );
    if (result) setPathEditor(null);
  };
  const openEvidence = (e: StudyEvaluation) => {
    setEditing(e);
    setResponses(structuredClone(e.responses ?? []));
    setSessionId(e.sessionId ?? "");
    setPractice(
      e.preparation?.practiceMinutes == null
        ? ""
        : String(e.preparation.practiceMinutes),
    );
    setReviewMinutes(
      e.preparation?.reviewMinutes == null
        ? ""
        : String(e.preparation.reviewMinutes),
    );
    setError("");
  };
  const saveEvidence = async () => {
    if (!editing) return;
    setError("");
    const result = await run(
      {
        type: "studyEvaluation.update",
        scope: "pessoal",
        id: editing.id,
        expectedVersion: editing.version,
        ...evaluationInput(editing),
        ...(!responses.length && !editing.responses?.length
          ? {
              questions: editing.questions ?? null,
              correct: editing.correct ?? null,
            }
          : {}),
        sessionId: sessionId || null,
        responses,
        preparation: {
          practiceMinutes: practice.trim() === "" ? null : Number(practice),
          reviewMinutes:
            reviewMinutes.trim() === "" ? null : Number(reviewMinutes),
        },
      },
      "Evidências e preparação salvas.",
      { onError: fail },
    );
    if (result) setEditing(null);
  };
  const saveReview = async () => {
    if (!review) return;
    const evaluation = evaluations.data?.find(
      (e) => e.id === review.evaluationId,
    );
    setError("");
    const result = await run(
      {
        type: "studyReview.create",
        scope: "pessoal",
        subjectId,
        referenceId: evaluation?.referenceId ?? null,
        sessionId: evaluation?.sessionId ?? null,
        evaluationId: review.evaluationId,
        questionId: review.questionId,
        activityId: review.activityId,
        mode: "fsrs",
        title: review.topic,
        prompt: review.prompt,
        answer: review.answer,
        plannedDate: review.date,
        origin: "manual",
      },
      "Revisão FSRS vinculada à questão.",
      { onError: fail },
    );
    if (result) setReview(null);
  };
  const moveCurriculum = (id: string, direction: number) => {
    const index = pathCurricula.indexOf(id),
      next = index + direction;
    if (next < 0 || next >= pathCurricula.length) return;
    const copy = [...pathCurricula];
    [copy[index], copy[next]] = [copy[next], copy[index]];
    setPathCurricula(copy);
  };
  const evidence = query.data?.subjects[0];
  if (!subjects.length)
    return (
      <Empty title="Crie uma matéria para organizar a preparação">
        Currículos, avaliações e revisões permanecem vinculados à mesma matéria.
      </Empty>
    );
  return (
    <section className="grid gap-4" data-testid="panel-advanced-studies">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="w-full max-w-[320px] min-w-[220px] flex-1">
          <Field label="Matéria">
            <DarkSelect
              value={subjectId}
              options={subjects.map((s) => ({ value: s.id, label: s.name }))}
              onChange={(v) => {
                setSubjectId(v);
                setError("");
              }}
              testId="select-advanced-subject"
            />
          </Field>
        </div>
        <Button type="button" variant="outline" onClick={onOpenEvaluations}>
          <Plus className="h-3.5 w-3.5" />
          Criar avaliação, simulado ou prática
        </Button>
      </div>
      {query.isLoading ? (
        <Skeleton rows={5} />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        query.data && (
          <div className="grid gap-4">
            {evidence && (
              <Card>
                <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-3">
                  <CardTitle className="text-sm font-semibold">
                    Evidências registradas
                  </CardTitle>
                  <ToneBadge
                    tone={
                      evidence.mastery.percent === null
                        ? "neutral"
                        : evidence.mastery.percent >= 75
                          ? "mint"
                          : "gold"
                    }
                  >
                    Domínio: {percent(evidence.mastery.percent)}
                  </ToneBadge>
                </CardHeader>
                <CardContent className="grid gap-3">
                  <div className="grid grid-cols-1 gap-x-8 gap-y-2 md:grid-cols-2">
                    <div className="flex items-center justify-between gap-3 border-b border-border/60 py-2 text-xs">
                      <span className="text-muted-foreground">
                        Exposição ao conteúdo
                      </span>
                      <strong className="font-mono font-semibold text-foreground tabular-nums">
                        {evidence.exposure.done}/{evidence.exposure.total}{" "}
                        atividades
                      </strong>
                    </div>
                    <div className="flex items-center justify-between gap-3 border-b border-border/60 py-2 text-xs">
                      <span className="text-muted-foreground">
                        Prática corrigida
                      </span>
                      <strong className="font-mono font-semibold text-foreground tabular-nums">
                        {evidence.practice.correct}/{evidence.practice.questions}{" "}
                        · {percent(evidence.practice.percent)}
                      </strong>
                    </div>
                    <div className="flex items-center justify-between gap-3 border-b border-border/60 py-2 text-xs">
                      <span className="text-muted-foreground">
                        Avaliações e simulados com nota
                      </span>
                      <strong className="font-mono font-semibold text-foreground tabular-nums">
                        {evidence.assessments.count} ·{" "}
                        {percent(evidence.assessments.percent)}
                      </strong>
                    </div>
                    <div className="flex items-center justify-between gap-3 border-b border-border/60 py-2 text-xs">
                      <span className="text-muted-foreground">
                        Revisões respondidas
                      </span>
                      <strong className="font-mono font-semibold text-foreground tabular-nums">
                        {evidence.reviews.answered} · {evidence.reviews.again}{" "}
                        Again
                      </strong>
                    </div>
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    Indicador conservador: o menor percentual entre acertos de
                    prática, notas das avaliações e revisões Good/Easy. Só
                    aparece com os três tipos de evidência; não é garantia de
                    domínio. Conclusão de aula e tempo não entram na pontuação.
                  </p>
                  {evidence.mastery.reasons.length > 0 && (
                    <p className="text-xs text-muted-foreground">
                      {evidence.mastery.reasons.join(" · ")}
                    </p>
                  )}
                  <p className="font-mono text-label text-muted-foreground tabular-nums">
                    Tempo efetivo na fonte única:{" "}
                    {fmtMinutes(evidence.effectiveSeconds / 60)}.{" "}
                    {fmtCount(
                      evidence.practice.uncorrected,
                      "questão de prática ainda sem correção",
                      "questões de prática ainda sem correção",
                    )}
                  </p>
                </CardContent>
              </Card>
            )}

            <Card>
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-3">
                <CardTitle className="text-sm font-semibold">
                  Trilhas e pré-requisitos
                </CardTitle>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => openPath("new")}
                  data-testid="button-new-study-path"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Nova trilha
                </Button>
              </CardHeader>
              <CardContent className="grid gap-3">
                {!query.data.paths.length ? (
                  <p className="text-xs text-muted-foreground">
                    Organize os currículos existentes em uma sequência; as
                    atividades não serão copiadas.
                  </p>
                ) : (
                  query.data.paths.map((path) => (
                    <article
                      className="flex flex-wrap items-start justify-between gap-4 rounded-lg border border-border bg-muted/25 p-3.5"
                      key={path.id}
                    >
                      <div className="min-w-0 flex-1 basis-[240px] grid gap-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <strong className="break-words text-sm font-semibold text-foreground">
                            {path.title}
                          </strong>
                          {path.archivedAt && (
                            <ToneBadge tone="neutral">Arquivada</ToneBadge>
                          )}
                        </div>
                        <ol className="grid gap-0.5 pl-4 text-xs text-foreground list-decimal">
                          {path.curriculumIds.map((id) => (
                            <li key={id} className="break-words">
                              {curricula.find((c) => c.id === id)?.title ??
                                "Currículo arquivado ou indisponível"}
                            </li>
                          ))}
                        </ol>
                        <p className="text-xs leading-relaxed text-muted-foreground">
                          Pré-requisitos:{" "}
                          {path.prerequisiteSubjectIds.length
                            ? path.prerequisiteSubjectIds
                                .map(
                                  (id) =>
                                    subjects.find((s) => s.id === id)?.name ??
                                    "Matéria arquivada",
                                )
                                .join(", ")
                            : "Nenhum declarado"}
                          . A conclusão de uma aula não libera domínio
                          automaticamente.
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {!path.archivedAt && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={pending}
                            onClick={() => openPath(path)}
                          >
                            Editar trilha
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={pending}
                          onClick={() =>
                            void run(
                              {
                                type: path.archivedAt
                                  ? "studyPath.restore"
                                  : "studyPath.archive",
                                scope: "pessoal",
                                id: path.id,
                                expectedVersion: path.version,
                              },
                              path.archivedAt
                                ? "Trilha restaurada."
                                : "Trilha arquivada.",
                            )
                          }
                        >
                          {path.archivedAt ? "Restaurar" : "Arquivar"}
                        </Button>
                      </div>
                    </article>
                  ))
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-semibold">
                  Preparação por prova
                </CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3">
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Capacidade compartilhada do calendário, antes do dia da prova,
                  até 120 dias. Reservas da própria matéria são contadas uma
                  vez. Somente uma confirmação no planejador muda horários.
                </p>
                {!query.data.exams.length ? (
                  <p className="text-xs text-muted-foreground">
                    Nenhuma avaliação planejada nesta matéria.
                  </p>
                ) : (
                  query.data.exams.map((exam) => (
                    <article
                      className="grid gap-2 rounded-lg border border-border bg-muted/25 p-3.5"
                      key={exam.evaluationId}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <strong className="break-words text-sm font-semibold text-foreground">
                          {exam.title} ·{" "}
                          <span className="font-mono tabular-nums">
                            {fmtDate(exam.date)}
                          </span>
                        </strong>
                        <ToneBadge
                          tone={
                            exam.status === "fits"
                              ? "mint"
                              : exam.status === "shortage"
                                ? "rose"
                                : "gold"
                          }
                        >
                          {exam.status === "fits"
                            ? "Cabe no saldo"
                            : exam.status === "shortage"
                              ? `Déficit ${exam.shortageMinutes} min`
                              : "Inconclusivo"}
                        </ToneBadge>
                      </div>
                      <p className="text-xs text-foreground">
                        {exam.status === "fits"
                          ? "A carga conhecida cabe no saldo atual."
                          : exam.status === "shortage"
                            ? `Faltam pelo menos ${exam.shortageMinutes} min.`
                            : "Suficiência inconclusiva."}
                      </p>
                      <p className="font-mono text-xs text-muted-foreground tabular-nums">
                        Conteúdo: {exam.contentMinutes} min · Prática:{" "}
                        {exam.practiceMinutes === null
                          ? "não estimada"
                          : `${exam.practiceMinutes} min`}{" "}
                        · Revisão:{" "}
                        {exam.reviewMinutes === null
                          ? "não estimada"
                          : `${exam.reviewMinutes} min`}
                      </p>
                      <p className="font-mono text-xs text-muted-foreground tabular-nums">
                        Livre:{" "}
                        {exam.freeMinutes === null
                          ? "desconhecido"
                          : `${exam.freeMinutes} min`}{" "}
                        · Já reservado: {exam.reservedMinutes} min · Atividades
                        sem estimativa restante: {exam.unestimatedActivities}
                      </p>
                      {exam.reasons.map((r) => (
                        <p key={r} className="text-xs text-muted-foreground">
                          {r}
                        </p>
                      ))}
                      {exam.alternatives.length > 0 && (
                        <ul className="grid gap-0.5 pl-4 text-xs text-muted-foreground list-disc">
                          {exam.alternatives.map((a) => (
                            <li key={a}>{a}</li>
                          ))}
                        </ul>
                      )}
                      <div className="pt-1">
                        <Button variant="outline" size="sm" asChild>
                          <Link href="/calendario">
                            <CalendarDays className="h-3.5 w-3.5" />
                            Abrir calendário e planejador
                          </Link>
                        </Button>
                      </div>
                    </article>
                  ))
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-semibold">
                  Questões e carga adicional
                </CardTitle>
              </CardHeader>
              <CardContent className="grid gap-2.5">
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Abra uma avaliação existente para registrar respostas,
                  corrigir questões ou declarar prática e revisão adicionais. O
                  tempo fica na sessão vinculada.
                </p>
                {evaluations.isError ? (
                  <ErrorState
                    error={evaluations.error}
                    onRetry={() => void evaluations.refetch()}
                  />
                ) : evaluations.isLoading ? (
                  <Skeleton rows={2} />
                ) : (
                  <div className="divide-y divide-border/60 rounded-lg border border-border">
                    {evaluations.data?.map((e) => (
                      <div
                        className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                        key={e.id}
                      >
                        <span className="min-w-0 flex-1 break-words text-foreground">
                          <strong className="font-medium">{e.title}</strong> ·{" "}
                          <span className="font-mono text-muted-foreground tabular-nums">
                            {fmtDate(e.performedOn)}
                          </span>{" "}
                          ·{" "}
                          <span className="text-muted-foreground">
                            {e.phase === "planned"
                              ? "Planejada"
                              : e.kind === "quiz"
                                ? "Prática"
                                : e.kind === "mock"
                                  ? "Simulado"
                                  : "Avaliação"}
                          </span>
                        </span>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={pending}
                          onClick={() => openEvidence(e)}
                          data-testid={`button-evidence-${e.id}`}
                        >
                          Questões e preparação
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-semibold">
                  Tópicos a reforçar
                </CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3">
                {!query.data.topics.length ? (
                  <p className="text-xs text-muted-foreground">
                    As questões corrigidas e seus tópicos aparecerão aqui.
                  </p>
                ) : (
                  query.data.topics.map((topic) => (
                    <article
                      className="grid gap-2 rounded-lg border border-border bg-muted/25 p-3.5"
                      key={
                        topic.subjectId + ":" + (topic.activityId ?? topic.topic)
                      }
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <strong className="break-words text-sm font-semibold text-foreground">
                          {topic.topic}
                        </strong>
                        <span className="font-mono text-xs text-muted-foreground tabular-nums">
                          {topic.correct}/{topic.questions} acertos corrigidos ·{" "}
                          {topic.uncorrected} sem correção
                        </span>
                      </div>
                      {topic.reinforcement.map((ref) => (
                        <div
                          key={ref.evaluationId + ref.questionId}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border/70 bg-card p-3"
                        >
                          <p className="min-w-0 flex-1 break-words text-xs text-foreground">
                            {ref.prompt}
                          </p>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={pending}
                            onClick={() => {
                              setError("");
                              setReview({
                                evaluationId: ref.evaluationId,
                                questionId: ref.questionId,
                                activityId: topic.activityId,
                                topic: topic.topic,
                                prompt: ref.prompt,
                                answer: ref.expectedAnswer,
                                date: query.data!.today,
                              });
                            }}
                          >
                            Preparar revisão espaçada
                          </Button>
                        </div>
                      ))}
                    </article>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        )
      )}

      <Modal
        open={pathEditor !== null}
        onClose={() => !pending && setPathEditor(null)}
        title={pathEditor === "new" ? "Nova trilha" : "Editar trilha"}
        kicker="Estudos · Vínculos"
        footer={
          <div className="flex w-full flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => setPathEditor(null)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              disabled={pending || !pathTitle.trim()}
              onClick={() => void savePath()}
            >
              Salvar trilha
            </Button>
          </div>
        }
      >
        <Field label="Título">
          <Input
            value={pathTitle}
            onChange={(e) => setPathTitle(e.target.value)}
          />
        </Field>
        <div className="grid gap-2">
          <h4 className="font-mono text-label font-medium uppercase tracking-label text-muted-foreground">
            Currículos da matéria
          </h4>
          {curricula
            .filter((c) => c.subjectId === subjectId)
            .map((c) => (
              <Checkbox
                key={c.id}
                checked={pathCurricula.includes(c.id)}
                onChange={(checked) =>
                  setPathCurricula(
                    checked
                      ? [...pathCurricula, c.id]
                      : pathCurricula.filter((id) => id !== c.id),
                  )
                }
                label={c.title}
              />
            ))}
        </div>
        {pathCurricula.length > 0 && (
          <ol className="grid gap-1.5 rounded-lg border border-border bg-muted/30 p-3">
            {pathCurricula.map((id, i) => (
              <li
                key={id}
                className="flex items-center justify-between gap-2 text-xs text-foreground"
              >
                <span className="min-w-0 flex-1 truncate">
                  <span className="mr-1.5 font-mono text-muted-foreground">
                    {i + 1}.
                  </span>
                  {curricula.find((c) => c.id === id)?.title ?? id}
                </span>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-7 w-7"
                    disabled={i === 0}
                    onClick={() => moveCurriculum(id, -1)}
                    aria-label="Mover currículo para cima"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-7 w-7"
                    disabled={i === pathCurricula.length - 1}
                    onClick={() => moveCurriculum(id, 1)}
                    aria-label="Mover currículo para baixo"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </li>
            ))}
          </ol>
        )}
        <div className="grid gap-2">
          <h4 className="font-mono text-label font-medium uppercase tracking-label text-muted-foreground">
            Matérias pré-requisito
          </h4>
          {subjects
            .filter((s) => s.id !== subjectId)
            .map((s) => (
              <Checkbox
                key={s.id}
                checked={prerequisites.includes(s.id)}
                onChange={(checked) =>
                  setPrerequisites(
                    checked
                      ? [...prerequisites, s.id]
                      : prerequisites.filter((id) => id !== s.id),
                  )
                }
                label={s.name}
              />
            ))}
        </div>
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

      <Modal
        open={editing !== null}
        onClose={() => !pending && setEditing(null)}
        title={editing?.title ?? "Evidências"}
        kicker="Estudos · Questões e preparação"
        footer={
          <div className="flex w-full flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => setEditing(null)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              disabled={
                pending ||
                responses.some((q) => !q.topic.trim() || !q.prompt.trim())
              }
              onClick={() => void saveEvidence()}
            >
              Salvar evidências
            </Button>
          </div>
        }
      >
        <p className="text-xs leading-relaxed text-muted-foreground">
          Sem valor significa desconhecido. Informe zero quando não houver carga
          adicional. As estimativas das atividades existentes já são
          contabilizadas.
        </p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Prática adicional restante (min)">
            <Input
              type="number"
              min="0"
              step="1"
              className="font-mono tabular-nums"
              value={practice}
              onChange={(e) => setPractice(e.target.value)}
            />
          </Field>
          <Field label="Revisão adicional restante (min)">
            <Input
              type="number"
              min="0"
              step="1"
              className="font-mono tabular-nums"
              value={reviewMinutes}
              onChange={(e) => setReviewMinutes(e.target.value)}
            />
          </Field>
        </div>
        <Field label="Sessão concluída (tempo já registrado)">
          <DarkSelect
            value={sessionId}
            options={[
              { value: "", label: "Sem vínculo de sessão" },
              ...(sessions.data ?? []).map((s) => ({
                value: s.id,
                label: `${fmtDate(s.date)} · ${s.topic}`,
              })),
            ]}
            onChange={setSessionId}
          />
        </Field>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {editing?.phase === "planned"
            ? "A prova ainda é planejada: cadastre somente enunciado e gabarito; registre o resultado na aba Avaliações."
            : "Corrija explicitamente cada questão. Ainda não corrigida permanece desconhecida."}
        </p>
        {responses.map((q, index) => (
          <fieldset
            key={q.id}
            className="grid gap-3 rounded-xl border border-border bg-muted/25 p-4"
          >
            <legend className="px-1 font-mono text-label font-medium uppercase tracking-label text-muted-foreground">
              Questão {index + 1}
            </legend>
            <Field label="Tópico">
              <Input
                value={q.topic}
                onChange={(e) =>
                  setResponses((rows) =>
                    rows.map((r) =>
                      r.id === q.id ? { ...r, topic: e.target.value } : r,
                    ),
                  )
                }
              />
            </Field>
            <Field label="Atividade de origem (opcional)">
              <DarkSelect
                value={q.activityId ?? ""}
                options={[
                  { value: "", label: "Sem atividade específica" },
                  ...(activities.data ?? [])
                    .filter(
                      (a) =>
                        !editing?.curriculumId ||
                        a.curriculumId === editing.curriculumId,
                    )
                    .map((a) => ({ value: a.id, label: a.title })),
                ]}
                onChange={(v) =>
                  setResponses((rows) =>
                    rows.map((r) =>
                      r.id === q.id ? { ...r, activityId: v || null } : r,
                    ),
                  )
                }
              />
            </Field>
            {(["prompt", "answer", "expectedAnswer"] as const).map((key) => (
              <Field
                key={key}
                label={
                  key === "prompt"
                    ? "Enunciado"
                    : key === "answer"
                      ? "Sua resposta"
                      : "Gabarito / explicação"
                }
              >
                <Textarea
                  className="min-h-[72px]"
                  disabled={key === "answer" && editing?.phase === "planned"}
                  value={q[key]}
                  onChange={(e) =>
                    setResponses((rows) =>
                      rows.map((r) =>
                        r.id === q.id ? { ...r, [key]: e.target.value } : r,
                      ),
                    )
                  }
                />
              </Field>
            ))}
            <Field label="Correção">
              <DarkSelect
                disabled={editing?.phase === "planned"}
                value={
                  q.correct === null
                    ? "unknown"
                    : q.correct
                      ? "correct"
                      : "wrong"
                }
                options={[
                  { value: "unknown", label: "Ainda não corrigida" },
                  { value: "correct", label: "Correta" },
                  { value: "wrong", label: "Incorreta" },
                ]}
                onChange={(v) =>
                  setResponses((rows) =>
                    rows.map((r) =>
                      r.id === q.id
                        ? {
                            ...r,
                            correct: v === "unknown" ? null : v === "correct",
                          }
                        : r,
                    ),
                  )
                }
              />
            </Field>
            <div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="text-destructive hover:text-destructive"
                onClick={() =>
                  setResponses((rows) => rows.filter((r) => r.id !== q.id))
                }
              >
                <Trash2 className="h-3.5 w-3.5" />
                Remover questão deste rascunho
              </Button>
            </div>
          </fieldset>
        ))}
        <div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={responses.length >= 200}
            onClick={() =>
              setResponses((rows) => [
                ...rows,
                {
                  id: crypto.randomUUID(),
                  topic: "",
                  activityId: null,
                  prompt: "",
                  answer: "",
                  expectedAnswer: "",
                  correct: null,
                },
              ])
            }
          >
            <Plus className="h-3.5 w-3.5" />
            Adicionar questão
          </Button>
        </div>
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

      <Modal
        open={review !== null}
        onClose={() => !pending && setReview(null)}
        title="Revisão da questão"
        kicker="Estudos · FSRS"
        footer={
          <div className="flex w-full flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => setReview(null)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              disabled={
                pending ||
                !review?.prompt.trim() ||
                !review?.answer.trim() ||
                !review?.date
              }
              onClick={() => void saveReview()}
            >
              Criar revisão
            </Button>
          </div>
        }
      >
        {review && (
          <>
            <Field label="Pergunta">
              <Textarea
                className="min-h-[84px]"
                value={review.prompt}
                onChange={(e) =>
                  setReview({ ...review, prompt: e.target.value })
                }
              />
            </Field>
            <Field label="Resposta esperada">
              <Textarea
                className="min-h-[84px]"
                value={review.answer}
                onChange={(e) =>
                  setReview({ ...review, answer: e.target.value })
                }
              />
            </Field>
            <Field label="Primeira revisão">
              <DatePicker
                value={review.date}
                onChange={(date) => setReview({ ...review, date })}
              />
            </Field>
          </>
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
      </Modal>
    </section>
  );
}
