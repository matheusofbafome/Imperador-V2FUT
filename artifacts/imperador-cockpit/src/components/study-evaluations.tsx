import { useEffect, useState } from "react";
import { ClipboardCheck, Plus } from "lucide-react";
import type {
  StudyCurriculum,
  StudyEvaluation,
  StudySubject,
} from "@imperador/contracts";
import { useV1 } from "@/lib/v1-context";
import { useStudyCollection } from "@/lib/use-study-collection";
import { fmtDate, messageOf } from "@/lib/v1-api";
import {
  DarkSelect,
  DatePicker,
  Empty,
  ErrorState,
  Field,
  Modal,
  Skeleton,
} from "./kit";

export function StudyEvaluations({
  subjects,
  curricula,
  today,
  onCreateReview,
  autoOpen = false,
  onAutoOpened,
}: {
  subjects: StudySubject[];
  curricula: StudyCurriculum[];
  today: string;
  onCreateReview: (evaluation: StudyEvaluation) => void;
  autoOpen?: boolean;
  onAutoOpened?: () => void;
}) {
  const { run, pending } = useV1();
  const query = useStudyCollection<StudyEvaluation>(
    "/api/v1/study/evaluations?scope=pessoal",
  );
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<StudyEvaluation | null>(null);
  const [failed, setFailed] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const empty = {
    subjectId: "",
    curriculumId: "",
    title: "",
    performedOn: today,
    phase: "done" as "planned" | "done",
    kind: "exam" as "exam" | "mock" | "quiz",
    result: "",
    evidence: "",
    score: "",
    maxScore: "",
    reviewTopics: "",
  };
  const [form, setForm] = useState(empty);
  const start = (evaluation: StudyEvaluation | null = null) => {
    setEditing(evaluation);
    setFailed(false);
    setErrorMessage("");
    setForm(
      evaluation
        ? {
            subjectId: evaluation.subjectId,
            curriculumId: evaluation.curriculumId ?? "",
            title: evaluation.title,
            performedOn: evaluation.performedOn,
            phase: evaluation.phase ?? "done",
            kind: evaluation.kind ?? "exam",
            result: evaluation.result,
            evidence: evaluation.evidence,
            score: evaluation.score === null ? "" : String(evaluation.score),
            maxScore:
              evaluation.maxScore === null ? "" : String(evaluation.maxScore),
            reviewTopics: evaluation.reviewTopics,
          }
        : { ...empty, subjectId: subjects[0]?.id ?? "" },
    );
    setOpen(true);
  };
  useEffect(() => {
    if (autoOpen && subjects.length) {
      start();
      onAutoOpened?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoOpen, subjects.length]);
  const numericValid =
    form.phase === "planned" ||
    (!form.score && !form.maxScore) ||
    (form.score.trim() !== "" &&
      form.maxScore.trim() !== "" &&
      Number.isFinite(Number(form.score)) &&
      Number.isFinite(Number(form.maxScore)) &&
      Number(form.score) >= 0 &&
      Number(form.maxScore) > 0 &&
      Number(form.score) <= Number(form.maxScore));
  const scoreN = Number(form.score);
  const maxN = Number(form.maxScore);
  const bothScores = form.score.trim() !== "" && form.maxScore.trim() !== "";
  const scoreAboveMax =
    form.phase !== "planned" && bothScores && Number.isFinite(scoreN) && Number.isFinite(maxN) && maxN > 0 && scoreN > maxN;
  const scoreMessage = scoreAboveMax
    ? `A nota (${form.score}) é maior que a nota máxima (${form.maxScore}). Corrija a nota ou o máximo.`
    : "Informe nota e máximo juntos. Zero é uma nota válida; campo vazio é nota não informada.";
  const valid =
    !!form.subjectId &&
    !!form.title.trim() &&
    !!form.performedOn &&
    numericValid &&
    (form.phase === "planned" || !!form.result.trim());
  const save = async () => {
    if (!valid || pending) return;
    const input = {
      subjectId: form.subjectId,
      curriculumId: form.curriculumId || null,
      referenceId: editing?.referenceId ?? null,
      title: form.title.trim(),
      performedOn: form.performedOn,
      phase: form.phase,
      kind: form.kind,
      result: form.phase === "planned" ? "" : form.result.trim(),
      evidence: form.evidence.trim(),
      score:
        form.phase === "planned" || form.score === ""
          ? null
          : Number(form.score),
      maxScore:
        form.phase === "planned" || form.maxScore === ""
          ? null
          : Number(form.maxScore),
      reviewTopics: form.reviewTopics.trim(),
      ...(editing?.topicWeights ? { topicWeights: editing.topicWeights } : {}),
      ...(editing?.targetScore != null
        ? { targetScore: editing.targetScore }
        : {}),
      ...(editing?.questions != null
        ? { questions: editing.questions, correct: editing.correct }
        : {}),
      ...(editing?.difficulties ? { difficulties: editing.difficulties } : {}),
    };
    setFailed(false);
    setErrorMessage("");
    const result = await run(
      editing
        ? {
            type: "studyEvaluation.update",
            scope: "pessoal",
            id: editing.id,
            expectedVersion: editing.version,
            ...input,
          }
        : { type: "studyEvaluation.create", scope: "pessoal", ...input },
      "Avaliação salva.",
      { onError: (error) => setErrorMessage(messageOf(error)) },
    );
    if (result) setOpen(false);
    else setFailed(true);
  };

  return (
    <>
      <div className="c-toolbar">
        <span className="c-panel-sub c-grow">
          Planejamento e resultados de avaliação são evidências distintas de
          aulas concluídas.
        </span>
        <button
          className="c-primary c-sm"
          disabled={!subjects.length}
          onClick={() => start()}
          data-testid="button-new-evaluation"
        >
          <Plus size={13} /> Nova avaliação
        </button>
      </div>
      {query.isLoading ? (
        <Skeleton rows={3} />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : !query.data?.length ? (
        <Empty
          icon={<ClipboardCheck size={18} />}
          title="Nenhuma avaliação registrada"
        >
          Registre uma avaliação realizada ou uma data planejada, sem presumir
          resultado.
        </Empty>
      ) : (
        <div className="c-list">
          {query.data.map((evaluation) => (
            <article
              key={evaluation.id}
              className="c-item c-study-evaluation"
              data-testid={`row-evaluation-${evaluation.id}`}
            >
              <ClipboardCheck size={16} />
              <div className="c-item-main">
                <strong className="c-item-title">{evaluation.title}</strong>
                <div className="c-item-sub">
                  {subjects.find((s) => s.id === evaluation.subjectId)?.name ??
                    "Matéria"}{" "}
                  · {fmtDate(evaluation.performedOn)} ·{" "}
                  {evaluation.phase === "planned"
                    ? "Planejada, sem resultado"
                    : "Realizada"}
                </div>
                {evaluation.phase !== "planned" && (
                  <p className="c-panel-sub">
                    {evaluation.result}
                    {evaluation.score !== null && evaluation.maxScore !== null
                      ? ` · Nota ${evaluation.score}/${evaluation.maxScore}`
                      : " · Nota não informada"}
                  </p>
                )}
                {evaluation.reviewTopics && (
                  <p className="c-panel-sub">
                    Reforçar: {evaluation.reviewTopics}
                  </p>
                )}
                {evaluation.evidence && (
                  <p className="c-panel-sub">
                    Evidência: {evaluation.evidence}
                  </p>
                )}
              </div>
              <div className="c-item-actions">
                <button
                  className="c-secondary c-sm"
                  onClick={() => start(evaluation)}
                >
                  Editar / registrar resultado
                </button>
                {evaluation.phase !== "planned" && (
                  <button
                    className="c-secondary c-sm"
                    onClick={() => onCreateReview(evaluation)}
                  >
                    Criar revisão vinculada
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
      <Modal
        open={open}
        onClose={() => !pending && setOpen(false)}
        title={editing ? "Editar avaliação" : "Nova avaliação"}
        kicker="Estudos · Avaliação"
        footer={
          <>
            <button
              className="c-secondary"
              disabled={pending}
              onClick={() => setOpen(false)}
            >
              Cancelar
            </button>
            <button
              className="c-primary"
              disabled={pending || !valid}
              onClick={() => void save()}
              data-testid="button-save-evaluation"
            >
              Salvar avaliação
            </button>
          </>
        }
      >
        <div className="c-row">
          <Field label="Matéria *">
            <DarkSelect
              value={form.subjectId}
              disabled={!!editing}
              options={[
                { value: "", label: "Escolha a matéria" },
                ...subjects.map((s) => ({ value: s.id, label: s.name })),
              ]}
              onChange={(v) =>
                setForm({ ...form, subjectId: v, curriculumId: "" })
              }
            />
          </Field>
          <Field label="Cronograma (opcional)">
            <DarkSelect
              value={form.curriculumId}
              options={[
                { value: "", label: "Sem cronograma" },
                ...curricula
                  .filter((c) => c.subjectId === form.subjectId)
                  .map((c) => ({ value: c.id, label: c.title })),
              ]}
              onChange={(v) => setForm({ ...form, curriculumId: v })}
            />
          </Field>
        </div>
        <Field label="Título *">
          <input
            className="c-input"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
          />
        </Field>
        <Field label="Tipo de evidência">
          <DarkSelect
            value={form.kind}
            options={[
              { value: "exam", label: "Avaliação / prova" },
              { value: "mock", label: "Simulado" },
              { value: "quiz", label: "Prática / questões" },
            ]}
            onChange={(v) =>
              setForm({ ...form, kind: v as "exam" | "mock" | "quiz" })
            }
          />
        </Field>
        <div className="c-row">
          <Field label="Situação">
            <DarkSelect
              value={form.phase}
              disabled={!!editing && editing.phase !== "planned"}
              options={[
                { value: "planned", label: "Planejada" },
                { value: "done", label: "Realizada" },
              ]}
              onChange={(v) =>
                setForm({ ...form, phase: v as "planned" | "done" })
              }
            />
          </Field>
          <Field
            label={
              form.phase === "planned"
                ? "Data planejada *"
                : "Data da realização *"
            }
          >
            <DatePicker
              value={form.performedOn}
              clearable={false}
              onChange={(v) => setForm({ ...form, performedOn: v })}
            />
          </Field>
        </div>
        {form.phase === "done" && (
          <>
            <Field label="Resultado observado *">
              <textarea
                className="c-input"
                value={form.result}
                onChange={(e) => setForm({ ...form, result: e.target.value })}
              />
            </Field>
            <div className="c-row">
              <Field label="Nota (opcional)">
                <input
                  className="c-input"
                  type="number"
                  min="0"
                  step="any"
                  value={form.score}
                  onChange={(e) => setForm({ ...form, score: e.target.value })}
                />
              </Field>
              <Field label="Nota máxima">
                <input
                  className="c-input"
                  type="number"
                  min="0"
                  step="any"
                  value={form.maxScore}
                  onChange={(e) =>
                    setForm({ ...form, maxScore: e.target.value })
                  }
                />
              </Field>
            </div>
            {!numericValid && (
              <p role="alert" data-testid="evaluation-score-error">{scoreMessage}</p>
            )}
          </>
        )}
        <Field label="Evidência / referência">
          <textarea
            className="c-input"
            value={form.evidence}
            onChange={(e) => setForm({ ...form, evidence: e.target.value })}
          />
        </Field>
        <Field label="Tópicos a reforçar">
          <textarea
            className="c-input"
            value={form.reviewTopics}
            onChange={(e) => setForm({ ...form, reviewTopics: e.target.value })}
          />
        </Field>
        {failed && (
          <div role="alert">
            <p>{errorMessage || "A gravação não foi confirmada."}</p>
            <p className="c-item-sub">
              Os campos foram preservados; revise o erro antes de tentar
              novamente.
            </p>
          </div>
        )}
      </Modal>
    </>
  );
}
