import { useRef, useState } from 'react';
import type { Task, TaskPriority, TaskStatus } from '@imperador/contracts';
import { Button, DialogModal, Disclosure, SelectField, TextField } from '@imperador/interface-engine/controls';
import { priorityLabels } from './TaskPlanning';
import { statusLabels } from './ui';
import { addCivilDays, boardStatuses } from './kanban-moves';
import { civilToday } from './settings/preferences';

/** Ações do cartão: tudo chama `run`, que traduz o gesto em comando de domínio (kanban-moves). */
export interface KanbanActions {
  setStatus(task: Task, status: TaskStatus): void;
  setPriority(task: Task, priority: TaskPriority): void;
  reschedule(task: Task, date: string | null): void;
  step(task: Task, delta: -1 | 1): void;
  edit(task: Task): void;
}

export function KanbanCardTools({
  task,
  actions,
  locked,
}: {
  task: Task;
  actions: KanbanActions;
  locked: boolean;
}) {
  const today = civilToday();
  const day = (offset: number) => addCivilDays(today, offset);
  return (
    <Disclosure label="Mais ações do cartão">
      <div className="kanban-tools">
        <label>
          Mover para
          <SelectField
            aria-label={`Mover ${task.title} para`}
            size="compact"
            value={task.status}
            disabled={locked}
            onValueChange={(value) => actions.setStatus(task, value as TaskStatus)}
            options={boardStatuses.map((status) => ({
              value: status,
              label: status === 'completed' ? 'Concluídas' : statusLabels[status],
            }))}
          />
        </label>
        <label>
          Prioridade
          <SelectField
            aria-label={`Prioridade de ${task.title}`}
            size="compact"
            value={task.priority}
            disabled={locked}
            onValueChange={(value) => actions.setPriority(task, value as TaskPriority)}
            options={Object.entries(priorityLabels).map(([value, label]) => ({ value, label }))}
          />
        </label>
        <div className="kanban-tools-row" role="group" aria-label={`Reagendar ${task.title}`}>
          <Button size="compact" variant="text" disabled={locked} onClick={() => actions.reschedule(task, day(0))}>
            Hoje
          </Button>
          <Button size="compact" variant="text" disabled={locked} onClick={() => actions.reschedule(task, day(1))}>
            Amanhã
          </Button>
          <Button size="compact" variant="text" disabled={locked} onClick={() => actions.reschedule(task, day(7))}>
            Em 7 dias
          </Button>
          <Button
            size="compact"
            variant="text"
            disabled={locked || !task.plannedDate}
            onClick={() => actions.reschedule(task, null)}
          >
            Sem dia
          </Button>
        </div>
        <div className="kanban-tools-row">
          <Button
            size="compact"
            variant="text"
            aria-label={`Subir ${task.title}`}
            disabled={locked}
            onClick={() => actions.step(task, -1)}
          >
            Subir
          </Button>
          <Button
            size="compact"
            variant="text"
            aria-label={`Descer ${task.title}`}
            disabled={locked}
            onClick={() => actions.step(task, 1)}
          >
            Descer
          </Button>
          <Button
            size="compact"
            variant="text"
            aria-label={`Editar título de ${task.title}`}
            disabled={locked}
            onClick={() => actions.edit(task)}
          >
            Editar título
          </Button>
        </div>
      </div>
    </Disclosure>
  );
}

export function InlineTitleEditor({
  value,
  onSave,
  onCancel,
  disabled,
}: {
  value: string;
  onSave(title: string): void;
  onCancel(): void;
  disabled: boolean;
}) {
  const [title, setTitle] = useState(value);
  return (
    <form
      className="kanban-inline-edit"
      onSubmit={(event) => {
        event.preventDefault();
        onSave(title);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          onCancel();
        }
      }}
    >
      <TextField
        aria-label="Título da tarefa"
        value={title}
        maxLength={200}
        autoFocus
        size="compact"
        onChange={(event) => setTitle(event.target.value)}
      />
      <Button type="submit" size="compact" variant="primary" disabled={disabled}>
        Salvar
      </Button>
      <Button type="button" size="compact" variant="text" onClick={onCancel}>
        Cancelar
      </Button>
    </form>
  );
}

export function WaitingReasonDialog({
  task,
  busy,
  onConfirm,
  onClose,
}: {
  task: Task;
  busy: boolean;
  onConfirm(reason: string): void;
  onClose(): void;
}) {
  const field = useRef<HTMLInputElement>(null);
  const [reason, setReason] = useState('');
  return (
    <DialogModal
      open
      title="Aguardando quê?"
      description={task.title}
      dismissible={!busy}
      initialFocusRef={field}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <form
        className="record-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (reason.trim()) onConfirm(reason.trim());
        }}
      >
        <label htmlFor="kanban-waiting-reason">Motivo da espera</label>
        <TextField
          id="kanban-waiting-reason"
          ref={field}
          value={reason}
          maxLength={500}
          onChange={(event) => setReason(event.target.value)}
          placeholder="Ex.: retorno de alguém, documento, decisão"
        />
        <div className="form-actions">
          <Button type="submit" variant="primary" disabled={busy || !reason.trim()}>
            Mover para Aguardando
          </Button>
          <Button type="button" variant="text" disabled={busy} onClick={onClose}>
            Cancelar
          </Button>
        </div>
      </form>
    </DialogModal>
  );
}
