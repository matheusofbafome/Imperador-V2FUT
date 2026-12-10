import { useState } from "react";
import type { StudyReview } from "@imperador/contracts";
import { useV1 } from "@/lib/v1-context";
import { messageOf } from "@/lib/v1-api";
import { Field, Modal } from "./kit";

export function StudyReviewResult({
  review,
  receivedAt,
  onClose,
}: {
  review: StudyReview;
  receivedAt: number;
  onClose: () => void;
}) {
  const { run, pending } = useV1();
  const [response, setResponse] = useState("");
  const [revealed, setRevealed] = useState(false);
  const [failed, setFailed] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [openedAt] = useState(() => ({
    monotonic: performance.now(),
    server:
      Date.parse(review.eligibility?.serverNow ?? "") +
      Math.max(0, Date.now() - receivedAt),
  }));
  const save = async (rating: 1 | 2 | 3 | 4 | null) => {
    if (
      !revealed ||
      !review.eligibility?.canReview ||
      !Number.isFinite(openedAt.server)
    )
      return;
    setFailed(false);
    setErrorMessage("");
    const result = await run(
      {
        type: "studyReview.record",
        scope: "pessoal",
        id: review.id,
        expectedVersion: review.version,
        rating,
        response: response.trim(),
        reviewedAt: new Date(
          openedAt.server + performance.now() - openedAt.monotonic,
        ).toISOString(),
        nextDate: null,
      },
      review.mode === "fsrs"
        ? "Revisão registrada. O próximo intervalo foi recalculado."
        : "Revisão manual realizada e encerrada.",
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
      kicker="Estudos · Revisão realizada"
      title={review.title}
      footer={
        <div className="c-study-modal-actions">
          <button className="c-secondary" disabled={pending} onClick={onClose}>
            Voltar sem registrar
          </button>
          {!revealed ? (
            <button
              className="c-primary"
              disabled={pending}
              onClick={() => setRevealed(true)}
            >
              Conferir resposta
            </button>
          ) : review.mode === "manual" ? (
            <button
              className="c-primary"
              disabled={pending || !review.eligibility?.canReview}
              onClick={() => void save(null)}
            >
              Confirmar revisão realizada
            </button>
          ) : (
            (
              [
                [1, "De novo"],
                [2, "Difícil"],
                [3, "Bom"],
                [4, "Fácil"],
              ] as const
            ).map(([rating, label]) => (
              <button
                key={rating}
                className={rating === 3 ? "c-primary" : "c-secondary"}
                disabled={pending || !review.eligibility?.canReview}
                onClick={() => void save(rating)}
                data-testid={`button-rate-${review.id}-${rating}`}
              >
                {label}
              </button>
            ))
          )}
        </div>
      }
    >
      <p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{review.prompt}</p>
      <Field label="Sua resposta ou observação (opcional)">
        <textarea
          className="c-input"
          autoFocus
          value={response}
          onChange={(event) => setResponse(event.target.value)}
        />
      </Field>
      {revealed && (
        <>
          <div className="c-card c-pad" style={{ whiteSpace: "pre-wrap" }}>
            {review.answer ||
              "Sem resposta de referência. Compare com seu material antes de avaliar."}
          </div>
          <p className="c-item-sub">
            {review.mode === "fsrs"
              ? "Escolha como foi lembrar agora."
              : "Confirme apenas se realizou esta revisão."}{" "}
            Abrir o cartão ou adiar o estudo não registra uma revisão.
          </p>
        </>
      )}
      {failed && (
        <div role="alert">
          <p>{errorMessage || "A revisão não foi confirmada."}</p>
          <p className="c-item-sub">
            Sua resposta continua aqui. Se os registros mudaram, volte e
            atualize antes de tentar novamente.
          </p>
        </div>
      )}
    </Modal>
  );
}
