import { useLayoutEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowDown, ArrowUp } from 'lucide-react';
import type {
  ProjectMilestone as Milestone,
  ProjectStage as Stage,
  Task,
} from '@imperador/contracts';
import { parseCivilDate } from '@imperador/domain';
import {
  Button,
  DialogModal,
  Disclosure,
  SelectField,
  TextAreaField,
  TextField,
} from '@imperador/interface-engine/controls';
import { DataGrid, SectionHeader, Surface } from '@imperador/interface-engine/primitives';
import { messageOf } from './api';
import { useApp } from './state';
import { PageTitle, useDraftGuard } from './ui';
import { taskReadOnly } from './TaskLifecycle';

const dateLabel = (date: string) => date.split('-').reverse().join('/');
const civilDate = (text: string) => {
  const value = text.trim();
  return parseCivilDate(
    /^\d{2}\/\d{2}\/\d{4}$/.test(value) ? value.split('/').reverse().join('-') : value || null,
  );
};

export function ProjectStructure({ projectId }: { projectId: string }) {
  const { state, scope, save, busy, pending, blocked } = useApp();
  const project = state!.projects.find((project) => project.id === projectId);
  const archived = Boolean(project?.archivedAt);
  const closed = project?.lifecycle === 'completed';
  const stages = (state!.stages ?? [])
    .filter((stage) => stage.projectId === projectId)
    .sort((a, b) => a.position - b.position);
  const milestones = (state!.milestones ?? []).filter(
    (milestone) => milestone.projectId === projectId,
  );
  const taskCounts = new Map<string, number>();
  for (const task of state!.tasks) {
    if (task.projectId === projectId && task.stageId)
      taskCounts.set(task.stageId, (taskCounts.get(task.stageId) ?? 0) + 1);
  }
  const [error, setError] = useState('');
  const [focusId, setFocusId] = useState<string | null>(null);
  useLayoutEffect(() => {
    if (!focusId) return;
    document.querySelector<HTMLAnchorElement>(`[data-stage-link="${focusId}"]`)?.focus();
    setFocusId(null);
  }, [focusId, state?.revision]);
  async function reorder(stage: Stage, position: number) {
    setError('');
    try {
      const result = await save(
        {
          type: 'stage.reorder',
          scope,
          stageId: stage.id,
          expectedVersion: stage.version,
          position,
        },
        `/projetos/${projectId}`,
      );
      if (result) setFocusId(stage.id);
    } catch (reason) {
      setError(messageOf(reason));
    }
  }
  return (
    <Surface>
      <Disclosure label="Etapas e marcos">
        <SectionHeader
          title="Etapas"
          actions={
            <Button asChild size="compact" variant="text" disabled={archived || closed}>
              <Link to={`/projetos/${projectId}/etapas/nova`}>Criar etapa</Link>
            </Button>
          }
        />
        {stages.length ? (
          <DataGrid
            caption="Etapas do projeto"
            rows={stages}
            rowKey={(stage) => stage.id}
            columns={[
              {
                key: 'name',
                label: 'Etapa',
                render: (stage) => (
                  <Link
                    className="record-link"
                    data-stage-link={stage.id}
                    to={`/etapas/${stage.id}`}
                  >
                    {stage.name}
                  </Link>
                ),
              },
              {
                key: 'count',
                label: 'Tarefas',
                align: 'end',
                mono: true,
                render: (stage) => taskCounts.get(stage.id) ?? 0,
              },
              {
                key: 'order',
                label: 'Ordem',
                render: (stage) => (
                  <div className="actions">
                    <Button
                      size="compact"
                      variant="text"
                      aria-label={`Mover ${stage.name} para cima`}
                      disabled={blocked({ type: 'stage.reorder', scope, stageId: stage.id }) || archived || stage.position === 0}
                      onClick={() => void reorder(stage, stage.position - 1)}
                    >
                      <ArrowUp size={16} strokeWidth={1.5} aria-hidden />
                    </Button>
                    <Button
                      size="compact"
                      variant="text"
                      aria-label={`Mover ${stage.name} para baixo`}
                      disabled={
                        blocked({ type: 'stage.reorder', scope, stageId: stage.id }) || archived || stage.position === stages.length - 1
                      }
                      onClick={() => void reorder(stage, stage.position + 1)}
                    >
                      <ArrowDown size={16} strokeWidth={1.5} aria-hidden />
                    </Button>
                  </div>
                ),
              },
            ]}
          />
        ) : (
          <p className="field-help">Nenhuma etapa definida.</p>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <SectionHeader
          title="Marcos"
          actions={
            <Button asChild size="compact" variant="text" disabled={archived || closed}>
              <Link to={`/projetos/${projectId}/marcos/novo`}>Criar marco</Link>
            </Button>
          }
        />
        {milestones.length ? (
          <DataGrid
            caption="Marcos do projeto"
            rows={milestones}
            rowKey={(milestone) => milestone.id}
            columns={[
              {
                key: 'title',
                label: 'Marco',
                render: (milestone) => (
                  <Link className="record-link" to={`/marcos/${milestone.id}`}>
                    {milestone.title}
                  </Link>
                ),
              },
              {
                key: 'status',
                label: 'Situação',
                render: (milestone) => (milestone.status === 'achieved' ? 'Atingido' : 'Pendente'),
              },
              {
                key: 'date',
                label: 'Data',
                mono: true,
                render: (milestone) => (milestone.dueDate ? dateLabel(milestone.dueDate) : '—'),
              },
            ]}
          />
        ) : (
          <p className="field-help">Nenhum marco definido.</p>
        )}
        <p className="field-help">
          Um marco atingido exige critério e evidência. Não conclui o projeto automaticamente.
        </p>
      </Disclosure>
    </Surface>
  );
}

export function StageEditor() {
  const { id, projectId } = useParams();
  return <StageEditorContent key={id ?? projectId} id={id} projectId={projectId} />;
}
function StageEditorContent({ id, projectId }: { id?: string; projectId?: string }) {
  const { state } = useApp();
  const [initial] = useState(() =>
    id ? state!.stages?.find((stage) => stage.id === id) : undefined,
  );
  const project = state!.projects.find((project) => project.id === projectId);
  const targetProjectId = initial?.projectId ?? project?.id;
  if (!targetProjectId || (id && !initial))
    return <PageTitle eyebrow="Projetos / Etapa" title="Etapa indisponível" />;
  return <StageForm key={id ?? targetProjectId} initial={initial} projectId={targetProjectId} />;
}
function StageForm({ initial, projectId }: { initial?: Stage; projectId: string }) {
  const { state, scope, save, busy, pending, blocked } = useApp();
  const navigate = useNavigate();
  const command = pending?.request.command;
  const recovery =
    command?.type === 'stage.create' && command.projectId === projectId && !initial
      ? command
      : command?.type === 'stage.update' && command.stageId === initial?.id
        ? command
        : null;
  const [base, setBase] = useState(initial?.name ?? '');
  const [name, setName] = useState(recovery?.name ?? base);
  const [version, setVersion] = useState(
    recovery && 'expectedVersion' in recovery ? recovery.expectedVersion : (initial?.version ?? 0),
  );
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [destination, setDestination] = useState<string | null>(null);
  const current = initial ? state!.stages?.find((stage) => stage.id === initial.id) : undefined;
  const project = state!.projects.find((project) => project.id === projectId);
  const locked = Boolean(project?.archivedAt) || (!initial && project?.lifecycle === 'completed');
  const changed = Boolean(current && current.version !== version);
  const removed = Boolean(initial && !current);
  const count = state!.tasks.filter((task) => task.stageId === initial?.id).length;
  const { release, confirmLeave } = useDraftGuard(name !== base);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    try {
      const result = await save(
        initial
          ? { type: 'stage.update', scope, stageId: initial.id, expectedVersion: version, name }
          : { type: 'stage.create', scope, projectId, name },
        `/projetos/${projectId}`,
      );
      if (result) {
        release();
        navigate(`/projetos/${projectId}`);
      }
    } catch (reason) {
      setError(messageOf(reason));
    }
  }
  async function remove() {
    if (!initial) return;
    try {
      const result = await save(
        {
          type: 'stage.delete',
          scope,
          stageId: initial.id,
          expectedVersion: version,
          destinationStageId: destination,
        },
        `/projetos/${projectId}`,
      );
      if (result) {
        release();
        navigate(`/projetos/${projectId}`);
      }
    } catch (reason) {
      setError(messageOf(reason));
      setDeleting(false);
    }
  }
  return (
    <>
      {confirmLeave}
      <PageTitle eyebrow="Projetos / Etapa" title={initial ? 'Editar etapa' : 'Criar etapa'} />
      <Surface>
        <form className="record-form" data-dirty={name !== base} onSubmit={submit}>
          {removed && <p role="alert">A etapa foi removida. O rascunho permanece disponível.</p>}
          {changed && (
            <div className="management-review" role="alert">
              <p>A etapa mudou. Nome atual: {current!.name}. Seu rascunho será preservado.</p>
              <Button
                onClick={() => {
                  setName(name === base ? current!.name : name);
                  setBase(current!.name);
                  setVersion(current!.version);
                  setError('');
                }}
              >
                Revisar versão atual
              </Button>
            </div>
          )}
          {locked && <p role="alert">Restaure ou reabra o projeto para alterar sua estrutura.</p>}
          <fieldset disabled={blocked(initial ? { type: 'stage.update', scope, stageId: initial.id } : { type: 'stage.create', scope, projectId }) || removed || locked}>
            <legend className="engine-sr-only">Etapa do projeto</legend>
            <label htmlFor="stage-name">Nome da etapa</label>
            <TextField
              id="stage-name"
              required
              maxLength={100}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <div className="form-actions">
              <Button type="submit" variant="primary" disabled={changed}>
                {busy ? 'Salvando…' : 'Salvar etapa'}
              </Button>
              <Button asChild variant="text">
                <Link to={`/projetos/${projectId}`}>Voltar ao projeto</Link>
              </Button>
            </div>
            {initial && (
              <Button
                variant="text"
                disabled={changed || project?.lifecycle === 'completed'}
                onClick={() => setDeleting(true)}
              >
                Excluir etapa
              </Button>
            )}
          </fieldset>
        </form>
      </Surface>
      <DialogModal
        open={deleting}
        onOpenChange={setDeleting}
        title="Excluir etapa"
        description={`${count} tarefa(s) serão transferidas para o destino escolhido. O histórico será preservado.`}
      >
        {changed && (
          <p className="error" role="alert">
            A etapa ou seus vínculos mudaram. Feche esta confirmação e revise a versão atual.
          </p>
        )}
        {removed && (
          <p className="error" role="alert">
            Esta etapa já foi removida.
          </p>
        )}
        <label htmlFor="stage-destination">Destino das tarefas</label>
        <SelectField
          id="stage-destination"
          aria-label="Destino das tarefas"
          value={destination ?? 'none'}
          onValueChange={(value) => setDestination(value === 'none' ? null : value)}
          options={[
            { value: 'none', label: 'Sem etapa' },
            ...(state!.stages ?? [])
              .filter((stage) => stage.projectId === projectId && stage.id !== initial?.id)
              .map((stage) => ({ value: stage.id, label: stage.name })),
          ]}
        />
        <div className="form-actions">
          <Button
            variant="primary"
            disabled={
              busy ||
              Boolean(pending) ||
              changed ||
              removed ||
              locked ||
              project?.lifecycle === 'completed'
            }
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

export function MilestoneEditor() {
  const { id, projectId } = useParams();
  return <MilestoneEditorContent key={id ?? projectId} id={id} projectId={projectId} />;
}
function MilestoneEditorContent({ id, projectId }: { id?: string; projectId?: string }) {
  const { state } = useApp();
  const [initial] = useState(() =>
    id ? state!.milestones?.find((milestone) => milestone.id === id) : undefined,
  );
  const project = state!.projects.find((project) => project.id === projectId);
  const targetProjectId = initial?.projectId ?? project?.id;
  if (!targetProjectId || (id && !initial))
    return <PageTitle eyebrow="Projetos / Marco" title="Marco indisponível" />;
  return (
    <MilestoneForm key={id ?? targetProjectId} initial={initial} projectId={targetProjectId} />
  );
}
type MilestoneDraft = {
  title: string;
  criteria: string;
  evidence: string;
  due: string;
  status: Milestone['status'];
};
const milestoneDraft = (source?: Partial<Milestone>): MilestoneDraft => ({
  title: source?.title ?? '',
  criteria: source?.criteria ?? '',
  evidence: source?.evidence ?? '',
  due: source?.dueDate ? dateLabel(source.dueDate) : '',
  status: source?.status ?? 'pending',
});
function MilestoneForm({ initial, projectId }: { initial?: Milestone; projectId: string }) {
  const { state, scope, save, busy, pending, blocked } = useApp();
  const navigate = useNavigate();
  const command = pending?.request.command;
  const recovery =
    command?.type === 'milestone.create' && command.projectId === projectId && !initial
      ? command
      : command?.type === 'milestone.update' && command.milestoneId === initial?.id
        ? command
        : null;
  const [base, setBase] = useState(() => milestoneDraft(initial));
  const [draft, setDraft] = useState(() => milestoneDraft(recovery ?? initial));
  const [version, setVersion] = useState(
    recovery && 'expectedVersion' in recovery ? recovery.expectedVersion : (initial?.version ?? 0),
  );
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const current = initial
    ? state!.milestones?.find((milestone) => milestone.id === initial.id)
    : undefined;
  const project = state!.projects.find((project) => project.id === projectId);
  const locked = Boolean(project?.archivedAt) || project?.lifecycle === 'completed';
  const changed = Boolean(current && current.version !== version);
  const removed = Boolean(initial && !current);
  const dirty = JSON.stringify(draft) !== JSON.stringify(base);
  const { release, confirmLeave } = useDraftGuard(dirty);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    try {
      const input = { title: draft.title, criteria: draft.criteria, dueDate: civilDate(draft.due) };
      const result = await save(
        initial
          ? {
              type: 'milestone.update',
              scope,
              milestoneId: initial.id,
              expectedVersion: version,
              ...input,
              evidence: draft.evidence,
              status: draft.status,
            }
          : { type: 'milestone.create', scope, projectId, ...input },
        `/projetos/${projectId}`,
      );
      if (result) {
        release();
        navigate(`/projetos/${projectId}`);
      }
    } catch (reason) {
      setError(messageOf(reason));
    }
  }
  function review() {
    if (!current) return;
    const next = milestoneDraft(current);
    setDraft({
      title: draft.title === base.title ? next.title : draft.title,
      criteria: draft.criteria === base.criteria ? next.criteria : draft.criteria,
      evidence: draft.evidence === base.evidence ? next.evidence : draft.evidence,
      due: draft.due === base.due ? next.due : draft.due,
      status: draft.status === base.status ? next.status : draft.status,
    });
    setBase(next);
    setVersion(current.version);
    setError('');
  }
  async function remove() {
    if (!initial) return;
    try {
      const result = await save(
        { type: 'milestone.delete', scope, milestoneId: initial.id, expectedVersion: version },
        `/projetos/${projectId}`,
      );
      if (result) {
        release();
        navigate(`/projetos/${projectId}`);
      }
    } catch (reason) {
      setError(messageOf(reason));
      setDeleting(false);
    }
  }
  return (
    <>
      {confirmLeave}
      <PageTitle
        eyebrow="Projetos / Marco"
        title={initial ? 'Editar marco' : 'Criar marco'}
        description="Um resultado verificável dentro do projeto."
      />
      <Surface>
        <form className="record-form" data-dirty={dirty} onSubmit={submit}>
          {removed && <p role="alert">O marco foi removido. O rascunho permanece disponível.</p>}
          {changed && (
            <div className="management-review" role="alert">
              <p>O marco mudou. Seus campos editados serão preservados.</p>
              <dl className="management-values">
                <dt>Título atual</dt>
                <dd>{current!.title}</dd>
                <dt>Critério atual</dt>
                <dd className="prose">{current!.criteria || 'Não definido'}</dd>
                <dt>Evidência atual</dt>
                <dd className="prose">{current!.evidence || 'Não registrada'}</dd>
                <dt>Situação atual</dt>
                <dd>{current!.status === 'achieved' ? 'Atingido' : 'Pendente'}</dd>
                <dt>Data atual</dt>
                <dd>{current!.dueDate ? dateLabel(current!.dueDate) : 'Não definida'}</dd>
              </dl>
              <Button onClick={review}>Revisar versão atual</Button>
            </div>
          )}
          {locked && <p role="alert">Restaure ou reabra o projeto para alterar seus marcos.</p>}
          <fieldset disabled={blocked(initial ? { type: 'milestone.update', scope, milestoneId: initial.id } : { type: 'milestone.create', scope, projectId }) || removed || locked}>
            <legend className="engine-sr-only">Marco do projeto</legend>
            <label htmlFor="milestone-title">Título do marco</label>
            <TextField
              id="milestone-title"
              required
              maxLength={160}
              value={draft.title}
              onChange={(event) => setDraft({ ...draft, title: event.target.value })}
            />
            <label htmlFor="milestone-criteria">Critério</label>
            <TextAreaField
              id="milestone-criteria"
              required={draft.status === 'achieved'}
              rows={3}
              maxLength={2000}
              value={draft.criteria}
              onChange={(event) => setDraft({ ...draft, criteria: event.target.value })}
              placeholder="Como reconhecer este resultado?"
            />
            {initial && (
              <>
                <label htmlFor="milestone-status">Situação</label>
                <SelectField
                  id="milestone-status"
                  aria-label="Situação do marco"
                  value={draft.status}
                  onValueChange={(value) =>
                    setDraft({ ...draft, status: value as Milestone['status'] })
                  }
                  options={[
                    { value: 'pending', label: 'Pendente' },
                    { value: 'achieved', label: 'Atingido' },
                  ]}
                />
                <label htmlFor="milestone-evidence">Evidência</label>
                <TextAreaField
                  id="milestone-evidence"
                  required={draft.status === 'achieved'}
                  rows={3}
                  maxLength={2000}
                  value={draft.evidence}
                  onChange={(event) => setDraft({ ...draft, evidence: event.target.value })}
                  placeholder="Registre o resultado observado."
                />
              </>
            )}
            <Disclosure label="Data opcional" defaultOpen={Boolean(draft.due)}>
              <label htmlFor="milestone-date">Data do marco</label>
              <TextField
                id="milestone-date"
                maxLength={10}
                value={draft.due}
                onChange={(event) => setDraft({ ...draft, due: event.target.value })}
                placeholder="dd/mm/aaaa"
              />
            </Disclosure>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <div className="form-actions">
              <Button type="submit" variant="primary" disabled={changed}>
                {busy ? 'Salvando…' : 'Salvar marco'}
              </Button>
              <Button asChild variant="text">
                <Link to={`/projetos/${projectId}`}>Voltar ao projeto</Link>
              </Button>
            </div>
            {initial && (
              <Button variant="text" disabled={changed} onClick={() => setDeleting(true)}>
                Excluir marco
              </Button>
            )}
          </fieldset>
        </form>
      </Surface>
      <DialogModal
        open={deleting}
        onOpenChange={setDeleting}
        title="Excluir marco?"
        description="As tarefas e o progresso do projeto serão preservados."
      >
        {changed && (
          <p className="error" role="alert">
            O marco mudou. Feche esta confirmação e revise a versão atual.
          </p>
        )}
        {removed && (
          <p className="error" role="alert">
            Este marco já foi removido.
          </p>
        )}
        <div className="actions">
          <Button
            variant="primary"
            disabled={blocked(initial ? { type: 'milestone.update', scope, milestoneId: initial.id } : { type: 'milestone.create', scope, projectId }) || changed || removed || locked}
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

export function TaskStageEditor() {
  const { id } = useParams();
  return <TaskStageEditorContent key={id} id={id} />;
}
function TaskStageEditorContent({ id }: { id?: string }) {
  const { state } = useApp();
  const [initial] = useState(() => state!.tasks.find((task) => task.id === id));
  if (!initial) return <PageTitle eyebrow="Tarefas / Etapa" title="Tarefa indisponível" />;
  return <TaskStage key={initial.id} task={initial} />;
}
function TaskStage({ task }: { task: Task }) {
  const { state, scope, save, busy, pending, blocked } = useApp();
  const navigate = useNavigate();
  const command = pending?.request.command;
  const recovery = command?.type === 'task.stage' && command.taskId === task.id ? command : null;
  const [base, setBase] = useState(task.stageId ?? null);
  const [stageId, setStageId] = useState(recovery ? recovery.stageId : (task.stageId ?? null));
  const [version, setVersion] = useState(recovery?.expectedVersion ?? task.version);
  const [error, setError] = useState('');
  const current = state!.tasks.find((item) => item.id === task.id);
  const locked = current ? taskReadOnly(current, state!.projects) : true;
  const changed = Boolean(current && current.version !== version);
  const stages = (state!.stages ?? []).filter((stage) => stage.projectId === current?.projectId);
  const unavailable = stageId !== null && !stages.some((stage) => stage.id === stageId);
  const options = [
    { value: 'none', label: 'Sem etapa' },
    ...stages.map((stage) => ({ value: stage.id, label: stage.name })),
  ];
  if (stageId && !stages.some((stage) => stage.id === stageId))
    options.push({ value: stageId, label: 'Etapa indisponível — revise' });
  const dirty = stageId !== base;
  const { release, confirmLeave } = useDraftGuard(dirty);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    try {
      const result = await save({
        type: 'task.stage',
        scope,
        taskId: task.id,
        expectedVersion: version,
        stageId,
      });
      if (result) {
        release();
        navigate(`/tarefas/${task.id}`);
      }
    } catch (reason) {
      setError(messageOf(reason));
    }
  }
  return (
    <>
      {confirmLeave}
      <PageTitle eyebrow="Tarefas / Etapa" title={current?.title ?? task.title} />
      <Surface>
        <SectionHeader title="Etapa do projeto" />
        <form className="record-form" onSubmit={submit} data-dirty={dirty}>
          {!current && <p role="alert">A tarefa foi removida. A seleção foi preservada.</p>}
          {changed && (
            <div className="management-review" role="alert">
              <p>
                A tarefa mudou. Etapa atual:{' '}
                {(state!.stages ?? []).find((stage) => stage.id === current!.stageId)?.name ??
                  'Sem etapa'}
                .
              </p>
              <Button
                onClick={() => {
                  if (!dirty) setStageId(current!.stageId ?? null);
                  setBase(current!.stageId ?? null);
                  setVersion(current!.version);
                  setError('');
                }}
              >
                Revisar versão atual
              </Button>
            </div>
          )}
          <fieldset disabled={blocked({ type: 'task.stage', scope, taskId: task.id }) || !current || locked}>
            <legend className="engine-sr-only">Vínculo de etapa</legend>
            <label htmlFor="task-stage">Etapa</label>
            <SelectField
              id="task-stage"
              aria-label="Etapa"
              value={stageId ?? 'none'}
              onValueChange={(value) => setStageId(value === 'none' ? null : value)}
              options={options}
            />
            <p className="field-help">
              Ao mover a tarefa para outro projeto, o vínculo de etapa é removido.
            </p>
            {unavailable && (
              <p role="alert">
                A etapa selecionada não está disponível neste projeto. Escolha outra etapa ou remova
                o vínculo.
              </p>
            )}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <div className="form-actions">
              <Button type="submit" variant="primary" disabled={changed || !dirty || unavailable}>
                Salvar etapa da tarefa
              </Button>
              <Button asChild variant="text">
                <Link to={`/tarefas/${task.id}`}>Voltar à tarefa</Link>
              </Button>
            </div>
          </fieldset>
        </form>
      </Surface>
    </>
  );
}
