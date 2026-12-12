import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import {
  Alert,
  AlertDescription,
} from "@workspace/imperador-design-system/components/ui/alert";
import { Button } from "@workspace/imperador-design-system/components/ui/button";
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
        <div className="flex w-full flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={onClose}
          >
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={pending || !date || date < today}
            onClick={() => void save()}
          >
            Confirmar data
          </Button>
        </div>
      }
    >
      <p className="text-sm font-medium text-foreground">{review.title}</p>
      <p className="text-xs leading-relaxed text-muted-foreground">
        Mudar a data planejada não registra uma revisão nem melhora a lembrança
        estimada.
        {review.mode === "fsrs" &&
          ` O intervalo do algoritmo permanece até ${fmtDateTime(review.dueAt)}.`}
      </p>
      <Field label="Nova data planejada">
        <DatePicker value={date} clearable={false} onChange={setDate} />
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
              {errorMessage || "A nova data não foi confirmada."}
            </p>
            <p className="text-muted-foreground">
              O preenchimento foi preservado; confira o erro antes de tentar
              novamente.
            </p>
          </AlertDescription>
        </Alert>
      )}
    </Modal>
  );
}
