import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import {
  Alert,
  AlertDescription,
} from "@workspace/imperador-design-system/components/ui/alert";
import { Button } from "@workspace/imperador-design-system/components/ui/button";
import { Textarea } from "@workspace/imperador-design-system/components/ui/textarea";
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
        <div className="flex w-full flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={onClose}
          >
            Voltar sem registrar
          </Button>
          {!revealed ? (
            <Button
              type="button"
              disabled={pending}
              onClick={() => setRevealed(true)}
            >
              Conferir resposta
            </Button>
          ) : review.mode === "manual" ? (
            <Button
              type="button"
              disabled={pending || !review.eligibility?.canReview}
              onClick={() => void save(null)}
            >
              Confirmar revisão realizada
            </Button>
          ) : (
            (
              [
                [1, "De novo"],
                [2, "Difícil"],
                [3, "Bom"],
                [4, "Fácil"],
              ] as const
            ).map(([rating, label]) => (
              <Button
                key={rating}
                type="button"
                variant={rating === 3 ? "default" : "outline"}
                disabled={pending || !review.eligibility?.canReview}
                onClick={() => void save(rating)}
                data-testid={`button-rate-${review.id}-${rating}`}
              >
                {label}
              </Button>
            ))
          )}
        </div>
      }
    >
      <div className="rounded-lg border border-border bg-muted/40 p-3.5 text-sm leading-relaxed whitespace-pre-wrap text-foreground">
        {review.prompt}
      </div>
      <Field label="Sua resposta ou observação (opcional)">
        <Textarea
          className="min-h-[88px]"
          autoFocus
          value={response}
          onChange={(event) => setResponse(event.target.value)}
        />
      </Field>
      {revealed && (
        <>
          <div className="rounded-lg border border-chart-2/30 bg-chart-2/10 p-3.5 text-sm leading-relaxed whitespace-pre-wrap text-foreground">
            {review.answer ||
              "Sem resposta de referência. Compare com seu material antes de avaliar."}
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {review.mode === "fsrs"
              ? "Escolha como foi lembrar agora."
              : "Confirme apenas se realizou esta revisão."}{" "}
            Abrir o cartão ou adiar o estudo não registra uma revisão.
          </p>
        </>
      )}
      {failed && (
        <Alert
          variant="destructive"
          role="alert"
          className="border-destructive/40 bg-destructive/10"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <AlertDescription className="grid gap-1 text-xs text-foreground">
            <p className="font-medium">
              {errorMessage || "A revisão não foi confirmada."}
            </p>
            <p className="text-muted-foreground">
              Sua resposta continua aqui. Se os registros mudaram, volte e
              atualize antes de tentar novamente.
            </p>
          </AlertDescription>
        </Alert>
      )}
    </Modal>
  );
}
