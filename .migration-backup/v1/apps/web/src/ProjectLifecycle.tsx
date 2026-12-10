import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type {
  Project,
  ProjectCompletionDecision,
  ProjectDetails,
  ProjectLifecycle as Lifecycle,
  ProjectRelationType,
  ProjectReview,
} from '@imperador/contracts';
import {
  Button,
  CheckboxField,
  DialogModal,
  Disclosure,
  SelectField,
  TextAreaField,
  TextField,
} from '@imperador/interface-engine/controls';
import { SectionHeader, Skeleton, Surface } from '@imperador/interface-engine/primitives';
import { useApp } from './state';
import { request, messageOf } from './api';
import { PageTitle, useDraftGuard } from './ui';
import { civilLabel } from './TaskPlanning';
import { ProjectOrganizationFields } from './ProjectOrganizationFields';
import './project-closure.css';

type DecisionDraft = Pick<ProjectCompletionDecision, 'action' | 'targetProjectId' | 'note'>;
const taskDecisionOptions = [
  { value: 'complete', label: 'Concluir junto' },
  { value: 'move', label: 'Mover para outro projeto' },
  { value: 'archive', label: 'Arquivar' },
  { value: 'keep', label: 'Manter aberta' },
];
const milestoneDecisionOptions = [
  { value: 'achieve', label: 'Marcar como alcançado' },
  { value: 'keep', label: 'Manter pendente' },
];
const STANDALONE = 'avulsa';
const bulkOptions = [
  { value: 'archive', label: 'Arquivar' },
  { value: 'keep', label: 'Manter' },
];
/**
 * L3: atalho em massa. Só preenche as decisões individuais (cada uma continua sendo uma
 * sub-operação auditada na conclusão). Marcos não são arquiváveis: ficam "Manter pendente".
 */
export function bulkDecisions(
  review: Pick<ProjectReview, 'tasks' | 'milestones'>,
  action: 'archive' | 'keep',
  note: string,
): Record<string, DecisionDraft> {
  const trimmed = note.trim();
  return Object.fromEntries([
    ...review.tasks.map((row) => [row.id, { action, targetProjectId: null, note: trimmed }] as const),
    ...review.milestones.map(
      (row) => [row.id, { action: 'keep', targetProjectId: null, note: trimmed }] as const,
    ),
  ]) as Record<string, DecisionDraft>;
}
/** Every pending task/milestone needs a complete decision before confirming. */
export function completionDecisions(
  review: Pick<ProjectReview, 'tasks' | 'milestones'>,
  drafts: Record<string, DecisionDraft | undefined>,
): ProjectCompletionDecision[] | null {
  const out: ProjectCompletionDecision[] = [];
  for (const [kind, rows] of [
    ['task', review.tasks],
    ['milestone', review.milestones],
  ] as const)
    for (const row of rows) {
      const draft = drafts[row.id];
      if (!draft) return null;
      if (draft.action === 'keep' && Array.from(draft.note.trim()).length < 3) return null;
      out.push({
        kind,
        id: row.id,
        action: draft.action,
        targetProjectId: draft.action === 'move' ? draft.targetProjectId : null,
        note: draft.note.trim(),
      } as ProjectCompletionDecision);
    }
  return out;
}

export const projectStateLabels: Record<Lifecycle, string> = {
  planned: 'Planejado',
  active: 'Ativo',
  paused: 'Pausado',
  abandoned: 'Abandonado',
  completed: 'Concluído',
};
export function projectTargetLabel(
  project: Pick<ProjectDetails, 'targetPrecision' | 'targetValue'>,
) {
  if (!project.targetValue || project.targetPrecision === 'none') return 'Sem meta temporal';
  return project.targetPrecision === 'day'
    ? civilLabel(project.targetValue)
    : project.targetPrecision === 'month'
      ? project.targetValue.split('-').reverse().join('/')
      : project.targetValue;
}
export function ProjectContext({ project }: { project: Project }) {
  const { state } = useApp();
  const relations = (state!.relations ?? []).filter(
    (relation) => relation.fromProjectId === project.id || relation.toProjectId === project.id,
  );
  return (
    <>
      <Surface>
        <Disclosure label="Organização do projeto">
          <SectionHeader
            title="Critério e horizonte"
            actions={
              !project.archivedAt && project.lifecycle !== 'completed' ? (
                <Button asChild size="compact" variant="text">
                  <Link to={`/projetos/${project.id}/organizar`}>Editar organização</Link>
                </Button>
              ) : undefined
            }
          />
          <dl className="management-values">
            <dt>Situação</dt>
            <dd>
              {project.archivedAt
                ? 'Arquivado'
                : projectStateLabels[project.lifecycle ?? 'planned']}
            </dd>
            <dt>Critério</dt>
            <dd className="prose">{project.criteria || 'Ainda não definido'}</dd>
            <dt>Meta</dt>
            <dd>{projectTargetLabel(project)}</dd>
            {project.description && (
              <>
                <dt>Contexto</dt>
                <dd className="prose">{project.description}</dd>
              </>
            )}
          </dl>
          <Button asChild variant="text" size="compact">
            <Link to={`/projetos/${project.id}/molde`}>Usar como molde</Link>
          </Button>
        </Disclosure>
      </Surface>
      <Surface>
        <Disclosure label={`Relações · ${relations.length}`}>
          <SectionHeader
            title="Projetos conectados"
            actions={
              !project.archivedAt ? (
                <Button asChild size="compact" variant="text">
                  <Link to={`/projetos/${project.id}/relacoes`}>Gerenciar relações</Link>
                </Button>
              ) : undefined
            }
          />
          {relations.length ? (
            <ul className="task-relations">
              {relations.map((relation) => {
                const outgoing = relation.fromProjectId === project.id;
                const other = state!.projects.find(
                  (item) => item.id === (outgoing ? relation.toProjectId : relation.fromProjectId),
                );
                const label =
                  relation.type === 'depends_on'
                    ? outgoing
                      ? 'Depende de'
                      : 'É pré-requisito de'
                    : relation.type === 'parent_of'
                      ? outgoing
                        ? 'Contém'
                        : 'Faz parte de'
                      : 'Relacionado a';
                return (
                  <li key={relation.id}>
                    <span>
                      {label}{' '}
                      {other ? (
                        <Link to={`/projetos/${other.id}`}>{other.name}</Link>
                      ) : (
                        'projeto indisponível'
                      )}
                    </span>
                    {other?.archivedAt && <span className="field-help">Arquivado</span>}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="field-help">Nenhuma relação definida.</p>
          )}
        </Disclosure>
      </Surface>
    </>
  );
}
export function ProjectOrganization() {
  const { id } = useParams();
  const { state } = useApp();
  const [initial] = useState(() => state!.projects.find((project) => project.id === id));
  return initial ? (
    <OrganizationForm initial={initial} />
  ) : (
    <PageTitle eyebrow="Projetos" title="Projeto indisponível" />
  );
}
type OrganizationDraft = Pick<
  ProjectDetails,
  'criteria' | 'description' | 'lifecycle' | 'targetPrecision' | 'targetValue'
>;
const organizationDraft = (source: Partial<OrganizationDraft>): OrganizationDraft => ({
  criteria: source.criteria ?? '',
  description: source.description ?? '',
  lifecycle: source.lifecycle ?? 'planned',
  targetPrecision: source.targetPrecision ?? 'none',
  targetValue: source.targetValue ?? null,
});
function OrganizationForm({ initial }: { initial: Project }) {
  const { state, scope, save, busy, pending, blocked } = useApp();
  const navigate = useNavigate();
  const command = pending?.request.command;
  const recovery =
    command?.type === 'project.configure' && command.projectId === initial.id ? command : null;
  const [base, setBase] = useState(() => organizationDraft(initial));
  const [draft, setDraft] = useState(() => organizationDraft(recovery ?? initial));
  const [version, setVersion] = useState(recovery?.expectedVersion ?? initial.version);
  const [error, setError] = useState('');
  const current = state!.projects.find((project) => project.id === initial.id);
  const stale = Boolean(current && current.version !== version);
  const readOnly = !current || Boolean(current.archivedAt) || current.lifecycle === 'completed';
  const dirty = JSON.stringify(draft) !== JSON.stringify(base);
  const { release, confirmLeave } = useDraftGuard(dirty);
  const blockedOnProject = blocked({ type: 'project.configure', scope, projectId: initial.id });
  function review() {
    if (!current) return;
    const next = organizationDraft(current),
      merged = { ...draft };
    for (const key of Object.keys(next) as Array<keyof OrganizationDraft>)
      if (draft[key] === base[key]) Object.assign(merged, { [key]: next[key] });
    setDraft(merged);
    setBase(next);
    setVersion(current.version);
    setError('');
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (draft.lifecycle === 'completed') return;
    try {
      const result = await save(
        {
          type: 'project.configure',
          scope,
          projectId: initial.id,
          expectedVersion: version,
          ...draft,
          lifecycle: draft.lifecycle,
        },
        `/projetos/${initial.id}`,
      );
      if (result) {
        release();
        navigate(`/projetos/${initial.id}`);
      }
    } catch (problem) {
      setError(messageOf(problem));
    }
  }
  return (
    <>
      {confirmLeave}
      <PageTitle eyebrow="Projetos / Organização" title={current?.name ?? initial.name} />
      <Surface>
        <form className="record-form" data-dirty={dirty} onSubmit={submit}>
          {stale && (
            <div className="management-review" role="alert">
              <p>O projeto mudou. Seus campos editados serão preservados.</p>
              <dl className="management-values">
                <dt>Critério atual</dt>
                <dd>{current!.criteria || 'Não definido'}</dd>
                <dt>Meta atual</dt>
                <dd>{projectTargetLabel(current!)}</dd>
                <dt>Situação atual</dt>
                <dd>{projectStateLabels[current!.lifecycle]}</dd>
              </dl>
              <Button onClick={review}>Revisar versão atual</Button>
            </div>
          )}
          {readOnly && (
            <p role="alert">Restaure ou reabra o projeto para alterar sua organização.</p>
          )}
          <fieldset disabled={blockedOnProject || readOnly}>
            <legend className="engine-sr-only">Organização do projeto</legend>
            {draft.lifecycle !== 'completed' && (
              <ProjectOrganizationFields
                value={{ ...draft, lifecycle: draft.lifecycle }}
                onChange={setDraft}
              />
            )}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <div className="form-actions">
              <Button variant="primary" type="submit" disabled={stale}>
                Salvar organização do projeto
              </Button>
              <Button asChild variant="text">
                <Link to={`/projetos/${initial.id}`}>Voltar ao projeto</Link>
              </Button>
            </div>
          </fieldset>
        </form>
      </Surface>
    </>
  );
}

export function useProjectReview(projectId: string) {
  const { scope } = useApp();
  const [review, setReview] = useState<ProjectReview | null>(null),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(true);
  const controller = useRef<AbortController | null>(null);
  const load = useCallback(async () => {
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    setLoading(true);
    setError('');
    try {
      const result = await request<ProjectReview>(
        `/api/v1/projects/${projectId}/review?scope=${scope}`,
        { signal: abort.signal },
      );
      if (!abort.signal.aborted) {
        setReview(result);
        return result;
      }
    } catch (problem) {
      if (!abort.signal.aborted) setError(messageOf(problem));
    } finally {
      if (!abort.signal.aborted) setLoading(false);
    }
  }, [projectId, scope]);
  useEffect(() => {
    void load();
    return () => controller.current?.abort();
  }, [load]);
  return { review, error, loading, load };
}
export function ProjectLifecycle() {
  const { id } = useParams();
  const { state } = useApp();
  const [initial] = useState(() => state!.projects.find((project) => project.id === id));
  return initial ? (
    <ProjectCycleForm initial={initial} />
  ) : (
    <PageTitle eyebrow="Projetos" title="Projeto indisponível" />
  );
}
function ProjectCycleForm({ initial }: { initial: Project }) {
  const { state, scope, save, busy, pending, blocked } = useApp();
  const navigate = useNavigate();
  const { review, error: loadError, loading, load } = useProjectReview(initial.id);
  const command = pending?.request.command;
  const recovery =
    command && 'projectId' in command && command.projectId === initial.id ? command : null;
  const [action, setAction] = useState<'complete' | 'archive' | 'restore' | 'reopen'>(
    recovery?.type === 'project.archive'
      ? 'archive'
      : initial.archivedAt
        ? 'restore'
        : initial.lifecycle === 'completed'
          ? 'reopen'
          : 'complete',
  );
  const [evidence, setEvidence] = useState(
    recovery?.type === 'project.complete' ? recovery.evidence : '',
  );
  const [checked, setChecked] = useState(false),
    [taskHandling, setTaskHandling] = useState<'keep' | 'detach' | 'archive'>('keep'),
    [simple, setSimple] = useState(recovery?.type === 'project.complete' && recovery.simple === true),
    [acknowledged, setAcknowledged] = useState(false),
    [error, setError] = useState('');
  const [drafts, setDrafts] = useState<Record<string, DecisionDraft | undefined>>(() =>
    Object.fromEntries(
      (recovery?.type === 'project.complete' ? (recovery.decisions ?? []) : []).map((row) => [
        row.id,
        { action: row.action, targetProjectId: row.targetProjectId, note: row.note },
      ]),
    ),
  );
  const decide = (id: string, patch: Partial<DecisionDraft>) =>
    setDrafts((previous) => ({
      ...previous,
      [id]: { action: 'keep', targetProjectId: null, note: '', ...previous[id], ...patch },
    }));
  const decisions = review ? completionDecisions(review, drafts) : null;
  const [bulkAction, setBulkAction] = useState<'archive' | 'keep' | ''>(''),
    [bulkNote, setBulkNote] = useState(''),
    [criteriaDraft, setCriteriaDraft] = useState('');
  async function saveCriteria() {
    if (!current || !criteriaDraft.trim()) return;
    setError('');
    try {
      const result = await save(
        {
          type: 'project.configure',
          scope,
          projectId: initial.id,
          expectedVersion: current.version,
          ...organizationDraft(current),
          lifecycle: current.lifecycle === 'completed' ? 'active' : current.lifecycle,
          criteria: criteriaDraft.trim(),
        },
        `/projetos/${initial.id}/ciclo`,
      );
      if (result) {
        setCriteriaDraft('');
        await load();
      }
    } catch (problem) {
      setError(messageOf(problem));
    }
  }
  const moveTargets = [
    { value: STANDALONE, label: 'Tarefa avulsa (sem projeto)' },
    ...state!.projects
      .filter(
        (project) =>
          project.id !== initial.id && !project.archivedAt && project.lifecycle !== 'completed',
      )
      .map((project) => ({ value: project.id, label: project.name })),
  ];
  const current = state!.projects.find((project) => project.id === initial.id);
  const stale = Boolean(
    review && (review.revision !== state!.revision || current?.version !== review.projectVersion),
  );
  const { release, confirmLeave } = useDraftGuard(Boolean(evidence));
  // Tasks and milestones are covered by explicit decisions; the rest still needs acknowledgement.
  const remaining = review
    ? review.pending.dependencies +
      (review.continuing?.studyPrograms.length ?? 0) +
      (review.continuing?.followups.length ?? 0) +
      (review.continuing?.curricula.length ?? 0) +
      review.outsideTarget.length
    : 0;
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!review) return;
    setError('');
    try {
      const target = { scope, projectId: initial.id, expectedVersion: review.projectVersion };
      const result = await save(
        action === 'complete'
          ? {
              type: 'project.complete',
              ...target,
              reviewRevision: review.revision,
              criteriaChecked: simple ? false : checked,
              evidence,
              acknowledgePending: acknowledged,
              decisions: decisions ?? [],
              ...(simple ? { simple: true } : {}),
            }
          : action === 'archive'
            ? {
                type: 'project.archive',
                ...target,
                reviewRevision: review.revision,
                ...(taskHandling !== 'keep' ? { taskHandling } : {}),
              }
            : action === 'restore'
              ? { type: 'project.restore', ...target, reviewRevision: review.revision }
              : { type: 'project.reopen', ...target },
        `/projetos/${initial.id}`,
      );
      if (result) {
        release();
        navigate(`/projetos/${initial.id}`);
      }
    } catch (problem) {
      setError(messageOf(problem));
    }
  }
  return (
    <>
      {confirmLeave}
      <PageTitle eyebrow="Projetos / Ciclo" title={current?.name ?? initial.name} />
      <Surface>
        <SectionHeader
          title="Revisar o projeto"
          actions={
            <Button
              variant="text"
              size="compact"
              disabled={loading || busy}
              onClick={() => {
                setChecked(false);
                setAcknowledged(false);
                void load().then((next) => {
                  if (!next) return;
                  setAction((previous) =>
                    next.archivedAt
                      ? 'restore'
                      : next.lifecycle === 'completed'
                        ? previous === 'archive'
                          ? 'archive'
                          : 'reopen'
                        : previous === 'archive'
                          ? 'archive'
                          : 'complete',
                  );
                });
              }}
            >
              Atualizar revisão
            </Button>
          }
        />
        {loadError && (
          <p className="error" role="alert">
            {loadError}
          </p>
        )}
        {loading && !review ? (
          <Skeleton label="Consultando pendências do projeto…" />
        ) : (
          review && (
            <form className="record-form" data-dirty={Boolean(evidence)} onSubmit={submit}>
              {stale && (
                <p className="error" role="alert">
                  O contexto mudou desde esta revisão. Atualize as pendências antes de confirmar.
                </p>
              )}
              <fieldset disabled={blocked({ type: 'project.complete', scope, projectId: initial.id }) || loading || !current}>
                <legend className="engine-sr-only">Revisão de ciclo do projeto</legend>
                <label htmlFor="project-cycle-action">Ação</label>
                <SelectField
                  id="project-cycle-action"
                  aria-label="Ação do projeto"
                  value={action}
                  onValueChange={(value) => {
                    setAction(value as typeof action);
                    setChecked(false);
                    setAcknowledged(false);
                  }}
                  options={
                    review.archivedAt
                      ? [{ value: 'restore', label: 'Restaurar projeto' }]
                      : review.lifecycle === 'completed'
                        ? [
                            { value: 'reopen', label: 'Reabrir projeto' },
                            { value: 'archive', label: 'Arquivar projeto' },
                          ]
                        : [
                            { value: 'complete', label: 'Concluir projeto' },
                            { value: 'archive', label: 'Arquivar projeto' },
                          ]
                  }
                />
                <dl className="management-values">
                  <dt>Tarefas pendentes</dt>
                  <dd>{review.pending.tasks}</dd>
                  <dt>Marcos pendentes</dt>
                  <dd>{review.pending.milestones}</dd>
                  <dt>Pré-requisitos pendentes</dt>
                  <dd>{review.pending.dependencies}</dd>
                </dl>
                {review.impact && (
                  <Disclosure label="O que há neste projeto">
                    <ul className="task-relations">
                      <li>{review.impact.tasks} tarefa(s), {review.impact.subtasks} subtarefa(s), {review.impact.taskDependencies} dependência(s) de tarefas</li>
                      <li>{review.impact.milestones} marco(s), {review.impact.stages} etapa(s), {review.impact.followups} acompanhamento(s)</li>
                      <li>{review.impact.references} referência(s), {review.impact.relations} relação(ões) entre projetos</li>
                      <li>{review.impact.sessions} sessão(ões) de foco ou estudo, {review.impact.history} registro(s) de histórico</li>
                    </ul>
                    <p className="field-help">
                      {review.impact.hasProgress
                        ? 'Há progresso ou evidência registrados: a exclusão é recusada para preservar o histórico. Conclua ou arquive o projeto.'
                        : 'Sem progresso registrado: a exclusão protegida é possível, com confirmação pelo nome.'}
                    </p>
                  </Disclosure>
                )}
                <Disclosure label="Conferir pendências">
                  <ul className="task-relations">
                    {review.tasks.map((task) => (
                      <li key={task.id}>
                        <Link to={`/tarefas/${task.id}`}>{task.title}</Link>
                      </li>
                    ))}
                    {review.milestones.map((milestone) => (
                      <li key={milestone.id}>
                        <Link to={`/marcos/${milestone.id}`}>{milestone.title}</Link>
                      </li>
                    ))}
                    {review.dependencies.map((project) => (
                      <li key={project.id}>
                        <Link to={`/projetos/${project.id}`}>{project.name}</Link>
                      </li>
                    ))}
                  </ul>
                </Disclosure>
                {Boolean(
                  review.continuing?.studyPrograms.length ||
                  review.continuing?.followups.length ||
                  review.continuing?.curricula.length,
                ) && (
                  <Disclosure label="Continuidade do projeto">
                    <p className="field-help">
                      Concluir ou arquivar o projeto suspende novas práticas e checagens. Os estados
                      e o histórico são preservados.
                    </p>
                    <ul className="task-relations">
                      {(review.continuing.curricula ?? []).map((curriculum) => (
                        <li key={curriculum.id}>
                          <Link to={`/estudos/curriculos/${curriculum.id}`}>
                            {curriculum.title}
                          </Link>
                          <span className="field-help">
                            {curriculum.pendingActivities} atividade(s) pendente(s)
                          </span>
                        </li>
                      ))}
                      {review.continuing.studyPrograms.map((program) => (
                        <li key={program.id}>
                          <Link to={`/programas/${program.id}`}>{program.title}</Link>
                          <span className="field-help">
                            Programa {program.status === 'active' ? 'ativo' : 'pausado'}
                          </span>
                        </li>
                      ))}
                      {review.continuing.followups.map((followup) => (
                        <li key={followup.id}>
                          <Link to={`/tarefas/acompanhamentos/${followup.id}`}>
                            {followup.title}
                          </Link>
                          <span className="field-help">
                            Acompanhamento {followup.status === 'active' ? 'ativo' : 'pausado'}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </Disclosure>
                )}
                {action === 'complete' ? (
                  <>
                    <CheckboxField
                      label="Conclusão simples (sem critério nem evidência)"
                      checked={simple}
                      onCheckedChange={(value) => setSimple(value === true)}
                    />
                    <p className="field-help">
                      Adequada a projetos pessoais comuns: conclui rápido, a observação é opcional e o histórico é preservado. Use a conclusão formal quando for preciso comprovar o resultado.
                    </p>
                    {!simple && (
                      <p className="prose">Critério: {review.criteria || 'Ainda não definido'}</p>
                    )}
                    {!review.criteria && !simple && (
                      <>
                        <label htmlFor="project-cycle-criteria">Critério de conclusão</label>
                        <TextAreaField
                          id="project-cycle-criteria"
                          rows={2}
                          maxLength={2000}
                          value={criteriaDraft}
                          onChange={(event) => setCriteriaDraft(event.target.value)}
                        />
                        <div className="form-actions">
                          <Button
                            size="compact"
                            disabled={!criteriaDraft.trim() || busy}
                            onClick={() => void saveCriteria()}
                          >
                            Salvar critério
                          </Button>
                        </div>
                        <p className="field-help">
                          Salvar o critério atualiza a revisão; suas decisões continuam preenchidas.
                        </p>
                      </>
                    )}
                    {!simple && (
                      <CheckboxField
                        label="Verifiquei o critério de conclusão"
                        checked={checked}
                        onCheckedChange={(value) => setChecked(value === true)}
                        required
                      />
                    )}
                    {review.tasks.length + review.milestones.length > 0 && (
                      <section
                        className="project-closure-decisions"
                        aria-label="Decisão sobre cada pendência"
                      >
                        <SectionHeader
                          title="Decida sobre cada pendência"
                          description="Nada é concluído, movido ou arquivado sem sua escolha. Manter aberta exige justificativa."
                        />
                        <div className="task-plan-row">
                          <label>
                            Aplicar a todas as pendências
                            <SelectField
                              aria-label="Decisão para todas as pendências"
                              value={bulkAction}
                              placeholder="Escolha"
                              onValueChange={(value) => setBulkAction(value as 'archive' | 'keep')}
                              options={bulkOptions}
                            />
                          </label>
                          <label>
                            Justificativa única
                            <TextField
                              aria-label="Justificativa para todas as pendências"
                              value={bulkNote}
                              maxLength={2000}
                              onChange={(event) => setBulkNote(event.target.value)}
                            />
                          </label>
                          <Button
                            size="compact"
                            disabled={!bulkAction || Array.from(bulkNote.trim()).length < 3}
                            onClick={() => {
                              if (!bulkAction) return;
                              const filled = bulkDecisions(review, bulkAction, bulkNote);
                              setDrafts((previous) => ({ ...previous, ...filled }));
                            }}
                          >
                            Aplicar a todas
                          </Button>
                        </div>
                        <p className="field-help">
                          O atalho só preenche as decisões abaixo (marcos ficam como “Manter
                          pendente”); revise e ajuste antes de confirmar. Cada decisão continua
                          registrada no histórico.
                        </p>
                        {[
                          ...review.tasks.map((row) => ({ ...row, kind: 'task' as const })),
                          ...review.milestones.map((row) => ({ ...row, kind: 'milestone' as const })),
                        ].map((row) => {
                          const draft = drafts[row.id];
                          return (
                            <div className="task-plan-row" key={row.id}>
                              <label>
                                {row.kind === 'task' ? 'Tarefa' : 'Marco'}: {row.title}
                                <SelectField
                                  aria-label={`Decisão para ${row.title}`}
                                  value={draft?.action ?? ''}
                                  placeholder="Escolha uma decisão"
                                  onValueChange={(value) =>
                                    decide(row.id, {
                                      action: value as DecisionDraft['action'],
                                      targetProjectId: null,
                                    })
                                  }
                                  options={
                                    row.kind === 'task'
                                      ? taskDecisionOptions
                                      : milestoneDecisionOptions
                                  }
                                />
                              </label>
                              {draft?.action === 'move' && (
                                <label>
                                  Destino
                                  <SelectField
                                    aria-label={`Destino de ${row.title}`}
                                    value={draft.targetProjectId ?? STANDALONE}
                                    onValueChange={(value) =>
                                      decide(row.id, {
                                        targetProjectId: value === STANDALONE ? null : value,
                                      })
                                    }
                                    options={moveTargets}
                                  />
                                </label>
                              )}
                              {(draft?.action === 'keep' || draft?.action === 'achieve' ||
                                draft?.action === 'complete') && (
                                <label>
                                  {draft.action === 'keep'
                                    ? 'Justificativa'
                                    : draft.action === 'achieve'
                                      ? 'Evidência do marco · opcional'
                                      : 'Nota de conclusão · opcional'}
                                  <TextField
                                    aria-label={`Nota para ${row.title}`}
                                    value={draft.note}
                                    maxLength={2000}
                                    required={draft.action === 'keep'}
                                    onChange={(event) => decide(row.id, { note: event.target.value })}
                                  />
                                </label>
                              )}
                            </div>
                          );
                        })}
                        {!decisions && (
                          <p className="field-help" role="status">
                            Falta decidir (ou justificar) alguma pendência.
                          </p>
                        )}
                      </section>
                    )}
                    {remaining > 0 && (
                      <CheckboxField
                        label="Conferi as pendências e as datas fora da meta"
                        checked={acknowledged}
                        onCheckedChange={(value) => setAcknowledged(value === true)}
                        required
                      />
                    )}
                    <label htmlFor="project-evidence">
                      {simple ? 'Observação (opcional)' : 'Evidência de conclusão'}
                    </label>
                    <TextAreaField
                      id="project-evidence"
                      required={!simple}
                      rows={4}
                      maxLength={2000}
                      value={evidence}
                      onChange={(event) => setEvidence(event.target.value)}
                    />
                    <p className="field-help">
                      Cada decisão vira um registro próprio no histórico, com a mesma autoria da
                      conclusão. Novas práticas e checagens ficam suspensas.
                    </p>
                  </>
                ) : action === 'archive' ? (
                  <>
                    {review.pending.tasks > 0 && (
                      <>
                        <label htmlFor="project-archive-tasks">Tarefas pendentes deste projeto</label>
                        <SelectField
                          id="project-archive-tasks"
                          value={taskHandling}
                          onValueChange={(value) => setTaskHandling(value as typeof taskHandling)}
                          options={[
                            { value: 'keep', label: 'Manter no projeto (ficam suspensas)' },
                            { value: 'detach', label: 'Tornar tarefas avulsas' },
                            { value: 'archive', label: 'Arquivar as tarefas' },
                          ]}
                        />
                      </>
                    )}
                    <p className="field-help">
                      Os vínculos e estados serão preservados. Tarefas, etapas, marcos e
                      acompanhamentos deste projeto ficam suspensos enquanto ele estiver arquivado.
                    </p>
                    {review.dependents.length > 0 && (
                      <>
                        <p className="field-help">
                          Estes projetos dependem deste pré-requisito e permanecerão bloqueados
                          enquanto ele estiver arquivado:
                        </p>
                        <ul className="task-relations">
                          {review.dependents.map((project) => (
                            <li key={project.relationId}>
                              <Link to={`/projetos/${project.projectId}`}>{project.name}</Link>
                            </li>
                          ))}
                        </ul>
                      </>
                    )}
                    <CheckboxField
                      label="Conferi o impacto do arquivamento"
                      checked={checked}
                      onCheckedChange={(value) => setChecked(value === true)}
                      required
                    />
                  </>
                ) : action === 'restore' ? (
                  <>
                    <p className="field-help">
                      Arquivado em{' '}
                      {review.archivedAt
                        ? new Date(review.archivedAt).toLocaleDateString('pt-BR')
                        : 'data indisponível'}
                      . Ao restaurar, voltam a ficar ativos: {review.pending.tasks} tarefa(s) e{' '}
                      {review.pending.milestones} marco(s) pendentes
                      {review.continuing?.followups.length
                        ? `, ${review.continuing.followups.length} acompanhamento(s)`
                        : ''}
                      {review.continuing?.studyPrograms.length
                        ? `, ${review.continuing.studyPrograms.length} programa(s) de estudo`
                        : ''}
                      .
                    </p>
                    {review.dependents.length > 0 && (
                      <p className="field-help">
                        Projetos que dependem deste deixam de ficar bloqueados pelo arquivamento:{' '}
                        {review.dependents.map((project) => project.name).join(', ')}.
                      </p>
                    )}
                    <CheckboxField
                      label="Conferi o que volta a ficar ativo"
                      checked={checked}
                      onCheckedChange={(value) => setChecked(value === true)}
                      required
                    />
                  </>
                ) : (
                  <p className="field-help">
                    A ação preserva os estados e registros anteriores. Nenhuma execução será criada.
                  </p>
                )}
                {review.outsideTarget.length > 0 && (
                  <Disclosure label={`Fora da meta · ${review.outsideTarget.length}`}>
                    <ul className="task-relations">
                      {review.outsideTarget.map((item) => (
                        <li key={item.id}>
                          <span>{item.title}</span>
                          <span className="field-help">{civilLabel(item.dueDate)}</span>
                        </li>
                      ))}
                    </ul>
                  </Disclosure>
                )}
                {action !== 'complete' && evidence && (
                  <>
                    <label htmlFor="preserved-project-evidence">
                      Rascunho de evidência preservado
                    </label>
                    <TextAreaField
                      id="preserved-project-evidence"
                      readOnly
                      value={evidence}
                      rows={3}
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
                    disabled={
                      stale ||
                      (action === 'complete' && ((!review.criteria && !simple) || !decisions)) ||
                      ((action === 'restore' || action === 'archive') && !checked)
                    }
                  >
                    {action === 'complete'
                      ? 'Confirmar conclusão'
                      : action === 'archive'
                        ? 'Confirmar arquivamento'
                        : action === 'restore'
                          ? 'Restaurar projeto'
                          : 'Reabrir projeto'}
                  </Button>
                  <Button asChild variant="text">
                    <Link to={`/projetos/${initial.id}`}>Voltar ao projeto</Link>
                  </Button>
                </div>
              </fieldset>
            </form>
          )
        )}
      </Surface>
    </>
  );
}

export function ProjectRelations() {
  const { id } = useParams();
  const { state, scope, save, busy, pending, blocked } = useApp();
  const navigate = useNavigate();
  const [initial] = useState(() => state!.projects.find((project) => project.id === id));
  const command = pending?.request.command;
  const recovery =
    command?.type === 'project.relation.create' && command.projectId === id ? command : null;
  const [target, setTarget] = useState(recovery?.toProjectId ?? ''),
    [type, setType] = useState<ProjectRelationType>(recovery?.relationType ?? 'related_to'),
    [strength, setStrength] = useState<'required' | 'recommended'>(recovery?.strength ?? 'required'),
    [version, setVersion] = useState(recovery?.expectedVersion ?? initial?.version ?? 0),
    [error, setError] = useState(''),
    [removing, setRemoving] = useState<string | null>(null);
  const current = state!.projects.find((project) => project.id === id);
  const stale = Boolean(current && current.version !== version);
  const { release, confirmLeave } = useDraftGuard(Boolean(target));
  const relations = (state!.relations ?? []).filter((relation) => relation.fromProjectId === id);
  const deletion = relations.find((relation) => relation.id === removing);
  const [deleteVersion, setDeleteVersion] = useState(0);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!initial) return;
    setError('');
    try {
      const result = await save(
        {
          type: 'project.relation.create',
          scope,
          projectId: initial.id,
          expectedVersion: version,
          toProjectId: target,
          relationType: type,
          ...(type === 'depends_on' && strength === 'recommended' ? { strength } : {}),
        },
        `/projetos/${initial.id}`,
      );
      if (result) {
        release();
        navigate(`/projetos/${initial.id}`);
      }
    } catch (problem) {
      setError(messageOf(problem));
    }
  }
  async function remove() {
    if (!deletion) return;
    try {
      const result = await save(
        {
          type: 'project.relation.delete',
          scope,
          relationId: deletion.id,
          expectedVersion: deleteVersion,
        },
        `/projetos/${id}`,
      );
      if (result) {
        release();
        navigate(`/projetos/${id}`);
      }
    } catch (problem) {
      setError(messageOf(problem));
      setRemoving(null);
    }
  }
  if (!initial) return <PageTitle eyebrow="Projetos" title="Projeto indisponível" />;
  return (
    <>
      {confirmLeave}
      <PageTitle eyebrow="Projetos / Relações" title={current?.name ?? initial.name} />
      <Surface>
        <SectionHeader title="Conectar projetos" />
        <form className="record-form" data-dirty={Boolean(target)} onSubmit={submit}>
          {stale && (
            <div className="management-review" role="alert">
              <p>O projeto mudou. Revise as relações atuais antes de continuar.</p>
              <Button onClick={() => setVersion(current!.version)}>Revisar versão atual</Button>
            </div>
          )}
          <fieldset disabled={blocked({ type: 'project.relation.create', scope, projectId: initial.id }) || !current || Boolean(current.archivedAt)}>
            <legend className="engine-sr-only">Relação de projeto</legend>
            <label htmlFor="project-relation-type">Relação</label>
            <SelectField
              id="project-relation-type"
              value={type}
              onValueChange={(value) => setType(value as ProjectRelationType)}
              options={[
                { value: 'related_to', label: 'Relacionado a' },
                { value: 'depends_on', label: 'Depende de' },
                { value: 'parent_of', label: 'Contém' },
              ]}
            />
            <label htmlFor="project-relation-target">Outro projeto</label>
            <SelectField
              id="project-relation-target"
              aria-label="Outro projeto"
              required
              value={target}
              onValueChange={setTarget}
              placeholder="Escolha um projeto"
              options={state!.projects
                .filter((project) => project.id !== id && !project.archivedAt)
                .map((project) => ({ value: project.id, label: project.name }))}
            />
            {type === 'depends_on' && (
              <>
                <label htmlFor="project-relation-strength">Força da dependência</label>
                <SelectField
                  id="project-relation-strength"
                  value={strength}
                  onValueChange={(value) => setStrength(value as 'required' | 'recommended')}
                  options={[
                    { value: 'required', label: 'Obrigatória (bloqueia a execução)' },
                    { value: 'recommended', label: 'Recomendada (apenas avisa)' },
                  ]}
                />
              </>
            )}
            <p className="field-help">
              Dependência obrigatória impede a execução até o pré-requisito ser concluído; a
              recomendada só orienta. Se um pré-requisito for cancelado, dispense a relação.
              Relação informativa e hierarquia não duplicam registros.
            </p>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <div className="form-actions">
              <Button variant="primary" type="submit" disabled={stale}>
                Salvar relação
              </Button>
              <Button asChild variant="text">
                <Link to={`/projetos/${id}`}>Voltar ao projeto</Link>
              </Button>
            </div>
          </fieldset>
        </form>
        <ul className="task-relations">
          {relations.map((relation) => (
            <li key={relation.id}>
              <span>
                {relation.type === 'depends_on'
                  ? 'Depende de'
                  : relation.type === 'parent_of'
                    ? 'Contém'
                    : 'Relacionado a'}
                {relation.type === 'depends_on' && relation.strength === 'recommended'
                  ? ' (recomendada)'
                  : ''}{' '}
                {state!.projects.find((project) => project.id === relation.toProjectId)?.name ??
                  'projeto indisponível'}
              </span>
              <Button
                variant="text"
                size="compact"
                disabled={blocked({ type: 'project.relation.delete', scope, relationId: relation.id }) || Boolean(current?.archivedAt)}
                onClick={() => {
                  setRemoving(relation.id);
                  setDeleteVersion(relation.version);
                }}
              >
                Remover relação
              </Button>
            </li>
          ))}
        </ul>
      </Surface>
      <DialogModal
        open={Boolean(removing)}
        onOpenChange={(open) => {
          if (!open) setRemoving(null);
        }}
        title="Remover relação?"
        description="Dispensa a relação, inclusive se o pré-requisito foi cancelado. Os dois projetos e seus registros serão preservados."
        dismissible={!busy}
      >
        <div className="actions">
          <Button
            variant="primary"
            disabled={
              blocked({ type: 'project.relation.delete', scope, relationId: deletion?.id ?? '' }) ||
              !deletion ||
              deletion.version !== deleteVersion
            }
            onClick={() => void remove()}
          >
            Confirmar remoção
          </Button>
          <Button onClick={() => setRemoving(null)}>Cancelar</Button>
        </div>
      </DialogModal>
    </>
  );
}
