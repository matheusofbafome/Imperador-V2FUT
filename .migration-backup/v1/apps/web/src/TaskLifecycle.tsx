import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { RoutineConflicts, Task, TaskDetails, TaskDueKind } from '@imperador/contracts';
import { parseCivilDate } from '@imperador/domain';
import {
  Button,
  CheckboxField,
  DialogModal,
  SelectField,
  TextAreaField,
  TextField,
} from '@imperador/interface-engine/controls';
import { SectionHeader, Surface } from '@imperador/interface-engine/primitives';
import { useApp } from './state';
import { messageOf } from './api';
import { PageTitle, Status, useDraftGuard } from './ui';
import { civilLabel } from './TaskPlanning';
import { useEnvironmentRead } from './environment-ui';

export const taskArchived = (
  task: Task,
  projects: Array<{ id: string; archivedAt?: string | null }>,
) =>
  Boolean(task.archivedAt || projects.find((project) => project.id === task.projectId)?.archivedAt);
export const taskReadOnly = (
  task: Task,
  projects: Array<{ id: string; archivedAt?: string | null; lifecycle?: string }>,
) =>
  taskArchived(task, projects) ||
  projects.find((project) => project.id === task.projectId)?.lifecycle === 'completed';
export const dueKindLabels: Record<TaskDueKind, string> = {
  unspecified: 'Não classificado',
  target: 'Meta pessoal',
  external: 'Prazo externo',
};

export function TaskLifecycle() {
  const { id } = useParams();
  const { state } = useApp();
  const [initial] = useState(() => state!.tasks.find((task) => task.id === id));
  return initial ? (
    <TaskCycleForm initial={initial} />
  ) : (
    <PageTitle eyebrow="Tarefas" title="Tarefa indisponível" />
  );
}
type CycleAction = 'inbox' | 'open' | 'in_progress' | 'waiting' | 'cancelled' | 'archive' | 'restore';
function TaskCycleForm({ initial }: { initial: Task }) {
  const { state, scope, save, busy, pending, blocked } = useApp();
  const navigate = useNavigate();
  const command = pending?.request.command;
  const recovery =
    command &&
    'taskId' in command &&
    command.taskId === initial.id &&
    ['task.state', 'task.archive', 'task.restore'].includes(command.type)
      ? command
      : null;
  const [action, setAction] = useState<CycleAction>(
    recovery?.type === 'task.state'
      ? recovery.status
      : recovery?.type === 'task.archive'
        ? 'archive'
        : initial.archivedAt
          ? 'restore'
          : initial.status === 'completed' ||
              state!.projects.find((project) => project.id === initial.projectId)?.lifecycle ===
                'completed'
            ? 'archive'
            : 'open',
  );
  const [reason, setReason] = useState(
    recovery?.type === 'task.state' ? recovery.waitingReason : (initial.waitingReason ?? ''),
  );
  const [version, setVersion] = useState(
    recovery && 'expectedVersion' in recovery ? recovery.expectedVersion : initial.version,
  );
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const current = state!.tasks.find((task) => task.id === initial.id);
  const parentArchived = Boolean(
    state!.projects.find((project) => project.id === current?.projectId)?.archivedAt,
  );
  const parentCompleted =
    state!.projects.find((project) => project.id === current?.projectId)?.lifecycle === 'completed';
  const stale = Boolean(current && current.version !== version);
  const { release, confirmLeave } = useDraftGuard(reason !== (initial.waitingReason ?? ''));
  const blockedOnTask = blocked({ type: 'task.state', scope, taskId: initial.id });
  const disabled =
    blockedOnTask ||
    !current ||
    stale ||
    parentArchived ||
    (parentCompleted && action !== 'archive');
  async function perform() {
    setError('');
    try {
      const target = { scope, taskId: initial.id, expectedVersion: version };
      const result = await save(
        action === 'archive' || action === 'restore'
          ? { type: action === 'archive' ? 'task.archive' : 'task.restore', ...target }
          : {
              type: 'task.state',
              ...target,
              status: action,
              waitingReason: action === 'waiting' ? reason : '',
            },
        `/tarefas/${initial.id}`,
      );
      if (result) {
        release();
        navigate(`/tarefas/${initial.id}`);
      }
    } catch (problem) {
      setError(messageOf(problem));
      setConfirm(false);
    }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (disabled) return;
    if (action === 'archive' || action === 'cancelled') setConfirm(true);
    else void perform();
  }
  return (
    <>
      {confirmLeave}
      <PageTitle eyebrow="Tarefas / Situação" title={current?.title ?? initial.title} />
      <Surface>
        <SectionHeader
          title="Situação da tarefa"
          actions={<Status value={current?.status ?? initial.status} />}
        />
        <form
          className="record-form"
          data-dirty={reason !== (initial.waitingReason ?? '')}
          onSubmit={submit}
        >
          {stale && (
            <div className="management-review" role="alert">
              <p>A tarefa mudou. Revise a situação atual antes de aplicar sua escolha.</p>
              <Button
                onClick={() => {
                  setVersion(current!.version);
                  setAction((previous) =>
                    current!.archivedAt
                      ? 'restore'
                      : current!.status === 'completed' || parentCompleted
                        ? 'archive'
                        : previous === 'restore'
                          ? 'open'
                          : previous,
                  );
                  setError('');
                }}
              >
                Revisar versão atual
              </Button>
            </div>
          )}
          {parentArchived && <p role="alert">Restaure o projeto antes de alterar suas tarefas.</p>}
          {parentCompleted && (
            <p className="field-help">
              O projeto está concluído.{' '}
              <Link to={`/projetos/${current?.projectId}/ciclo`}>
                Reabrir projeto para retomar a execução
              </Link>
              .
            </p>
          )}
          {!current && <p role="alert">A tarefa foi removida. O rascunho permanece disponível.</p>}
          <fieldset disabled={blockedOnTask || !current || parentArchived}>
            <legend className="engine-sr-only">Alteração de situação</legend>
            <label htmlFor="task-cycle-action">Mover para</label>
            <SelectField
              id="task-cycle-action"
              aria-label="Mover para"
              value={action}
              onValueChange={(value) => setAction(value as CycleAction)}
              options={
                current?.archivedAt
                  ? [{ value: 'restore', label: 'Restaurar tarefa' }]
                  : [
                      ...(current?.status !== 'completed' && !parentCompleted
                        ? [
                            { value: 'inbox', label: 'Entrada' },
                            { value: 'open', label: 'A fazer' },
                            { value: 'waiting', label: 'Aguardando' },
                            { value: 'cancelled', label: 'Cancelar tarefa' },
                          ]
                        : []),
                      { value: 'archive', label: 'Arquivar tarefa' },
                    ]
              }
            />
            {action === 'waiting' && (
              <>
                <label htmlFor="task-waiting-reason">O que falta para continuar?</label>
                <TextAreaField
                  id="task-waiting-reason"
                  required
                  rows={3}
                  maxLength={1000}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                />
              </>
            )}
            <p className="field-help">
              Arquivar suspende alterações. Restaurar conserva a situação e o histórico; não
              registra execução.
            </p>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <div className="form-actions">
              <Button variant="primary" type="submit" disabled={disabled}>
                Aplicar situação
              </Button>
              <Button asChild variant="text">
                <Link to={`/tarefas/${initial.id}`}>Voltar à tarefa</Link>
              </Button>
            </div>
          </fieldset>
        </form>
      </Surface>
      <DialogModal
        open={confirm}
        onOpenChange={setConfirm}
        dismissible={!busy}
        title={action === 'archive' ? 'Arquivar tarefa?' : 'Cancelar tarefa?'}
        description="A tarefa e seu histórico serão preservados. Esta alteração não equivale à conclusão."
      >
        {stale && <p role="alert">A tarefa mudou. Feche e revise a versão atual.</p>}
        <div className="actions">
          <Button variant="primary" disabled={disabled} onClick={() => void perform()}>
            Confirmar alteração
          </Button>
          <Button disabled={busy} onClick={() => setConfirm(false)}>
            Voltar
          </Button>
        </div>
      </DialogModal>
    </>
  );
}

type TimingDraft = Omit<TaskDetails, 'waitingReason' | 'archivedAt'>;
const timingDraft = (task: Partial<TimingDraft>): TimingDraft => ({
  dueKind: task.dueKind ?? 'unspecified',
  dueSource: task.dueSource ?? '',
  dueTime: task.dueTime ?? null,
  plannedDate: task.plannedDate ?? null,
  plannedTime: task.plannedTime ?? null,
  planningFlexible: task.planningFlexible ?? false,
  restDayException: task.restDayException ?? '',
});
export function TaskTiming() {
  const { id } = useParams();
  const { state } = useApp();
  const [initial] = useState(() => state!.tasks.find((task) => task.id === id));
  return initial ? (
    <TaskTimingForm initial={initial} />
  ) : (
    <PageTitle eyebrow="Tarefas" title="Tarefa indisponível" />
  );
}
function TaskTimingForm({ initial }: { initial: Task }) {
  const { state, scope, save, busy, pending, blocked } = useApp();
  const navigate = useNavigate();
  const command = pending?.request.command;
  const recovery =
    command?.type === 'task.details' && command.taskId === initial.id ? command : null;
  const [base, setBase] = useState(() => timingDraft(initial));
  const [draft, setDraft] = useState(() => timingDraft(recovery ?? initial));
  const [date, setDate] = useState(draft.plannedDate ? civilLabel(draft.plannedDate) : '');
  const [version, setVersion] = useState(recovery?.expectedVersion ?? initial.version);
  const [error, setError] = useState('');
  const current = state!.tasks.find((task) => task.id === initial.id);
  const stale = Boolean(current && current.version !== version);
  const dirty =
    JSON.stringify(draft) !== JSON.stringify(base) ||
    date !== (base.plannedDate ? civilLabel(base.plannedDate) : '');
  const readOnly = !current || taskReadOnly(current, state!.projects);
  const { release, confirmLeave } = useDraftGuard(dirty);
  const blockedOnTask = blocked({ type: 'task.details', scope, taskId: initial.id });
  function review() {
    if (!current) return;
    const next = timingDraft(current);
    const merged = { ...draft };
    for (const key of Object.keys(next) as Array<keyof TimingDraft>)
      if (draft[key] === base[key]) Object.assign(merged, { [key]: next[key] });
    if (date === (base.plannedDate ? civilLabel(base.plannedDate) : ''))
      setDate(next.plannedDate ? civilLabel(next.plannedDate) : '');
    setDraft(merged);
    setBase(next);
    setVersion(current.version);
    setError('');
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    try {
      const raw = date.trim();
      const plannedDate = parseCivilDate(
        /^\d{2}\/\d{2}\/\d{4}$/.test(raw) ? raw.split('/').reverse().join('-') : raw || null,
      );
      const result = await save(
        {
          type: 'task.details',
          scope,
          taskId: initial.id,
          expectedVersion: version,
          ...draft,
          plannedDate,
        },
        `/tarefas/${initial.id}`,
      );
      if (result) {
        release();
        navigate(`/tarefas/${initial.id}`);
      }
    } catch (problem) {
      setError(messageOf(problem));
    }
  }
  return (
    <>
      {confirmLeave}
      <PageTitle eyebrow="Tarefas / Prazo e horário" title={current?.title ?? initial.title} />
      <Surface>
        <SectionHeader
          title="Prazo e execução planejada"
          description="Horários de Madrid. Planejamento não é registro de tempo realizado."
        />
        <form className="record-form" data-dirty={dirty} onSubmit={submit}>
          {stale && (
            <div className="management-review" role="alert">
              <p>A tarefa mudou. Seus campos editados serão preservados.</p>
              <Button onClick={review}>Revisar versão atual</Button>
            </div>
          )}
          {readOnly && (
            <p role="alert">
              Este registro está arquivado ou indisponível. O rascunho foi preservado.
            </p>
          )}
          <fieldset disabled={blockedOnTask || readOnly}>
            <legend className="engine-sr-only">Semântica do prazo e horário</legend>
            <p className="field-help">
              Prazo: {current?.dueDate ? civilLabel(current.dueDate) : 'Definir'} · Estimativa:{' '}
              {current?.estimateMinutes ? `${current.estimateMinutes} minutos` : 'Não definida'} ·{' '}
              <Link to={`/tarefas/${initial.id}/planejar`}>Alterar prazo ou estimativa</Link>
            </p>
            <label htmlFor="task-due-kind">Natureza do prazo</label>
            <SelectField
              id="task-due-kind"
              value={draft.dueKind}
              onValueChange={(value) => setDraft({ ...draft, dueKind: value as TaskDueKind })}
              options={Object.entries(dueKindLabels).map(([value, label]) => ({ value, label }))}
            />
            <label htmlFor="task-due-source">Fonte do prazo</label>
            <TextField
              id="task-due-source"
              value={draft.dueSource}
              maxLength={2000}
              required={draft.dueKind === 'external'}
              onChange={(event) => setDraft({ ...draft, dueSource: event.target.value })}
              placeholder="Ex.: Edital, mensagem ou decisão pessoal"
            />
            <div className="task-plan-row">
              <label>
                Horário limite
                <TextField
                  aria-label="Horário limite"
                  value={draft.dueTime ?? ''}
                  maxLength={5}
                  placeholder="hh:mm"
                  onChange={(event) => setDraft({ ...draft, dueTime: event.target.value || null })}
                />
              </label>
              <label>
                Dia planejado
                <TextField
                  aria-label="Dia planejado"
                  value={date}
                  maxLength={10}
                  placeholder="dd/mm/aaaa"
                  onChange={(event) => setDate(event.target.value)}
                />
              </label>
              <label>
                Início planejado
                <TextField
                  aria-label="Início planejado"
                  value={draft.plannedTime ?? ''}
                  maxLength={5}
                  placeholder="hh:mm"
                  onChange={(event) =>
                    setDraft({ ...draft, plannedTime: event.target.value || null })
                  }
                />
              </label>
            </div>
            {current && scope === 'pessoal' && <TaskRoutineConflicts task={current} />}
            <CheckboxField
              label="Permitir replanejamento deste horário"
              checked={draft.planningFlexible}
              onCheckedChange={(value) => setDraft({ ...draft, planningFlexible: value === true })}
            />
            <label htmlFor="task-rest-exception">Exceção de descanso · opcional</label>
            <TextAreaField
              id="task-rest-exception"
              rows={2}
              maxLength={1000}
              value={draft.restDayException}
              onChange={(event) => setDraft({ ...draft, restDayException: event.target.value })}
              placeholder="Motivo, somente se escolher executar no fim de semana."
            />
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <div className="form-actions">
              <Button variant="primary" type="submit" disabled={stale}>
                Salvar prazo e horário
              </Button>
              <Button asChild variant="text">
                <Link to={`/tarefas/${initial.id}`}>Voltar à tarefa</Link>
              </Button>
            </div>
          </fieldset>
        </form>
      </Surface>
    </>
  );
}

/** Conflito do horário SALVO com blocos de Rotina previstos (somente âmbito pessoal). */
export function TaskRoutineConflicts({ task }: { task: Task }) {
  const day = task.plannedTime && task.plannedDate ? task.plannedDate : null;
  const read = useEnvironmentRead<RoutineConflicts>(
    day ? `/api/v1/routines/conflicts?scope=pessoal&from=${day}&to=${day}` : null,
  );
  const items = (read.data?.items ?? []).filter((item) => item.taskId === task.id);
  if (!day || !items.length) return null;
  return (
    <p className="field-help" role="status">
      O horário salvo coincide com a Rotina:{' '}
      {items
        .map(
          (item) =>
            `${item.routineTitle} (${item.routineTime}, ${item.routineMinutes} min${item.overlapMinutes ? `, ${item.overlapMinutes} min sobrepostos` : ''})`,
        )
        .join('; ')}
      . <Link to={`/rotina/hoje?data=${day}`}>Ver o dia na Rotina</Link>
    </p>
  );
}
