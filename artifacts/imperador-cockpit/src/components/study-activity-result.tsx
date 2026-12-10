import { useState } from "react";
import { useV1 } from "@/lib/v1-context";
import { messageOf } from "@/lib/v1-api";
import {
  buildStudyActivityReport,
  eligibleStudyResultTasks,
  isStudyResultCorrection,
  type StudyResultTarget,
} from "@/lib/study-result-command";
import { DatePicker, Field, Modal } from "./kit";

export type { StudyResultTarget } from "@/lib/study-result-command";

export function StudyActivityResult({
  target,
  today,
  onClose,
  onRefresh,
}: {
  target: StudyResultTarget;
  today: string;
  onClose: () => void;
  onRefresh: () => Promise<boolean>;
}) {
  const { run, pending } = useV1();
  const [form, setForm] = useState({
    performedOn: today,
    completedPart:
      target.status === "not_done" ? "" : target.activity.completedPart,
    pendingPart: target.status === "done" ? "" : target.activity.pendingPart,
    note: "",
  });
  const [selectedTasks, setSelectedTasks] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [refreshed, setRefreshed] = useState(false);
  const correction = isStudyResultCorrection(target);
  const action =
    target.status === "done"
      ? "complete"
      : target.status === "not_done"
        ? "reopen"
        : "progress";
  const tasks = eligibleStudyResultTasks(target);
  const valid =
    !!form.performedOn &&
    form.performedOn <= today &&
    (!correction || (!!target.activity.reportId && !!form.note.trim())) &&
    (target.status !== "partial" ||
      (!!form.completedPart.trim() && !!form.pendingPart.trim()));

  const save = async () => {
    if (!valid || pending) return;
    setFailed(false);
    setErrorMessage("");
    const result = await run(
      buildStudyActivityReport(target, form, selectedTasks),
      "Resultado de estudo confirmado.",
      { onError: (error) => setErrorMessage(messageOf(error)) },
    );
    if (result) onClose();
    else setFailed(true);
  };

  return (
    <Modal
      open
      onClose={() => !pending && onClose()}
      kicker="Estudos · Resultado observado"
      title={
        correction
          ? "Corrigir resultado anterior"
          : target.status === "partial"
            ? "Registrar progresso parcial"
            : "Registrar conclusão da atividade"
      }
      footer={
        <div className="c-study-modal-actions">
          <button
            className="c-secondary"
            disabled={pending || refreshing}
            onClick={onClose}
          >
            Cancelar
          </button>
          <button
            className="c-primary"
            disabled={pending || refreshing || !valid}
            onClick={() => void save()}
            data-testid="button-confirm-study-result"
          >
            Confirmar resultado
          </button>
        </div>
      }
    >
      <p className="c-panel-sub">
        {target.activity.title}. Concluir uma atividade registra realização; não
        declara domínio do conteúdo.
      </p>
      {correction && (
        <p className="c-panel-sub">
          A correção preserva o relato anterior no histórico. Explique o motivo
          antes de confirmar.
        </p>
      )}
      {refreshed && (
        <p role="status" className="c-panel-sub">
          Estado atualizado:{" "}
          {target.activity.status === "done"
            ? "concluída"
            : target.activity.status === "partial"
              ? "parcial"
              : "pendente"}
          . Seu texto foi preservado; confira o relato e selecione novamente as
          tarefas antes de confirmar.
        </p>
      )}
      <Field label="Data do resultado">
        <DatePicker
          value={form.performedOn}
          clearable={false}
          onChange={(v) => setForm({ ...form, performedOn: v })}
        />
      </Field>
      {target.status !== "not_done" && (
        <Field
          label={
            target.status === "partial"
              ? "Parte realizada *"
              : "Parte realizada"
          }
        >
          <textarea
            className="c-input"
            value={form.completedPart}
            onChange={(e) =>
              setForm({ ...form, completedPart: e.target.value })
            }
          />
        </Field>
      )}
      {target.status !== "done" && (
        <Field
          label={target.status === "partial" ? "O que falta *" : "O que falta"}
        >
          <textarea
            className="c-input"
            value={form.pendingPart}
            onChange={(e) => setForm({ ...form, pendingPart: e.target.value })}
          />
        </Field>
      )}
      <Field
        label={correction ? "Motivo da correção *" : "Observação / evidência"}
      >
        <textarea
          className="c-input"
          value={form.note}
          onChange={(e) => setForm({ ...form, note: e.target.value })}
        />
      </Field>
      {tasks.length > 0 && (
        <fieldset
          style={{
            border: "1px solid var(--line)",
            padding: 12,
            borderRadius: 8,
          }}
        >
          <legend>Tarefas vinculadas</legend>
          <p className="c-panel-sub">
            Selecione apenas as tarefas cujo estado também deve mudar.
            Checklists e dependências continuam sendo verificados.
          </p>
          {tasks.map((task) => (
            <label
              key={task.id}
              style={{
                display: "flex",
                gap: 8,
                alignItems: "center",
                marginTop: 8,
              }}
            >
              <input
                type="checkbox"
                checked={selectedTasks.includes(task.id)}
                onChange={(e) =>
                  setSelectedTasks((ids) =>
                    e.target.checked
                      ? [...ids, task.id]
                      : ids.filter((id) => id !== task.id),
                  )
                }
              />
              {action === "complete"
                ? "Concluir"
                : action === "reopen"
                  ? "Reabrir"
                  : "Registrar progresso em"}{" "}
              “{task.title}”
            </label>
          ))}
        </fieldset>
      )}
      {failed && (
        <div role="alert" data-testid="study-result-error">
          <p>{errorMessage || "O resultado não foi confirmado."}</p>
          <p className="c-item-sub">
            Seus campos foram preservados. Em caso de conflito, atualize o
            estado e revise antes de reenviar.
          </p>
          <button
            className="c-secondary"
            disabled={pending || refreshing}
            onClick={async () => {
              setRefreshing(true);
              try {
                if (await onRefresh()) {
                  setSelectedTasks([]);
                  setFailed(false);
                  setRefreshed(true);
                }
              } finally {
                setRefreshing(false);
              }
            }}
          >
            Atualizar sem apagar texto
          </button>
        </div>
      )}
    </Modal>
  );
}
