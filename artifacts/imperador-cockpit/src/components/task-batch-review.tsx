import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { Command, CommandResult, Task } from "@imperador/contracts";
import { useV1 } from "@/lib/v1-context";
import { postJson } from "@/lib/v1-api";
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
      toast(`Lote salvo em ${preview.changes.length} tarefas.`);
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
    <Modal open title="Revisar lote" onClose={onClose}>
      <p className="c-sync">
        Confira as mudanças antes de confirmar. A simulação não altera seus
        registros.
      </p>
      {error && (
        <p role="alert" className="c-sync">
          {error}
        </p>
      )}
      {!preview && busy && <Skeleton rows={3} />}
      {preview && (
        <>
          <div className="c-list">
            {preview.changes.map(({ before, after }) => (
              <div className="c-item" key={before.id}>
                <div className="c-item-main">
                  <strong>{before.title}</strong>
                  {Object.keys(labels)
                    .filter(
                      (key) =>
                        JSON.stringify(before[key as keyof Task]) !==
                        JSON.stringify(after[key as keyof Task]),
                    )
                    .map((key) => (
                      <div key={key} className="c-item-sub">
                        {labels[key]}: {display(before[key as keyof Task])} →{" "}
                        {display(after[key as keyof Task])}
                      </div>
                    ))}
                </div>
              </div>
            ))}
          </div>
          <p className="c-sync">{preview.undo}</p>
        </>
      )}
      <div className="c-actions">
        <button className="c-secondary" onClick={onClose} disabled={busy}>
          Cancelar
        </button>
        <button
          className="c-secondary"
          disabled={busy}
          onClick={() => setAttempt((v) => v + 1)}
        >
          Atualizar prévia
        </button>
        <button
          className="c-primary"
          disabled={busy || !preview}
          onClick={() => void apply()}
        >
          {busy ? "Processando…" : "Confirmar mudanças"}
        </button>
      </div>
    </Modal>
  );
}
