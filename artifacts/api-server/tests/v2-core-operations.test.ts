import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import type {
  CalendarEvent,
  CalendarView,
  DayOverview,
  Followup,
  Project,
  Task,
} from '@imperador/contracts';
import { addCivilDays, civilDateInTimeZone, dayOccupations, projectCalendar } from '@imperador/domain';
import { createRequestHandler } from '../src/v1/app';
import { createStore } from '../src/v1/store';

async function withServer(run: (ctx: { baseUrl: string; csrf: string; cookie: string; store: Awaited<ReturnType<typeof createStore>> }) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), 'imperador-v2-core-'));
  const store = await createStore({ dataDir: join(dir, 'data') });
  const server = createServer();
  const handler = createRequestHandler(
    { store },
    { localPort: () => (server.address() as AddressInfo).port },
  );
  server.on('request', (req: IncomingMessage, res: ServerResponse) => {
    void handler(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    const sessionRes = await fetch(`${baseUrl}/api/session`);
    assert.equal(sessionRes.status, 200);
    const session = (await sessionRes.json()) as { csrfToken: string };
    const cookie = (sessionRes.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
    await run({ baseUrl, csrf: session.csrfToken, cookie, store });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await store.close();
    await rm(dir, { recursive: true, force: true });
  }
}

async function apiJson<T>(
  baseUrl: string,
  path: string,
  opts: { method?: string; csrf?: string; cookie?: string; body?: unknown; ifMatch?: string; idempotencyKey?: string } = {},
): Promise<{ status: number; body: T; etag: string | null }> {
  const headers: Record<string, string> = {};
  if (opts.cookie) headers.cookie = opts.cookie;
  if (opts.csrf) {
    headers['x-csrf-token'] = opts.csrf;
    headers.origin = baseUrl;
  }
  if (opts.ifMatch) headers['if-match'] = opts.ifMatch;
  if (opts.idempotencyKey) headers['idempotency-key'] = opts.idempotencyKey;
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const body = (await res.json()) as T;
  return { status: res.status, body, etag: res.headers.get('etag') };
}

async function execCommand(
  baseUrl: string,
  csrf: string,
  cookie: string,
  command: Record<string, unknown>,
) {
  const res = await apiJson<{ receipt: { entityId: string; revision: number } }>(baseUrl, '/api/commands', {
    method: 'POST',
    csrf,
    cookie,
    body: { operationId: randomUUID(), command },
  });
  return res;
}

describe('V2 Core Operations — Central, Calendar & Capacity Integrity', () => {
  it('never invents availability when policy is unconfigured, and surfaces priorities, overdue, blocked dependencies, and conflicts when configured', async () => {
    await withServer(async ({ baseUrl, csrf, cookie }) => {
      const today = civilDateInTimeZone(new Date(), 'America/Sao_Paulo');
      const yesterday = addCivilDays(today, -1);

      // 1) Without policy: capacity is unconfigured and freeMinutes/windowMinutes are null
      const unconf = await apiJson<DayOverview>(baseUrl, '/api/v1/day/overview?scope=pessoal', { cookie });
      assert.equal(unconf.status, 200);
      assert.equal(unconf.body.policyConfigured, false);
      assert.equal(unconf.body.capacity.state, 'unconfigured');
      assert.equal(unconf.body.capacity.freeMinutes, null);
      assert.equal(unconf.body.capacity.windowMinutes, null);

      // 2) Confirm scheduling policy (no rest days so test is deterministic on any weekday)
      const savePolicy = await execCommand(baseUrl, csrf, cookie, {
        type: 'schedulingPolicy.save',
        scope: 'pessoal',
        expectedVersion: 0,
        policy: {
          timezone: 'America/Sao_Paulo',
          restDays: [],
          planningStart: '08:00',
          planningEnd: '22:00',
          workWindowStart: '09:00',
          workWindowEnd: '18:00',
          workMinutes: 120,
          breakMinutes: 30,
          restDayExceptions: [],
        },
      });
      assert.equal(savePolicy.status, 201);

      // 3) Create prerequisite task (overdue) and dependent task (blocked)
      const depRes = await execCommand(baseUrl, csrf, cookie, {
        type: 'task.create',
        scope: 'pessoal',
        projectId: null,
        title: 'Enviar documentação fiscal',
        priority: 'urgent',
        dueDate: yesterday,
        plannedDate: today,
        estimateMinutes: 60,
      });
      assert.equal(depRes.status, 201);
      const depId = depRes.body.receipt.entityId;

      const blockedRes = await execCommand(baseUrl, csrf, cookie, {
        type: 'task.create',
        scope: 'pessoal',
        projectId: null,
        title: 'Protocolar processo após documentação',
        priority: 'high',
        dueDate: today,
        plannedDate: today,
        estimateMinutes: 45,
        dependencyIds: [depId],
      });
      assert.equal(blockedRes.status, 201);
      const blockedId = blockedRes.body.receipt.entityId;

      // 4) Create two overlapping fixed calendar events today (triggers fixed_conflict)
      const ev1 = await execCommand(baseUrl, csrf, cookie, {
        type: 'calendarEvent.create',
        scope: 'pessoal',
        title: 'Consulta médica',
        description: '',
        location: 'Clínica',
        allDay: false,
        startDate: today,
        endDate: today,
        startTime: '14:00',
        endTime: '15:00',
        nature: 'fixed',
        recurrence: 'none',
        recurrenceUntil: null,
        alertMinutes: null,
      });
      assert.equal(ev1.status, 201);

      const ev2 = await execCommand(baseUrl, csrf, cookie, {
        type: 'calendarEvent.create',
        scope: 'pessoal',
        title: 'Reunião escolar',
        description: '',
        location: 'Escola',
        allDay: false,
        startDate: today,
        endDate: today,
        startTime: '14:30',
        endTime: '15:30',
        nature: 'fixed',
        recurrence: 'none',
        recurrenceUntil: null,
        alertMinutes: null,
      });
      assert.equal(ev2.status, 201);

      // 5) Check Central overview
      const ov = await apiJson<DayOverview>(baseUrl, '/api/v1/day/overview?scope=pessoal', { cookie });
      assert.equal(ov.status, 200);
      assert.equal(ov.body.policyConfigured, true);
      assert.ok(ov.body.priorities.some((p) => p.taskId === depId), 'prerequisite should appear in priorities');
      assert.ok(!ov.body.priorities.some((p) => p.taskId === blockedId), 'blocked task must not be recommended as priority');
      assert.ok(ov.body.attention.some((a) => a.taskId === depId && a.kind === 'overdue'), 'overdue task must appear in attention');
      assert.ok(
        (ov.body.blocked ?? []).some((b) => b.taskId === blockedId && b.blockedByIds.includes(depId)),
        'blocked task must appear in overview.blocked with its prerequisite',
      );
      assert.ok(
        (ov.body.conflicts ?? []).some((c) => c.kind === 'fixed_conflict' && c.start === 14 * 60 + 30 && c.end === 15 * 60),
        'overlapping fixed events must appear in overview.conflicts',
      );
    });
  });

  it('deduplicates a task linked to a study block so they never become two commitments or double-count capacity', () => {
    const day = '2026-12-15';
    const taskId = randomUUID();
    const blockId = randomUUID();
    const task = {
      id: taskId,
      scope: 'pessoal',
      projectId: null,
      stageId: null,
      followupId: null,
      title: 'Estudar Direito Constitucional',
      status: 'open',
      version: 1,
      priority: 'high',
      dueDate: '2026-12-20',
      dueTime: null,
      dueKind: 'target',
      dueSource: '',
      plannedDate: day,
      plannedTime: '10:00',
      planningFlexible: true,
      restDayException: '',
      estimateMinutes: 45,
      parentTaskId: null,
      dependencyIds: [],
      waitingReason: '',
      archivedAt: null,
      studySubjectId: null,
      studyProgramId: null,
      studyOccurrenceDate: null,
      createdAt: '2026-12-10T10:00:00.000Z',
      updatedAt: '2026-12-10T10:00:00.000Z',
    } as Task;
    const block = {
      id: blockId,
      scope: 'pessoal',
      curriculumId: randomUUID(),
      subjectId: randomUUID(),
      taskId,
      date: day,
      time: '10:30', // intentionally different time and duration than task!
      plannedMinutes: 60,
      reservedMinutes: 60,
      remainingMinutes: 60,
      status: 'planned',
      archivedAt: null,
      version: 1,
      createdAt: '2026-12-10T10:00:00.000Z',
      updatedAt: '2026-12-10T10:00:00.000Z',
    };

    const items = projectCalendar({
      from: day,
      to: day,
      today: day,
      scope: 'pessoal',
      policy: null,
      tasks: [task],
      blocks: [block as never],
      programs: [],
    });

    // Must emit ONLY ONE execution/study commitment on `day` (no duplicate task execution item)
    const commitments = items.filter((i) => i.kind === 'execution' || i.kind === 'study_block');
    assert.equal(commitments.length, 1);
    assert.equal(commitments[0].kind, 'study_block');
    assert.equal(commitments[0].linkedTaskId, taskId);
    assert.equal(commitments[0].title, task.title);
    assert.equal(commitments[0].minutes, 60);

    // Capacity occupations must also count only once (60 min, never 60 + 45 = 105)
    const occ = dayOccupations({
      day,
      scope: 'pessoal',
      today: day,
      policy: null,
      tasks: [task],
      blocks: [block as never],
      programs: [],
    });
    assert.equal(occ.timed.length, 1);
    assert.equal(occ.timed[0].end - occ.timed[0].start, 60);
    assert.equal(occ.unscheduledMinutes, 0);
  });

  it('preserves calendar event identity on edit and expands recurrences cleanly', async () => {
    await withServer(async ({ baseUrl, csrf, cookie }) => {
      const startDate = '2026-12-14';
      const createRes = await apiJson<{ receipt: { entityId: string } }>(
        baseUrl,
        '/api/v1/calendar-events?scope=profissional',
        {
          method: 'POST',
          csrf,
          cookie,
          idempotencyKey: randomUUID(),
          body: {
            title: 'Standup semanal',
            description: 'Alinhamento de equipe',
            location: 'Sala 1',
            allDay: false,
            startDate,
            endDate: startDate,
            startTime: '10:00',
            endTime: '10:30',
            nature: 'fixed',
            recurrence: 'weekly',
            recurrenceUntil: '2026-12-28',
            alertMinutes: 10,
          },
        },
      );
      assert.equal(createRes.status, 201);
      const eventId = createRes.body.receipt.entityId;

      // Read detail by ID with ETag
      const getBefore = await apiJson<CalendarEvent>(
        baseUrl,
        `/api/v1/calendar-events/${eventId}?scope=profissional`,
        { cookie },
      );
      assert.equal(getBefore.status, 200);
      assert.equal(getBefore.body.id, eventId);
      assert.equal(getBefore.body.version, 1);
      assert.equal(getBefore.etag, '"1"');

      // Edit via PATCH preserving identity
      const patchRes = await apiJson<{ receipt: { entityId: string } }>(
        baseUrl,
        `/api/v1/calendar-events/${eventId}?scope=profissional`,
        {
          method: 'PATCH',
          csrf,
          cookie,
          ifMatch: '"1"',
          idempotencyKey: randomUUID(),
          body: {
            title: 'Standup semanal V2',
            description: 'Pauta atualizada',
            location: 'Sala 2',
            allDay: false,
            startDate,
            endDate: startDate,
            startTime: '10:15',
            endTime: '10:45',
            nature: 'flexible',
            recurrence: 'weekly',
            recurrenceUntil: '2026-12-28',
            alertMinutes: 15,
          },
        },
      );
      assert.equal(patchRes.status, 201);
      assert.equal(patchRes.body.receipt.entityId, eventId);

      // Verify identity preserved and version incremented
      const getAfter = await apiJson<CalendarEvent>(
        baseUrl,
        `/api/v1/calendar-events/${eventId}?scope=profissional`,
        { cookie },
      );
      assert.equal(getAfter.body.id, eventId);
      assert.equal(getAfter.body.version, 2);
      assert.equal(getAfter.body.title, 'Standup semanal V2');
      assert.equal(getAfter.body.nature, 'flexible');

      // Verify recurrence expansion across 3 Mondays (14, 21, 28) all pointing to the same sourceId
      const cal = await apiJson<CalendarView>(
        baseUrl,
        `/api/v1/calendar?scope=profissional&from=2026-12-14&to=2026-12-31`,
        { cookie },
      );
      assert.equal(cal.status, 200);
      const expanded = cal.body.items.filter((i) => i.sourceId === eventId);
      assert.equal(expanded.length, 3);
      assert.deepEqual(
        expanded.map((i) => i.date),
        ['2026-12-14', '2026-12-21', '2026-12-28'],
      );
    });
  });
});

describe('V2 Core Operations — Followups Context, Projects & Tasks Lifecycle', () => {
  it('models followup responsible, contact, nextStep, check-in actions and on-demand details', async () => {
    await withServer(async ({ baseUrl, csrf, cookie }) => {
      const today = civilDateInTimeZone(new Date(), 'America/Sao_Paulo');
      const nextWeek = addCivilDays(today, 7);

      const created = await apiJson<{ receipt: { entityId: string } }>(
        baseUrl,
        '/api/v1/followups?scope=profissional',
        {
          method: 'POST',
          csrf,
          cookie,
          idempotencyKey: randomUUID(),
          body: {
            title: 'Aprovação do contrato com fornecedor Alpha',
            projectId: null,
            nextCheckDate: nextWeek,
            externalDueDate: addCivilDays(today, 20),
            intervalDays: 5,
            intervalUnit: 'days',
            intervalValue: 5,
            recurrenceMode: 'after_contact',
            nextCheckTime: '11:00',
            responsible: 'Carla Mendes (Jurídico)',
            contact: 'carla@alpha.com / +55 11 99999-0000',
            nextStep: 'Confirmar assinatura da cláusula de SLA',
          },
        },
      );
      assert.equal(created.status, 201);
      const fuId = created.body.receipt.entityId;

      // Update responsible & nextStep
      const updated = await apiJson<{ receipt: { entityId: string } }>(
        baseUrl,
        `/api/v1/followups/${fuId}?scope=profissional`,
        {
          method: 'PATCH',
          csrf,
          cookie,
          ifMatch: '"1"',
          idempotencyKey: randomUUID(),
          body: {
            title: 'Aprovação do contrato com fornecedor Alpha',
            projectId: null,
            nextCheckDate: nextWeek,
            externalDueDate: addCivilDays(today, 20),
            intervalDays: 5,
            intervalUnit: 'days',
            intervalValue: 5,
            recurrenceMode: 'after_contact',
            nextCheckTime: '11:00',
            responsible: 'Carla Mendes & Rafael',
            contact: 'carla@alpha.com',
            nextStep: 'Receber PDF assinado',
            status: 'active',
          },
        },
      );
      assert.equal(updated.status, 200);

      // Register check-in decision
      const checkRes = await apiJson<{ receipt: { entityId: string } }>(
        baseUrl,
        `/api/v1/followups/${fuId}/check?scope=profissional`,
        {
          method: 'POST',
          csrf,
          cookie,
          ifMatch: '"2"',
          idempotencyKey: randomUUID(),
          body: {
            action: 'waiting',
            note: 'Jurídico pediu mais 2 dias para revisão final.',
            until: addCivilDays(today, 2),
            untilTime: '15:00',
          },
        },
      );
      assert.equal(checkRes.status, 201);

      // Fetch on-demand details
      const detail = await apiJson<Followup & { details: { checks: unknown[]; activeTask: unknown } }>(
        baseUrl,
        `/api/v1/followups/${fuId}?scope=profissional&include=details`,
        { cookie },
      );
      assert.equal(detail.status, 200, JSON.stringify(detail.body));
      assert.equal(detail.body.responsible, 'Carla Mendes & Rafael');
      assert.equal(detail.body.contact, 'carla@alpha.com');
      assert.equal(detail.body.nextStep, 'Receber PDF assinado');
      assert.equal(detail.body.details.checks.length, 1);
    });
  });

  it('enforces milestone criteria+evidence, separate dueDate vs plannedDate, and non-duplicating task recurrence', async () => {
    await withServer(async ({ baseUrl, csrf, cookie }) => {
      const today = civilDateInTimeZone(new Date(), 'America/Sao_Paulo');
      const projRes = await execCommand(baseUrl, csrf, cookie, {
        type: 'project.create',
        scope: 'profissional',
        name: 'Migração V2',
        outcome: 'Operação estável',
      });
      const projectId = projRes.body.receipt.entityId;

      const msRes = await execCommand(baseUrl, csrf, cookie, {
        type: 'milestone.create',
        scope: 'profissional',
        projectId,
        title: 'Homologação de consultas',
        criteria: 'Consultas paginadas testadas com 100+ itens',
        dueDate: addCivilDays(today, 10),
      });
      const milestoneId = msRes.body.receipt.entityId;

      // Attempting to achieve without evidence must fail with VALIDATION_ERROR
      const badAchieve = await execCommand(baseUrl, csrf, cookie, {
        type: 'milestone.update',
        scope: 'profissional',
        milestoneId,
        expectedVersion: 1,
        title: 'Homologação de consultas',
        criteria: 'Consultas paginadas testadas com 100+ itens',
        dueDate: addCivilDays(today, 10),
        evidence: '',
        status: 'achieved',
      });
      assert.equal(badAchieve.status, 400);

      // With evidence it succeeds
      const okAchieve = await execCommand(baseUrl, csrf, cookie, {
        type: 'milestone.update',
        scope: 'profissional',
        milestoneId,
        expectedVersion: 1,
        title: 'Homologação de consultas',
        criteria: 'Consultas paginadas testadas com 100+ itens',
        dueDate: addCivilDays(today, 10),
        evidence: 'Suíte automatizada verde',
        status: 'achieved',
      });
      assert.equal(okAchieve.status, 201);

      // Task with distinct plannedDate and dueDate + recurrence
      const taskRes = await execCommand(baseUrl, csrf, cookie, {
        type: 'task.create',
        scope: 'profissional',
        projectId,
        title: 'Revisar métricas semanais',
        priority: 'high',
        plannedDate: today,
        dueDate: addCivilDays(today, 3),
        estimateMinutes: 30,
      });
      const taskId = taskRes.body.receipt.entityId;

      const recRes = await execCommand(baseUrl, csrf, cookie, {
        type: 'task.recurrence.set',
        scope: 'profissional',
        taskId,
        expectedVersion: 1,
        rule: { mode: 'calendar', unit: 'week', interval: 1, weekdays: [] },
        exceptions: [],
        untilDate: null,
        maxOccurrences: null,
      });
      assert.equal(recRes.status, 201);

      // Completing the recurring task creates exactly 1 next occurrence (never duplicates)
      const compRes = await execCommand(baseUrl, csrf, cookie, {
        type: 'task.progress',
        scope: 'profissional',
        taskId,
        expectedVersion: 2,
        kind: 'complete',
        note: 'Feito',
      });
      assert.equal(compRes.status, 201);

      const tasksAfter = await apiJson<{ items: Task[]; total: number }>(
        baseUrl,
        `/api/v1/tasks?scope=profissional&projectId=${projectId}`,
        { cookie },
      );
      assert.equal(tasksAfter.body.total, 2);
      const openOccurrences = tasksAfter.body.items.filter((t) => t.status !== 'completed');
      assert.equal(openOccurrences.length, 1);

      // On-demand project details include milestones and accurate taskSummary
      const projDetail = await apiJson<Project & { details: { milestones: unknown[]; taskSummary: { total: number; open: number; completed: number } } }>(
        baseUrl,
        `/api/v1/projects/${projectId}?scope=profissional&include=details`,
        { cookie },
      );
      assert.equal(projDetail.status, 200);
      assert.equal(projDetail.body.details.milestones.length, 1);
      assert.equal(projDetail.body.details.taskSummary.total, 2);
      assert.equal(projDetail.body.details.taskSummary.completed, 1);
      assert.equal(projDetail.body.details.taskSummary.open, 1);
    });
  });
});

describe('V2 Core Operations — Large-Volume Queries (Pagination, Filtering, Sorting & On-Demand Details)', () => {
  it('handles 120 tasks, 35 projects, 30 followups, and 35 calendar events with deterministic pagination, filters, sorting, and detail fetches', async () => {
    await withServer(async ({ baseUrl, csrf, cookie }) => {
      const today = civilDateInTimeZone(new Date(), 'America/Sao_Paulo');
      const priorities = ['urgent', 'high', 'normal', 'low', 'none'] as const;
      const lifecycles = ['active', 'planned', 'paused'] as const;

      // Seed 35 projects
      const projectIds: string[] = [];
      for (let i = 0; i < 35; i++) {
        const res = await execCommand(baseUrl, csrf, cookie, {
          type: 'project.create',
          scope: 'profissional',
          name: `Projeto ${String(i + 1).padStart(3, '0')}`,
          outcome: `Entrega ${i + 1}`,
          details: {
            description: i % 5 === 0 ? 'Foco prioritário alfa' : 'Escopo regular',
            criteria: 'Critério padrão',
            lifecycle: lifecycles[i % lifecycles.length],
            targetPrecision: 'day',
            targetValue: addCivilDays(today, i + 1),
          },
        });
        assert.equal(res.status, 201);
        projectIds.push(res.body.receipt.entityId);
      }

      // Seed 120 tasks (some overdue, some with dependencies)
      const taskIds: string[] = [];
      for (let i = 0; i < 120; i++) {
        const isOverdue = i < 15;
        const dueDate = addCivilDays(today, isOverdue ? -(i + 1) : (i % 30) + 1);
        const plannedDate = addCivilDays(today, (i % 14) + 1);
        const res = await execCommand(baseUrl, csrf, cookie, {
          type: 'task.create',
          scope: 'profissional',
          projectId: projectIds[i % projectIds.length],
          title: `Tarefa ${String(i + 1).padStart(3, '0')}${i % 10 === 0 ? ' Relatório' : ''}`,
          priority: priorities[i % priorities.length],
          dueDate,
          plannedDate,
          estimateMinutes: 30,
          ...(i >= 100 ? { dependencyIds: [taskIds[0]] } : {}),
        });
        assert.equal(res.status, 201);
        taskIds.push(res.body.receipt.entityId);
      }

      // Seed 30 followups
      for (let i = 0; i < 30; i++) {
        const res = await execCommand(baseUrl, csrf, cookie, {
          type: 'followup.create',
          scope: 'profissional',
          title: `Acompanhamento ${String(i + 1).padStart(2, '0')}`,
          projectId: projectIds[i % 5],
          intervalDays: 7,
          nextCheckDate: addCivilDays(today, i < 8 ? -1 : i + 1),
          externalDueDate: null,
          responsible: i % 2 === 0 ? 'Equipe Finanças' : 'Equipe Produto',
          contact: `contato${i + 1}@empresa.com`,
          nextStep: `Checar entrega ${i + 1}`,
        });
        assert.equal(res.status, 201);
      }

      // Seed 35 calendar events
      for (let i = 0; i < 35; i++) {
        const d = addCivilDays(today, i);
        const res = await execCommand(baseUrl, csrf, cookie, {
          type: 'calendarEvent.create',
          scope: 'profissional',
          title: `Reunião ${String(i + 1).padStart(2, '0')}`,
          description: '',
          location: i % 3 === 0 ? 'Remoto' : 'Escritório',
          allDay: false,
          startDate: d,
          endDate: d,
          startTime: '09:00',
          endTime: '09:30',
          nature: i % 2 === 0 ? 'fixed' : 'flexible',
          recurrence: 'none',
          recurrenceUntil: null,
          alertMinutes: null,
        });
        assert.equal(res.status, 201);
      }

      // 1) Paginate all 120 tasks in pages of 25 sorted by title asc
      const collectedTaskIds = new Set<string>();
      let offset: number | null = 0;
      let pages = 0;
      let prevTitle = '';
      while (offset !== null) {
        const pageRes = await apiJson<{
          items: Task[];
          total: number;
          limit: number;
          offset: number;
          hasMore: boolean;
          nextOffset: number | null;
        }>(
          baseUrl,
          `/api/v1/tasks?scope=profissional&sortBy=title&sortDir=asc&limit=25&offset=${offset}`,
          { cookie },
        );
        assert.equal(pageRes.status, 200);
        assert.equal(pageRes.body.total, 120);
        for (const t of pageRes.body.items) {
          assert.ok(!collectedTaskIds.has(t.id), 'pagination must never return duplicates');
          collectedTaskIds.add(t.id);
          if (prevTitle) assert.ok(prevTitle.localeCompare(t.title, 'pt-BR') <= 0, 'sortBy=title asc must be monotonic');
          prevTitle = t.title;
        }
        offset = pageRes.body.nextOffset;
        pages += 1;
      }
      assert.equal(collectedTaskIds.size, 120);
      assert.equal(pages, 5);

      // 2) Filter tasks by overdue=true and blocked=true
      const overdueTasks = await apiJson<{ items: Task[]; total: number }>(
        baseUrl,
        '/api/v1/tasks?scope=profissional&overdue=true&limit=50',
        { cookie },
      );
      assert.equal(overdueTasks.body.total, 15);

      const blockedTasks = await apiJson<{ items: Task[]; total: number }>(
        baseUrl,
        '/api/v1/tasks?scope=profissional&blocked=true&limit=50',
        { cookie },
      );
      assert.equal(blockedTasks.body.total, 20);

      // 3) On-demand task detail shows resolved dependencies and blocked=true
      const blockedDetail = await apiJson<Task & { details: { blocked: boolean; dependencies: Array<{ id: string; title: string }> } }>(
        baseUrl,
        `/api/v1/tasks/${taskIds[100]}?scope=profissional&include=details`,
        { cookie },
      );
      assert.equal(blockedDetail.status, 200);
      assert.equal(blockedDetail.body.details.blocked, true);
      assert.equal(blockedDetail.body.details.dependencies[0].id, taskIds[0]);

      // 4) Projects filter + sort + pagination
      const projPage = await apiJson<{ items: Project[]; total: number; hasMore: boolean }>(
        baseUrl,
        '/api/v1/projects?scope=profissional&lifecycle=active&sortBy=name&sortDir=desc&limit=5&offset=0',
        { cookie },
      );
      assert.equal(projPage.status, 200);
      assert.equal(projPage.body.total, 12);
      assert.equal(projPage.body.items.length, 5);
      assert.equal(projPage.body.hasMore, true);

      // 5) Followups filter by responsible + overdue + pagination
      const fuPage = await apiJson<{ items: Followup[]; total: number }>(
        baseUrl,
        '/api/v1/followups?scope=profissional&responsible=Financas&sortBy=nextCheckDate&sortDir=asc&limit=10&offset=0',
        { cookie },
      );
      assert.equal(fuPage.status, 200);
      assert.equal(fuPage.body.total, 15);
      assert.equal(fuPage.body.items.length, 10);

      const fuOverdue = await apiJson<{ items: Followup[]; total: number }>(
        baseUrl,
        '/api/v1/followups?scope=profissional&overdue=true',
        { cookie },
      );
      assert.equal(fuOverdue.body.total, 8);

      // 6) Calendar events filter by nature + query + pagination
      const evPage = await apiJson<{ items: CalendarEvent[]; total: number; hasMore: boolean; nextOffset: number | null }>(
        baseUrl,
        '/api/v1/calendar-events?scope=profissional&nature=fixed&query=Remoto&sortBy=startDate&sortDir=asc&limit=3&offset=0',
        { cookie },
      );
      assert.equal(evPage.status, 200);
      assert.ok(evPage.body.total >= 5);
      assert.equal(evPage.body.items.length, 3);
      assert.equal(evPage.body.hasMore, true);
      assert.equal(evPage.body.nextOffset, 3);
    });
  });
});
