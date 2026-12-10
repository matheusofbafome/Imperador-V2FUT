import { useRef, useState, type FormEvent } from 'react';
import type { Task, TaskBatchPatch, TaskPriority } from '@imperador/contracts';
import { parseCivilDate } from '@imperador/domain';
import {
  Button,
  DialogModal,
  SelectField,
  TextAreaField,
  TextField,
} from '@imperador/interface-engine/controls';
import { SectionHeader, Surface } from '@imperador/interface-engine/primitives';
import { useApp } from './state';
import { messageOf } from './api';
import { useDraftGuard } from './ui';
import { priorityLabels } from './TaskPlanning';

const batchStatusLabels = {
  inbox: 'Entrada',
  open: 'A fazer',
  waiting: 'Aguardando',
  cancelled: 'Cancelada',
  completed: 'Concluída',
} as const;

export function TaskBatches({
  tasks,
  selected,
  onClear,
}: {
  tasks: Task[];
  selected: Set<string>;
  onClear(): void;
}) {
  const { state, scope, save, busy, pending, blocked } = useApp();
  const [kind, setKind] = useState<
      'status' | 'priority' | 'date' | 'due' | 'archive' | 'restore' | 'move'
    >('priority'),
    [projectId, setProjectId] = useState<string>(''),
    [priority, setPriority] = useState<TaskPriority>('normal'),
    [status, setStatus] = useState<NonNullable<TaskBatchPatch['status']>>('open'),
    [reason, setReason] = useState(''),
    [date, setDate] = useState('');
  const [preview, setPreview] = useState<{
      items: Array<{ taskId: string; expectedVersion: number; title: string }>;
      patch: TaskBatchPatch;
    } | null>(null),
    [error, setError] = useState('');
  const undoRef = useRef<HTMLButtonElement>(null);
  const selectedTasks = state!.tasks.filter((task) => selected.has(task.id));
  const stale = Boolean(
    preview?.items.some(
      (item) =>
        state!.tasks.find((task) => task.id === item.taskId)?.version !== item.expectedVersion,
    ),
  );
  const lastBatch = [...(state!.batches ?? [])]
    .filter((batch) => !batch.undoneAt)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const { confirmLeave } = useDraftGuard(Boolean(reason || date));
  const lastReport = [...(state!.batches ?? [])]
    .filter((batch) => batch.undoneAt && batch.undoReport)
    .sort((a, b) => b.undoneAt!.localeCompare(a.undoneAt!))[0]?.undoReport;
  const hidden = selectedTasks.filter((task) => !tasks.some((item) => item.id === task.id)).length;
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    try {
      const raw = date.trim();
      const civil = () =>
        parseCivilDate(
          /^\d{2}\/\d{2}\/\d{4}$/.test(raw) ? raw.split('/').reverse().join('-') : raw || null,
        );
      const patch: TaskBatchPatch =
        kind === 'priority'
          ? { priority }
          : kind === 'status'
            ? { status, ...(status === 'waiting' ? { waitingReason: reason } : {}) }
            : kind === 'archive'
              ? { archived: true }
              : kind === 'restore'
                ? { archived: false }
                : kind === 'move'
                  ? { projectId: projectId || null }
                  : kind === 'due'
                    ? { dueDate: civil() }
                    : { plannedDate: civil() };
      setPreview({
        items: selectedTasks.map((task) => ({
          taskId: task.id,
          expectedVersion: task.version,
          title: task.title,
        })),
        patch,
      });
    } catch (problem) {
      setError(messageOf(problem));
    }
  }
  async function apply() {
    if (!preview) return;
    setError('');
    try {
      const result = await save(
        {
          type: 'task.batch',
          scope,
          items: preview.items.map(({ taskId, expectedVersion }) => ({ taskId, expectedVersion })),
          patch: preview.patch,
        },
        '/tarefas',
      );
      if (result) {
        setPreview(null);
        setReason('');
        setDate('');
        onClear();
        requestAnimationFrame(() => undoRef.current?.focus());
      }
    } catch (problem) {
      setError(messageOf(problem));
    }
  }
  async function undo() {
    if (!lastBatch) return;
    setError('');
    try {
      await save(
        {
          type: 'task.batch.undo',
          scope,
          batchId: lastBatch.id,
          expectedVersion: lastBatch.version,
        },
        '/tarefas',
      );
    } catch (problem) {
      setError(messageOf(problem));
    }
  }
  return (
    <>
      {confirmLeave}
      {lastBatch && (
        <div className="actions">
          <Button
            ref={undoRef}
            variant="text"
            size="compact"
            disabled={blocked({ type: 'task.batch.undo', scope, batchId: lastBatch.id })}
            onClick={() => void undo()}
          >
            Desfazer última alteração em lote
          </Button>
        </div>
      )}
      {lastReport && lastReport.skipped.length > 0 && (
        <p role="status">
          Desfeito em parte: {lastReport.skipped.length} alteração(ões) feitas depois do lote foram
          preservadas.
        </p>
      )}
      {selected.size > 0 && (
        <Surface>
          <SectionHeader
            title={`${selected.size} tarefas selecionadas`}
            description={hidden ? `${hidden} fora do filtro atual.` : undefined}
            actions={
              <Button variant="text" size="compact" onClick={onClear}>
                Limpar seleção
              </Button>
            }
          />
          <form className="record-form" data-dirty={Boolean(reason || date)} onSubmit={submit}>
            <fieldset disabled={blocked({ type: 'task.batch', scope })}>
              <legend className="engine-sr-only">Alteração em lote</legend>
              <div className="task-plan-row">
                <label>
                  Alterar
                  <SelectField
                    aria-label="Alteração em lote"
                    value={kind}
                    onValueChange={(value) => setKind(value as typeof kind)}
                    options={[
                      { value: 'priority', label: 'Prioridade' },
                      { value: 'status', label: 'Situação' },
                      { value: 'date', label: 'Dia planejado' },
                      { value: 'due', label: 'Prazo' },
                      { value: 'move', label: 'Projeto' },
                      { value: 'archive', label: 'Arquivar' },
                      { value: 'restore', label: 'Restaurar' },
                    ]}
                  />
                </label>
                {kind === 'priority' ? (
                  <label>
                    Nova prioridade
                    <SelectField
                      aria-label="Nova prioridade"
                      value={priority}
                      onValueChange={(value) => setPriority(value as TaskPriority)}
                      options={Object.entries(priorityLabels).map(([value, label]) => ({
                        value,
                        label,
                      }))}
                    />
                  </label>
                ) : kind === 'status' ? (
                  <label>
                    Nova situação
                    <SelectField
                      aria-label="Nova situação"
                      value={status}
                      onValueChange={(value) => setStatus(value as typeof status)}
                      options={[
                        { value: 'inbox', label: 'Entrada' },
                        { value: 'open', label: 'A fazer' },
                        { value: 'waiting', label: 'Aguardando' },
                        { value: 'cancelled', label: 'Cancelada' },
                        { value: 'completed', label: 'Concluída' },
                      ]}
                    />
                  </label>
                ) : kind === 'archive' || kind === 'restore' ? null : kind === 'move' ? (
                  <label>
                    Projeto de destino
                    <SelectField
                      aria-label="Projeto de destino"
                      value={projectId}
                      onValueChange={setProjectId}
                      options={[
                        { value: '', label: 'Sem projeto (tarefa avulsa)' },
                        ...state!.projects
                          .filter((project) => !project.archivedAt)
                          .map((project) => ({ value: project.id, label: project.name })),
                      ]}
                    />
                  </label>
                ) : (
                  <label>
                    {kind === 'due' ? 'Novo prazo (vazio limpa)' : 'Novo dia planejado'}
                    <TextField
                      aria-label={kind === 'due' ? 'Novo prazo' : 'Novo dia planejado'}
                      maxLength={10}
                      value={date}
                      onChange={(event) => setDate(event.target.value)}
                      placeholder="dd/mm/aaaa"
                    />
                  </label>
                )}
              </div>
              {kind === 'status' && status === 'waiting' && (
                <>
                  <label htmlFor="batch-waiting">Motivo da espera para estas tarefas</label>
                  <TextAreaField
                    id="batch-waiting"
                    required
                    maxLength={1000}
                    rows={3}
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                  />
                </>
              )}
              {error && (
                <p className="error" role="alert">
                  {error}
                </p>
              )}
              <div className="form-actions">
                <Button
                  variant="primary"
                  type="submit"
                  disabled={selectedTasks.length !== selected.size || selected.size > 100}
                >
                  Revisar lote
                </Button>
              </div>
            </fieldset>
          </form>
        </Surface>
      )}
      {selected.size === 0 && error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <DialogModal
        open={Boolean(preview)}
        onOpenChange={(open) => {
          if (!open) setPreview(null);
        }}
        title="Revisar alteração em lote"
        description="Todas as alterações são aplicadas juntas. Desfazer reverte só os campos alterados pelo lote e preserva mudanças feitas depois."
        dismissible={!busy}
      >
        {preview && (
          <>
            <p>
              {kind === 'priority'
                ? `Prioridade: ${priorityLabels[preview.patch.priority!]}`
                : kind === 'status'
                  ? `Situação: ${batchStatusLabels[preview.patch.status!]}`
                  : kind === 'archive'
                    ? 'Arquivar as tarefas'
                    : kind === 'restore'
                      ? 'Restaurar as tarefas'
                      : kind === 'move'
                        ? `Mover para: ${state!.projects.find((project) => project.id === preview.patch.projectId)?.name ?? 'tarefa avulsa'}`
                        : kind === 'due'
                          ? `Prazo: ${preview.patch.dueDate?.split('-').reverse().join('/') ?? 'sem prazo'}`
                          : `Dia planejado: ${preview.patch.plannedDate?.split('-').reverse().join('/') ?? 'sem dia'}`}
            </p>
            <ul>
              {preview.items.map((item) => (
                <li key={item.taskId}>{item.title}</li>
              ))}
            </ul>
            {stale && (
              <p role="alert">Uma tarefa mudou. Volte e revise o lote com as versões atuais.</p>
            )}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <div className="actions">
              <Button
                variant="primary"
                disabled={blocked({ type: 'task.batch', scope }) || stale}
                onClick={() => void apply()}
              >
                Aplicar lote
              </Button>
              <Button disabled={busy} onClick={() => setPreview(null)}>
                Voltar ao lote
              </Button>
            </div>
          </>
        )}
      </DialogModal>
    </>
  );
}
