import { useEffect, useState } from "react";
import { Link } from "wouter";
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
import { fmtDate, fmtMinutes, messageOf } from "@/lib/v1-api";
import {
  Checkbox,
  DarkSelect,
  DatePicker,
  Empty,
  ErrorState,
  Field,
  Modal,
  Skeleton,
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
    <section data-testid="panel-advanced-studies">
      <div className="c-toolbar" style={{ alignItems: "flex-end", justifyContent: "space-between", gap: 12 }}>
        <div style={{ minWidth: 220, maxWidth: 320, flex: "0 1 280px" }}>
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
        <button className="c-secondary" onClick={onOpenEvaluations}>
          Criar avaliação, simulado ou prática
        </button>
      </div>
      {query.isLoading ? (
        <Skeleton rows={5} />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        query.data && (
          <>
            {evidence && (
              <div className="c-card c-pad c-section">
                <div className="c-panel-title">
                  <h3>Evidências registradas</h3>
                  <span className="c-panel-sub">
                    Domínio: {percent(evidence.mastery.percent)}
                  </span>
                </div>
                <div className="c-grid2" style={{ gap: "6px 28px" }}>
                  <div className="c-kv">
                    <span>Exposição ao conteúdo</span>
                    <b>
                      {evidence.exposure.done}/{evidence.exposure.total}{" "}
                      atividades
                    </b>
                  </div>
                  <div className="c-kv">
                    <span>Prática corrigida</span>
                    <b>
                      {evidence.practice.correct}/{evidence.practice.questions}{" "}
                      · {percent(evidence.practice.percent)}
                    </b>
                  </div>
                  <div className="c-kv">
                    <span>Avaliações e simulados com nota</span>
                    <b>
                      {evidence.assessments.count} ·{" "}
                      {percent(evidence.assessments.percent)}
                    </b>
                  </div>
                  <div className="c-kv">
                    <span>Revisões respondidas</span>
                    <b>
                      {evidence.reviews.answered} · {evidence.reviews.again}{" "}
                      Again
                    </b>
                  </div>
                </div>
                <p className="c-note" style={{ marginTop: 12 }}>
                  Indicador conservador: o menor percentual entre acertos de
                  prática, notas das avaliações e revisões Good/Easy. Só aparece
                  com os três tipos de evidência; não é garantia de domínio.
                  Conclusão de aula e tempo não entram na pontuação.
                </p>
                {evidence.mastery.reasons.length > 0 && (
                  <p className="c-note">
                    {evidence.mastery.reasons.join(" · ")}
                  </p>
                )}
                <p className="c-sync">
                  Tempo efetivo na fonte única:{" "}
                  {fmtMinutes(evidence.effectiveSeconds / 60)}.{" "}
                  {evidence.practice.uncorrected} questão(ões) de prática ainda
                  sem correção.
                </p>
              </div>
            )}
            <div className="c-card c-pad c-section">
              <div className="c-panel-title">
                <h3>Trilhas e pré-requisitos</h3>
                <button
                  className="c-secondary c-sm"
                  onClick={() => openPath("new")}
                  data-testid="button-new-study-path"
                >
                  Nova trilha
                </button>
              </div>
              {!query.data.paths.length ? (
                <p className="c-note">
                  Organize os currículos existentes em uma sequência; as
                  atividades não serão copiadas.
                </p>
              ) : (
                query.data.paths.map((path) => (
                  <article className="c-item" key={path.id}>
                    <div>
                      <b>
                        {path.title}
                        {path.archivedAt ? " · Arquivada" : ""}
                      </b>
                      <ol>
                        {path.curriculumIds.map((id) => (
                          <li key={id}>
                            {curricula.find((c) => c.id === id)?.title ??
                              "Currículo arquivado ou indisponível"}
                          </li>
                        ))}
                      </ol>
                      <p className="c-note">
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
                    <div className="c-item-actions">
                      {!path.archivedAt && (
                        <button
                          className="c-secondary c-sm"
                          disabled={pending}
                          onClick={() => openPath(path)}
                        >
                          Editar trilha
                        </button>
                      )}
                      <button
                        className="c-secondary c-sm"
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
                      </button>
                    </div>
                  </article>
                ))
              )}
            </div>
            <div className="c-card c-pad c-section">
              <div className="c-panel-title">
                <h3>Preparação por prova</h3>
              </div>
              <p className="c-note">
                Capacidade compartilhada do calendário, antes do dia da prova,
                até 120 dias. Reservas da própria matéria são contadas uma vez.
                Somente uma confirmação no planejador muda horários.
              </p>
              {!query.data.exams.length ? (
                <p className="c-note">Nenhuma avaliação planejada nesta matéria.</p>
              ) : (
                query.data.exams.map((exam) => (
                  <article className="c-item" key={exam.evaluationId}>
                    <div>
                      <b>
                        {exam.title} · {fmtDate(exam.date)}
                      </b>
                      <p className="c-note">
                        {exam.status === "fits"
                          ? "A carga conhecida cabe no saldo atual."
                          : exam.status === "shortage"
                            ? `Faltam pelo menos ${exam.shortageMinutes} min.`
                            : "Suficiência inconclusiva."}
                      </p>
                      <p className="c-note">
                        Conteúdo: {exam.contentMinutes} min · Prática:{" "}
                        {exam.practiceMinutes === null
                          ? "não estimada"
                          : `${exam.practiceMinutes} min`}{" "}
                        · Revisão:{" "}
                        {exam.reviewMinutes === null
                          ? "não estimada"
                          : `${exam.reviewMinutes} min`}
                      </p>
                      <p className="c-note">
                        Livre:{" "}
                        {exam.freeMinutes === null
                          ? "desconhecido"
                          : `${exam.freeMinutes} min`}{" "}
                        · Já reservado: {exam.reservedMinutes} min · Atividades
                        sem estimativa restante: {exam.unestimatedActivities}
                      </p>
                      {exam.reasons.map((r) => (
                        <p key={r} className="c-note">
                          {r}
                        </p>
                      ))}
                      <ul>
                        {exam.alternatives.map((a) => (
                          <li key={a}>{a}</li>
                        ))}
                      </ul>
                      <Link href="/calendario" className="c-secondary c-sm">
                        Abrir calendário e planejador
                      </Link>
                    </div>
                  </article>
                ))
              )}
            </div>
            <div className="c-card c-pad c-section">
              <div className="c-panel-title">
                <h3>Questões e carga adicional</h3>
              </div>
              <p className="c-note">
                Abra uma avaliação existente para registrar respostas, corrigir
                questões ou declarar prática e revisão adicionais. O tempo fica
                na sessão vinculada.
              </p>
              {evaluations.isError ? (
                <ErrorState
                  error={evaluations.error}
                  onRetry={() => void evaluations.refetch()}
                />
              ) : evaluations.isLoading ? (
                <Skeleton rows={2} />
              ) : (
                evaluations.data?.map((e) => (
                  <div className="c-kv" key={e.id}>
                    <span>
                      {e.title} · {fmtDate(e.performedOn)} ·{" "}
                      {e.phase === "planned"
                        ? "Planejada"
                        : e.kind === "quiz"
                          ? "Prática"
                          : e.kind === "mock"
                            ? "Simulado"
                            : "Avaliação"}
                    </span>
                    <button
                      className="c-secondary c-sm"
                      disabled={pending}
                      onClick={() => openEvidence(e)}
                      data-testid={`button-evidence-${e.id}`}
                    >
                      Questões e preparação
                    </button>
                  </div>
                ))
              )}
            </div>
            <div className="c-card c-pad c-section">
              <div className="c-panel-title">
                <h3>Tópicos a reforçar</h3>
              </div>
              {!query.data.topics.length ? (
                <p className="c-note">
                  As questões corrigidas e seus tópicos aparecerão aqui.
                </p>
              ) : (
                query.data.topics.map((topic) => (
                  <article
                    className="c-item"
                    key={
                      topic.subjectId + ":" + (topic.activityId ?? topic.topic)
                    }
                  >
                    <div>
                      <b>{topic.topic}</b>
                      <p>
                        {topic.correct}/{topic.questions} acertos corrigidos ·{" "}
                        {topic.uncorrected} sem correção
                      </p>
                      {topic.reinforcement.map((ref) => (
                        <div key={ref.evaluationId + ref.questionId}>
                          <p>{ref.prompt}</p>
                          <button
                            className="c-secondary"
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
                          </button>
                        </div>
                      ))}
                    </div>
                  </article>
                ))
              )}
            </div>
          </>
        )
      )}
      <Modal
        open={pathEditor !== null}
        onClose={() => !pending && setPathEditor(null)}
        title={pathEditor === "new" ? "Nova trilha" : "Editar trilha"}
        kicker="Estudos · Vínculos"
        footer={
          <>
            <button
              className="c-secondary"
              disabled={pending}
              onClick={() => setPathEditor(null)}
            >
              Cancelar
            </button>
            <button
              className="c-primary"
              disabled={pending || !pathTitle.trim()}
              onClick={() => void savePath()}
            >
              Salvar trilha
            </button>
          </>
        }
      >
        <Field label="Título">
          <input
            className="c-input"
            value={pathTitle}
            onChange={(e) => setPathTitle(e.target.value)}
          />
        </Field>
        <h4>Currículos da matéria</h4>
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
        <ol>
          {pathCurricula.map((id, i) => (
            <li key={id}>
              {curricula.find((c) => c.id === id)?.title ?? id}{" "}
              <button
                className="c-secondary c-sm"
                disabled={i === 0}
                onClick={() => moveCurriculum(id, -1)}
                aria-label="Mover currículo para cima"
              >
                ↑
              </button>{" "}
              <button
                className="c-secondary c-sm"
                disabled={i === pathCurricula.length - 1}
                onClick={() => moveCurriculum(id, 1)}
                aria-label="Mover currículo para baixo"
              >
                ↓
              </button>
            </li>
          ))}
        </ol>
        <h4>Matérias pré-requisito</h4>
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
        {error && <p role="alert">{error}</p>}
      </Modal>
      <Modal
        open={editing !== null}
        onClose={() => !pending && setEditing(null)}
        title={editing?.title ?? "Evidências"}
        kicker="Estudos · Questões e preparação"
        footer={
          <>
            <button
              className="c-secondary"
              disabled={pending}
              onClick={() => setEditing(null)}
            >
              Cancelar
            </button>
            <button
              className="c-primary"
              disabled={
                pending ||
                responses.some((q) => !q.topic.trim() || !q.prompt.trim())
              }
              onClick={() => void saveEvidence()}
            >
              Salvar evidências
            </button>
          </>
        }
      >
        <p className="c-panel-sub">
          Sem valor significa desconhecido. Informe zero quando não houver carga
          adicional. As estimativas das atividades existentes já são
          contabilizadas.
        </p>
        <div className="c-row">
          <Field label="Prática adicional restante (min)">
            <input
              className="c-input"
              type="number"
              min="0"
              step="1"
              value={practice}
              onChange={(e) => setPractice(e.target.value)}
            />
          </Field>
          <Field label="Revisão adicional restante (min)">
            <input
              className="c-input"
              type="number"
              min="0"
              step="1"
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
        <p className="c-panel-sub">
          {editing?.phase === "planned"
            ? "A prova ainda é planejada: cadastre somente enunciado e gabarito; registre o resultado na aba Avaliações."
            : "Corrija explicitamente cada questão. Ainda não corrigida permanece desconhecida."}
        </p>
        {responses.map((q, index) => (
          <fieldset
            key={q.id}
            className="c-card c-pad"
            style={{ marginBottom: 12 }}
          >
            <legend>Questão {index + 1}</legend>
            <Field label="Tópico">
              <input
                className="c-input"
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
                <textarea
                  className="c-textarea"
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
            <button
              className="c-secondary"
              onClick={() =>
                setResponses((rows) => rows.filter((r) => r.id !== q.id))
              }
            >
              Remover questão deste rascunho
            </button>
          </fieldset>
        ))}
        <button
          className="c-secondary"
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
          Adicionar questão
        </button>
        {error && <p role="alert">{error}</p>}
      </Modal>
      <Modal
        open={review !== null}
        onClose={() => !pending && setReview(null)}
        title="Revisão da questão"
        kicker="Estudos · FSRS"
        footer={
          <>
            <button
              className="c-secondary"
              disabled={pending}
              onClick={() => setReview(null)}
            >
              Cancelar
            </button>
            <button
              className="c-primary"
              disabled={
                pending ||
                !review?.prompt.trim() ||
                !review?.answer.trim() ||
                !review?.date
              }
              onClick={() => void saveReview()}
            >
              Criar revisão
            </button>
          </>
        }
      >
        {review && (
          <>
            <Field label="Pergunta">
              <textarea
                className="c-textarea"
                value={review.prompt}
                onChange={(e) =>
                  setReview({ ...review, prompt: e.target.value })
                }
              />
            </Field>
            <Field label="Resposta esperada">
              <textarea
                className="c-textarea"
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
        {error && <p role="alert">{error}</p>}
      </Modal>
    </section>
  );
}
