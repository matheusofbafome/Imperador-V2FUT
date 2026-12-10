import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type {
  Command,
  Project,
  Reference,
  ReferenceInput,
  ReferenceTarget,
  StudySubject,
  StudySubjectInput,
  StudyProgram,
  Task,
  WorkspaceState,
} from '@imperador/contracts';
import {
  parseReferenceInput,
  parseStudySubjectInput,
  parseStudyProgramInput,
} from '@imperador/domain';
import {
  Button,
  CheckboxField,
  DialogModal,
  Disclosure,
  SelectField,
} from '@imperador/interface-engine/controls';
import { DataGrid, SectionHeader, Surface } from '@imperador/interface-engine/primitives';
import { messageOf } from './api';
import { useApp } from './state';
import { PageTitle, useDraftGuard } from './ui';
import {
  initialReference,
  ReferenceFields,
  SubjectFields,
  initialProgramSchedule,
  programAdvancedInput,
  ProgramScheduleFields,
  type ProgramScheduleDraft,
} from './ProjectResourceFields';
import { taskReadOnly } from './TaskLifecycle';

type ResourceKind = 'reference' | 'subject' | 'program';
type Resource = Reference | StudySubject | StudyProgram;
const paths: Record<ResourceKind, string> = {
  reference: 'referencias',
  subject: 'materias',
  program: 'programas',
};
const labels: Record<ResourceKind, string> = {
  reference: 'referência',
  subject: 'matéria',
  program: 'programa',
};
const programLabels = { active: 'Ativo', paused: 'Pausado', completed: 'Encerrado' };
const recordName = (record: Resource) => ('name' in record ? record.name : record.title);
const getRecord = (state: WorkspaceState, kind: ResourceKind, id?: string): Resource | undefined =>
  kind === 'reference'
    ? state.references?.find((item) => item.id === id)
    : kind === 'subject'
      ? state.subjects?.find((item) => item.id === id)
      : state.studyPrograms?.find((item) => item.id === id);
const pickReference = (value: Partial<ReferenceInput>): ReferenceInput => ({
  title: value.title ?? '',
  kind: value.kind ?? 'url',
  locator: value.locator ?? '',
  excerpt: value.excerpt ?? '',
  provenance: value.provenance ?? '',
  atenaAllowed: value.atenaAllowed ?? false,
});

export function ProjectResources({ project }: { project: Project }) {
  const { state } = useApp();
  const [archived, setArchived] = useState(false);
  const subjectIds = new Set(
    (state!.subjectProjects ?? [])
      .filter((link) => link.projectId === project.id)
      .map((link) => link.subjectId),
  );
  const targets: Record<ReferenceTarget, Set<string>> = {
    project: new Set([project.id]),
    subject: subjectIds,
    task: new Set(
      state!.tasks.filter((task) => task.projectId === project.id).map((task) => task.id),
    ),
    milestone: new Set(
      state!.milestones
        .filter((milestone) => milestone.projectId === project.id)
        .map((milestone) => milestone.id),
    ),
    program: new Set(
      (state!.studyPrograms ?? [])
        .filter((program) => program.projectId === project.id)
        .map((program) => program.id),
    ),
  };
  const referenceIds = new Set(
    (state!.referenceLinks ?? [])
      .filter((link) => targets[link.targetType].has(link.targetId))
      .map((link) => link.referenceId),
  );
  const subjects = (state!.subjects ?? []).filter(
    (subject) => subjectIds.has(subject.id) && (archived || !subject.archivedAt),
  );
  const references = (state!.references ?? []).filter(
    (reference) => referenceIds.has(reference.id) && (archived || !reference.archivedAt),
  );
  const programs = (state!.studyPrograms ?? []).filter(
    (program) => program.projectId === project.id && (archived || !program.archivedAt),
  );
  const locked = Boolean(project.archivedAt) || project.lifecycle === 'completed';
  return (
    <Surface>
      <Disclosure label="Estudos e referências">
        <div className="actions">
          <CheckboxField
            label="Mostrar recursos arquivados"
            checked={archived}
            onCheckedChange={(checked) => setArchived(checked === true)}
          />
          <Button asChild size="compact" variant="text" disabled={locked}>
            <Link to={`/projetos/${project.id}/recursos`}>Gerenciar vínculos</Link>
          </Button>
        </div>
        <SectionHeader title="Matérias" />
        {subjects.length ? (
          <ul className="task-relations">
            {subjects.map((subject) => (
              <li key={subject.id}>
                <Link to={`/materias/${subject.id}`}>{subject.name}</Link>
                <span className="field-help">
                  {subject.archivedAt ? 'Arquivada' : 'Histórico compartilhado pelos vínculos'}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="field-help">Nenhuma matéria vinculada.</p>
        )}
        <SectionHeader
          title="Programas de estudo"
          actions={
            !locked &&
            project.scope === 'pessoal' &&
            subjects.some((subject) => !subject.archivedAt) ? (
              <Button asChild size="compact" variant="text">
                <Link to={`/programas/novo?projeto=${project.id}`}>Criar programa</Link>
              </Button>
            ) : undefined
          }
        />
        {programs.length ? (
          <DataGrid
            rows={programs}
            rowKey={(program) => program.id}
            caption="Programas do projeto"
            columns={[
              {
                key: 'name',
                label: 'Prática',
                render: (program) => <Link to={`/programas/${program.id}`}>{program.title}</Link>,
              },
              {
                key: 'status',
                label: 'Situação',
                render: (program) =>
                  program.archivedAt ? 'Arquivado' : programLabels[program.status],
              },
              {
                key: 'planned',
                label: 'Por prática',
                align: 'end',
                mono: true,
                render: (program) => `${program.minutes} min previstos`,
              },
              {
                key: 'action',
                label: 'Próxima ação',
                render: (program) =>
                  program.activeTaskId ? (
                    <Link to={`/tarefas/${program.activeTaskId}`}>Abrir prática</Link>
                  ) : (
                    (program.nextDate ?? 'Sem nova prática')
                  ),
              },
            ]}
          />
        ) : (
          <p className="field-help">Nenhum programa de estudo neste projeto.</p>
        )}
        <SectionHeader title="Referências" />
        {references.length ? (
          <ul className="task-relations">
            {references.map((reference) => (
              <li key={reference.id}>
                <Link to={`/referencias/${reference.id}`}>{reference.title}</Link>
                <span className="field-help">
                  {reference.archivedAt ? 'Arquivada' : reference.kind === 'url' ? 'Link' : 'Texto'}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="field-help">Nenhuma referência vinculada.</p>
        )}
      </Disclosure>
    </Surface>
  );
}

export function TaskStudyContext({ task }: { task: Task }) {
  const { state, scope } = useApp();
  const subject = state!.subjects?.find((item) => item.id === task.studySubjectId);
  const program = state!.studyPrograms?.find((item) => item.id === task.studyProgramId);
  const references = (state!.references ?? []).filter((reference) =>
    (state!.referenceLinks ?? []).some(
      (link) =>
        link.referenceId === reference.id &&
        ((link.targetType === 'task' && link.targetId === task.id) ||
          (link.targetType === 'subject' && link.targetId === task.studySubjectId) ||
          (link.targetType === 'program' && link.targetId === task.studyProgramId)),
    ),
  );
  if (scope !== 'pessoal' && !references.length) return null;
  return (
    <Surface>
      <Disclosure label="Estudo e fontes">
        {subject ? (
          <p>
            Matéria · <Link to={`/materias/${subject.id}`}>{subject.name}</Link>
            {subject.archivedAt ? ' · Arquivada' : ''}
          </p>
        ) : (
          <p className="field-help">Nenhuma matéria vinculada.</p>
        )}
        {program && (
          <p>
            Programa · <Link to={`/programas/${program.id}`}>{program.title}</Link> ·{' '}
            {program.minutes} minutos previstos por prática
          </p>
        )}
        {program && (
          <p className="field-help">
            O planejamento não conta como tempo estudado. A prática usa o mesmo registro desta
            tarefa.
          </p>
        )}
        {references.length > 0 && (
          <ul className="task-relations">
            {references.map((reference) => (
              <li key={reference.id}>
                <Link to={`/referencias/${reference.id}`}>{reference.title}</Link>
                {reference.archivedAt && <span className="field-help">Arquivada</span>}
              </li>
            ))}
          </ul>
        )}
        {scope === 'pessoal' && !program && !taskReadOnly(task, state!.projects) && (
          <Button asChild size="compact" variant="text">
            <Link to={`/tarefas/${task.id}/estudo`}>Vincular matéria</Link>
          </Button>
        )}
      </Disclosure>
    </Surface>
  );
}
export function TaskStudyEditor() {
  const { id } = useParams();
  const { state } = useApp();
  const task = state!.tasks.find((item) => item.id === id);
  return task ? (
    <TaskStudyForm key={task.id} initial={task} />
  ) : (
    <PageTitle eyebrow="Tarefas" title="Tarefa indisponível" />
  );
}
function TaskStudyForm({ initial }: { initial: Task }) {
  const { state, scope, save, busy, pending, blocked } = useApp();
  const recovery =
    pending?.request.command.type === 'task.study' && pending.request.command.taskId === initial.id
      ? pending.request.command
      : null;
  const [subjectId, setSubjectId] = useState<string | null>(
    recovery ? recovery.subjectId : initial.studySubjectId,
  );
  const [version, setVersion] = useState(recovery?.expectedVersion ?? initial.version);
  const [base, setBase] = useState(initial.studySubjectId);
  const [error, setError] = useState('');
  const { release, confirmLeave } = useDraftGuard(subjectId !== base);
  const navigate = useNavigate();
  const current = state!.tasks.find((item) => item.id === initial.id);
  const changed = Boolean(current && current.version !== version);
  const locked =
    !current ||
    taskReadOnly(current, state!.projects) ||
    Boolean(current.studyProgramId) ||
    scope !== 'pessoal';
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    try {
      const result = await save({
        type: 'task.study',
        scope,
        taskId: initial.id,
        expectedVersion: version,
        subjectId,
      });
      if (result) {
        release();
        navigate(`/tarefas/${initial.id}`);
      }
    } catch (reason) {
      setError(messageOf(reason));
    }
  }
  return (
    <>
      {confirmLeave}
      <PageTitle eyebrow="Tarefas / Estudo" title={current?.title ?? initial.title} />
      <Surface>
        <form className="record-form" data-dirty={subjectId !== base} onSubmit={submit}>
          {changed && (
            <div role="alert" className="management-review">
              <p>
                A tarefa mudou. Matéria atual:{' '}
                {state!.subjects?.find((item) => item.id === current!.studySubjectId)?.name ??
                  'Sem matéria'}
                .
              </p>
              <Button
                onClick={() => {
                  if (subjectId === base) setSubjectId(current!.studySubjectId);
                  setBase(current!.studySubjectId);
                  setVersion(current!.version);
                }}
              >
                Revisar vínculo atual
              </Button>
            </div>
          )}
          {locked && (
            <p className="field-help">
              Tarefas de programa mantêm a matéria de origem. Registros suspensos precisam ser
              reabertos antes de alterar vínculos.
            </p>
          )}
          <fieldset disabled={blocked({ type: 'task.study', scope, taskId: initial.id }) || locked}>
            <legend>Matéria desta prática</legend>
            <SelectField
              aria-label="Matéria desta prática"
              value={subjectId ?? 'none'}
              onValueChange={(value) => setSubjectId(value === 'none' ? null : value)}
              options={[
                { value: 'none', label: 'Sem matéria' },
                ...(state!.subjects ?? [])
                  .filter((subject) => !subject.archivedAt || subject.id === subjectId)
                  .map((subject) => ({ value: subject.id, label: subject.name })),
              ]}
            />
            <p className="field-help">
              Vincular uma matéria não cria uma sessão nem registra tempo de estudo.
            </p>
            <Button variant="primary" type="submit" disabled={changed}>
              Salvar vínculo
            </Button>
          </fieldset>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </form>
      </Surface>
      <Button asChild variant="text">
        <Link to={`/tarefas/${initial.id}`}>Voltar à tarefa</Link>
      </Button>
    </>
  );
}

export function ProjectResourceLinks() {
  const { projectId } = useParams();
  const { state, scope, save, busy, pending, blocked } = useApp();
  const project = state!.projects.find((item) => item.id === projectId);
  const navigate = useNavigate();
  const [kind, setKind] = useState<'reference' | 'subject'>('reference');
  const [selected, setSelected] = useState(''),
    [error, setError] = useState('');
  const options =
    kind === 'reference'
      ? (state!.references ?? [])
          .filter((item) => !item.archivedAt)
          .map((item) => ({ value: item.id, label: item.title }))
      : (state!.subjects ?? [])
          .filter((item) => !item.archivedAt)
          .map((item) => ({ value: item.id, label: item.name }));
  if (!project) return <PageTitle eyebrow="Projetos / Vínculos" title="Projeto indisponível" />;
  const locked = Boolean(project.archivedAt) || project.lifecycle === 'completed';
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    const record = getRecord(state!, kind, selected);
    if (!record || !projectId) return;
    try {
      const result = await save(
        kind === 'reference'
          ? {
              type: 'reference.link',
              scope,
              referenceId: record.id,
              expectedVersion: record.version,
              targetType: 'project',
              targetId: projectId,
            }
          : {
              type: 'subject.project.link',
              scope,
              subjectId: record.id,
              expectedVersion: record.version,
              projectId,
            },
        `/projetos/${projectId}`,
      );
      if (result) navigate(`/projetos/${projectId}`);
    } catch (reason) {
      setError(messageOf(reason));
    }
  }
  return (
    <>
      <PageTitle eyebrow="Projetos / Vínculos" title={project.name} />
      <Surface>
        <form className="record-form" onSubmit={submit}>
          <fieldset
            disabled={
              blocked(
                kind === 'reference'
                  ? { type: 'reference.link', scope, referenceId: selected }
                  : { type: 'subject.project.link', scope, subjectId: selected },
              ) || locked
            }
          >
            <legend>Vincular um registro existente</legend>
            <SelectField
              aria-label="Tipo de vínculo"
              value={kind}
              onValueChange={(value) => {
                setKind(value as 'reference' | 'subject');
                setSelected('');
              }}
              options={[
                { value: 'reference', label: 'Referência' },
                ...(scope === 'pessoal' ? [{ value: 'subject', label: 'Matéria' }] : []),
              ]}
            />
            <SelectField
              aria-label="Registro para vincular"
              required
              value={selected}
              onValueChange={setSelected}
              placeholder="Escolha o registro"
              options={options}
            />
            {!options.length && (
              <p className="field-help">Nenhum registro disponível neste contexto.</p>
            )}
            {error && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
            <div className="actions">
              <Button type="submit" variant="primary" disabled={!selected}>
                Vincular ao projeto
              </Button>
              <Button asChild variant="text">
                <Link to={`/${paths[kind]}/nova?projeto=${project.id}`}>Criar {labels[kind]}</Link>
              </Button>
            </div>
          </fieldset>
        </form>
      </Surface>
      <Button asChild variant="text">
        <Link to={`/projetos/${project.id}`}>Voltar ao projeto</Link>
      </Button>
    </>
  );
}

export function ResourceEditor({ kind }: { kind: ResourceKind }) {
  const { id } = useParams();
  return <ResourceRecordForm key={`${kind}:${id ?? 'new'}`} kind={kind} id={id} />;
}
function ResourceRecordForm({ kind, id }: { kind: ResourceKind; id?: string }) {
  const { state, scope, save, busy, pending, blocked } = useApp();
  const inStudies = useLocation().pathname.startsWith('/estudos/');
  const [search] = useSearchParams();
  const [initial] = useState(() => getRecord(state!, kind, id));
  const current = getRecord(state!, kind, id);
  const recovery = pending?.request.command;
  const referenceSource =
    (recovery?.type === 'reference.create' && !id) ||
    (recovery?.type === 'reference.update' && recovery.referenceId === id)
      ? (recovery as Extract<Command, { type: 'reference.create' | 'reference.update' }>)
      : kind === 'reference'
        ? (initial as Reference | undefined)
        : undefined;
  const subjectSource =
    (recovery?.type === 'subject.create' && !id) ||
    (recovery?.type === 'subject.update' && recovery.subjectId === id)
      ? (recovery as Extract<Command, { type: 'subject.create' | 'subject.update' }>)
      : kind === 'subject'
        ? (initial as StudySubject | undefined)
        : undefined;
  const programSource =
    (recovery?.type === 'studyProgram.create' && !id) ||
    (recovery?.type === 'studyProgram.update' && recovery.programId === id)
      ? (recovery as Extract<Command, { type: 'studyProgram.create' | 'studyProgram.update' }>)
      : kind === 'program'
        ? (initial as StudyProgram | undefined)
        : undefined;
  const [reference, setReference] = useState<ReferenceInput>(() =>
    pickReference(referenceSource ?? initialReference()),
  );
  const [subject, setSubject] = useState<StudySubjectInput>(() => ({
    name: subjectSource?.name ?? '',
    objective: subjectSource?.objective ?? '',
    weeklyPlan: subjectSource?.weeklyPlan ?? (initial as StudySubject | undefined)?.weeklyPlan ?? [],
    tags: subjectSource?.tags ?? [],
    relatedSubjectIds: subjectSource?.relatedSubjectIds ?? [],
  }));
  const [program, setProgram] = useState<ProgramScheduleDraft>(() =>
    initialProgramSchedule(programSource, true),
  );
  const [subjectId, setSubjectId] = useState(programSource?.subjectId ?? '');
  const [projectId, setProjectId] = useState(
    programSource?.projectId ?? search.get('projeto') ?? '',
  );
  const [stageId, setStageId] = useState<string | null>(programSource?.stageId ?? null);
  const [version, setVersion] = useState(
    recovery &&
      'expectedVersion' in recovery &&
      (referenceSource === recovery || subjectSource === recovery || programSource === recovery)
      ? recovery.expectedVersion
      : (initial?.version ?? 0),
  );
  const values = { reference, subject, program, subjectId, projectId, stageId };
  const [base, setBase] = useState(() => JSON.stringify(values));
  const dirty = JSON.stringify(values) !== base;
  const { release, confirmLeave } = useDraftGuard(dirty);
  const [error, setError] = useState(''),
    [action, setAction] = useState<
      'archive' | 'restore' | 'delete' | 'pause' | 'resume' | 'complete' | null
    >(null);
  const [linkProject, setLinkProject] = useState(search.get('projeto') ?? '');
  const navigate = useNavigate();
  const stale = Boolean(current && current.version !== version),
    removed = Boolean(id && !current);
  const archived = Boolean(current?.archivedAt);
  const attachedProjects =
    kind === 'reference'
      ? (state!.referenceLinks ?? [])
          .filter((link) => link.referenceId === id && link.targetType === 'project')
          .map((link) => link.targetId)
      : kind === 'subject'
        ? (state!.subjectProjects ?? [])
            .filter((link) => link.subjectId === id)
            .map((link) => link.projectId)
        : [projectId];
  const returnProject = state!.projects.find(
    (project) => project.id === projectId || attachedProjects.includes(project.id),
  );
  const backTo = inStudies
    ? `/estudos/${paths[kind]}`
    : returnProject
      ? `/projetos/${returnProject.id}`
      : '/projetos';
  const programProject =
    kind === 'program' ? state!.projects.find((project) => project.id === projectId) : null;
  const programLocked =
    Boolean(programProject?.archivedAt) || programProject?.lifecycle === 'completed';
  const readOnly =
    blocked(
      kind === 'reference'
        ? id
          ? { type: 'reference.update', scope, referenceId: id }
          : { type: 'reference.create', scope }
        : kind === 'subject'
          ? id
            ? { type: 'subject.update', scope, subjectId: id }
            : { type: 'subject.create', scope }
          : id
            ? { type: 'studyProgram.update', scope, programId: id }
            : { type: 'studyProgram.create', scope },
    ) || removed || (kind !== 'reference' && scope !== 'pessoal');
  const projectOptions = state!.projects.filter(
    (project) => !project.archivedAt && project.lifecycle !== 'completed',
  );
  const latest = {
    reference: kind === 'reference' && current ? pickReference(current as Reference) : reference,
    subject:
      kind === 'subject' && current
        ? {
            name: (current as StudySubject).name,
            objective: (current as StudySubject).objective,
            weeklyPlan: (current as StudySubject).weeklyPlan,
            tags: (current as StudySubject).tags,
            relatedSubjectIds: (current as StudySubject).relatedSubjectIds,
          }
        : subject,
    program:
      kind === 'program' && current ? initialProgramSchedule(current as StudyProgram, true) : program,
    subjectId: kind === 'program' && current ? (current as StudyProgram).subjectId : subjectId,
    projectId: kind === 'program' && current ? (current as StudyProgram).projectId : projectId,
    stageId: kind === 'program' && current ? (current as StudyProgram).stageId : stageId,
  };
  function reviewCurrent() {
    if (!current) return;
    const original = JSON.parse(base) as typeof values;
    function merge<T extends object>(before: T, edited: T, saved: T): T {
      return Object.fromEntries(
        Object.keys(edited).map((field) => {
          const key = field as keyof T;
          return [
            key,
            JSON.stringify(edited[key]) === JSON.stringify(before[key]) ? saved[key] : edited[key],
          ];
        }),
      ) as T;
    }
    setReference(merge(original.reference, reference, latest.reference));
    setSubject(merge(original.subject, subject, latest.subject));
    setProgram(merge(original.program, program, latest.program));
    if (subjectId === original.subjectId) setSubjectId(latest.subjectId);
    if (projectId === original.projectId) setProjectId(latest.projectId ?? '');
    if (stageId === original.stageId) setStageId(latest.stageId);
    setBase(JSON.stringify(latest));
    setVersion(current.version);
    setError('');
  }

  if (id && !initial)
    return <PageTitle eyebrow="Projetos / Recursos" title="Registro indisponível" />;
  async function apply(command: Command, created = false) {
    setError('');
    try {
      const result = await save(command, created ? (inStudies ? backTo : undefined) : backTo);
      setAction(null);
      if (result) {
        release();
        navigate(
          created
            ? `${inStudies ? '/estudos' : ''}/${paths[kind]}/${result.receipt.entityId}${linkProject ? `?projeto=${linkProject}` : ''}`
            : backTo,
        );
      }
    } catch (reason) {
      setError(messageOf(reason));
      setAction(null);
    }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    try {
      let command: Command;
      if (kind === 'reference') {
        const input = parseReferenceInput(reference);
        command = id
          ? { type: 'reference.update', scope, referenceId: id, expectedVersion: version, ...input }
          : { type: 'reference.create', scope, ...input };
      } else if (kind === 'subject') {
        const input = parseStudySubjectInput(subject);
        command = id
          ? { type: 'subject.update', scope, subjectId: id, expectedVersion: version, ...input }
          : { type: 'subject.create', scope, ...input };
      } else {
        const input = parseStudyProgramInput({
          ...program,
          adv: undefined,
          ...programAdvancedInput(program.adv),
          subjectId,
          projectId: projectId || null,
          stageId: projectId ? stageId : null,
          minutes: Number(program.minutes),
          endDate: program.endDate || null,
          time: program.time || null,
        });
        command = id
          ? {
              type: 'studyProgram.update',
              scope,
              programId: id,
              expectedVersion: version,
              ...input,
            }
          : { type: 'studyProgram.create', scope, ...input };
      }
      await apply(command, !id);
    } catch (reason) {
      setError(messageOf(reason));
    }
  }
  async function lifecycle() {
    if (!id || !action) return;
    if (kind === 'program' && ['pause', 'resume', 'complete'].includes(action)) {
      await apply({
        type: 'studyProgram.state',
        scope,
        programId: id,
        expectedVersion: version,
        status: action === 'pause' ? 'paused' : action === 'resume' ? 'active' : 'completed',
      });
      return;
    }
    if (action !== 'archive' && action !== 'restore' && action !== 'delete') return;
    await apply(
      kind === 'reference'
        ? { type: `reference.${action}`, scope, referenceId: id, expectedVersion: version }
        : kind === 'subject'
          ? { type: `subject.${action}`, scope, subjectId: id, expectedVersion: version }
          : { type: `studyProgram.${action}`, scope, programId: id, expectedVersion: version },
    );
  }
  async function link(target: string, remove: boolean) {
    if (!id || !target || kind === 'program') return;
    await apply(
      kind === 'reference'
        ? {
            type: remove ? 'reference.unlink' : 'reference.link',
            scope,
            referenceId: id,
            expectedVersion: version,
            targetType: 'project',
            targetId: target,
          }
        : {
            type: remove ? 'subject.project.unlink' : 'subject.project.link',
            scope,
            subjectId: id,
            expectedVersion: version,
            projectId: target,
          },
    );
  }
  return (
    <>
      {confirmLeave}
      <PageTitle
        eyebrow={inStudies ? 'Estudos / Organização' : 'Projetos / Estudos e referências'}
        title={initial ? recordName(initial) : `Criar ${labels[kind]}`}
      />
      <Surface>
        <form className="record-form" data-dirty={dirty} onSubmit={submit}>
          {removed && (
            <p className="error" role="alert">
              O registro foi removido. Seu rascunho permanece disponível.
            </p>
          )}
          {stale && (
            <div className="management-review" role="alert">
              <p>
                O registro mudou. Confira a versão atual. Campos que você editou permanecem no
                rascunho; os demais recebem a atualização.
              </p>
              <Disclosure label="Conferir registro atual">
                <fieldset disabled>
                  <legend className="engine-sr-only">Versão atual do registro</legend>
                  {kind === 'reference' ? (
                    <ReferenceFields
                      prefix="latest-reference"
                      value={latest.reference}
                      onChange={() => undefined}
                    />
                  ) : kind === 'subject' ? (
                    <SubjectFields
                      prefix="latest-subject"
                      value={latest.subject}
                      onChange={() => undefined}
                    />
                  ) : (
                    <>
                      <p>
                        Matéria:{' '}
                        {state!.subjects?.find((item) => item.id === latest.subjectId)?.name ??
                          'Indisponível'}{' '}
                        · Projeto:{' '}
                        {state!.projects.find((item) => item.id === latest.projectId)?.name ??
                          'Indisponível'}
                      </p>
                      <p>
                        Etapa:{' '}
                        {state!.stages.find((item) => item.id === latest.stageId)?.name ??
                          'Sem etapa'}
                      </p>
                      <ProgramScheduleFields
                        prefix="latest-program"
                        value={latest.program}
                        onChange={() => undefined}
                      />
                    </>
                  )}
                </fieldset>
              </Disclosure>
              <Button onClick={reviewCurrent}>Revisar versão atual</Button>
            </div>
          )}
          {archived && <p className="field-help">Registro arquivado. Restaure para editar.</p>}
          {programLocked && (
            <p className="field-help">Reabra ou restaure o projeto antes de alterar o programa.</p>
          )}
          <fieldset disabled={readOnly || archived || programLocked}>
            <legend className="engine-sr-only">Editar {labels[kind]}</legend>
            {kind === 'reference' && <ReferenceFields value={reference} onChange={setReference} />}
            {kind === 'subject' && <SubjectFields value={subject} onChange={setSubject} />}
            {kind === 'program' && (
              <>
                <label>
                  Matéria
                  <SelectField
                    aria-label="Matéria do programa"
                    disabled={Boolean(id)}
                    required
                    value={subjectId}
                    onValueChange={setSubjectId}
                    options={(state!.subjects ?? [])
                      .filter((item) => !item.archivedAt || item.id === subjectId)
                      .map((item) => ({ value: item.id, label: item.name }))}
                  />
                </label>
                <label>
                  Projeto
                  <SelectField
                    aria-label="Projeto do programa"
                    disabled={Boolean(id)}
                    value={projectId || 'none'}
                    onValueChange={(value) => {
                      setProjectId(value === 'none' ? '' : value);
                      setStageId(null);
                    }}
                    options={[{ value: 'none', label: 'Sem projeto (hábito de estudo)' }, ...state!.projects
                      .filter((item) => projectOptions.includes(item) || item.id === projectId)
                      .map((item) => ({ value: item.id, label: item.name }))]}
                  />
                </label>
                <label>
                  Etapa
                  <SelectField
                    aria-label="Etapa do programa"
                    disabled={Boolean(id)}
                    value={stageId ?? 'none'}
                    onValueChange={(value) => setStageId(value === 'none' ? null : value)}
                    options={[
                      { value: 'none', label: 'Sem etapa' },
                      ...state!.stages
                        .filter((stage) => stage.projectId === projectId)
                        .map((stage) => ({ value: stage.id, label: stage.name })),
                    ]}
                  />
                </label>
                {id && (
                  <p className="field-help">
                    Para outra matéria, projeto ou etapa, crie um novo programa. O vínculo preserva
                    o histórico desta prática.
                  </p>
                )}
                <ProgramScheduleFields value={program} onChange={setProgram} />
                {current && 'activeTaskId' in current && current.activeTaskId && (
                  <p>
                    <Link to={`/tarefas/${current.activeTaskId}`}>Abrir a prática atual</Link> ·
                    Alterar o programa conserva essa tarefa.
                  </p>
                )}
              </>
            )}
            <div className="form-actions">
              <Button type="submit" variant="primary" disabled={stale}>
                Salvar {labels[kind]}
              </Button>
            </div>
          </fieldset>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </form>
      </Surface>
      {initial && (
        <Surface>
          <SectionHeader title="Vínculos e continuidade" />
          {kind === 'reference' && (
            <ReferenceConnections
              reference={(current as Reference) ?? (initial as Reference)}
              locked={readOnly || dirty || stale || archived}
              apply={apply}
            />
          )}
          {kind === 'subject' && (
            <>
              {attachedProjects.length > 0 && (
                <ul className="task-relations">
                  {attachedProjects.map((target) => (
                    <li key={target}>
                      <Link to={`/projetos/${target}`}>
                        {state!.projects.find((item) => item.id === target)?.name ??
                          'Projeto indisponível'}
                      </Link>
                      <Button
                        size="compact"
                        variant="text"
                        disabled={readOnly || dirty || stale || archived}
                        onClick={() => void link(target, true)}
                      >
                        Remover vínculo
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
              <label>
                Vincular a um projeto
                <SelectField
                  aria-label="Vincular a um projeto"
                  value={attachedProjects.includes(linkProject) ? '' : linkProject}
                  onValueChange={setLinkProject}
                  placeholder="Escolha um projeto"
                  options={projectOptions
                    .filter((project) => !attachedProjects.includes(project.id))
                    .map((project) => ({ value: project.id, label: project.name }))}
                />
              </label>
              <Button
                variant="secondary"
                disabled={
                  readOnly ||
                  dirty ||
                  stale ||
                  archived ||
                  !linkProject ||
                  attachedProjects.includes(linkProject)
                }
                onClick={() => void link(linkProject, false)}
              >
                Vincular ao projeto
              </Button>
            </>
          )}
          <div className="actions">
            {kind === 'program' && current && 'status' in current && !archived && (
              <>
                <Button
                  variant="text"
                  disabled={readOnly || dirty || stale || programLocked}
                  onClick={() => setAction(current.status === 'active' ? 'pause' : 'resume')}
                >
                  {current.status === 'active' ? 'Pausar programa' : 'Retomar programa'}
                </Button>
                {current.status !== 'completed' && (
                  <Button
                    variant="text"
                    disabled={readOnly || dirty || stale || programLocked}
                    onClick={() => setAction('complete')}
                  >
                    Encerrar programa
                  </Button>
                )}
              </>
            )}
            <Button
              variant="text"
              disabled={readOnly || dirty || stale || programLocked}
              onClick={() => setAction(archived ? 'restore' : 'archive')}
            >
              {archived ? 'Restaurar' : 'Arquivar'} {labels[kind]}
            </Button>
            <Button
              variant="text"
              disabled={readOnly || dirty || stale || programLocked}
              onClick={() => setAction('delete')}
            >
              Excluir {labels[kind]}
            </Button>
          </div>
        </Surface>
      )}
      <Button asChild variant="text">
        <Link to={backTo}>Voltar ao projeto</Link>
      </Button>
      <DialogModal
        open={Boolean(action)}
        onOpenChange={(open) => {
          if (!open) setAction(null);
        }}
        title={action === 'delete' ? `Excluir ${labels[kind]}?` : 'Confirmar mudança'}
        description={
          action === 'delete'
            ? kind === 'program'
              ? 'O programa deixa de gerar práticas. As tarefas e os registros anteriores são preservados.'
              : 'A exclusão exige retirar os vínculos dependentes. Os registros realizados permanecem preservados.'
            : kind === 'program'
              ? 'Os registros realizados permanecem preservados. Pausar ou encerrar não conclui tarefas existentes.'
              : kind === 'subject'
                ? 'Arquivar a matéria suspende novas práticas dos programas vinculados. Restaurar libera os programas ainda ativos. O histórico é preservado.'
                : 'O registro e seus vínculos permanecem preservados. Arquivar retira o registro das seleções para novos vínculos.'
        }
      >
        <div className="actions">
          <Button onClick={() => setAction(null)}>Cancelar</Button>
          <Button variant="primary" disabled={readOnly || stale} onClick={() => void lifecycle()}>
            Confirmar
          </Button>
        </div>
      </DialogModal>
    </>
  );
}

function ReferenceConnections({
  reference,
  locked,
  apply,
}: {
  reference: Reference;
  locked: boolean;
  apply(command: Command): Promise<void>;
}) {
  const { state, scope } = useApp();
  const [type, setType] = useState<ReferenceTarget>('project'),
    [target, setTarget] = useState('');
  const records = (kind: ReferenceTarget) =>
    kind === 'project'
      ? state!.projects.map((item) => ({
          id: item.id,
          name: item.name,
          href: `/projetos/${item.id}`,
          active: !item.archivedAt && item.lifecycle !== 'completed',
        }))
      : kind === 'task'
        ? state!.tasks.map((item) => ({
            id: item.id,
            name: item.title,
            href: `/tarefas/${item.id}`,
            active: !taskReadOnly(item, state!.projects),
          }))
        : kind === 'milestone'
          ? state!.milestones.map((item) => ({
              id: item.id,
              name: item.title,
              href: `/marcos/${item.id}`,
              active: !state!.projects.find((project) => project.id === item.projectId)?.archivedAt,
            }))
          : kind === 'subject'
            ? (state!.subjects ?? []).map((item) => ({
                id: item.id,
                name: item.name,
                href: `/materias/${item.id}`,
                active: !item.archivedAt,
              }))
            : (state!.studyPrograms ?? []).map((item) => ({
                id: item.id,
                name: item.title,
                href: `/programas/${item.id}`,
                active: !item.archivedAt,
              }));
  const links = (state!.referenceLinks ?? []).filter((link) => link.referenceId === reference.id);
  const options = records(type).filter(
    (record) =>
      record.active &&
      !links.some((link) => link.targetType === type && link.targetId === record.id),
  );
  function command(targetType: ReferenceTarget, targetId: string, remove: boolean) {
    return apply({
      type: remove ? 'reference.unlink' : 'reference.link',
      scope,
      referenceId: reference.id,
      expectedVersion: reference.version,
      targetType,
      targetId,
    });
  }
  return (
    <>
      {links.length > 0 && (
        <ul className="task-relations">
          {links.map((link) => {
            const record = records(link.targetType).find((item) => item.id === link.targetId);
            return (
              <li key={link.id}>
                {record ? (
                  <Link to={record.href}>{record.name}</Link>
                ) : (
                  <span>Registro indisponível</span>
                )}
                <Button
                  size="compact"
                  variant="text"
                  disabled={locked}
                  onClick={() => void command(link.targetType, link.targetId, true)}
                >
                  Remover vínculo
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="project-target-fields">
        <label>
          Vincular a
          <SelectField
            aria-label="Tipo do destino da referência"
            value={type}
            onValueChange={(value) => {
              setType(value as ReferenceTarget);
              setTarget('');
            }}
            options={[
              { value: 'project', label: 'Projeto' },
              { value: 'task', label: 'Tarefa' },
              { value: 'milestone', label: 'Marco' },
              ...(scope === 'pessoal'
                ? [
                    { value: 'subject', label: 'Matéria' },
                    { value: 'program', label: 'Programa' },
                  ]
                : []),
            ]}
          />
        </label>
        <label>
          Registro
          <SelectField
            aria-label="Destino da referência"
            value={target}
            onValueChange={setTarget}
            placeholder="Escolha o destino"
            options={options.map((item) => ({ value: item.id, label: item.name }))}
          />
        </label>
      </div>
      <Button
        size="compact"
        variant="secondary"
        disabled={locked || !options.some((item) => item.id === target)}
        onClick={() => void command(type, target, false)}
      >
        Adicionar vínculo
      </Button>
    </>
  );
}
