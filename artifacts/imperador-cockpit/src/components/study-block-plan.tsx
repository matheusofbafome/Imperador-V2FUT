import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import {
  Alert,
  AlertDescription,
} from "@workspace/imperador-design-system/components/ui/alert";
import { Button } from "@workspace/imperador-design-system/components/ui/button";
import { Input } from "@workspace/imperador-design-system/components/ui/input";
import type {
  CurriculumActivity,
  StudyBlock,
  StudyCurriculum,
  StudyPreview,
  StudyReplanRequest,
} from "@imperador/contracts";
import { useV1 } from "@/lib/v1-context";
import {
  fmtDate,
  fmtMinutes,
  messageOf,
  postJson,
  request,
  RequestError,
} from "@/lib/v1-api";
import { DatePicker, Field, Modal, TimePicker } from "./kit";

type PreparedPlan = { request: StudyReplanRequest; preview: StudyPreview };
const blockShape = (value: unknown): StudyBlock | null =>
  value &&
  typeof value === "object" &&
  typeof (value as StudyBlock).date === "string" &&
  Array.isArray((value as StudyBlock).activityIds)
    ? (value as StudyBlock)
    : null;
const sameIds = (left: string[], right: string[]) =>
  left.length === right.length && left.every((id) => right.includes(id));
const planSignature = (block: StudyBlock | null) =>
  block &&
  JSON.stringify([
    block.date,
    block.time,
    block.plannedMinutes,
    [...block.activityIds].sort(),
    block.taskId,
    block.category,
  ]);
const scheduleLabel = (block: StudyBlock | null) =>
  block
    ? `${fmtDate(block.date)}${block.time ? ` às ${block.time}` : " · horário livre"} · ${block.plannedMinutes === null ? "duração não informada" : fmtMinutes(block.plannedMinutes)}`
    : "Sem bloco";

export function StudyBlockPlan({
  block,
  curriculum,
  activities,
  today,
  onClose,
}: {
  block: StudyBlock;
  curriculum: StudyCurriculum;
  activities: CurriculumActivity[];
  today: string;
  onClose: () => void;
}) {
  const { session, run, pending } = useV1();
  const [form, setForm] = useState({
    date: block.date < today ? today : block.date,
    time: block.time ?? "",
    minutes: block.plannedMinutes === null ? "" : String(block.plannedMinutes),
  });
  const [prepared, setPrepared] = useState<PreparedPlan | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const busy = pending || previewing;
  const minutes = form.minutes === "" ? null : Number(form.minutes);
  const valid =
    !!form.date &&
    form.date >= today &&
    (minutes === null ||
      (Number.isInteger(minutes) && minutes > 0 && minutes <= 1440)) &&
    (!form.time || minutes !== null);
  const edit = (patch: Partial<typeof form>) => {
    setForm((value) => ({ ...value, ...patch }));
    setPrepared(null);
    setErrorMessage("");
  };
  const preview = async () => {
    if (!valid || busy) return;
    setPreviewing(true);
    setPrepared(null);
    setErrorMessage("");
    try {
      const [currentCurriculum, currentBlock] = await Promise.all([
        request<StudyCurriculum>(
          `/api/v1/study/curricula/${encodeURIComponent(curriculum.id)}?scope=pessoal`,
        ),
        request<StudyBlock>(
          `/api/v1/study/blocks/${encodeURIComponent(block.id)}?scope=pessoal`,
        ),
      ]);
      if (
        currentBlock.status !== "planned" ||
        currentBlock.archivedAt ||
        currentBlock.curriculumId !== curriculum.id ||
        currentBlock.taskId !== block.taskId ||
        !sameIds(currentBlock.activityIds, block.activityIds)
      )
        throw new RequestError(
          409,
          "VERSION_CONFLICT",
          "O vínculo ou as atividades deste bloco mudaram. Seus campos foram preservados; volte ao cronograma para selecionar o bloco atual.",
        );
      const proposal: StudyReplanRequest = {
        curriculumId: currentCurriculum.id,
        expectedVersion: currentCurriculum.version,
        moves: [
          {
            activityIds: [...currentBlock.activityIds],
            date: form.date,
            time: form.time || null,
            minutes,
            ...(currentBlock.category
              ? { category: currentBlock.category }
              : {}),
          },
        ],
      };
      const result = await postJson<StudyPreview>(
        session.csrfToken,
        `/api/v1/study/curricula/${encodeURIComponent(curriculum.id)}/replan-preview?scope=pessoal`,
        {
          expectedVersion: proposal.expectedVersion,
          moves: proposal.moves,
        },
      );
      const moved = result.changes
        .map((change) => blockShape(change.after))
        .find(
          (after) =>
            after && sameIds(after.activityIds, currentBlock.activityIds),
        );
      if (
        result.kind !== "replan" ||
        result.curriculumId !== curriculum.id ||
        !result.fingerprint ||
        !Number.isSafeInteger(result.revision) ||
        !moved ||
        (currentBlock.taskId &&
          (moved.id !== currentBlock.id ||
            moved.taskId !== currentBlock.taskId))
      )
        throw new RequestError(
          502,
          "INVALID_PREVIEW",
          "A prévia não confirmou a preservação dos vínculos. Atualize a prévia antes de confirmar.",
        );
      setPrepared({ request: proposal, preview: result });
    } catch (error) {
      setErrorMessage(messageOf(error));
    } finally {
      setPreviewing(false);
    }
  };
  const save = async () => {
    if (!prepared || busy) return;
    setErrorMessage("");
    const result = await run(
      {
        type: "studyCurriculum.replan",
        scope: "pessoal",
        ...prepared.request,
        expectedRevision: prepared.preview.revision,
        fingerprint: prepared.preview.fingerprint,
      },
      "Bloco e tarefa vinculada reagendados.",
      { onError: (error) => setErrorMessage(messageOf(error)) },
    );
    if (result) onClose();
    else setPrepared(null);
  };
  const changes =
    prepared?.preview.changes.filter(
      (change) =>
        planSignature(blockShape(change.before)) !==
        planSignature(blockShape(change.after)),
    ) ?? [];
  return (
    <Modal
      open
      onClose={() => {
        if (!busy) onClose();
      }}
      title="Reagendar bloco de estudo"
      kicker="Estudos · Prévia e confirmação"
      footer={
        <div className="flex w-full flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={onClose}
          >
            Cancelar
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={busy || !valid}
            onClick={() => void preview()}
            data-testid="button-preview-study-replan"
          >
            {previewing ? "Preparando prévia…" : "Atualizar prévia"}
          </Button>
          <Button
            type="button"
            disabled={busy || !prepared || changes.length === 0}
            onClick={() => void save()}
            data-testid="button-confirm-study-replan"
          >
            Confirmar reagendamento
          </Button>
        </div>
      }
    >
      <p className="text-xs leading-relaxed text-muted-foreground">
        Todas as atividades deste bloco serão movidas juntas. A tarefa vinculada
        acompanha o planejamento; datas originais e relatos permanecem no
        histórico.
      </p>
      <ul className="grid gap-1 rounded-lg border border-border bg-muted/30 px-4 py-2.5 text-xs text-foreground list-disc list-inside">
        {block.activityIds.map((id) => (
          <li key={id} className="break-words">
            {activities.find((activity) => activity.id === id)?.title ??
              "Atividade do bloco"}
          </li>
        ))}
      </ul>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Field label="Nova data *">
          <DatePicker
            value={form.date}
            disabled={busy}
            clearable={false}
            onChange={(date) => edit({ date })}
            testId="input-replan-date"
          />
        </Field>
        <Field label="Horário">
          <TimePicker
            value={form.time}
            disabled={busy}
            onChange={(time) => edit({ time })}
          />
        </Field>
        <Field label="Duração (min)">
          <Input
            type="number"
            min={1}
            max={1440}
            disabled={busy}
            value={form.minutes}
            onChange={(event) => edit({ minutes: event.target.value })}
            data-testid="input-replan-minutes"
            className="font-mono tabular-nums"
          />
        </Field>
      </div>
      {form.time && minutes === null && (
        <Alert
          variant="destructive"
          role="alert"
          className="border-destructive/40 bg-destructive/10 py-2.5"
        >
          <AlertDescription className="text-xs text-foreground">
            Informe a duração para reservar um horário.
          </AlertDescription>
        </Alert>
      )}
      {prepared && (
        <section
          className="grid gap-2.5 rounded-xl border border-border bg-card p-4"
          aria-label="Prévia do reagendamento"
          data-testid="study-replan-preview"
        >
          <strong className="text-sm font-semibold text-foreground">
            Confira antes de confirmar
          </strong>
          {changes.length ? (
            <div className="grid gap-2">
              {changes.map((change) => (
                <div
                  key={change.id}
                  className="grid gap-0.5 rounded-lg border border-border bg-muted/30 p-3 text-xs"
                >
                  <div className="font-mono text-muted-foreground tabular-nums">
                    Antes: {scheduleLabel(blockShape(change.before))}
                  </div>
                  <div className="font-mono font-medium text-foreground tabular-nums">
                    Depois: {scheduleLabel(blockShape(change.after))}
                  </div>
                  {change.reason && (
                    <p className="mt-1 text-muted-foreground">{change.reason}</p>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              Nenhuma mudança no planejamento.
            </p>
          )}
          {prepared.preview.warnings.length > 0 && (
            <ul className="grid gap-1 rounded-lg border border-chart-3/30 bg-chart-3/10 px-3.5 py-2.5 text-xs text-foreground list-disc list-inside">
              {prepared.preview.warnings.map((warning, index) => (
                <li key={index}>{warning}</li>
              ))}
            </ul>
          )}
          {prepared.preview.newEndDate && (
            <p className="font-mono text-xs text-muted-foreground tabular-nums">
              Último bloco do cronograma: {fmtDate(prepared.preview.newEndDate)}
            </p>
          )}
        </section>
      )}
      {errorMessage && (
        <Alert
          variant="destructive"
          role="alert"
          data-testid="study-replan-error"
          className="border-destructive/40 bg-destructive/10"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <AlertDescription className="grid gap-1 text-xs text-foreground">
            <p className="font-medium">{errorMessage}</p>
            <p className="text-muted-foreground">
              O preenchimento foi preservado. Gere uma nova prévia para conferir
              o estado atual antes de confirmar.
            </p>
          </AlertDescription>
        </Alert>
      )}
    </Modal>
  );
}
