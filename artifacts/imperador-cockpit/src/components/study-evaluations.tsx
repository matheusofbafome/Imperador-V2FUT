import { useEffect, useState } from "react";
import { AlertTriangle, Brain, ClipboardCheck, Pencil, Plus } from "lucide-react";
import {
  Alert,
  AlertDescription,
} from "@workspace/imperador-design-system/components/ui/alert";
import { Button } from "@workspace/imperador-design-system/components/ui/button";
import { Input } from "@workspace/imperador-design-system/components/ui/input";
import { Textarea } from "@workspace/imperador-design-system/components/ui/textarea";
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
  ToneBadge,
} from "./kit";

const kindLabel: Record<"exam" | "mock" | "quiz", string> = {
  exam: "Avaliação / prova",
  mock: "Simulado",
  quiz: "Prática / questões",
};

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
    form.phase !== "planned" &&
    bothScores &&
    Number.isFinite(scoreN) &&
    Number.isFinite(maxN) &&
    maxN > 0 &&
    scoreN > maxN;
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
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          Planejamento e resultados de avaliação são evidências distintas de
          aulas concluídas.
        </p>
        <Button
          type="button"
          size="sm"
          disabled={!subjects.length}
          onClick={() => start()}
          data-testid="button-new-evaluation"
        >
          <Plus className="h-3.5 w-3.5" /> Nova avaliação
        </Button>
      </div>
      {query.isLoading ? (
        <Skeleton rows={3} />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : !query.data?.length ? (
        <Empty
          icon={<ClipboardCheck className="h-4 w-4" />}
          title="Nenhuma avaliação registrada"
        >
          Registre uma avaliação realizada ou uma data planejada, sem presumir
          resultado.
        </Empty>
      ) : (
        <div className="grid gap-2.5">
          {query.data.map((evaluation) => {
            const isPlanned = evaluation.phase === "planned";
            const evKind = evaluation.kind ?? "exam";
            return (
              <article
                key={evaluation.id}
                className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-border bg-card p-4 transition-colors hover:border-border/80"
                data-testid={`row-evaluation-${evaluation.id}`}
              >
                <div className="flex min-w-0 flex-1 basis-[260px] items-start gap-3">
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-muted/60 text-chart-4">
                    <ClipboardCheck className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1 grid gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="break-words text-sm font-semibold text-foreground">
                        {evaluation.title}
                      </strong>
                      <ToneBadge tone={isPlanned ? "gold" : "mint"}>
                        {isPlanned ? "Planejada" : "Realizada"}
                      </ToneBadge>
                      <ToneBadge tone="neutral">{kindLabel[evKind]}</ToneBadge>
                    </div>
                    <div className="font-mono text-xs text-muted-foreground tabular-nums">
                      {subjects.find((s) => s.id === evaluation.subjectId)
                        ?.name ?? "Matéria"}{" "}
                      · {fmtDate(evaluation.performedOn)}
                      {isPlanned ? " · sem resultado" : ""}
                    </div>
                    {!isPlanned && (
                      <p className="text-xs leading-relaxed text-foreground">
                        {evaluation.result}
                        {evaluation.score !== null &&
                        evaluation.maxScore !== null ? (
                          <span className="ml-1.5 font-mono font-semibold text-chart-2 tabular-nums">
                            · Nota {evaluation.score}/{evaluation.maxScore}
                          </span>
                        ) : (
                          <span className="ml-1.5 text-muted-foreground">
                            · Nota não informada
                          </span>
                        )}
                      </p>
                    )}
                    {evaluation.reviewTopics && (
                      <p className="text-xs text-muted-foreground">
                        <span className="font-medium text-foreground">
                          Reforçar:
                        </span>{" "}
                        {evaluation.reviewTopics}
                      </p>
                    )}
                    {evaluation.evidence && (
                      <p className="text-xs text-muted-foreground">
                        <span className="font-medium text-foreground">
                          Evidência:
                        </span>{" "}
                        {evaluation.evidence}
                      </p>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => start(evaluation)}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Editar / registrar resultado
                  </Button>
                  {!isPlanned && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => onCreateReview(evaluation)}
                    >
                      <Brain className="h-3.5 w-3.5" />
                      Criar revisão vinculada
                    </Button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
      <Modal
        open={open}
        onClose={() => !pending && setOpen(false)}
        title={editing ? "Editar avaliação" : "Nova avaliação"}
        kicker="Estudos · Avaliação"
        footer={
          <div className="flex w-full flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => setOpen(false)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              disabled={pending || !valid}
              onClick={() => void save()}
              data-testid="button-save-evaluation"
            >
              Salvar avaliação
            </Button>
          </div>
        }
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
          <Input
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
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
              <Textarea
                className="min-h-[84px]"
                value={form.result}
                onChange={(e) => setForm({ ...form, result: e.target.value })}
              />
            </Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Nota (opcional)">
                <Input
                  type="number"
                  min="0"
                  step="any"
                  className="font-mono tabular-nums"
                  value={form.score}
                  onChange={(e) => setForm({ ...form, score: e.target.value })}
                />
              </Field>
              <Field label="Nota máxima">
                <Input
                  type="number"
                  min="0"
                  step="any"
                  className="font-mono tabular-nums"
                  value={form.maxScore}
                  onChange={(e) =>
                    setForm({ ...form, maxScore: e.target.value })
                  }
                />
              </Field>
            </div>
            {!numericValid && (
              <Alert
                variant="destructive"
                role="alert"
                data-testid="evaluation-score-error"
                className="border-destructive/40 bg-destructive/10 py-2.5"
              >
                <AlertDescription className="text-xs text-foreground">
                  {scoreMessage}
                </AlertDescription>
              </Alert>
            )}
          </>
        )}
        <Field label="Evidência / referência">
          <Textarea
            className="min-h-[76px]"
            value={form.evidence}
            onChange={(e) => setForm({ ...form, evidence: e.target.value })}
          />
        </Field>
        <Field label="Tópicos a reforçar">
          <Textarea
            className="min-h-[76px]"
            value={form.reviewTopics}
            onChange={(e) => setForm({ ...form, reviewTopics: e.target.value })}
          />
        </Field>
        {failed && (
          <Alert
            variant="destructive"
            role="alert"
            className="border-destructive/40 bg-destructive/10"
          >
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <AlertDescription className="grid gap-1 text-xs text-foreground">
              <p className="font-medium">
                {errorMessage || "A gravação não foi confirmada."}
              </p>
              <p className="text-muted-foreground">
                Os campos foram preservados; revise o erro antes de tentar
                novamente.
              </p>
            </AlertDescription>
          </Alert>
        )}
      </Modal>
    </div>
  );
}
