import { useState } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import {
  Alert,
  AlertDescription,
} from "@workspace/imperador-design-system/components/ui/alert";
import { Button } from "@workspace/imperador-design-system/components/ui/button";
import { Textarea } from "@workspace/imperador-design-system/components/ui/textarea";
import { useV1 } from "@/lib/v1-context";
import { messageOf } from "@/lib/v1-api";
import {
  buildStudyActivityReport,
  eligibleStudyResultTasks,
  isStudyResultCorrection,
  type StudyResultTarget,
} from "@/lib/study-result-command";
import { Checkbox, DatePicker, Field, Modal } from "./kit";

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
        <div className="flex w-full flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={pending || refreshing}
            onClick={onClose}
          >
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={pending || refreshing || !valid}
            onClick={() => void save()}
            data-testid="button-confirm-study-result"
          >
            Confirmar resultado
          </Button>
        </div>
      }
    >
      <p className="text-xs leading-relaxed text-muted-foreground">
        <strong className="font-medium text-foreground">
          {target.activity.title}
        </strong>
        . Concluir uma atividade registra realização; não declara domínio do
        conteúdo.
      </p>
      {correction && (
        <Alert className="border-chart-3/30 bg-chart-3/10 text-foreground">
          <AlertDescription className="text-xs leading-relaxed">
            A correção preserva o relato anterior no histórico. Explique o
            motivo antes de confirmar.
          </AlertDescription>
        </Alert>
      )}
      {refreshed && (
        <Alert
          role="status"
          className="border-chart-2/30 bg-chart-2/10 text-foreground"
        >
          <AlertDescription className="text-xs leading-relaxed">
            Estado atualizado:{" "}
            {target.activity.status === "done"
              ? "concluída"
              : target.activity.status === "partial"
                ? "parcial"
                : "pendente"}
            . Seu texto foi preservado; confira o relato e selecione novamente
            as tarefas antes de confirmar.
          </AlertDescription>
        </Alert>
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
          <Textarea
            className="min-h-[84px]"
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
          <Textarea
            className="min-h-[84px]"
            value={form.pendingPart}
            onChange={(e) => setForm({ ...form, pendingPart: e.target.value })}
          />
        </Field>
      )}
      <Field
        label={correction ? "Motivo da correção *" : "Observação / evidência"}
      >
        <Textarea
          className="min-h-[84px]"
          value={form.note}
          onChange={(e) => setForm({ ...form, note: e.target.value })}
        />
      </Field>
      {tasks.length > 0 && (
        <fieldset className="grid gap-2.5 rounded-lg border border-border bg-muted/30 p-3.5">
          <legend className="px-1 font-mono text-[10px] font-medium uppercase tracking-[0.09em] text-muted-foreground">
            Tarefas vinculadas
          </legend>
          <p className="text-xs text-muted-foreground">
            Selecione apenas as tarefas cujo estado também deve mudar.
            Checklists e dependências continuam sendo verificados.
          </p>
          <div className="grid gap-2">
            {tasks.map((task) => (
              <Checkbox
                key={task.id}
                checked={selectedTasks.includes(task.id)}
                onChange={(checked) =>
                  setSelectedTasks((ids) =>
                    checked
                      ? [...ids, task.id]
                      : ids.filter((id) => id !== task.id),
                  )
                }
                label={`${
                  action === "complete"
                    ? "Concluir"
                    : action === "reopen"
                      ? "Reabrir"
                      : "Registrar progresso em"
                } “${task.title}”`}
              />
            ))}
          </div>
        </fieldset>
      )}
      {failed && (
        <Alert
          variant="destructive"
          role="alert"
          data-testid="study-result-error"
          className="grid gap-2 border-destructive/40 bg-destructive/10"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <AlertDescription className="grid gap-1 text-xs text-foreground">
              <p className="font-medium">
                {errorMessage || "O resultado não foi confirmado."}
              </p>
              <p className="text-muted-foreground">
                Seus campos foram preservados. Em caso de conflito, atualize o
                estado e revise antes de reenviar.
              </p>
            </AlertDescription>
          </div>
          <div>
            <Button
              type="button"
              variant="outline"
              size="sm"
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
              <RefreshCw className="h-3.5 w-3.5" />
              Atualizar sem apagar texto
            </Button>
          </div>
        </Alert>
      )}
    </Modal>
  );
}
