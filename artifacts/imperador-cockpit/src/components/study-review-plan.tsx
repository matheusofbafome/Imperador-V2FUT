import { useState } from "react";
import type { StudyReview } from "@imperador/contracts";
import { useV1 } from "@/lib/v1-context";
import { fmtDateTime, messageOf } from "@/lib/v1-api";
import { DatePicker, Field, Modal } from "./kit";

export function StudyReviewPlan({
  review,
  today,
  onClose,
}: {
  review: StudyReview;
  today: string;
  onClose: () => void;
}) {
  const { run, pending } = useV1();
  const [date, setDate] = useState(
    review.plannedDate < today ? today : review.plannedDate,
  );
  const [failed, setFailed] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const save = async () => {
    setFailed(false);
    setErrorMessage("");
    const result = await run(
      {
        type: "studyReview.update",
        scope: "pessoal",
        id: review.id,
        expectedVersion: review.version,
        title: review.title,
        prompt: review.prompt,
        answer: review.answer,
        plannedDate: date,
      },
      "Planejamento da revisão atualizado, sem registrar resposta.",
      { onError: (error) => setErrorMessage(messageOf(error)) },
    );
    if (result) onClose();
    else setFailed(true);
  };
  return (
    <Modal
      open
      onClose={() => {
        if (!pending) onClose();
      }}
      title="Replanejar revisão"
      kicker="Estudos · Planejamento"
      footer={
        <div className="c-study-modal-actions">
          <button className="c-secondary" disabled={pending} onClick={onClose}>
            Cancelar
          </button>
          <button
            className="c-primary"
            disabled={pending || !date || date < today}
            onClick={() => void save()}
          >
            Confirmar data
          </button>
        </div>
      }
    >
      <p>{review.title}</p>
      <p className="c-item-sub">
        Mudar a data planejada não registra uma revisão nem melhora a lembrança
        estimada.
        {review.mode === "fsrs" &&
          ` O intervalo do algoritmo permanece até ${fmtDateTime(review.dueAt)}.`}
      </p>
      <Field label="Nova data planejada">
        <DatePicker value={date} clearable={false} onChange={setDate} />
      </Field>
      {failed && (
        <div role="alert">
          <p>{errorMessage || "A nova data não foi confirmada."}</p>
          <p className="c-item-sub">
            O preenchimento foi preservado; confira o erro antes de tentar
            novamente.
          </p>
        </div>
      )}
    </Modal>
  );
}
