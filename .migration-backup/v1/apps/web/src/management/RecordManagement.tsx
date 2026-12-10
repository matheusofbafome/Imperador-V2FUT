import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type { Command, Project, Task, TaskActivity, WorkspaceState } from '@imperador/contracts';
import {
  Button,
  DialogModal,
  SelectField,
  TextAreaField,
  TextField,
} from '@imperador/interface-engine/controls';
import { EmptyState, SectionHeader, Surface } from '@imperador/interface-engine/primitives';
import { discardNameMatches } from '@imperador/domain';
import { messageOf } from '../api';
import { useApp } from '../state';
import { PageTitle, statusLabels, useDraftGuard } from '../ui';

type RecordKind = 'project' | 'task' | 'activity';
type Action = 'editar' | 'ordenar' | 'mover' | 'reabrir' | 'excluir';
type Snapshot =
  | { kind: 'project'; value: Project }
  | { kind: 'task'; value: Task }
  | { kind: 'activity'; value: TaskActivity };
const nouns = { project: 'projeto', task: 'tarefa', activity: 'registro' };
const actions: Record<RecordKind, { value: Action; label: string }[]> = {
  project: [
    { value: 'editar', label: 'Editar informações' },
    { value: 'ordenar', label: 'Alterar posição' },
    { value: 'excluir', label: 'Excluir projeto' },
  ],
  task: [
    { value: 'editar', label: 'Editar título' },
    { value: 'mover', label: 'Mudar de projeto' },
    { value: 'ordenar', label: 'Alterar posição' },
    { value: 'reabrir', label: 'Reabrir tarefa' },
    { value: 'excluir', label: 'Excluir tarefa' },
  ],
  activity: [
    { value: 'editar', label: 'Corrigir registro' },
    { value: 'excluir', label: 'Excluir registro' },
  ],
};
function findSnapshot(
  kind: RecordKind,
  state: WorkspaceState,
  id?: string,
  taskId?: string,
): Snapshot | undefined {
  if (kind === 'project') {
    const value = state.projects.find((item) => item.id === id);
    return value ? { kind, value } : undefined;
  }
  if (kind === 'task') {
    const value = state.tasks.find((item) => item.id === id);
    return value ? { kind, value } : undefined;
  }
  const value = state.activities.find((item) => item.id === id && item.taskId === taskId);
  return value ? { kind, value } : undefined;
}
function matches(command: Command | undefined, kind: RecordKind, id?: string) {
  if (!command) return false;
  return kind === 'project'
    ? command.type.startsWith('project.') && 'projectId' in command && command.projectId === id
    : kind === 'task'
      ? command.type.startsWith('task.') && 'taskId' in command && command.taskId === id
      : command.type.startsWith('activity.') &&
        'activityId' in command &&
        command.activityId === id;
}
function titleOf(snapshot: Snapshot) {
  return snapshot.kind === 'project'
    ? snapshot.value.name
    : snapshot.kind === 'task'
      ? snapshot.value.title
      : snapshot.value.kind === 'complete'
        ? 'Conclusão registrada'
        : 'Avanço registrado';
}
function CurrentValues({ snapshot }: { snapshot: Snapshot }) {
  return (
    <dl className="management-values">
      <dt>{snapshot.kind === 'project' ? 'Nome' : snapshot.kind === 'task' ? 'Título' : 'Tipo'}</dt>
      <dd>{titleOf(snapshot)}</dd>
      {snapshot.kind === 'project' && (
        <>
          <dt>Resultado esperado</dt>
          <dd className="prose">{snapshot.value.outcome}</dd>
        </>
      )}
      {snapshot.kind === 'task' && (
        <>
          <dt>Situação</dt>
          <dd>{statusLabels[snapshot.value.status]}</dd>
        </>
      )}
      {snapshot.kind === 'activity' && (
        <>
          <dt>Texto</dt>
          <dd className="prose">{snapshot.value.note || 'Sem observação'}</dd>
        </>
      )}
    </dl>
  );
}

export function RecordManagement({ kind }: { kind: RecordKind }) {
  const { id, taskId } = useParams();
  const { state, pending } = useApp();
  const [params] = useSearchParams();
  const [initial] = useState(() => findSnapshot(kind, state!, id, taskId));
  const action = actions[kind].find((item) => item.value === params.get('acao'))?.value ?? 'editar';
  if (!initial)
    return (
      <>
        <PageTitle
          eyebrow="Imperador / Manutenção"
          title={
            matches(pending?.request.command, kind, id)
              ? 'Confira a confirmação da alteração'
              : 'Registro indisponível'
          }
        />
        <Surface>
          <EmptyState
            title={
              matches(pending?.request.command, kind, id)
                ? 'A operação ainda precisa ser conferida'
                : 'Este registro não está disponível neste contexto'
            }
            description={
              matches(pending?.request.command, kind, id)
                ? 'Use o aviso de salvamento acima para recuperar o pedido original. Não é necessário criar outro registro.'
                : 'Ele pode ter sido removido ou pertencer a outro contexto.'
            }
            action={
              <Button asChild>
                <Link to={kind === 'project' ? '/projetos' : '/tarefas'}>Voltar à lista</Link>
              </Button>
            }
          />
        </Surface>
      </>
    );
  return <ManagementForm initial={initial} action={action} />;
}

function ManagementForm({ initial, action }: { initial: Snapshot; action: Action }) {
  const { scope, state, pending, busy, save, blocked: isBlocked } = useApp();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const kind = initial.kind;
  const id = initial.value.id;
  const current = findSnapshot(
    kind,
    state!,
    id,
    initial.kind === 'activity' ? initial.value.taskId : undefined,
  );
  const command = matches(pending?.request.command, kind, id)
    ? pending!.request.command
    : undefined;
  const [base, setBase] = useState(initial);
  const [version, setVersion] = useState<number>(
    command && 'expectedVersion' in command
      ? (command.expectedVersion ?? 0)
      : (initial.value.version ?? 0),
  );
  const [name, setName] = useState(
    command?.type === 'project.update' && command.name !== undefined
      ? command.name
      : initial.kind === 'project'
        ? initial.value.name
        : '',
  );
  const [outcome, setOutcome] = useState(
    command?.type === 'project.update' && command.outcome !== undefined
      ? command.outcome
      : initial.kind === 'project'
        ? initial.value.outcome
        : '',
  );
  const [title, setTitle] = useState(
    command?.type === 'task.update'
      ? command.title
      : initial.kind === 'task'
        ? initial.value.title
        : '',
  );
  const [note, setNote] = useState(
    command?.type === 'activity.update' && command.note !== undefined
      ? command.note
      : initial.kind === 'activity'
        ? initial.value.note
        : '',
  );
  const [progressKind, setProgressKind] = useState<'progress' | 'complete'>(
    command?.type === 'activity.update' && command.kind
      ? command.kind
      : initial.kind === 'activity'
        ? initial.value.kind
        : 'progress',
  );
  const [destinationProject, setDestinationProject] = useState(
    command?.type === 'task.move' ? (command.projectId ?? 'none') : '',
  );
  const [position, setPosition] = useState(
    String(
      command && 'position' in command
        ? command.position
        : action === 'mover'
          ? 0
          : 'position' in initial.value
            ? (initial.value.position ?? 0)
            : 0,
    ),
  );
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmName, setConfirmName] = useState('');
  const submitButton = useRef<HTMLButtonElement>(null);
  const alive = useRef(true);
  const submitting = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const parentProjectId =
    current?.kind === 'task'
      ? current.value.projectId
      : base.kind === 'task'
        ? base.value.projectId
        : undefined;
  const members =
    kind === 'project'
      ? state!.projects
      : state!.tasks.filter(
          (item) =>
            item.projectId ===
            (action === 'mover'
              ? destinationProject === 'none'
                ? null
                : destinationProject
              : parentProjectId),
        );
  const peers = members.filter((item) => item.id !== id);
  const tasks = kind === 'project' ? state!.tasks.filter((item) => item.projectId === id) : [];
  const projectLinks =
    kind === 'project'
      ? [
          ...(state!.stages ?? []),
          ...(state!.milestones ?? []),
          ...(state!.followups ?? []),
        ].filter((item) => item.projectId === id).length
      : 0;
  const progressCount = state!.activities.filter((item) => item.taskId === id).length;
  // L3: projeto com tarefas/estrutura é excluído em cascata, só sem progresso (o servidor decide
  // por consulta; aqui é só uma prévia para não oferecer o que será recusado).
  const cascade = action === 'excluir' && kind === 'project' && (tasks.length > 0 || projectLinks > 0);
  const projectProgress =
    cascade &&
    (state!.activities.some((item) => item.projectId === id) ||
      (state!.milestones ?? []).some(
        (item) =>
          item.projectId === id &&
          (item.status === 'achieved' || item.evidence.trim().length > 0),
      ) ||
      (state!.completions ?? []).some((item) => item.projectId === id) ||
      (current?.kind === 'project' && current.value.lifecycle === 'completed'));
  const edited =
    base.kind === 'project'
      ? name.trim() !== base.value.name || outcome.trim() !== base.value.outcome
      : base.kind === 'task'
        ? title.trim() !== base.value.title
        : note.trim() !== base.value.note || progressKind !== base.value.kind;
  const dirty =
    action === 'editar'
      ? edited
      : action === 'mover'
        ? Boolean(destinationProject)
        : action === 'ordenar'
          ? Number(position) !== ('position' in base.value ? (base.value.position ?? 0) : 0)
          : false;
  const { release, confirmLeave } = useDraftGuard(dirty);
  const stale = Boolean(current && current.value.version !== version);
  const unchanged = action === 'editar' ? !edited : action === 'ordenar' ? !dirty : false;
  const invalidPosition =
    ['mover', 'ordenar'].includes(action) &&
    (!Number.isInteger(Number(position)) ||
      Number(position) < 0 ||
      Number(position) > peers.length);
  const blocked =
    projectProgress ||
    (action === 'reabrir' && (current?.kind !== 'task' || current.value.status !== 'completed')) ||
    (action === 'mover' &&
      (!destinationProject ||
        (destinationProject === 'none' ? null : destinationProject) === parentProjectId ||
        (destinationProject !== 'none' &&
          !state!.projects.some((item) => item.id === destinationProject)))) ||
    invalidPosition;
  const affectedTask =
    current?.kind === 'task'
      ? current.value
      : current?.kind === 'activity'
        ? state!.tasks.find((task) => task.id === current.value.taskId)
        : undefined;
  const affectedProject =
    current?.kind === 'project'
      ? current.value
      : state!.projects.find((project) => project.id === affectedTask?.projectId);
  const suspended =
    Boolean(affectedTask?.archivedAt || affectedProject?.archivedAt) ||
    (current?.kind === 'activity' && affectedTask?.status === 'cancelled') ||
    (affectedProject?.lifecycle === 'completed' &&
      ((kind === 'project' && action === 'editar') ||
        (kind === 'task' && ['mover', 'reabrir'].includes(action))));
  const entityCommand = () =>
    kind === 'project'
      ? { type: 'project.update', scope, projectId: id }
      : kind === 'task'
        ? { type: 'task.update', scope, taskId: id }
        : { type: 'activity.update', scope, activityId: id };
  const blockedCommand = isBlocked(entityCommand());
  const disabled =
    blockedCommand ||
    !current ||
    stale ||
    version < 1 ||
    blocked ||
    unchanged ||
    suspended;
  const backTo =
    base.kind === 'project'
      ? `/projetos/${id}`
      : base.kind === 'task'
        ? `/tarefas/${id}`
        : `/tarefas/${base.value.taskId}`;
  const returnTo =
    action === 'excluir'
      ? kind === 'project'
        ? '/projetos'
        : kind === 'task'
          ? '/tarefas'
          : backTo
      : backTo;

  function reviewCurrent() {
    if (!current) return;
    if (base.kind === 'project' && current.kind === 'project') {
      if (name === base.value.name) setName(current.value.name);
      if (outcome === base.value.outcome) setOutcome(current.value.outcome);
    } else if (base.kind === 'task' && current.kind === 'task') {
      if (title === base.value.title) setTitle(current.value.title);
    } else if (base.kind === 'activity' && current.kind === 'activity') {
      if (note === base.value.note) setNote(current.value.note);
      if (progressKind === base.value.kind) setProgressKind(current.value.kind);
    }
    if (
      action === 'ordenar' &&
      'position' in base.value &&
      'position' in current.value &&
      Number(position) === (base.value.position ?? 0)
    )
      setPosition(String(current.value.position ?? 0));
    setBase(current);
    setVersion(current.value.version ?? 0);
    setError('');
  }
  function makeCommand(): Command {
    if (base.kind === 'project') {
      if (action === 'editar')
        return {
          type: 'project.update',
          scope,
          projectId: id,
          expectedVersion: version,
          name,
          outcome,
        };
      if (action === 'ordenar')
        return {
          type: 'project.reorder',
          scope,
          projectId: id,
          expectedVersion: version,
          position: Number(position),
        };
      if (cascade)
        return { type: 'project.discard', scope, projectId: id, expectedVersion: version, confirmName };
      return { type: 'project.delete', scope, projectId: id, expectedVersion: version };
    }
    if (base.kind === 'activity')
      return action === 'editar'
        ? {
            type: 'activity.update',
            scope,
            activityId: id,
            expectedVersion: version,
            kind: progressKind,
            note,
          }
        : { type: 'activity.delete', scope, activityId: id, expectedVersion: version };
    if (action === 'editar')
      return { type: 'task.update', scope, taskId: id, expectedVersion: version, title };
    if (action === 'mover')
      return {
        type: 'task.move',
        scope,
        taskId: id,
        expectedVersion: version,
        projectId: destinationProject === 'none' ? null : destinationProject,
        position: Number(position),
      };
    if (action === 'ordenar')
      return {
        type: 'task.reorder',
        scope,
        taskId: id,
        expectedVersion: version,
        position: Number(position),
      };
    return {
      type: action === 'reabrir' ? 'task.reopen' : 'task.delete',
      scope,
      taskId: id,
      expectedVersion: version,
    };
  }
  async function perform() {
    if (disabled || submitting.current) return;
    submitting.current = true;
    setError('');
    try {
      const result = await save(makeCommand(), returnTo);
      if (!alive.current) return;
      setConfirmDelete(false);
      if (result) {
        release();
        navigate(returnTo, { replace: true });
      }
    } catch (problem) {
      if (alive.current) {
        setError(messageOf(problem));
        setConfirmDelete(false);
      }
    } finally {
      submitting.current = false;
    }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled) return;
    if (action === 'excluir') setConfirmDelete(true);
    else void perform();
  }
  const impact =
    kind === 'project'
      ? cascade
        ? 'O projeto, suas tarefas, etapas, marcos, acompanhamentos e relações sairão da consulta. O histórico de operações permanece.'
        : 'O projeto sairá da consulta. O histórico de operações permanece.'
      : kind === 'task'
        ? `A tarefa e seus ${progressCount} registros de progresso sairão da consulta. O projeto continua; o histórico de operações permanece.`
        : 'Este registro sairá do histórico da tarefa. A tarefa continua e sua situação será recalculada. O histórico de operações permanece.';
  return (
    <>
      {confirmLeave}
      <PageTitle
        eyebrow={`${kind === 'project' ? 'Projetos' : 'Tarefas'} / Manutenção`}
        title={`Gerenciar ${nouns[kind]}`}
        description={titleOf(base)}
        actions={
          <Button asChild variant="text" disabled={busy}>
            <Link to={backTo}>Voltar ao registro</Link>
          </Button>
        }
      />
      <div className="form-layout">
        <Surface>
          <label className="compact-field" htmlFor="management-action">
            Ação
            <SelectField
              id="management-action"
              aria-label="Ação de manutenção"
              data-testid="management-action"
              size="compact"
              value={action}
              disabled={blockedCommand}
              options={actions[kind]}
              onValueChange={(value) => {
                const next = new URLSearchParams(params);
                next.set('acao', value);
                setParams(next);
              }}
            />
          </label>
          <div className="guidance-heading">
            <SectionHeader title={actions[kind].find((item) => item.value === action)!.label} />
          </div>
          <form className="record-form" data-dirty={dirty} onSubmit={submit} aria-busy={busy}>
            {suspended && (
              <p role="alert">
                Restaure ou reabra o registro antes desta alteração. O rascunho permanece
                disponível.
              </p>
            )}
            <fieldset disabled={blockedCommand || suspended}>
              <legend className="engine-sr-only">Manutenção de {nouns[kind]}</legend>
              {action === 'editar' && kind === 'project' && (
                <>
                  <label htmlFor="edit-project-name">Nome do projeto</label>
                  <TextField
                    id="edit-project-name"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    maxLength={120}
                    required
                  />
                  <label htmlFor="edit-project-outcome">Resultado esperado</label>
                  <TextAreaField
                    id="edit-project-outcome"
                    value={outcome}
                    onChange={(event) => setOutcome(event.target.value)}
                    maxLength={2000}
                    rows={5}
                  />
                </>
              )}
              {action === 'editar' && kind === 'task' && (
                <>
                  <label htmlFor="edit-task-title">Título da tarefa</label>
                  <TextField
                    id="edit-task-title"
                    value={title}
                    onChange={(event) => setTitle(event.target.value)}
                    maxLength={180}
                    required
                  />
                </>
              )}
              {action === 'editar' && kind === 'activity' && (
                <>
                  <label htmlFor="edit-progress-kind">Tipo de registro</label>
                  <SelectField
                    id="edit-progress-kind"
                    value={progressKind}
                    onValueChange={(value) => setProgressKind(value as 'progress' | 'complete')}
                    options={[
                      { value: 'progress', label: 'Avanço' },
                      { value: 'complete', label: 'Conclusão' },
                    ]}
                  />
                  <label htmlFor="edit-progress-note">Texto do registro</label>
                  <TextAreaField
                    id="edit-progress-note"
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                    maxLength={2000}
                    rows={5}
                    required={progressKind === 'progress'}
                    aria-describedby="edit-progress-impact"
                  />
                  <p className="field-help" id="edit-progress-impact">
                    A correção pode mudar a situação da tarefa. A data original permanece e a
                    alteração fica identificada em Atividade.
                  </p>
                </>
              )}
              {action === 'mover' && (
                <>
                  <label htmlFor="move-project">Projeto de destino</label>
                  <SelectField
                    id="move-project"
                    value={destinationProject}
                    onValueChange={(value) => {
                      setDestinationProject(value);
                      setPosition(
                        String(
                          state!.tasks.filter(
                            (item) =>
                              item.projectId === (value === 'none' ? null : value) &&
                              item.id !== id,
                          ).length,
                        ),
                      );
                    }}
                    placeholder="Escolha o projeto"
                    disabled={parentProjectId === null && state!.projects.length === 0}
                    required
                    options={[
                      ...(parentProjectId !== null
                        ? [{ value: 'none', label: 'Sem projeto · Avulsa' }]
                        : []),
                      ...state!.projects
                        .filter(
                          (item) =>
                            item.id !== parentProjectId &&
                            !item.archivedAt &&
                            item.lifecycle !== 'completed',
                        )
                        .map((item) => ({ value: item.id, label: item.name })),
                    ]}
                  />
                  <p className="field-help">
                    A tarefa mantém seu histórico. Sem projeto, ela passa para Avulsas.
                  </p>
                  {base.kind === 'task' && base.value.stageId && (
                    <p className="field-help">
                      O vínculo com a etapa atual será removido ao mudar de projeto.
                    </p>
                  )}
                  {parentProjectId === null && state!.projects.length === 0 && (
                    <p className="field-help">
                      Crie um projeto neste contexto para mover esta tarefa.
                    </p>
                  )}
                </>
              )}
              {['ordenar', 'mover'].includes(action) && (
                <>
                  <label htmlFor="record-position">Posição na lista</label>
                  <SelectField
                    id="record-position"
                    value={position}
                    onValueChange={setPosition}
                    disabled={action === 'mover' && !destinationProject}
                    options={Array.from({ length: peers.length + 1 }, (_, index) => ({
                      value: String(index),
                      label: `${index + 1}ª posição${index === peers.length ? ' · última nesta leitura' : ''}`,
                    }))}
                  />
                  <p className="field-help">
                    Posição {Number(position) + 1} na lista consultada
                    {action === 'ordenar' && kind === 'task'
                      ? parentProjectId
                        ? ' deste projeto'
                        : ' de avulsas'
                      : ''}
                    . Ordenar não altera prioridade nem registra execução.
                  </p>
                  {invalidPosition && (
                    <p className="error" role="alert">
                      A lista mudou. Escolha uma posição disponível antes de salvar.
                    </p>
                  )}
                  {action === 'ordenar' && peers.length === 0 && (
                    <p className="field-help">
                      Este é o único registro da lista; ele já ocupa a primeira posição.
                    </p>
                  )}
                </>
              )}
              {action === 'reabrir' && (
                <p>
                  {current?.kind === 'task' && current.value.status === 'completed'
                    ? 'A tarefa voltará a A fazer. O histórico anterior continua disponível; reabrir não inventa um novo registro de execução.'
                    : 'A tarefa já está aberta. Não é necessário reabri-la.'}
                </p>
              )}
              {action === 'excluir' && (
                <>
                  <p>{impact}</p>
                  {cascade && !projectProgress && (
                    <p className="field-help" role="status">
                      Exclusão em cascata: {tasks.length} tarefa(s) e {projectLinks} etapa(s),
                      marco(s) ou acompanhamento(s) serão excluídos junto, numa única operação
                      auditada. Só é permitida enquanto o projeto não tem progresso nem execução
                      registrada.
                    </p>
                  )}
                  {projectProgress && (
                    <div className="error" role="alert">
                      <p>
                        Este projeto já tem progresso ou execução registrada. Para preservar o
                        histórico, conclua ou arquive o projeto no ciclo.
                      </p>
                      <Link to={`/projetos/${id}/ciclo`}>Abrir ciclo do projeto</Link>
                    </div>
                  )}
                  <p className="field-help">Não há desfazer desta exclusão na interface atual.</p>
                </>
              )}
              {!current && (
                <p className="error" role="alert">
                  Este registro foi removido ou deixou de estar disponível. Seu rascunho continua
                  aqui para copiar; nenhuma nova alteração será enviada.
                </p>
              )}
              {stale && current && (
                <section className="management-review" aria-label="Revisão de alteração externa">
                  <p role="status">
                    Este registro mudou em outra janela. Confira os dados atuais antes de salvar.
                  </p>
                  <CurrentValues snapshot={current} />
                  <p className="field-help">
                    Campos que você editou serão preservados; os demais acompanharão os dados
                    atuais.
                  </p>
                  <Button variant="text" onClick={reviewCurrent}>
                    Revisar usando dados atuais
                  </Button>
                </section>
              )}
              {error && (
                <p className="error" role="alert">
                  {error}
                </p>
              )}
              <div className="form-actions">
                <Button
                  ref={submitButton}
                  type="submit"
                  variant="primary"
                  disabled={disabled}
                  data-testid="management-submit"
                >
                  {busy
                    ? 'Salvando…'
                    : action === 'excluir'
                      ? 'Revisar exclusão'
                      : action === 'reabrir'
                        ? 'Reabrir tarefa'
                        : 'Salvar alteração'}
                </Button>
                <Button asChild variant="text" disabled={busy}>
                  <Link to={backTo}>Cancelar</Link>
                </Button>
              </div>
            </fieldset>
          </form>
        </Surface>
        <aside className="form-aside">
          <h2>O mesmo registro.</h2>
          <p>
            Editar ou reorganizar conserva a identidade e os vínculos válidos. A alteração só
            aparece como salva depois da confirmação.
          </p>
          <p>Se a resposta se perder, confira o pedido original no aviso da tela.</p>
        </aside>
      </div>
      <DialogModal
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        dismissible={!busy}
        returnFocusRef={submitButton}
        title={`Excluir ${nouns[kind]}?`}
        description={titleOf(base)}
      >
        <p>{impact}</p>
        {cascade && (
          <label>
            Para confirmar a exclusão em cascata, digite o nome do projeto
            <TextField
              aria-label="Nome do projeto para confirmar"
              value={confirmName}
              maxLength={120}
              autoComplete="off"
              onChange={(event) => setConfirmName(event.target.value)}
            />
          </label>
        )}
        {(stale || blocked || !current) && (
          <p className="error" role="alert">
            O registro ou seus vínculos mudaram. Feche esta confirmação e revise a tela.
          </p>
        )}
        <div className="actions">
          <Button disabled={busy} onClick={() => setConfirmDelete(false)}>
            Manter {nouns[kind]}
          </Button>
          <Button
            disabled={disabled || (cascade && !discardNameMatches(titleOf(current ?? base), confirmName))}
            data-testid="management-confirm-delete"
            onClick={() => {
              void perform();
            }}
          >
            {busy ? 'Excluindo…' : `Excluir ${nouns[kind]}`}
          </Button>
        </div>
      </DialogModal>
    </>
  );
}
