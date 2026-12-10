import { createHash, randomUUID } from 'node:crypto';
import type { Transaction } from '@electric-sql/pglite';
import type {
  OperationSource,
  ProjectRelation,
  Scope,
  Task,
  WorkspaceState,
} from '@imperador/contracts';
import type {
  ProjectPreparationCommand,
  ProjectPreparationDraft,
  ProjectPreparationIds,
  ProjectPreparationIssue,
  ProjectPreparationPreview,
  PreparedMilestone,
  PreparedStage,
} from '@imperador/contracts/src/project-preparation';
import {
  DomainError,
  assertTaskGraph,
  emptyTaskPlan,
  profileDay,
  projectExecution,
} from '@imperador/domain';
import {
  assertProjectRelation,
  projectTargetBoundary,
} from '@imperador/domain/src/project-depth';
import { assertTaskSchedule, emptyTaskDetails } from '@imperador/domain/src/task-depth';
import { ownerRestCalendar } from './day-plan';
import {
  nextStudyDate,
  normalizedSubjectName,
} from '@imperador/domain/src/preparation-resources';
import { parseProjectPreparationDraft } from '@imperador/domain/src/project-preparation';
import { readState, type Queryable } from './read-model';
import { executePreparationResource } from './preparation-resources';
import { assertReviewRevision } from './review-revision';

const fail = (
  code:
    'NOT_FOUND' | 'VERSION_CONFLICT' | 'INVALID_STATE' | 'DEPENDENCY_CONFLICT' | 'VALIDATION_ERROR',
  message: string,
): never => {
  throw new DomainError(code, message);
};
const local = (clientRef: string) => `preparation:${clientRef}`;
const localProject = 'preparation:project';
function version<T extends { id: string; version: number }>(
  rows: readonly T[],
  ref: { id: string; expectedVersion: number },
  label: string,
): T {
  const row = rows.find((r) => r.id === ref.id);
  if (!row) return fail('NOT_FOUND', `${label} não encontrado neste âmbito.`);
  if (row.version !== ref.expectedVersion)
    fail('VERSION_CONFLICT', `${label} mudou. Atualize os vínculos e refaça a prévia.`);
  return row;
}
function active(row: { archivedAt: string | null }, label: string): void {
  if (row.archivedAt) fail('INVALID_STATE', `Restaure ${label} antes de vincular.`);
}
function taskRow(
  scope: Scope,
  clientRef: string,
  title: string,
  dueDate: string | null,
  now: string,
): Task {
  return {
    ...emptyTaskPlan(),
    ...emptyTaskDetails(),
    id: local(clientRef),
    scope,
    projectId: localProject,
    stageId: null,
    followupId: null,
    title,
    dueDate,
    status: 'open',
    version: 1,
    createdAt: now,
    updatedAt: now,
    studySubjectId: null,
    studyProgramId: null,
    studyOccurrenceDate: null,
  };
}
function workingDay(minimum: string, isRest: (day: string) => boolean): string {
  const date = new Date(`${minimum}T12:00:00Z`);
  for (let n = 0; n < 3; n++) {
    const day = date.toISOString().slice(0, 10);
    if (day.length !== 10 || date.getUTCFullYear() > 9999)
      return fail('VALIDATION_ERROR', 'A próxima checagem ultrapassa o calendário suportado.');
    if (!isRest(day)) return day;
    date.setUTCDate(date.getUTCDate() + 1);
  }
  return fail('VALIDATION_ERROR', 'Não foi possível calcular a próxima checagem.');
}
const minute = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const overlaps = (a: string, am: number, b: string, bm: number) =>
  minute(a) < minute(b) + bm && minute(b) < minute(a) + am;
interface ResolvedPreparation {
  preview: ProjectPreparationPreview;
  state: WorkspaceState;
  stages: PreparedStage[];
  milestones: PreparedMilestone[];
  projectedTasks: Task[];
}
async function resolvePreparation(
  tx: Queryable,
  owner: string,
  scope: Scope,
  draft: ProjectPreparationDraft,
  clock: Date,
  baseline?: number,
): Promise<ResolvedPreparation> {
  // Every writer locks this row. The preview shares that lock without advancing the revision.
  const revision = (
    await tx.query<{ revision: number }>(
      'SELECT revision FROM workspace_revisions WHERE owner_id=$1 AND scope=$2 FOR SHARE',
      [owner, scope],
    )
  ).rows[0]?.revision;
  if (revision === undefined) return fail('NOT_FOUND', 'Âmbito não encontrado.');
  const state = await readState(tx, owner, scope, clock),
    day = profileDay(clock),
    now = clock.toISOString();
  const draftHash = createHash('sha256').update(JSON.stringify({ scope, draft })).digest('hex');
  const warnings: ProjectPreparationIssue[] = [],
    conflicts: ProjectPreparationIssue[] = [];
  const issue = (
    list: ProjectPreparationIssue[],
    code: string,
    ref: string | null,
    message: string,
    extra = '',
  ) => {
    const id = `${code}:${ref ?? 'project'}${extra ? `:${extra}` : ''}`;
    if (list.length >= 600) {
      if (!conflicts.some((row) => row.code === 'PREVIEW_TOO_COMPLEX')) {
        if (conflicts.length >= 600) conflicts.pop();
        conflicts.push({
          id: 'PREVIEW_TOO_COMPLEX:project',
          code: 'PREVIEW_TOO_COMPLEX',
          clientRef: null,
          message:
            'A prévia atingiu 600 avisos ou conflitos. Reduza o conjunto para revisar e confirmar com precisão.',
        });
      }
      return;
    }
    if (!list.some((row) => row.id === id)) list.push({ id, code, message, clientRef: ref });
  };
  const stages = [...draft.stages],
    milestones = [...draft.milestones];
  if (draft.template) {
    const source = version(state.projects, draft.template.sourceProject, 'Projeto de origem');
    for (const choice of draft.template.stages) {
      const selected = state.stages.find(
        (s) => s.id === choice.sourceId && s.projectId === source.id,
      );
      if (!selected) return fail('NOT_FOUND', 'Uma etapa selecionada não pertence ao molde atual.');
      stages.push({ clientRef: choice.clientRef, name: selected.name });
    }
    for (const choice of draft.template.milestones) {
      const selected = state.milestones.find(
        (s) => s.id === choice.sourceId && s.projectId === source.id,
      );
      if (!selected) return fail('NOT_FOUND', 'Um marco selecionado não pertence ao molde atual.');
      milestones.push({
        clientRef: choice.clientRef,
        title: selected.title,
        criteria: selected.criteria,
        dueDate: null,
      });
    }
  }
  if (
    state.projects.some(
      (p) =>
        !p.archivedAt &&
        p.name.normalize('NFKC').toLocaleLowerCase('pt') ===
          draft.project.name.normalize('NFKC').toLocaleLowerCase('pt'),
    )
  )
    issue(
      warnings,
      'PROJECT_NAME_EXISTS',
      null,
      'Já existe um projeto com este nome. Confirme que deseja criar outro.',
    );
  const relationships: Pick<ProjectRelation, 'fromProjectId' | 'toProjectId' | 'type'>[] = [
    ...state.relations,
  ];
  for (const relation of draft.relations) {
    const other = version(state.projects, relation.project, 'Projeto relacionado');
    active(other, 'o projeto relacionado');
    const from = relation.direction === 'outgoing' ? localProject : other.id,
      to = relation.direction === 'outgoing' ? other.id : localProject;
    try {
      assertProjectRelation(relationships, from, to, relation.type);
      relationships.push({ fromProjectId: from, toProjectId: to, type: relation.type });
    } catch (error) {
      if (!(error instanceof DomainError)) throw error;
      issue(conflicts, 'PROJECT_RELATION', relation.clientRef, error.message);
    }
    if (
      relation.direction === 'outgoing' &&
      relation.type === 'depends_on' &&
      other.lifecycle !== 'completed'
    )
      issue(
        warnings,
        'PROJECT_BLOCKED',
        relation.clientRef,
        `A execução dependerá da conclusão de ${other.name}.`,
      );
  }
  const subjectIds = new Map<string, string>(),
    names = new Set(
      state.subjects.filter((s) => !s.archivedAt).map((s) => normalizedSubjectName(s.name)),
    );
  for (const subject of draft.subjects) {
    if (subject.kind === 'existing') {
      const existing = version(state.subjects, subject.existing, 'Matéria');
      active(existing, 'a matéria');
      subjectIds.set(subject.clientRef, existing.id);
    } else {
      const name = normalizedSubjectName(subject.input.name);
      if (names.has(name))
        issue(
          conflicts,
          'SUBJECT_NAME_EXISTS',
          subject.clientRef,
          'Esta matéria já existe. Vincule o registro atual para preservar um único histórico.',
        );
      names.add(name);
      subjectIds.set(subject.clientRef, local(subject.clientRef));
    }
  }
  for (const reference of draft.references)
    if (reference.kind === 'existing')
      active(version(state.references, reference.existing, 'Referência'), 'a referência');
  const projectedTasks = draft.tasks.map((t) => {
    const dependencies = t.dependencies.map((ref) => {
      if ('clientRef' in ref) return local(ref.clientRef);
      const existing = version(state.tasks, ref, 'Dependência');
      active(existing, 'a tarefa dependente');
      if (existing.status === 'cancelled')
        fail('INVALID_STATE', 'Reative uma dependência cancelada antes de vinculá-la.');
      const parent = state.projects.find((p) => p.id === existing.projectId);
      if (parent?.archivedAt)
        fail('INVALID_STATE', 'A dependência pertence a um projeto arquivado.');
      return existing.id;
    });
    return {
      ...taskRow(scope, t.clientRef, t.title, t.dueDate, now),
      ...t.planning,
      priority: t.priority,
      estimateMinutes: t.estimateMinutes,
      parentTaskId: t.parentRef ? local(t.parentRef) : null,
      dependencyIds: dependencies,
      stageId: t.stageRef ? local(t.stageRef) : null,
      studySubjectId: t.subjectRef ? subjectIds.get(t.subjectRef)! : null,
    };
  });
  try {
    assertTaskGraph([...state.tasks, ...projectedTasks]);
  } catch (error) {
    if (!(error instanceof DomainError)) throw error;
    issue(conflicts, 'TASK_GRAPH', null, error.message);
  }
  const boundary = projectTargetBoundary(
    draft.project.details?.targetPrecision ?? 'none',
    draft.project.details?.targetValue ?? null,
  );
  const target = (kind: string, clientRef: string, date: string | null) => {
    if (boundary && date && date > boundary)
      issue(
        warnings,
        'OUTSIDE_TARGET',
        clientRef,
        `${kind} em ${date} ultrapassa a meta do projeto (${boundary}).`,
      );
  };
  for (const task of draft.tasks) {
    target('Tarefa', task.clientRef, task.dueDate);
    target('Execução', task.clientRef, task.planning.plannedDate);
  }
  for (const milestone of milestones) target('Marco', milestone.clientRef, milestone.dueDate);
  const occurrences: ProjectPreparationPreview['occurrences'] = [];
  const paused = ['paused', 'abandoned'].includes(draft.project.details?.lifecycle ?? '');
  const checkCalendar = await ownerRestCalendar(tx, owner);
  for (const followup of draft.followups) {
    const date = paused
      ? null
      : workingDay(
          followup.nextCheckDate > day ? followup.nextCheckDate : day,
          checkCalendar.isRest,
        );
    occurrences.push({
      clientRef: followup.clientRef,
      kind: 'followup',
      dueDate: date,
      title: `Verificar: ${followup.title}`.slice(0, 180),
    });
    if (date && date !== followup.nextCheckDate)
      issue(
        warnings,
        'CHECK_DATE_ADJUSTED',
        followup.clientRef,
        `A primeira checagem será em ${date}, preservando descanso e evitando uma fila retroativa.`,
      );
    if (date && followup.externalDueDate && date > followup.externalDueDate)
      issue(
        warnings,
        'CHECK_AFTER_EXTERNAL',
        followup.clientRef,
        `A checagem em ${date} fica depois do limite externo ${followup.externalDueDate}. O limite original será preservado.`,
      );
    target('Checagem', followup.clientRef, date);
    if (date)
      projectedTasks.push(
        taskRow(scope, followup.clientRef, `Verificar: ${followup.title}`.slice(0, 180), date, now),
      );
  }
  for (const program of draft.studyPrograms) {
    const date = paused ? null : nextStudyDate(program, day);
    occurrences.push({
      clientRef: program.clientRef,
      kind: 'studyProgram',
      dueDate: date,
      title: program.title,
    });
    if (!paused && !date)
      issue(
        conflicts,
        'PROGRAM_WITHOUT_OCCURRENCE',
        program.clientRef,
        'O período não contém nenhuma prática futura. Ajuste o início ou o fim.',
      );
    if (boundary && date && date > boundary)
      issue(
        conflicts,
        'PROGRAM_FIRST_AFTER_TARGET',
        program.clientRef,
        `A primeira prática em ${date} ultrapassa a meta (${boundary}). Ajuste a meta ou a programação.`,
      );
    if (boundary && (!program.endDate || program.endDate > boundary))
      issue(
        warnings,
        'PROGRAM_TARGET_BOUNDARY',
        program.clientRef,
        `O programa será suspenso na meta do projeto (${boundary}); será necessário rever a meta antes de gerar práticas posteriores.`,
      );
    if (date)
      projectedTasks.push({
        ...taskRow(scope, program.clientRef, program.title, date, now),
        plannedDate: date,
        plannedTime: program.time,
        estimateMinutes: program.minutes,
        stageId: program.stageRef ? local(program.stageRef) : null,
        studySubjectId: subjectIds.get(program.subjectRef)!,
        studyProgramId: local(program.clientRef),
        studyOccurrenceDate: date,
      });
  }
  // A project pause suspends future generation; it does not erase an already booked task.
  const operationalTasks = state.tasks;
  // Generator: configured rest days apply; the owner's manual date exception never does.
  const generatorCalendar = await ownerRestCalendar(tx, owner);
  const automatic = { isRest: generatorCalendar.isRest, hasException: () => false };
  for (const task of projectedTasks) {
    try {
      assertTaskSchedule(task, [...operationalTasks, ...projectedTasks], automatic);
    } catch (error) {
      if (!(error instanceof DomainError)) throw error;
      issue(conflicts, 'TASK_SCHEDULE', task.id.slice('preparation:'.length), error.message);
    }
  }
  // Compare recurring reservations algebraically instead of materialising a calendar or backlog.
  const boundedEnd = (end: string | null, target: string | null) =>
    end && target ? (end < target ? end : target) : (end ?? target);
  const existingPrograms = state.studyPrograms
    .filter(
      (p) =>
        p.status === 'active' &&
        !p.archivedAt &&
        p.nextDate &&
        state.projects.some(
          (x) =>
            x.id === p.projectId && !x.archivedAt && !['paused', 'abandoned', 'completed'].includes(x.lifecycle),
        ) &&
        state.subjects.some((s) => s.id === p.subjectId && !s.archivedAt),
    )
    .map((p) => {
      const project = state.projects.find((x) => x.id === p.projectId)!;
      return {
        ...p,
        endDate: boundedEnd(
          p.endDate,
          projectTargetBoundary(project.targetPrecision, project.targetValue),
        ),
      };
    });
  const candidatePrograms = paused
    ? []
    : draft.studyPrograms.map((p) => ({ ...p, endDate: boundedEnd(p.endDate, boundary) }));
  const programOn = (
    p: { startDate: string; endDate: string | null; weekdays: number[] },
    date: string,
  ) =>
    date >= p.startDate &&
    (!p.endDate || date <= p.endDate) &&
    p.weekdays.includes(new Date(`${date}T12:00:00Z`).getUTCDay());
  // Use the same operational reservations as the final transactional study guard.
  // Unknown durations are not converted into invented intervals; partial blocks retain
  // their original reservation through reservedMinutes until explicitly replanned.
  if (
    scope === 'pessoal' &&
    (projectedTasks.some(
      (task) => task.plannedDate && task.plannedTime && task.estimateMinutes !== null,
    ) ||
      candidatePrograms.some((program) => program.time))
  ) {
    const reservations = (
      await tx.query<{ id: string; date: string; time: string; minutes: number | null }>(
        `SELECT b.id,b.date::text AS date,b.data->>'time' AS time,
          coalesce((b.data->>'remainingMinutes')::integer,(b.data->>'reservedMinutes')::integer) AS minutes
         FROM study_blocks b
         JOIN study_curricula c ON c.owner_id=b.owner_id AND c.scope=b.scope AND c.id=b.curriculum_id
         JOIN study_subjects s ON s.owner_id=c.owner_id AND s.scope=c.scope AND s.id=c.subject_id
         LEFT JOIN projects p ON p.owner_id=c.owner_id AND p.scope=c.scope AND p.id=c.project_id
         WHERE b.owner_id=$1 AND b.scope=$2 AND b.status='planned' AND b.deleted_at IS NULL AND b.archived_at IS NULL
           AND c.deleted_at IS NULL AND c.archived_at IS NULL AND s.deleted_at IS NULL AND s.archived_at IS NULL
           AND (c.project_id IS NULL OR (p.deleted_at IS NULL AND p.archived_at IS NULL AND p.lifecycle NOT IN ('paused','abandoned','completed')))
           AND b.data->>'time' IS NOT NULL
         ORDER BY b.date,b.id`,
        [owner, scope],
      )
    ).rows;
    for (const block of reservations) {
      if (block.minutes === null) continue;
      const conflict = (clientRef: string) =>
        issue(
          conflicts,
          'STUDY_RESERVATION',
          clientRef,
          `O horário em ${block.date} coincide com um bloco de estudo reservado.`,
          block.id,
        );
      for (const task of projectedTasks) {
        if (
          task.plannedDate === block.date &&
          task.plannedTime &&
          task.estimateMinutes !== null &&
          overlaps(task.plannedTime, task.estimateMinutes, block.time, block.minutes)
        )
          conflict(task.id.slice('preparation:'.length));
      }
      for (const program of candidatePrograms) {
        if (
          program.time &&
          block.date >= day &&
          programOn(program, block.date) &&
          overlaps(program.time, program.minutes, block.time, block.minutes)
        )
          conflict(program.clientRef);
      }
    }
  }
  const existingOn = (p: (typeof existingPrograms)[number], date: string) =>
    date >= day &&
    (!p.nextDate || date >= p.nextDate) &&
    programOn(p, date) &&
    !state.tasks.some((t) => t.studyProgramId === p.id && t.studyOccurrenceDate === date);
  for (const task of projectedTasks.filter(
    (t) => t.plannedDate && t.plannedTime && t.estimateMinutes !== null,
  ))
    for (const p of existingPrograms)
      if (
        p.time &&
        existingOn(p, task.plannedDate!) &&
        overlaps(task.plannedTime!, task.estimateMinutes!, p.time, p.minutes)
      )
        issue(
          conflicts,
          'PROGRAM_RESERVATION',
          task.id.slice('preparation:'.length),
          `O horário conflita com uma reserva de ${p.title}.`,
          p.id,
        );
  for (const p of candidatePrograms) {
    if (!p.time) continue;
    for (const task of [...operationalTasks, ...projectedTasks]) {
      if (
        task.studyProgramId === local(p.clientRef) ||
        task.archivedAt ||
        ['completed', 'cancelled'].includes(task.status) ||
        !task.plannedDate ||
        !task.plannedTime ||
        task.estimateMinutes === null ||
        task.plannedDate < day
      )
        continue;
      if (
        programOn(p, task.plannedDate) &&
        overlaps(p.time, p.minutes, task.plannedTime, task.estimateMinutes)
      )
        issue(
          conflicts,
          'PROGRAM_TASK_CONFLICT',
          p.clientRef,
          `Uma prática conflita com ${task.title} em ${task.plannedDate}.`,
        );
    }
    const candidates = [
      ...existingPrograms.map((x) => ({ ...x, clientRef: x.id, existing: true })),
      ...candidatePrograms
        .filter((x) => x.clientRef < p.clientRef)
        .map((x) => ({ ...x, id: local(x.clientRef), nextDate: null, existing: false })),
    ];
    for (const other of candidates) {
      if (!other.time || !overlaps(p.time, p.minutes, other.time, other.minutes)) continue;
      const weekdays = p.weekdays.filter((d) => other.weekdays.includes(d));
      if (!weekdays.length) continue;
      const start = [day, p.startDate, other.startDate, ...(other.nextDate ? [other.nextDate] : [])]
        .sort()
        .at(-1)!;
      const ends = [p.endDate, other.endDate].filter((v): v is string => v !== null).sort();
      const intersection = { startDate: start, endDate: ends[0] ?? null, weekdays };
      let candidate = nextStudyDate(intersection, start);
      // Existing materialised occurrences are already checked as tasks; never count them twice.
      while (
        candidate &&
        other.existing &&
        state.tasks.some(
          (t) => t.studyProgramId === other.id && t.studyOccurrenceDate === candidate,
        )
      ) {
        if (candidate === '9999-12-31') {
          candidate = null;
          break;
        }
        const cursor = new Date(`${candidate}T12:00:00Z`);
        cursor.setUTCDate(cursor.getUTCDate() + 1);
        candidate = nextStudyDate(intersection, cursor.toISOString().slice(0, 10));
      }
      if (candidate)
        issue(
          conflicts,
          'PROGRAM_OVERLAP',
          p.clientRef,
          `A recorrência coincide com ${other.title} em ${candidate}.`,
          other.clientRef,
        );
    }
  }
  const eligible =
    paused || warnings.some((w) => w.code === 'PROJECT_BLOCKED')
      ? null
      : projectExecution(localProject, [...state.tasks, ...projectedTasks]).next;
  return {
    state,
    stages,
    milestones,
    projectedTasks,
    preview: {
      revision: baseline ?? revision,
      draftHash,
      reviewDay: day,
      warnings,
      conflicts,
      firstAction: eligible
        ? {
            clientRef: eligible.id.slice('preparation:'.length),
            title: eligible.title,
            dueDate: eligible.dueDate!,
          }
        : null,
      occurrences,
      counts: {
        projects: 1,
        stages: stages.length,
        milestones: milestones.length,
        tasks: draft.tasks.length + occurrences.filter((o) => o.dueDate !== null).length,
        checklist: draft.tasks.reduce((n, t) => n + t.checklist.length, 0),
        followups: draft.followups.length,
        relations: draft.relations.length,
        newReferences: draft.references.filter((r) => r.kind === 'new').length,
        linkedReferences: draft.references.filter((r) => r.kind === 'existing').length,
        newSubjects: draft.subjects.filter((r) => r.kind === 'new').length,
        linkedSubjects: draft.subjects.filter((r) => r.kind === 'existing').length,
        studyPrograms: draft.studyPrograms.length,
      },
    },
  };
}
export async function previewProjectPreparation(
  tx: Queryable,
  owner: string,
  scope: Scope,
  draft: ProjectPreparationDraft,
  clock = new Date(),
): Promise<ProjectPreparationPreview> {
  return (
    await resolvePreparation(tx, owner, scope, parseProjectPreparationDraft(draft, scope), clock)
  ).preview;
}
export async function executeProjectPreparation(
  tx: Transaction,
  owner: string,
  command: ProjectPreparationCommand,
  now: string,
  revision: number,
  source: OperationSource,
) {
  const { scope, review } = command,
    draft = parseProjectPreparationDraft(command.draft, scope);
  await assertReviewRevision(tx, owner, scope, review.revision, revision - 1);
  const resolved = await resolvePreparation(
      tx,
      owner,
      scope,
      draft,
      new Date(now),
      review.revision,
    ),
    preview = resolved.preview;
  if (review.draftHash !== preview.draftHash || review.reviewDay !== preview.reviewDay)
    fail('VERSION_CONFLICT', 'O contexto ou o rascunho mudou. Refaça a prévia antes de criar.');
  if (preview.conflicts.length) fail('DEPENDENCY_CONFLICT', preview.conflicts[0].message);
  const acknowledged = new Set(review.acknowledgedWarningIds);
  if (
    preview.warnings.some((w) => !acknowledged.has(w.id)) ||
    [...acknowledged].some((id) => !preview.warnings.some((w) => w.id === id))
  )
    fail('VALIDATION_ERROR', 'Confira e reconheça os avisos da prévia atual antes de criar.');
  const ids: ProjectPreparationIds = {
    projectId: randomUUID(),
    stages: {},
    milestones: {},
    tasks: {},
    checklist: {},
    followups: {},
    followupTasks: {},
    relations: {},
    references: {},
    subjects: {},
    studyPrograms: {},
    studyProgramTasks: {},
    firstTaskId: null,
  };
  const details = draft.project.details ?? {
    criteria: '',
    description: '',
    lifecycle: 'planned',
    targetPrecision: 'none',
    targetValue: null,
  };
  await tx.query(
    `INSERT INTO projects(id,owner_id,scope,name,outcome,criteria,description,lifecycle,target_precision,target_value,created_at,updated_at,position) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11,(SELECT count(*) FROM projects WHERE owner_id=$2 AND scope=$3 AND deleted_at IS NULL))`,
    [
      ids.projectId,
      owner,
      scope,
      draft.project.name,
      draft.project.outcome,
      details.criteria,
      details.description,
      details.lifecycle,
      details.targetPrecision,
      details.targetValue,
      now,
    ],
  );
  for (const [position, stage] of resolved.stages.entries()) {
    const id = (ids.stages[stage.clientRef] = randomUUID());
    await tx.query(
      'INSERT INTO project_stages(id,owner_id,scope,project_id,name,position,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$7)',
      [id, owner, scope, ids.projectId, stage.name, position, now],
    );
  }
  for (const milestone of resolved.milestones) {
    const id = (ids.milestones[milestone.clientRef] = randomUUID());
    await tx.query(
      'INSERT INTO project_milestones(id,owner_id,scope,project_id,title,criteria,due_date,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$8)',
      [
        id,
        owner,
        scope,
        ids.projectId,
        milestone.title,
        milestone.criteria,
        milestone.dueDate,
        now,
      ],
    );
  }
  const resourceEffects: Array<{ before: unknown; after: unknown }> = [];
  for (const subject of draft.subjects) {
    let subjectId: string, expectedVersion: number;
    if (subject.kind === 'new') {
      const created = await executePreparationResource(
        tx,
        owner,
        { type: 'subject.create', scope, ...subject.input },
        now,
        revision,
        source,
      );
      resourceEffects.push(created);
      subjectId = created.entityId;
      expectedVersion = 1;
    } else {
      subjectId = subject.existing.id;
      expectedVersion = subject.existing.expectedVersion;
    }
    ids.subjects[subject.clientRef] = subjectId;
    resourceEffects.push(
      await executePreparationResource(
        tx,
        owner,
        {
          type: 'subject.project.link',
          scope,
          subjectId,
          expectedVersion,
          projectId: ids.projectId,
        },
        now,
        revision,
        source,
      ),
    );
  }
  for (const task of draft.tasks) ids.tasks[task.clientRef] = randomUUID();
  // Parent rows precede children; dependency/checklist edges are inserted only after all tasks.
  for (const task of [...draft.tasks].sort(
    (a, b) => Number(!!a.parentRef) - Number(!!b.parentRef),
  )) {
    const p = task.planning;
    await tx.query(
      `INSERT INTO tasks(id,owner_id,scope,project_id,stage_id,title,due_date,priority,estimate_minutes,parent_task_id,due_kind,due_source,due_time,planned_date,planned_time,planning_flexible,rest_day_exception,study_subject_id,position,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$20)`,
      [
        ids.tasks[task.clientRef],
        owner,
        scope,
        ids.projectId,
        task.stageRef ? ids.stages[task.stageRef] : null,
        task.title,
        task.dueDate,
        task.priority,
        task.estimateMinutes,
        task.parentRef ? ids.tasks[task.parentRef] : null,
        p.dueKind,
        p.dueSource,
        p.dueTime,
        p.plannedDate,
        p.plannedTime,
        p.planningFlexible,
        p.restDayException,
        task.subjectRef ? ids.subjects[task.subjectRef] : null,
        draft.tasks.indexOf(task),
        now,
      ],
    );
  }
  for (const task of draft.tasks) {
    for (const dep of task.dependencies)
      await tx.query(
        'INSERT INTO task_dependencies(owner_id,scope,task_id,depends_on_id) VALUES($1,$2,$3,$4)',
        [
          owner,
          scope,
          ids.tasks[task.clientRef],
          'clientRef' in dep ? ids.tasks[dep.clientRef] : dep.id,
        ],
      );
    for (const [position, item] of task.checklist.entries()) {
      const id = (ids.checklist[item.clientRef] = randomUUID());
      await tx.query(
        'INSERT INTO task_checklist(id,owner_id,scope,task_id,text,subtask_id,position,required) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        [
          id,
          owner,
          scope,
          ids.tasks[task.clientRef],
          item.text,
          item.subtaskRef ? ids.tasks[item.subtaskRef] : null,
          position,
          item.required ?? true,
        ],
      );
    }
  }
  for (const followup of draft.followups) {
    const id = (ids.followups[followup.clientRef] = randomUUID());
    const occurrence = preview.occurrences.find((o) => o.clientRef === followup.clientRef)!;
    await tx.query(
      'INSERT INTO followups(id,owner_id,scope,project_id,title,interval_days,next_check_date,external_due_date,generation,source,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11)',
      [
        id,
        owner,
        scope,
        ids.projectId,
        followup.title,
        followup.intervalDays,
        followup.nextCheckDate,
        followup.externalDueDate,
        occurrence.dueDate ? 1 : 0,
        source,
        now,
      ],
    );
    if (occurrence.dueDate) {
      const taskId = (ids.followupTasks[followup.clientRef] = randomUUID());
      await tx.query(
        `INSERT INTO tasks(id,owner_id,scope,project_id,title,due_date,followup_id,followup_occurrence,followup_original_date,created_at,updated_at,position) VALUES($1,$2,$3,$4,$5,$6,$7,1,$8,$9,$9,(SELECT count(*) FROM tasks WHERE owner_id=$2 AND scope=$3 AND project_id=$4 AND deleted_at IS NULL))`,
        [
          taskId,
          owner,
          scope,
          ids.projectId,
          occurrence.title,
          occurrence.dueDate,
          id,
          followup.nextCheckDate,
          now,
        ],
      );
    }
  }
  for (const program of draft.studyPrograms) {
    const { clientRef, subjectRef, stageRef, ...input } = program;
    const created = await executePreparationResource(
      tx,
      owner,
      {
        type: 'studyProgram.create',
        scope,
        ...input,
        subjectId: ids.subjects[subjectRef],
        projectId: ids.projectId,
        stageId: stageRef ? ids.stages[stageRef] : null,
      },
      now,
      revision,
      source,
    );
    resourceEffects.push(created);
    ids.studyPrograms[clientRef] = created.entityId;
    const task = (created.after as { createdTask?: { id?: string } } | null)?.createdTask;
    if (task?.id) ids.studyProgramTasks[clientRef] = task.id;
    const expected = preview.occurrences.find((o) => o.clientRef === clientRef)?.dueDate;
    if (Boolean(expected) !== Boolean(task?.id))
      fail(
        'DEPENDENCY_CONFLICT',
        'A primeira prática mudou durante a preparação. Refaça a prévia.',
      );
  }
  for (const relation of draft.relations) {
    const id = (ids.relations[relation.clientRef] = randomUUID());
    await tx.query(
      'INSERT INTO project_relations(id,owner_id,scope,from_project_id,to_project_id,type,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$7)',
      [
        id,
        owner,
        scope,
        relation.direction === 'outgoing' ? ids.projectId : relation.project.id,
        relation.direction === 'outgoing' ? relation.project.id : ids.projectId,
        relation.type,
        now,
      ],
    );
  }
  for (const projectId of new Set(draft.relations.map((r) => r.project.id)))
    await tx.query(
      'UPDATE projects SET version=version+1,updated_at=$4 WHERE owner_id=$1 AND scope=$2 AND id=$3',
      [owner, scope, projectId, now],
    );
  for (const reference of draft.references) {
    let id: string, expectedVersion: number;
    if (reference.kind === 'new') {
      const created = await executePreparationResource(
        tx,
        owner,
        { type: 'reference.create', scope, ...reference.input },
        now,
        revision,
        source,
      );
      resourceEffects.push(created);
      id = created.entityId;
      expectedVersion = 1;
    } else {
      id = reference.existing.id;
      expectedVersion = reference.existing.expectedVersion;
    }
    ids.references[reference.clientRef] = id;
    for (const target of reference.targets) {
      const targetId =
        target.type === 'project'
          ? ids.projectId
          : target.type === 'task'
            ? ids.tasks[target.clientRef!]
            : target.type === 'milestone'
              ? ids.milestones[target.clientRef!]
              : target.type === 'subject'
                ? ids.subjects[target.clientRef!]
                : ids.studyPrograms[target.clientRef!];
      resourceEffects.push(
        await executePreparationResource(
          tx,
          owner,
          {
            type: 'reference.link',
            scope,
            referenceId: id,
            expectedVersion,
            targetType: target.type,
            targetId,
          },
          now,
          revision,
          source,
        ),
      );
      expectedVersion++;
    }
  }
  const firstRef = preview.firstAction?.clientRef;
  ids.firstTaskId = firstRef
    ? (ids.tasks[firstRef] ??
      ids.followupTasks[firstRef] ??
      ids.studyProgramTasks[firstRef] ??
      null)
    : null;
  const saved = await readState(tx, owner, scope, new Date(now));
  return {
    entityId: ids.projectId,
    projectId: ids.projectId,
    eventType: 'project.prepared' as const,
    preparation: ids,
    before: {
      revision: review.revision,
      linkedProjects: resolved.state.projects.filter((p) =>
        draft.relations.some((r) => r.project.id === p.id),
      ),
      resourceEffects: resourceEffects.filter((r) => r.before !== null).map((r) => r.before),
    },
    after: {
      project: saved.projects.find((p) => p.id === ids.projectId),
      stages: saved.stages.filter((s) => s.projectId === ids.projectId),
      milestones: saved.milestones.filter((s) => s.projectId === ids.projectId),
      tasks: saved.tasks.filter((t) => t.projectId === ids.projectId),
      checklist: saved.checklist.filter((c) =>
        saved.tasks.some((t) => t.id === c.taskId && t.projectId === ids.projectId),
      ),
      followups: saved.followups.filter((f) => f.projectId === ids.projectId),
      relations: saved.relations.filter(
        (r) => r.fromProjectId === ids.projectId || r.toProjectId === ids.projectId,
      ),
      resourceEffects: resourceEffects.map((r) => r.after),
      ids,
      review: { ...review, warnings: preview.warnings },
      counts: preview.counts,
    },
  };
}
