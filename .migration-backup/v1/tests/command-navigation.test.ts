import assert from 'node:assert/strict';
import test from 'node:test';
import type { CommandResult, WorkspaceState } from '@imperador/contracts';
import { commandDestination, isRecordDestination } from '../apps/web/src/command-navigation';

const projectId = 'c3b1a9ad-1ebe-4dd4-a539-af4ea44b95d1';
const taskId = 'e89f4992-d5d4-43c9-90e7-54281597c36a';
const activityId = 'b7904b33-aa01-49c7-bbe7-48d0e7e251d9';
function result(
  commandType: CommandResult['receipt']['commandType'],
  entityId: string,
): CommandResult {
  return {
    receipt: {
      operationId: taskId,
      commandType,
      entityId,
      revision: 3,
      createdAt: '2026-01-01T10:00:00Z',
      replayed: true,
    },
    event: {
      id: taskId,
      type: 'activity.deleted',
      entityId,
      projectId,
      operationId: taskId,
      revision: 3,
      occurredAt: '2026-01-01T10:00:00Z',
    },
  };
}
test('recuperação distingue IDs de projeto, tarefa e progresso e aceita destino interno da operação', () => {
  const state: WorkspaceState = {
    references: [],
    referenceLinks: [],
    subjects: [],
    subjectProjects: [],
    studyPrograms: [],
    relations: [],
    completions: [],
    checklist: [],
    savedViews: [],
    batches: [],
    recurrences: [],
    stages: [],
    milestones: [],
    followups: [],
    revision: 3,
    projects: [
      {
        criteria: '',
        description: '',
        lifecycle: 'planned',
        targetPrecision: 'none',
        targetValue: null,
        archivedAt: null,
        id: projectId,
        scope: 'pessoal',
        name: 'Fictício',
        outcome: 'Resultado',
        version: 1,
        createdAt: '2026-01-01T10:00:00Z',
      },
    ],
    tasks: [],
    activities: [
      {
        id: activityId,
        taskId,
        projectId,
        scope: 'pessoal',
        kind: 'progress',
        note: 'Avanço fictício',
        createdAt: '2026-01-01T10:00:00Z',
      },
    ],
  };
  assert.equal(
    commandDestination(result('project.update', projectId), state),
    `/projetos/${projectId}`,
  );
  assert.equal(commandDestination(result('project.delete', projectId), state), '/projetos');
  assert.equal(commandDestination(result('task.update', taskId), state), `/tarefas/${taskId}`);
  assert.equal(commandDestination(result('task.delete', taskId), state), '/tarefas');
  assert.equal(
    commandDestination(result('activity.update', activityId), state),
    `/tarefas/${taskId}`,
  );
  const deleted = { ...state, activities: [] };
  assert.equal(
    commandDestination(result('activity.delete', activityId), deleted),
    `/projetos/${projectId}`,
  );
  assert.equal(
    commandDestination(
      { ...result('activity.delete', activityId), returnTo: `/tarefas/${taskId}` },
      deleted,
    ),
    `/tarefas/${taskId}`,
  );
  assert.equal(commandDestination(result('activity.delete', activityId), null), '/tarefas');
});
test('metadados locais de recuperação não podem navegar para URL externa ou rota arbitrária', () => {
  for (const value of [
    'https://example.com',
    '//example.com',
    '/tarefas/../admin',
    '/atena',
    '/tarefas?token=abc',
    `/tarefas/${taskId}#outro`,
    'javascript:alert(1)',
    null,
    42,
  ])
    assert.equal(isRecordDestination(value), false);
  assert.equal(isRecordDestination(`/tarefas/${taskId}`), true);
  assert.equal(
    commandDestination({ ...result('project.update', projectId), returnTo: '//example.com' }, null),
    `/projetos/${projectId}`,
  );
});
