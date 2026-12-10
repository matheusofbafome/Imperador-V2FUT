import { useId, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { Task, TaskPlan, TaskPriority, TaskStatus } from '@imperador/contracts';
import { DomainError, emptyTaskPlan, parseCivilDate, taskBlockers } from '@imperador/domain';
import { Button, SelectField, TextField } from '@imperador/interface-engine/controls';
import { SectionHeader, Surface } from '@imperador/interface-engine/primitives';
import { useApp } from './state';
import { PageTitle, statusLabels, useDraftGuard } from './ui';
import {
  draftDirty,
  draftFieldLabels,
  integratedDraft,
  integratedSteps,
  mergeIntegrated,
  type IntegratedDraft,
} from './task-planning-model';
import { InlineChecklist } from './TaskChecklist';
import { messageOf } from './api';
import { dueKindLabels, taskReadOnly } from './TaskLifecycle';
import { projectPrerequisites } from './execution-context';

export const priorityLabels: Record<TaskPriority, string> = {
  none: 'Sem prioridade',
  low: 'Baixa',
  normal: 'Normal',
  high: 'Alta',
  urgent: 'Urgente',
};
export const civilLabel = (value: string) => value.split('-').reverse().join('/');
export interface PlanDraft {
  priority: TaskPriority;
  due: string;
  estimate: string;
  parent: string | null;
  dependencies: string[];
}
export function planDraft(source: Partial<TaskPlan> = {}): PlanDraft {
  const plan = { ...emptyTaskPlan(), ...source };
  return {
    priority: plan.priority,
    due: plan.dueDate ? civilLabel(plan.dueDate) : '',
    estimate: plan.estimateMinutes === null ? '' : String(plan.estimateMinutes),
    parent: plan.parentTaskId,
    dependencies: plan.dependencyIds,
  };
}
export function draftPlan(draft: PlanDraft): TaskPlan {
  const due = draft.due.trim();
  const date = /^\d{2}\/\d{2}\/\d{4}$/.test(due) ? due.split('/').reverse().join('-') : due;
  const estimate = draft.estimate.trim();
  if (estimate && !/^\d+$/.test(estimate))
    throw new DomainError('VALIDATION_ERROR', 'Informe a estimativa em minutos inteiros.');
  return {
    priority: draft.priority,
    dueDate: date ? parseCivilDate(date) : null, // TAR-01: prazo opcional, nunca inventado
    estimateMinutes: estimate ? Number(estimate) : null,
    parentTaskId: draft.parent,
    dependencyIds: draft.dependencies,
  };
}
export function TaskPlanFields({
  draft,
  onChange,
  projectId,
  taskId,
  showDue = true,
  showEstimate = true,
}: {
  draft: PlanDraft;
  onChange(value: PlanDraft): void;
  projectId: string | null;
  taskId?: string;
  showDue?: boolean;
  showEstimate?: boolean;
}) {
  const { state } = useApp();
  const id = useId();
  const tasks = state!.tasks;
  const hasChildren = Boolean(taskId && tasks.some((child) => child.parentTaskId === taskId));
  const parents = tasks.filter(
    (task) =>
      task.id !== taskId && task.projectId === projectId && !task.parentTaskId && !hasChildren,
  );
  const parentOptions = parents.map((task) => ({ value: task.id, label: task.title }));
  if (draft.parent && !parents.some((task) => task.id === draft.parent))
    parentOptions.push({
      value: draft.parent,
      label:
        tasks.find((task) => task.id === draft.parent)?.title || 'Vínculo indisponível — revise',
    });
  return (
    <div className="task-plan-fields">
      <div className="task-plan-row">
        <label>
          Prioridade
          <SelectField
            aria-label="Prioridade"
            value={draft.priority}
            onValueChange={(value) => onChange({ ...draft, priority: value as TaskPriority })}
            options={Object.entries(priorityLabels).map(([value, label]) => ({ value, label }))}
          />
        </label>
        {showDue && (
          <label htmlFor={`${id}-due`}>
            Prazo
            <TextField
              id={`${id}-due`}
              value={draft.due}
              onChange={(event) => onChange({ ...draft, due: event.target.value })}
              placeholder="dd/mm/aaaa"
              maxLength={10}
            />
          </label>
        )}
        {showEstimate && (
          <label htmlFor={`${id}-estimate`}>
            Estimativa · minutos
            <TextField
              id={`${id}-estimate`}
              value={draft.estimate}
              inputMode="numeric"
              onChange={(event) => onChange({ ...draft, estimate: event.target.value })}
              placeholder="Opcional"
              maxLength={5}
            />
          </label>
        )}
      </div>
      <label>
        Tarefa principal
        <SelectField
          aria-label="Tarefa principal"
          value={draft.parent || 'none'}
          onValueChange={(value) => onChange({ ...draft, parent: value === 'none' ? null : value })}
          options={[{ value: 'none', label: 'Sem tarefa principal' }, ...parentOptions]}
        />
      </label>
      <label>
        Adicionar dependência
        <SelectField
          aria-label="Adicionar dependência"
          value="none"
          onValueChange={(value) => {
            if (value !== 'none')
              onChange({ ...draft, dependencies: [...draft.dependencies, value] });
          }}
          options={[
            { value: 'none', label: 'Escolher tarefa' },
            ...tasks
              .filter((task) => task.id !== taskId && !draft.dependencies.includes(task.id))
              .map((task) => ({ value: task.id, label: task.title })),
          ]}
          disabled={draft.dependencies.length >= 100}
        />
      </label>
      {draft.dependencies.length > 0 && (
        <ul className="task-relations">
          {draft.dependencies.map((key) => (
            <li key={key}>
              <span>{tasks.find((task) => task.id === key)?.title || 'Tarefa indisponível'}</span>
              <Button
                variant="text"
                size="compact"
                aria-label={`Remover dependência ${tasks.find((task) => task.id === key)?.title || key}`}
                onClick={() =>
                  onChange({
                    ...draft,
                    dependencies: draft.dependencies.filter((item) => item !== key),
                  })
                }
              >
                Remover
              </Button>
            </li>
          ))}
        </ul>
      )}
      <p className="field-help">
        Prazo e estimativa são planejamento. Dependências pendentes impedem novos avanços e
        conclusão.
      </p>
    </div>
  );
}
export function TaskMetadata({ task }: { task: Task }) {
  const { state } = useApp();
  const blockers = task.dependencyIds?.length ? taskBlockers(task, state!.tasks) : [];
  const parts = [
    task.priority !== 'none' ? priorityLabels[task.priority] : '',
    task.dueDate ? `Prazo ${civilLabel(task.dueDate)}` : 'Sem prazo',
    task.followupId ? 'Checagem de acompanhamento' : '',
    task.estimateMinutes ? `${task.estimateMinutes} min previstos` : '',
    task.parentTaskId ? 'Subtarefa' : '',
    projectPrerequisites(task.projectId, state!).length ? 'Pré-requisito de projeto pendente' : '',
    task.dueKind && task.dueKind !== 'unspecified' ? dueKindLabels[task.dueKind] : '',
    task.dueTime ? `Limite ${task.dueTime}` : '',
    task.plannedDate
      ? `Planejado ${civilLabel(task.plannedDate)}${task.plannedTime ? ` às ${task.plannedTime}` : ''}`
      : '',
    blockers.length && task.status !== 'completed'
      ? `${blockers.length} impedimento${blockers.length > 1 ? 's' : ''}`
      : '',
  ].filter(Boolean);
  return parts.length ? <p className="task-metadata">{parts.join(' · ')}</p> : null;
}
export function TaskRelations({ task }: { task: Task }) {
  const { state } = useApp();
  const tasks = state!.tasks;
  const parent = tasks.find((item) => item.id === task.parentTaskId);
  const children = tasks.filter((item) => item.parentTaskId === task.id);
  const dependencies = tasks.filter((item) => (task.dependencyIds || []).includes(item.id));
  const dependents = tasks.filter((item) => (item.dependencyIds || []).includes(task.id));
  return (
    <Surface>
      <SectionHeader
        title="Organização"
        actions={
          <Button asChild size="compact" variant="text">
            <Link to={`/tarefas/${task.id}/planejar`}>Mais opções</Link>
          </Button>
        }
      />
      <TaskMetadata task={task} />
      {task.waitingReason && task.status === 'waiting' && (
        <p className="field-help">Aguardando: {task.waitingReason}</p>
      )}
      <p className="field-help">
        <Link to={`/tarefas/${task.id}/prazo-e-horario`}>Prazo e horário</Link>
        {task.dueSource ? ` · Fonte: ${task.dueSource}` : ''}
      </p>
      {task.projectId && (
        <p className="field-help">
          <Link to={`/tarefas/${task.id}/etapa`}>
            {(state!.stages ?? []).find((stage) => stage.id === task.stageId)?.name ??
              'Vincular etapa'}
          </Link>
        </p>
      )}
      {!task.dueDate && (
        <p className="field-help">
          <Link to={`/tarefas/${task.id}/planejar`}>Definir prazo (opcional)</Link>
        </p>
      )}
      {task.followupId && (
        <p className="field-help">
          <Link to={`/tarefas/acompanhamentos/${task.followupId}`}>Ver acompanhamento</Link> ·
          Concluir esta checagem agenda a próxima.
        </p>
      )}
      {parent && (
        <p className="field-help">
          Parte de <Link to={`/tarefas/${parent.id}`}>{parent.title}</Link>
        </p>
      )}
      {[
        { label: 'Subtarefas', items: children },
        { label: 'Depende de', items: dependencies },
        { label: 'Libera', items: dependents },
      ]
        .filter((group) => group.items.length)
        .map((group) => (
          <div key={group.label}>
            <h3 className="relation-title">{group.label}</h3>
            <ul className="task-relations">
              {group.items.map((item) => (
                <li key={item.id}>
                  <Link to={`/tarefas/${item.id}`}>{item.title}</Link>
                  <span className="field-help">
                    {item.status === 'completed' ? 'Concluída' : 'Pendente'}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      {!task.parentTaskId && task.status !== 'completed' && (
        <Button asChild variant="text" size="compact">
          <Link
            to={`/tarefas/nova?pai=${task.id}${task.projectId ? `&projeto=${task.projectId}` : ''}`}
          >
            Criar subtarefa
          </Link>
        </Button>
      )}
    </Surface>
  );
}
export function TaskPlanning() {
  const { id } = useParams();
  const { state } = useApp();
  const [initial] = useState(() => state!.tasks.find((task) => task.id === id));
  return initial ? (
    <PlanningForm key={initial.id} initial={initial} />
  ) : (
    <PageTitle title="Tarefa indisponível" eyebrow="Tarefas" />
  );
}
function PlanningForm({ initial }: { initial: Task }) {
  const { state, scope, save, busy, pending, blocked } = useApp();
  const navigate = useNavigate();
  const command = pending?.request.command;
  const recovery =
    command?.type === 'task.configure' && command.taskId === initial.id ? command : null;
  const [base, setBase] = useState(() => integratedDraft(initial));
  const [draft, setDraft] = useState<IntegratedDraft>(() => {
    const value = integratedDraft(initial);
    if (!recovery) return value;
    const plan = planDraft(recovery);
    return {
      ...value,
      priority: plan.priority,
      due: plan.due,
      estimate: plan.estimate,
      parent: plan.parent,
      dependencies: plan.dependencies,
    };
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const current = state!.tasks.find((task) => task.id === initial.id);
  const readOnly = !current || taskReadOnly(current, state!.projects);
  const completed = current?.status === 'completed';
  const target = current ?? initial;
  const preview = (() => {
    try {
      return integratedSteps(target, draft, scope, siblingsOf(draft.projectId)).length;
    } catch {
      return 1;
    }
  })();
  function siblingsOf(projectId: string | null) {
    return state!.tasks.filter((task) => task.projectId === projectId && task.id !== initial.id)
      .length;
  }
  const dirty = draftDirty(base, draft) || preview > 0;
  const { release, confirmLeave } = useDraftGuard(dirty);
  const stages = (state!.stages ?? [])
    .filter((stage) => stage.projectId === draft.projectId)
    .sort((a, b) => a.position - b.position);
  const projects = state!.projects.filter(
    (project) => project.id === draft.projectId || (!project.archivedAt && project.lifecycle !== 'completed'),
  );
  const set = (patch: Partial<IntegratedDraft>) => setDraft({ ...draft, ...patch });
  const planValue = {
    priority: draft.priority,
    due: draft.due,
    estimate: draft.estimate,
    parent: draft.parent,
    dependencies: draft.dependencies,
  };
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!current) return;
    setError('');
    const merge = mergeIntegrated(base, draft, integratedDraft(current));
    if (merge.conflicts.length) {
      setDraft(merge.draft);
      setBase(merge.base);
      setError(
        `A tarefa mudou em outro lugar: ${merge.conflicts.map((key) => draftFieldLabels[key]).join(', ')}. Suas escolhas foram preservadas; revise e salve de novo.`,
      );
      return;
    }
    let steps;
    try {
      steps = integratedSteps(current, merge.draft, scope, siblingsOf(merge.draft.projectId));
    } catch (problem) {
      setError(messageOf(problem));
      return;
    }
    setSaving(true);
    const applied: string[] = [];
    try {
      for (const [index, step] of steps.entries()) {
        const result = await save(step.build(current.version + index));
        if (!result) {
          setError(
            applied.length
              ? `Salvo: ${applied.join(', ')}. Não foi possível confirmar: ${step.label}. Revise e salve de novo.`
              : `Não foi possível confirmar: ${step.label}.`,
          );
          return;
        }
        applied.push(step.label);
      }
      release();
      navigate(`/tarefas/${initial.id}`);
    } catch (problem) {
      setError(
        `${applied.length ? `Salvo: ${applied.join(', ')}. ` : ''}${messageOf(problem)}`,
      );
      const live = state!.tasks.find((task) => task.id === initial.id);
      if (live) setBase(integratedDraft(live));
    } finally {
      setSaving(false);
    }
  }
  return (
    <>
      {confirmLeave}
      <PageTitle
        eyebrow="Tarefas / Planejamento"
        title={current?.title || initial.title}
        description={
          initial.status === 'inbox'
            ? 'Processar: defina só o que ajuda; ao salvar, a tarefa sai da Entrada.'
            : 'Tudo o que organiza esta tarefa, numa tela só.'
        }
      />
      <form className="record-form" data-dirty={dirty} onSubmit={submit}>
        {!current && (
          <p role="alert">A tarefa foi removida. Seu rascunho permanece disponível para consulta.</p>
        )}
        {current && readOnly && (
          <p role="alert">Restaure ou reabra o registro antes de alterar o planejamento.</p>
        )}
        <fieldset disabled={blocked({ type: 'task.configure', scope, taskId: initial.id }) || saving || readOnly}>
          <legend className="engine-sr-only">Planejamento da tarefa</legend>
          <Surface>
            <SectionHeader title="Essencial" />
            <div className="task-plan-fields">
              <label>
                Título
                <TextField
                  aria-label="Título"
                  value={draft.title}
                  maxLength={200}
                  onChange={(event) => set({ title: event.target.value })}
                />
              </label>
              <div className="task-plan-row">
                <label>
                  Situação
                  <SelectField
                    aria-label="Situação"
                    value={completed ? 'completed' : draft.status}
                    disabled={completed}
                    onValueChange={(value) => set({ status: value as TaskStatus })}
                    options={(
                      ['open', 'in_progress', 'waiting', 'cancelled', 'inbox'] as TaskStatus[]
                    )
                      .concat(completed ? ['completed'] : [])
                      .map((value) => ({ value, label: statusLabels[value] }))}
                  />
                </label>
                <label>
                  Projeto
                  <SelectField
                    aria-label="Projeto"
                    value={draft.projectId ?? 'none'}
                    onValueChange={(value) =>
                      set({
                        projectId: value === 'none' ? null : value,
                        stageId: null,
                        parent: null,
                      })
                    }
                    options={[
                      { value: 'none', label: 'Sem projeto' },
                      ...projects.map((project) => ({ value: project.id, label: project.name })),
                    ]}
                  />
                </label>
                {draft.projectId && (
                  <label>
                    Etapa
                    <SelectField
                      aria-label="Etapa"
                      value={draft.stageId ?? 'none'}
                      onValueChange={(value) => set({ stageId: value === 'none' ? null : value })}
                      options={[
                        { value: 'none', label: 'Sem etapa' },
                        ...stages.map((stage) => ({ value: stage.id, label: stage.name })),
                      ]}
                    />
                  </label>
                )}
              </div>
              {draft.status === 'waiting' && (
                <label>
                  Aguardando o quê?
                  <TextField
                    aria-label="Motivo da espera"
                    value={draft.waitingReason}
                    maxLength={500}
                    onChange={(event) => set({ waitingReason: event.target.value })}
                  />
                </label>
              )}
            </div>
          </Surface>
          <Surface>
            <SectionHeader
              title="Prioridade, prazo e relações"
              description="Prazo e estimativa são opcionais."
            />
            <TaskPlanFields
              draft={planValue}
              onChange={(value) =>
                set({
                  priority: value.priority,
                  due: value.due,
                  estimate: value.estimate,
                  parent: value.parent,
                  dependencies: value.dependencies,
                })
              }
              projectId={draft.projectId}
              taskId={initial.id}
            />
          </Surface>
          <Surface>
            <SectionHeader
              title="Quando fazer"
              description="Horários de Madrid. Horário planejado exige dia e estimativa."
            />
            <div className="task-plan-row">
              <label>
                Dia planejado
                <TextField
                  aria-label="Dia planejado"
                  value={draft.plannedDate}
                  maxLength={10}
                  placeholder="dd/mm/aaaa"
                  onChange={(event) => set({ plannedDate: event.target.value })}
                />
              </label>
              <label>
                Início planejado
                <TextField
                  aria-label="Início planejado"
                  value={draft.plannedTime}
                  maxLength={5}
                  placeholder="hh:mm"
                  onChange={(event) => set({ plannedTime: event.target.value })}
                />
              </label>
              <label>
                Horário limite
                <TextField
                  aria-label="Horário limite"
                  value={draft.dueTime}
                  maxLength={5}
                  placeholder="hh:mm"
                  onChange={(event) => set({ dueTime: event.target.value })}
                />
              </label>
            </div>
            <Button asChild variant="text" size="compact">
              <Link to={`/tarefas/${initial.id}/prazo-e-horario`}>
                Natureza do prazo, flexibilidade e descanso
              </Link>
            </Button>
          </Surface>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <div className="form-actions">
            <Button variant="primary" type="submit" disabled={!current || preview === 0}>
              {saving
                ? 'Salvando…'
                : initial.status === 'inbox'
                  ? 'Processar e salvar'
                  : 'Salvar organização'}
            </Button>
            <Button asChild variant="text">
              <Link to={`/tarefas/${initial.id}`}>Voltar à tarefa</Link>
            </Button>
          </div>
        </fieldset>
      </form>
      {current && (
        <Surface>
          <SectionHeader
            title="Checklist"
            description="Cada passo é salvo na hora. Itens necessários bloqueiam a conclusão."
          />
          <InlineChecklist task={current} />
        </Surface>
      )}
    </>
  );
}
