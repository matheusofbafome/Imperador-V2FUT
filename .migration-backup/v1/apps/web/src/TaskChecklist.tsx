import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type { Task } from '@imperador/contracts';
import { parseCivilDate } from '@imperador/domain';
import {
  Button,
  CheckboxField,
  DialogModal,
  Disclosure,
  TextField,
} from '@imperador/interface-engine/controls';
import { SectionHeader, Surface } from '@imperador/interface-engine/primitives';
import { useApp } from './state';
import { messageOf } from './api';
import { PageTitle, useDraftGuard } from './ui';
import { taskReadOnly } from './TaskLifecycle';

export function TaskChecklist({ task }: { task: Task }) {
  const { state } = useApp();
  const items = (state!.checklist ?? [])
    .filter((item) => item.taskId === task.id)
    .sort((a, b) => a.position - b.position);
  return (
    <Surface>
      <Disclosure label={`Checklist · ${items.length}`}>
        <SectionHeader
          title="Passos da tarefa"
          actions={
            !taskReadOnly(task, state!.projects) &&
            task.status !== 'completed' &&
            task.status !== 'cancelled' ? (
              <Button asChild size="compact" variant="text">
                <Link to={`/tarefas/${task.id}/checklist`}>Adicionar item</Link>
              </Button>
            ) : undefined
          }
        />
        {items.length ? (
          <ul className="task-relations">
            {items.map((item) => (
              <li key={item.id}>
                <span>
                  {item.subtaskId ? (
                    <Link to={`/tarefas/${item.subtaskId}`}>{item.text}</Link>
                  ) : (
                    <Link to={`/tarefas/${task.id}/checklist?item=${item.id}`}>{item.text}</Link>
                  )}
                  {item.required && !item.subtaskId && <span className="field-help"> · necessário</span>}
                </span>
                <span className="field-help">
                  {item.subtaskId
                    ? state!.tasks.find((task) => task.id === item.subtaskId)?.status ===
                      'cancelled'
                      ? 'Subtarefa cancelada'
                      : state!.tasks.find((task) => task.id === item.subtaskId)?.status ===
                          'completed'
                        ? 'Subtarefa concluída'
                        : 'Subtarefa vinculada'
                    : item.done
                      ? 'Concluído'
                      : 'Pendente'}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="field-help">Nenhum passo adicionado.</p>
        )}
      </Disclosure>
    </Surface>
  );
}
export function TaskChecklistEditor() {
  const { id } = useParams();
  const { state } = useApp();
  const [initial] = useState(() => state!.tasks.find((task) => task.id === id));
  return initial ? (
    <ChecklistForm initial={initial} />
  ) : (
    <PageTitle eyebrow="Tarefas / Checklist" title="Tarefa indisponível" />
  );
}
function ChecklistForm({ initial }: { initial: Task }) {
  const { state, scope, save, busy, pending, blocked } = useApp();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const itemId = params.get('item');
  const command = pending?.request.command;
  const recovery =
    command &&
    'taskId' in command &&
    command.taskId === initial.id &&
    command.type.startsWith('checklist.')
      ? command
      : null;
  const [item] = useState(() =>
    state!.checklist?.find((item) => item.id === itemId && item.taskId === initial.id),
  );
  const [base, setBase] = useState({
    text: item?.text ?? '',
    done: item?.done ?? false,
    required: item?.required ?? false,
  });
  const [required, setRequired] = useState(
    recovery && 'required' in recovery && recovery.required !== undefined
      ? recovery.required
      : base.required,
  );
  const [text, setText] = useState(recovery && 'text' in recovery ? recovery.text : base.text);
  const [done, setDone] = useState(
    recovery?.type === 'checklist.update' ? recovery.done : base.done,
  );
  const [due, setDue] = useState(
    recovery?.type === 'checklist.convert' && recovery.dueDate
      ? recovery.dueDate.split('-').reverse().join('/')
      : '',
  );
  const [converting, setConverting] = useState(recovery?.type === 'checklist.convert');
  const [deleting, setDeleting] = useState(false);
  const [version, setVersion] = useState(
    recovery && 'expectedVersion' in recovery ? recovery.expectedVersion : initial.version,
  );
  const [error, setError] = useState('');
  const current = state!.tasks.find((task) => task.id === initial.id);
  const currentItem = (state!.checklist ?? []).find((value) => value.id === item?.id);
  const removed = !current || Boolean(itemId && !currentItem);
  const stale = Boolean(current && current.version !== version);
  const readOnly =
    removed ||
    (current
      ? taskReadOnly(current, state!.projects) ||
        ['completed', 'cancelled'].includes(current.status)
      : true) ||
    Boolean(currentItem?.subtaskId);
  const dirty =
    text !== base.text || done !== base.done || required !== base.required || Boolean(due);
  const { release, confirmLeave } = useDraftGuard(dirty);
  const target = { scope, taskId: initial.id, expectedVersion: version };
  const blockedOnTask = blocked({ type: 'checklist.update', scope, taskId: initial.id });
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    try {
      const date = due.trim();
      const result = await save(
        converting && item
          ? {
              type: 'checklist.convert',
              ...target,
              itemId: item.id,
              // TAR-07: o prazo da subtarefa é opcional.
              dueDate: date
                ? parseCivilDate(
                    /^\d{2}\/\d{2}\/\d{4}$/.test(date) ? date.split('/').reverse().join('-') : date,
                  )
                : null,
            }
          : item
            ? { type: 'checklist.update', ...target, itemId: item.id, text, done, required }
            : { type: 'checklist.create', ...target, text, required },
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
  async function remove() {
    if (!item) return;
    try {
      const result = await save(
        { type: 'checklist.delete', ...target, itemId: item.id },
        `/tarefas/${initial.id}`,
      );
      if (result) {
        release();
        navigate(`/tarefas/${initial.id}`);
      }
    } catch (problem) {
      setError(messageOf(problem));
      setDeleting(false);
    }
  }
  function review() {
    if (!current) return;
    const next = {
      text: currentItem?.text ?? '',
      done: currentItem?.done ?? false,
      required: currentItem?.required ?? false,
    };
    if (text === base.text) setText(next.text);
    if (done === base.done) setDone(next.done);
    if (required === base.required) setRequired(next.required);
    setBase(next);
    setVersion(current.version);
    setConverting(false);
    setError('');
  }
  return (
    <>
      {confirmLeave}
      <PageTitle
        eyebrow="Tarefas / Checklist"
        title={converting ? 'Transformar em subtarefa' : item ? 'Editar passo' : 'Adicionar passo'}
        description={initial.title}
      />
      <Surface>
        <form className="record-form" data-dirty={dirty} onSubmit={submit}>
          {stale && (
            <div className="management-review" role="alert">
              <p>A tarefa ou o checklist mudou. Seu texto editado será preservado.</p>
              <Button onClick={review}>Revisar versão atual</Button>
            </div>
          )}
          {readOnly && (
            <p role="alert">
              Este item está vinculado a uma subtarefa ou indisponível para alteração. O rascunho
              foi preservado.
            </p>
          )}
          <fieldset disabled={blockedOnTask || readOnly}>
            <legend className="engine-sr-only">Passo do checklist</legend>
            <label htmlFor="checklist-text">Passo</label>
            <TextField
              id="checklist-text"
              required
              maxLength={180}
              value={text}
              readOnly={converting}
              onChange={(event) => setText(event.target.value)}
            />
            {!converting && (
              <CheckboxField
                label="Necessário para concluir a tarefa"
                checked={required}
                onCheckedChange={(value) => setRequired(value === true)}
              />
            )}
            {item && !converting && (
              <CheckboxField
                label="Passo concluído"
                checked={done}
                onCheckedChange={(value) => setDone(value === true)}
              />
            )}
            {converting && (
              <>
                <label htmlFor="checklist-due">Prazo da subtarefa (opcional)</label>
                <TextField
                  id="checklist-due"
                  maxLength={10}
                  value={due}
                  onChange={(event) => setDue(event.target.value)}
                  placeholder="dd/mm/aaaa"
                />
                <p className="field-help">
                  O passo passará a apontar para uma única subtarefa. A execução será acompanhada
                  nela, sem obrigação duplicada.
                </p>
              </>
            )}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <div className="form-actions">
              <Button type="submit" variant="primary" disabled={stale}>
                {converting ? 'Criar subtarefa deste passo' : 'Salvar passo'}
              </Button>
              <Button asChild variant="text">
                <Link to={`/tarefas/${initial.id}`}>Voltar à tarefa</Link>
              </Button>
            </div>
            {item && !converting && (
              <div className="actions">
                <Button
                  variant="text"
                  disabled={
                    stale ||
                    done ||
                    text !== base.text ||
                    done !== base.done ||
                    Boolean(initial.parentTaskId)
                  }
                  onClick={() => setConverting(true)}
                >
                  Transformar em subtarefa
                </Button>
                <Button variant="text" disabled={stale} onClick={() => setDeleting(true)}>
                  Excluir passo
                </Button>
              </div>
            )}
            {converting && (
              <Button variant="text" onClick={() => setConverting(false)}>
                Voltar ao passo
              </Button>
            )}
          </fieldset>
        </form>
      </Surface>
      <DialogModal
        open={deleting}
        onOpenChange={setDeleting}
        title="Excluir passo?"
        description="Somente este item de checklist será removido."
        dismissible={!busy}
      >
        <div className="actions">
          <Button
            variant="primary"
            disabled={blockedOnTask || stale || readOnly}
            onClick={() => void remove()}
          >
            Confirmar exclusão
          </Button>
          <Button onClick={() => setDeleting(false)}>Cancelar</Button>
        </div>
      </DialogModal>
    </>
  );
}

/** TAR-03: checklist dentro do planejamento integrado; cada gesto usa os comandos checklist.*. */
export function InlineChecklist({ task }: { task: Task }) {
  const { state, scope, save, busy, pending, blocked } = useApp();
  const [text, setText] = useState('');
  const [required, setRequired] = useState(false);
  const [error, setError] = useState('');
  const current = state!.tasks.find((item) => item.id === task.id) ?? task;
  const items = (state!.checklist ?? [])
    .filter((item) => item.taskId === task.id)
    .sort((a, b) => a.position - b.position);
  const locked =
    blocked({ type: 'checklist.update', scope, taskId: task.id }) ||
    taskReadOnly(current, state!.projects) ||
    ['completed', 'cancelled'].includes(current.status);
  async function send(command: Parameters<typeof save>[0]) {
    setError('');
    try {
      return await save(command);
    } catch (problem) {
      setError(messageOf(problem));
      return null;
    }
  }
  const target = () => ({ scope, taskId: task.id, expectedVersion: current.version });
  async function add(event: FormEvent) {
    event.preventDefault();
    if (!text.trim()) return;
    const result = await send({ type: 'checklist.create', ...target(), text: text.trim(), required });
    if (result) {
      setText('');
      setRequired(false);
    }
  }
  return (
    <div className="inline-checklist">
      {items.length ? (
        <ul className="task-relations">
          {items.map((item) => (
            <li key={item.id}>
              {item.subtaskId ? (
                <Link to={`/tarefas/${item.subtaskId}`}>{item.text}</Link>
              ) : (
                <>
                  <CheckboxField
                    label={item.text}
                    checked={item.done}
                    disabled={locked}
                    onCheckedChange={(value) =>
                      void send({
                        type: 'checklist.update',
                        ...target(),
                        itemId: item.id,
                        text: item.text,
                        done: value === true,
                        required: item.required,
                      })
                    }
                  />
                  <CheckboxField
                    label={`Necessário: ${item.text}`}
                    checked={item.required}
                    disabled={locked}
                    onCheckedChange={(value) =>
                      void send({
                        type: 'checklist.update',
                        ...target(),
                        itemId: item.id,
                        text: item.text,
                        done: item.done,
                        required: value === true,
                      })
                    }
                  />
                  <Button
                    variant="text"
                    size="compact"
                    aria-label={`Remover item ${item.text}`}
                    disabled={locked}
                    onClick={() => void send({ type: 'checklist.delete', ...target(), itemId: item.id })}
                  >
                    Remover
                  </Button>
                </>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="field-help">Nenhum passo adicionado.</p>
      )}
      <form className="task-plan-row" onSubmit={add}>
        <TextField
          aria-label="Novo item do checklist"
          value={text}
          maxLength={500}
          disabled={locked}
          placeholder="Novo passo"
          onChange={(event) => setText(event.target.value)}
        />
        <CheckboxField
          label="Necessário para concluir"
          checked={required}
          disabled={locked}
          onCheckedChange={(value) => setRequired(value === true)}
        />
        <Button type="submit" size="compact" disabled={locked || !text.trim()}>
          Adicionar passo
        </Button>
      </form>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </div>
  );
}
