import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import type {
  CalendarEvent,
  CalendarInteractionChange,
  CalendarInteractionPreview,
  CalendarInteractionResult,
  CurriculumActivity,
  StudyBlock,
  StudyCurriculum,
  Task,
} from "@imperador/contracts";
import { useV1, useV1Query } from "@/lib/v1-context";
import { useStudyCollection } from "@/lib/use-study-collection";
import { fmtDate, fmtMinutes, messageOf, postJson } from "@/lib/v1-api";
import {
  Checkbox,
  DatePicker,
  ErrorState,
  Field,
  Modal,
  Skeleton,
  TimePicker,
} from "./kit";
import { StudyBlockPlan } from "./study-block-plan";

const scheduleLabel = (record: Task | CalendarEvent | null) => {
  if (!record) return "Novo registro";
  if ("plannedDate" in record)
    return `${record.title}: ${fmtDate(record.plannedDate)} · ${record.plannedTime ?? "sem horário"} · ${record.estimateMinutes === null ? "duração não informada" : fmtMinutes(record.estimateMinutes)}`;
  return `${record.title}: ${fmtDate(record.startDate)} ${record.startTime ?? "dia inteiro"} até ${fmtDate(record.endDate)} ${record.endTime ?? ""}`;
};

export function CalendarChangeReview({
  change,
  valid = true,
  onApplied,
}: {
  change: CalendarInteractionChange;
  valid?: boolean;
  onApplied: () => void;
}) {
  const { scope, session, post, pending } = useV1();
  const [preview, setPreview] = useState<CalendarInteractionPreview | null>(
    null,
  );
  const [previewing, setPreviewing] = useState(false);
  const [error, setError] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const attempt = useRef<{ payload: string; id: string } | null>(null);
  const signature = JSON.stringify(change);
  const currentSignature = useRef(signature);
  currentSignature.current = signature;
  useEffect(() => {
    setPreview(null);
    setConfirmed(false);
    setError("");
  }, [signature]);
  const prepare = async () => {
    if (!valid || pending || previewing) return;
    setPreviewing(true);
    setError("");
    setConfirmed(false);
    try {
      const result = await postJson<CalendarInteractionPreview>(
        session.csrfToken,
        `/api/v1/calendar/interaction-preview?scope=${scope}`,
        { change },
      );
      if (currentSignature.current === signature) setPreview(result);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setPreviewing(false);
    }
  };
  const apply = async () => {
    if (!preview?.canApply || !confirmed || pending) return;
    const body = {
      change: preview.change,
      fingerprint: preview.fingerprint,
      confirmed: true,
    };
    const payload = JSON.stringify([scope, body]);
    if (attempt.current?.payload !== payload)
      attempt.current = { payload, id: crypto.randomUUID() };
    const result = await post<CalendarInteractionResult>(
      `/api/v1/calendar/interaction-apply?scope=${scope}`,
      { ...body, operationId: attempt.current!.id },
      "Calendário atualizado.",
      {
        onError: (e) => {
          setError(messageOf(e));
          setConfirmed(false);
        },
      },
    );
    if (result) onApplied();
  };
  return (
    <section
      className="c-card c-pad"
      aria-label="Prévia da alteração de calendário"
    >
      {error && (
        <p role="alert">
          {error} Os campos foram preservados. Gere uma nova prévia se os
          registros mudaram.
        </p>
      )}
      <button
        className="c-secondary"
        disabled={!valid || pending || previewing}
        onClick={() => void prepare()}
      >
        {previewing
          ? "Conferindo…"
          : preview
            ? "Atualizar prévia"
            : "Conferir alteração"}
      </button>
      {preview && (
        <>
          {preview.changes.map((item, index) => (
            <div className="c-card c-pad" key={index}>
              <p>
                <strong>Antes:</strong> {scheduleLabel(item.before)}
              </p>
              <p>
                <strong>Depois:</strong> {scheduleLabel(item.after)}
              </p>
            </div>
          ))}
          {preview.blockers.map((b, index) => (
            <p role="alert" key={index}>
              {b.message}
            </p>
          ))}
          {preview.warnings.map((w, index) => (
            <p key={index}>{w}</p>
          ))}
          {(["new", "existing"] as const).map((group) => {
            const list = preview.conflicts.filter((c) => (group === "existing") === !!c.preexisting);
            if (!list.length) return null;
            return (
              <div role="status" key={group} data-testid={`conflicts-${group}`}>
                <strong>
                  {group === "new"
                    ? `Conflitos provocados por esta operação: ${list.length}`
                    : `Conflitos que já existiam antes (não causados por esta operação): ${list.length}`}
                </strong>
                {list.map((c, index) => (
                  <p key={index}>
                    {fmtDate(c.date)} ·{" "}
                    {String(Math.floor(c.start / 60)).padStart(2, "0")}:
                    {String(c.start % 60).padStart(2, "0")}–
                    {String(Math.floor(c.end / 60)).padStart(2, "0")}:
                    {String(c.end % 60).padStart(2, "0")} ·{" "}
                    {c.foreign
                      ? "tempo ocupado do outro âmbito"
                      : c.kind === "fixed_conflict"
                        ? "horários fixos sobrepostos"
                        : "sobreposição flexível"}
                  </p>
                ))}
              </div>
            );
          })}
          {preview.canApply && (
            <>
              <Checkbox
                label="Conferi a alteração e os avisos; confirmo aplicar"
                checked={confirmed}
                onChange={setConfirmed}
              />
              <button
                className="c-primary"
                disabled={!confirmed || pending || previewing}
                onClick={() => void apply()}
              >
                {pending ? "Aplicando…" : "Confirmar alteração"}
              </button>
            </>
          )}
        </>
      )}
    </section>
  );
}

export function CalendarTaskPlan({
  task,
  date,
  onClose,
}: {
  task: Task;
  date?: string;
  onClose: () => void;
}) {
  const { pending } = useV1();
  const [form, setForm] = useState({
    date: date ?? task.plannedDate ?? "",
    time: task.plannedTime ?? "",
    minutes: task.estimateMinutes === null ? "" : String(task.estimateMinutes),
  });
  const minutes = form.minutes === "" ? null : Number(form.minutes);
  return (
    <Modal
      open
      onClose={() => {
        if (!pending) onClose();
      }}
      title="Mover ou redimensionar tarefa"
      kicker="Planejamento · Prazo preservado"
    >
      <fieldset
        disabled={pending}
        style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}
      >
        <p>{task.title}</p>
        <p className="c-panel-sub">
          Prazo original: {fmtDate(task.dueDate)} {task.dueTime ?? ""}. Esta
          alteração modifica apenas o planejamento e a duração estimada.
        </p>
        <Field label="Nova data planejada">
          <DatePicker
            value={form.date}
            onChange={(date) => setForm({ ...form, date })}
            clearable={false}
          />
        </Field>
        <div className="c-row">
          <Field label="Novo horário">
            <TimePicker
              value={form.time}
              onChange={(time) => setForm({ ...form, time })}
            />
          </Field>
          <Field label="Duração estimada (min)">
            <input
              className="c-input"
              type="number"
              min={1}
              max={1440}
              value={form.minutes}
              onChange={(e) => setForm({ ...form, minutes: e.target.value })}
            />
          </Field>
        </div>
        <CalendarChangeReview
          change={{
            kind: "task",
            taskId: task.id,
            expectedVersion: task.version,
            date: form.date,
            time: form.time || null,
            minutes,
          }}
          valid={
            !!form.date &&
            (minutes === null ||
              (Number.isInteger(minutes) && minutes > 0 && minutes <= 1440)) &&
            (!form.time || minutes !== null)
          }
          onApplied={onClose}
        />
      </fieldset>
      <Link className="c-secondary" href={`/tarefas?id=${task.id}`}>
        Abrir prontuário da tarefa
      </Link>
    </Modal>
  );
}

export function CalendarStudyPlan({
  blockId,
  today,
  onClose,
}: {
  blockId: string;
  today: string;
  onClose: () => void;
}) {
  const block = useV1Query<StudyBlock>(
    `/api/v1/study/blocks/${blockId}?scope=pessoal`,
  );
  const curriculum = useV1Query<StudyCurriculum>(
    block.data
      ? `/api/v1/study/curricula/${block.data.curriculumId}?scope=pessoal`
      : null,
  );
  const activities = useStudyCollection<CurriculumActivity>(
    block.data
      ? `/api/v1/study/activities?scope=pessoal&curriculumId=${block.data.curriculumId}`
      : null,
  );
  const error = block.error ?? curriculum.error ?? activities.error;
  if (error)
    return (
      <Modal open title="Reagendar estudo" onClose={onClose}>
        <ErrorState
          error={error}
          onRetry={() => {
            void block.refetch();
            void curriculum.refetch();
            void activities.refetch();
          }}
        />
      </Modal>
    );
  if (!block.data || !curriculum.data || !activities.data)
    return (
      <Modal open title="Reagendar estudo" onClose={onClose}>
        <Skeleton rows={3} />
      </Modal>
    );
  return (
    <StudyBlockPlan
      block={block.data}
      curriculum={curriculum.data}
      activities={activities.data}
      today={today}
      onClose={onClose}
    />
  );
}
