import { TextAreaField, Button, DialogModal, Disclosure } from '@imperador/interface-engine/controls';
import { useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import type { Task } from '@imperador/contracts';
import { useApp } from './state';
import { messageOf } from './api';
import { taskReadOnly } from './TaskLifecycle';
import { projectPrerequisites } from './execution-context';
import { usePolicy } from './planning/shared';
import { nextWorkingDay, policyToday } from '@imperador/domain';

export function QuickProgress({
  task,
  draft,
  onDraft,
  onClose,
}: {
  task: Task;
  draft: { note: string; version: number };
  onDraft(value: { note: string; version: number }): void;
  onClose(saved?: boolean): void;
}) {
  const { state, scope, save, pending, blocked } = useApp();
  const noteField = useRef<HTMLTextAreaElement>(null);
  const [note, setNote] = useState(draft.note);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(draft.version);
  const current = state?.tasks.find((item) => item.id === task.id);
  const blockedOnTask = blocked({ type: 'task.progress', scope, taskId: task.id });
  const busy = blockedOnTask; // ARQ-01: só esta tarefa espera o próprio salvamento
  const unavailable =
    !current ||
    taskReadOnly(current, state!.projects) ||
    projectPrerequisites(current.projectId, state!).length > 0 ||
    ['completed', 'cancelled', 'waiting'].includes(current.status);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    if (!note.trim()) {
      setError('Conte o que avançou antes de registrar.');
      return;
    }
    try {
      const result = await save({
        type: 'task.progress',
        scope,
        taskId: task.id,
        expectedVersion: version,
        kind: 'progress',
        note,
      });
      if (result) onClose(true);
      else
        setError(
          'O resultado ainda não foi confirmado. Feche este painel e consulte a confirmação no aviso da tela.',
        );
    } catch (error) {
      setError(messageOf(error));
    }
  }
  return (
    <DialogModal
      open
      title="Registrar avanço"
      description={task.title}
      dismissible={!busy}
      initialFocusRef={noteField}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <form className="record-form" onSubmit={submit} aria-busy={busy}>
        <fieldset disabled={blockedOnTask}>
          <legend className="engine-sr-only">Avanço da tarefa</legend>
          <label htmlFor="quick-note">O que avançou?</label>
          <TextAreaField
            id="quick-note"
            ref={noteField}
            value={note}
            onChange={(event) => {
              setNote(event.target.value);
              onDraft({ note: event.target.value, version });
            }}
            maxLength={2000}
            rows={4}
          />
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          {unavailable && (
            <p className="error" role="alert">
              A tarefa mudou de situação ou está indisponível. Seu texto continua disponível para
              copiar.
            </p>
          )}
          {current && current.status !== 'completed' && current.version !== version && (
            <p className="error" role="alert">
              A tarefa mudou. Revise a situação antes de salvar.
              <Button
                type="button"
                variant="text"
                onClick={() => {
                  setVersion(current.version);
                  onDraft({ note, version: current.version });
                }}
              >
                Usar situação atual
              </Button>
            </p>
          )}
          <div className="form-actions">
            <Button
              variant="primary"
              type="submit"
              disabled={unavailable || current?.version !== version}
            >
              Salvar avanço
            </Button>
          </div>
        </fieldset>
      </form>
      <Button type="button" variant="text" disabled={busy} onClick={() => onClose()}>
        Fechar
      </Button>
    </DialogModal>
  );
}
export function TaskQuickActions({
  task,
  onProgress,
  onComplete,
  collapsed = false,
}: {
  task: Task;
  onProgress(task: Task): void;
  onComplete(id: string): void;
  /** Central: recolhe as ações secundárias em um menu, deixando só a ação principal visível. */
  collapsed?: boolean;
}) {
  const { scope, save, busy, pending, state, blocked } = useApp();
  const [error, setError] = useState('');
  const policy = usePolicy().data?.policy ?? null;
  async function postpone() {
    setError('');
    const today = policyToday(policy);
    const base = task.plannedDate && task.plannedDate > today ? task.plannedDate : today;
    try {
      await save({
        type: 'task.details',
        scope,
        taskId: task.id,
        expectedVersion: task.version,
        dueKind: task.dueKind ?? 'unspecified',
        dueSource: task.dueSource ?? '',
        dueTime: task.dueTime ?? null,
        plannedDate: nextWorkingDay(policy, base, { manual: true }),
        plannedTime: task.plannedTime ?? null,
        planningFlexible: task.planningFlexible ?? false,
        restDayException: task.restDayException ?? '',
      });
    } catch (error) {
      setError(messageOf(error));
    }
  }
  async function complete() {
    setError('');
    try {
      const result = await save({
        type: 'task.progress',
        scope,
        taskId: task.id,
        expectedVersion: task.version,
        kind: 'complete',
        note: '',
      });
      if (result) onComplete(task.id);
    } catch (error) {
      setError(messageOf(error));
    }
  }
  const pendingItems = (state?.checklist ?? []).filter(
    (item) => item.taskId === task.id && !item.subtaskId && !item.done,
  ).length;
  async function resolveAndComplete() {
    setError('');
    try {
      const result = await save({
        type: 'task.progress',
        scope,
        taskId: task.id,
        expectedVersion: task.version,
        kind: 'complete',
        note: '',
        resolveChecklist: true,
      });
      if (result) onComplete(task.id);
    } catch (error) {
      setError(messageOf(error));
    }
  }
  async function transition(status: 'open' | 'in_progress' | 'cancelled' | 'reopen') {
    setError('');
    try {
      await save(
        status === 'reopen'
          ? { type: 'task.reopen', scope, taskId: task.id, expectedVersion: task.version }
          : {
              type: 'task.state',
              scope,
              taskId: task.id,
              expectedVersion: task.version,
              status,
              waitingReason: '',
            },
      );
    } catch (error) {
      setError(messageOf(error));
    }
  }
  const prerequisites = projectPrerequisites(task.projectId, state!);
  if (task.status !== 'completed' && prerequisites.length)
    return (
      <Button asChild variant="text" size="compact">
        <Link to={`/projetos/${prerequisites[0].id}`}>Ver pré-requisito</Link>
      </Button>
    );
  if (
    task.status !== 'completed' &&
    (taskReadOnly(task, state!.projects) ||
    task.status === 'waiting')
  )
    return (
      <Button asChild variant="text" size="compact">
        <Link to={`/tarefas/${task.id}/ciclo`}>
          {task.archivedAt
            ? 'Restaurar'
            : task.status === 'waiting'
              ? 'Revisar espera'
              : 'Revisar situação'}
        </Link>
      </Button>
    );
  const locked = blocked({ type: 'task.state', scope, taskId: task.id });
  const inbox = task.status === 'inbox';
  if (task.status === 'completed' || task.status === 'cancelled')
    return (
      <div className="task-row-actions">
        <span className="field-help">{task.status === 'completed' ? 'Concluída' : 'Cancelada'}</span>
        <Button
          type="button"
          variant="text"
          size="compact"
          aria-label={`${task.status === 'completed' ? 'Reabrir' : 'Retomar'} ${task.title}`}
          disabled={locked}
          onClick={() => void transition(task.status === 'completed' ? 'reopen' : 'open')}
        >
          {task.status === 'completed' ? 'Reabrir' : 'Retomar'}
        </Button>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </div>
    );
  if (collapsed)
    return (
      <div className="task-row-actions">
        <Button
          type="button"
          variant="primary"
          size="compact"
          aria-label={`Concluir ${task.title}`}
          disabled={locked}
          onClick={() => void complete()}
        >
          Concluir
        </Button>
        <Disclosure label="Mais">
          <div className="task-row-actions">
            {inbox ? (
              <Button asChild variant="text" size="compact">
                <Link to={`/tarefas/${task.id}/planejar`} aria-label={`Processar ${task.title}`}>
                  Processar
                </Link>
              </Button>
            ) : task.status === 'in_progress' ? (
              <Button
                type="button"
                variant="text"
                size="compact"
                aria-label={`Pausar ${task.title}`}
                disabled={locked}
                onClick={() => void transition('open')}
              >
                Pausar
              </Button>
            ) : (
              <Button
                type="button"
                variant="text"
                size="compact"
                aria-label={`Iniciar ${task.title}`}
                disabled={locked}
                onClick={() => void transition('in_progress')}
              >
                Iniciar
              </Button>
            )}
            <Button
              type="button"
              variant="text"
              size="compact"
              aria-label={`Registrar avanço em ${task.title}`}
              disabled={locked}
              onClick={() => onProgress(task)}
            >
              Registrar avanço
            </Button>
            <Button
              type="button"
              variant="text"
              size="compact"
              aria-label={`Adiar ${task.title} para o próximo dia útil`}
              disabled={locked}
              onClick={() => void postpone()}
            >
              Adiar
            </Button>
            <Button
              type="button"
              variant="text"
              size="compact"
              aria-label={`Cancelar ${task.title}`}
              disabled={locked}
              onClick={() => void transition('cancelled')}
            >
              Cancelar
            </Button>
          </div>
        </Disclosure>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </div>
    );
  return (
    <div className="task-row-actions">
      {inbox && (
        <Button asChild variant="text" size="compact">
          <Link to={`/tarefas/${task.id}/planejar`} aria-label={`Processar ${task.title}`}>
            Processar
          </Link>
        </Button>
      )}
      {task.status === 'in_progress' ? (
        <Button
          type="button"
          variant="text"
          size="compact"
          aria-label={`Pausar ${task.title}`}
          disabled={locked}
          onClick={() => void transition('open')}
        >
          Pausar
        </Button>
      ) : (
        <Button
          type="button"
          variant="text"
          size="compact"
          aria-label={`Iniciar ${task.title}`}
          disabled={locked}
          onClick={() => void transition('in_progress')}
        >
          Iniciar
        </Button>
      )}
      <Button
        type="button"
        variant="text"
        size="compact"
        aria-label={`Registrar avanço em ${task.title}`}
        disabled={locked}
        onClick={() => onProgress(task)}
      >
        Registrar avanço
      </Button>
      <Button
        type="button"
        variant="text"
        size="compact"
        aria-label={`Concluir ${task.title}`}
        disabled={locked}
        onClick={() => {
          void complete();
        }}
      >
        Concluir
      </Button>
      {pendingItems > 0 && (
        <Button
          type="button"
          variant="text"
          size="compact"
          aria-label={`Concluir ${task.title} e resolver ${pendingItems} item(ns) pendente(s)`}
          disabled={locked}
          onClick={() => void resolveAndComplete()}
        >
          Concluir e resolver pendentes
        </Button>
      )}
      <Button
        type="button"
        variant="text"
        size="compact"
        aria-label={`Adiar ${task.title} para o próximo dia útil`}
        disabled={locked}
        onClick={() => void postpone()}
      >
        Adiar
      </Button>
      <Button
        type="button"
        variant="text"
        size="compact"
        aria-label={`Cancelar ${task.title}`}
        disabled={locked}
        onClick={() => void transition('cancelled')}
      >
        Cancelar
      </Button>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </div>
  );
}
