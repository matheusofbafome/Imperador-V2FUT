import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { Alert, AlertDescription } from "@workspace/imperador-design-system/components/ui/alert";
import { Button } from "@workspace/imperador-design-system/components/ui/button";
import type { Command, CommandResult, Task } from "@imperador/contracts";
import { useV1 } from "@/lib/v1-context";
import { fmtCount, postJson } from "@/lib/v1-api";
import { Modal, Skeleton } from "./kit";

type Batch = Extract<Command, { type: "task.batch" }>;
interface Preview {
  revision: number;
  fingerprint: string;
  command: Batch;
  changes: { before: Task; after: Task }[];
  undo: string;
}

const labels: Record<string, string> = {
  status: "Situação",
  priority: "Prioridade",
  plannedDate: "Data planejada",
  dueDate: "Prazo",
  archivedAt: "Arquivo",
  projectId: "Projeto",
};

const values: Record<string, string> = {
  none: "Sem prioridade",
  urgent: "Urgente",
  high: "Alta",
  normal: "Normal",
  low: "Baixa",
  inbox: "Entrada",
  open: "A fazer",
  in_progress: "Em andamento",
  waiting: "Aguardando",
  completed: "Concluída",
  cancelled: "Cancelada",
};

const display = (value: unknown) =>
  value === null || value === undefined
    ? "—"
    : (values[String(value)] ?? String(value));

export function TaskBatchReview({
  command,
  onClose,
  onApplied,
}: {
  command: Batch;
  onClose(): void;
  onApplied(): void;
}) {
  const { session, toast } = useV1();
  const client = useQueryClient();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const operationId = useRef(crypto.randomUUID());

  useEffect(() => {
    let active = true;
    setError("");
    setPreview(null);
    setBusy(true);
    postJson<Preview>(
      session.csrfToken,
      `/api/v1/task-batches/preview?scope=${command.scope}`,
      { command },
    )
      .then((value) => {
        if (active) setPreview(value);
      })
      .catch((e) => {
        if (active)
          setError(
            e instanceof Error ? e.message : "Não foi possível gerar a prévia.",
          );
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [command, session.csrfToken, attempt]);

  const apply = async () => {
    if (!preview || busy) return;
    setBusy(true);
    setError("");
    try {
      await postJson<CommandResult>(
        session.csrfToken,
        `/api/v1/task-batches/apply-preview?scope=${command.scope}`,
        {
          operationId: operationId.current,
          command: preview.command,
          revision: preview.revision,
          fingerprint: preview.fingerprint,
          confirmed: true,
        },
      );
      await client.invalidateQueries({ queryKey: ["v1"] });
      toast(`Lote salvo em ${fmtCount(preview.changes.length, "tarefa", "tarefas")}.`);
      onApplied();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Não foi possível confirmar o lote.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      kicker="Operação em lote"
      title="Revisar lote"
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => setAttempt((v) => v + 1)}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Atualizar prévia
          </Button>
          <Button
            type="button"
            disabled={busy || !preview}
            onClick={() => void apply()}
          >
            {busy ? "Processando…" : "Confirmar mudanças"}
          </Button>
        </>
      }
    >
      <p className="text-xs leading-relaxed text-muted-foreground">
        Confira as mudanças antes de confirmar. A simulação não altera seus
        registros.
      </p>
      {error && (
        <Alert variant="destructive" role="alert" className="border-destructive/40 bg-destructive/10">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription className="text-xs text-foreground">{error}</AlertDescription>
        </Alert>
      )}
      {!preview && busy && <Skeleton rows={3} />}
      {preview && (
        <>
          <div className="grid gap-2">
            {preview.changes.map(({ before, after }) => (
              <div
                className="rounded-lg border border-border bg-muted/25 p-3"
                key={before.id}
              >
                <div className="break-words text-sm font-medium text-foreground">
                  {before.title}
                </div>
                <div className="mt-1 grid gap-0.5">
                  {Object.keys(labels)
                    .filter(
                      (key) =>
                        JSON.stringify(before[key as keyof Task]) !==
                        JSON.stringify(after[key as keyof Task]),
                    )
                    .map((key) => (
                      <div key={key} className="font-mono text-label text-muted-foreground">
                        {labels[key]}: {display(before[key as keyof Task])} →{" "}
                        <span className="font-medium text-foreground">
                          {display(after[key as keyof Task])}
                        </span>
                      </div>
                    ))}
                </div>
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">{preview.undo}</p>
        </>
      )}
    </Modal>
  );
}
