import { useState } from "react";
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
        <div className="c-study-modal-actions">
          <button className="c-secondary" disabled={busy} onClick={onClose}>
            Cancelar
          </button>
          <button
            className="c-secondary"
            disabled={busy || !valid}
            onClick={() => void preview()}
            data-testid="button-preview-study-replan"
          >
            {previewing ? "Preparando prévia…" : "Atualizar prévia"}
          </button>
          <button
            className="c-primary"
            disabled={busy || !prepared || changes.length === 0}
            onClick={() => void save()}
            data-testid="button-confirm-study-replan"
          >
            Confirmar reagendamento
          </button>
        </div>
      }
    >
      <p className="c-item-sub">
        Todas as atividades deste bloco serão movidas juntas. A tarefa vinculada
        acompanha o planejamento; datas originais e relatos permanecem no
        histórico.
      </p>
      <ul>
        {block.activityIds.map((id) => (
          <li key={id}>
            {activities.find((activity) => activity.id === id)?.title ??
              "Atividade do bloco"}
          </li>
        ))}
      </ul>
      <div className="c-row3">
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
          <input
            className="c-input"
            type="number"
            min={1}
            max={1440}
            disabled={busy}
            value={form.minutes}
            onChange={(event) => edit({ minutes: event.target.value })}
            data-testid="input-replan-minutes"
          />
        </Field>
      </div>
      {form.time && minutes === null && (
        <p role="alert">Informe a duração para reservar um horário.</p>
      )}
      {prepared && (
        <section
          className="c-card c-pad"
          aria-label="Prévia do reagendamento"
          data-testid="study-replan-preview"
        >
          <strong>Confira antes de confirmar</strong>
          {changes.length ? (
            changes.map((change) => (
              <div key={change.id} style={{ marginTop: 10 }}>
                <div className="c-item-sub">
                  Antes: {scheduleLabel(blockShape(change.before))}
                </div>
                <div>Depois: {scheduleLabel(blockShape(change.after))}</div>
                {change.reason && <p className="c-item-sub">{change.reason}</p>}
              </div>
            ))
          ) : (
            <p>Nenhuma mudança no planejamento.</p>
          )}
          {prepared.preview.warnings.length > 0 && (
            <ul>
              {prepared.preview.warnings.map((warning, index) => (
                <li key={index}>{warning}</li>
              ))}
            </ul>
          )}
          {prepared.preview.newEndDate && (
            <p className="c-item-sub">
              Último bloco do cronograma: {fmtDate(prepared.preview.newEndDate)}
            </p>
          )}
        </section>
      )}
      {errorMessage && (
        <div role="alert" data-testid="study-replan-error">
          <p>{errorMessage}</p>
          <p className="c-item-sub">
            O preenchimento foi preservado. Gere uma nova prévia para conferir o
            estado atual antes de confirmar.
          </p>
        </div>
      )}
    </Modal>
  );
}
