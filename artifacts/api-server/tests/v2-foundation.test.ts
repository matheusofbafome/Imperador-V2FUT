import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import {
  ACTIVE_MODULE_IDS,
  API_LIMITS,
  CONTRACT_VERSION,
  DISCONTINUED_MODULE_IDS,
  PRODUCT_VERSION,
  SUPPORTED_MCP_PROTOCOL_VERSIONS,
  type ApiError,
  type ApiIdentity,
} from '@imperador/contracts';
import {
  DEFAULT_TIME_ZONE,
  DomainError,
  addCivilDays,
  addCivilMonthsClamped,
  civilDateInTimeZone,
  civilDateTimeToUtcInstant,
  civilTimeInTimeZone,
  convertCivilDateTime,
  isDueDateOverdue,
  monthlyDate,
  parseCalendarEventInput,
  parseCivilDate,
  parseCommandRequest,
  parseSchedulingPolicy,
  parseSettingsInput,
  parseUtcInstant,
  resolveEffectiveTimeZone,
  utcDayBoundsInTimeZone,
} from '@imperador/domain';
import { nextRecurrenceDate } from '@imperador/domain/src/task-recurrence';
import { createRequestHandler } from '../src/v1/app';
import { issueDotCredentialScoped } from '../src/v1/agent-credentials';
import { formatHttpError, formatMcpToolError } from '../src/v1/error-format';
import { handleMcpRequest } from '../src/v1/mcp';
import { createStore } from '../src/v1/store';

describe('V2 Foundation — Temporal Semantics', () => {
  it('validates civil dates strictly and rejects nonexistent calendar dates with field metadata', () => {
    assert.equal(parseCivilDate('2026-12-10'), '2026-12-10');
    assert.equal(parseCivilDate('2028-02-29'), '2028-02-29');
    assert.equal(parseCivilDate(null), null);

    for (const bad of ['2026-02-29', '2026-02-31', '0000-01-01', '2026-13-01', '10/12/2026', 123]) {
      assert.throws(
        () => parseCivilDate(bad, 'dueDate'),
        (err: unknown) =>
          err instanceof DomainError &&
          err.code === 'VALIDATION_ERROR' &&
          err.field === 'dueDate' &&
          err.retryable === false,
      );
    }
  });

  it('requires explicit timezone designators on UTC instants and normalizes to canonical Z', () => {
    assert.equal(parseUtcInstant('2026-12-10T22:30:00-03:00'), '2026-12-11T01:30:00.000Z');
    assert.equal(parseUtcInstant('2026-12-10T15:00:00Z'), '2026-12-10T15:00:00.000Z');

    assert.throws(
      () => parseUtcInstant('2026-12-10T15:00:00', 'occurredAt'),
      (err: unknown) =>
        err instanceof DomainError &&
        err.code === 'VALIDATION_ERROR' &&
        err.field === 'occurredAt' &&
        err.retryable === false,
    );

    // Rejects nonexistent calendar dates in ISO instants instead of silently rolling over.
    assert.throws(
      () => parseUtcInstant('2026-02-31T15:00:00Z', 'occurredAt'),
      (err: unknown) =>
        err instanceof DomainError &&
        err.code === 'VALIDATION_ERROR' &&
        err.field === 'occurredAt' &&
        err.retryable === false,
    );
  });

  it('resolves effective timezone deterministically (policy > owner_settings > default)', () => {
    const fromDefault = resolveEffectiveTimeZone({});
    assert.equal(fromDefault.effective, DEFAULT_TIME_ZONE);
    assert.equal(fromDefault.source, 'default');

    const fromSettings = resolveEffectiveTimeZone({ ownerSettingsTimeZone: 'America/Sao_Paulo' });
    assert.equal(fromSettings.effective, 'America/Sao_Paulo');
    assert.equal(fromSettings.source, 'owner_settings');

    const fromPolicy = resolveEffectiveTimeZone({
      ownerSettingsTimeZone: 'America/Sao_Paulo',
      schedulingPolicyTimeZone: 'America/New_York',
    });
    assert.equal(fromPolicy.effective, 'America/New_York');
    assert.equal(fromPolicy.source, 'scheduling_policy');
  });

  it('handles day rollover and overdue deadlines consistently across timezones', () => {
    // 2026-12-11 01:30 UTC is 2026-12-10 22:30 in Sao Paulo and 2026-12-11 02:30 in Madrid.
    const instant = new Date('2026-12-11T01:30:00.000Z');
    assert.equal(civilDateInTimeZone(instant, 'America/Sao_Paulo'), '2026-12-10');
    assert.equal(civilTimeInTimeZone(instant, 'America/Sao_Paulo'), '22:30');
    assert.equal(civilDateInTimeZone(instant, 'Europe/Madrid'), '2026-12-11');
    assert.equal(civilTimeInTimeZone(instant, 'Europe/Madrid'), '02:30');

    // A task due on 2026-12-10 (no dueTime) is NOT overdue in Sao Paulo yet, but IS overdue in Madrid.
    assert.equal(isDueDateOverdue('2026-12-10', null, instant, 'America/Sao_Paulo'), false);
    assert.equal(isDueDateOverdue('2026-12-10', null, instant, 'Europe/Madrid'), true);

    // With dueTime 22:00 on 2026-12-10, it IS overdue at 22:30 in Sao Paulo, but NOT if dueTime is 23:00.
    assert.equal(isDueDateOverdue('2026-12-10', '22:00', instant, 'America/Sao_Paulo'), true);
    assert.equal(isDueDateOverdue('2026-12-10', '23:00', instant, 'America/Sao_Paulo'), false);
  });

  it('handles Europe/Madrid spring-forward and fall-back DST transitions deterministically', () => {
    // Spring-forward: 2026-03-29 (02:00 CET -> 03:00 CEST), 23-hour civil day.
    const springBounds = utcDayBoundsInTimeZone('2026-03-29', 'Europe/Madrid');
    assert.equal(springBounds.durationMinutes, 1380);
    // Non-existent 02:30 shifts forward by 1h gap to 03:30 CEST (01:30Z).
    const springGap = civilDateTimeToUtcInstant('2026-03-29', '02:30', 'Europe/Madrid');
    assert.equal(springGap, '2026-03-29T01:30:00.000Z');
    assert.equal(civilTimeInTimeZone(springGap, 'Europe/Madrid'), '03:30');

    // Fall-back: 2026-10-25 (03:00 CEST -> 02:00 CET), 25-hour civil day.
    const fallBounds = utcDayBoundsInTimeZone('2026-10-25', 'Europe/Madrid');
    assert.equal(fallBounds.durationMinutes, 1500);
    // Ambiguous 02:30 deterministically picks the earlier occurrence (CEST +02:00 -> 00:30Z).
    const fallFold = civilDateTimeToUtcInstant('2026-10-25', '02:30', 'Europe/Madrid');
    assert.equal(fallFold, '2026-10-25T00:30:00.000Z');
    assert.equal(civilTimeInTimeZone(fallFold, 'Europe/Madrid'), '02:30');

    // Cross-timezone conversion across DST boundary.
    const converted = convertCivilDateTime('2026-03-29', '04:00', 'Europe/Madrid', 'America/Sao_Paulo');
    assert.equal(converted.instant, '2026-03-29T02:00:00.000Z');
    assert.equal(converted.date, '2026-03-28');
    assert.equal(converted.time, '23:00');
  });

  it('handles DST transitions accurately in high-offset timezones (America/Los_Angeles and Australia/Sydney)', () => {
    // America/Los_Angeles spring-forward: 2026-03-08 (02:00 PST -08:00 -> 03:00 PDT -07:00, 10:00Z).
    assert.equal(utcDayBoundsInTimeZone('2026-03-08', 'America/Los_Angeles').durationMinutes, 1380);
    assert.equal(civilDateTimeToUtcInstant('2026-03-08', '03:00', 'America/Los_Angeles'), '2026-03-08T10:00:00.000Z');
    // Gap 02:30 shifts forward to 03:30 PDT (10:30Z).
    assert.equal(civilDateTimeToUtcInstant('2026-03-08', '02:30', 'America/Los_Angeles'), '2026-03-08T10:30:00.000Z');
    // Fall-back: 2026-11-01 (02:00 PDT -07:00 -> 01:00 PST -08:00).
    assert.equal(utcDayBoundsInTimeZone('2026-11-01', 'America/Los_Angeles').durationMinutes, 1500);
    // Ambiguous 01:30 deterministically picks earlier occurrence (PDT -07:00 -> 08:30Z).
    assert.equal(civilDateTimeToUtcInstant('2026-11-01', '01:30', 'America/Los_Angeles'), '2026-11-01T08:30:00.000Z');

    // Australia/Sydney fall-back: 2026-04-05 (03:00 AEDT +11:00 -> 02:00 AEST +10:00).
    assert.equal(utcDayBoundsInTimeZone('2026-04-05', 'Australia/Sydney').durationMinutes, 1500);
    assert.equal(civilDateTimeToUtcInstant('2026-04-05', '02:30', 'Australia/Sydney'), '2026-04-04T15:30:00.000Z');
    assert.equal(civilDateTimeToUtcInstant('2026-04-05', '03:00', 'Australia/Sydney'), '2026-04-04T17:00:00.000Z');
    // Spring-forward: 2026-10-04 (02:00 AEST +10:00 -> 03:00 AEDT +11:00).
    assert.equal(utcDayBoundsInTimeZone('2026-10-04', 'Australia/Sydney').durationMinutes, 1380);
    assert.equal(civilDateTimeToUtcInstant('2026-10-04', '03:00', 'Australia/Sydney'), '2026-10-03T16:00:00.000Z');
  });

  it('keeps civil recurrence and monthly finance dates consistent across month lengths and leap years', () => {
    assert.equal(addCivilDays('2026-03-28', 1), '2026-03-29');
    assert.equal(addCivilMonthsClamped('2026-01-31', 1), '2026-02-28');
    assert.equal(addCivilMonthsClamped('2028-01-31', 1), '2028-02-29');
    assert.equal(monthlyDate('2026-01-31', 1), '2026-02-28');
    assert.equal(monthlyDate('2026-01-31', 2), '2026-03-31');

    const next = nextRecurrenceDate(
      { mode: 'calendar', unit: 'month', interval: 1, weekdays: [] },
      '2026-01-31',
      '2026-02-28',
    );
    assert.equal(next, '2026-03-31');
  });
});

describe('V2 Foundation — Validation & Safe Structured Errors', () => {
  it('attaches field and operation metadata to domain validation errors', () => {
    assert.throws(
      () =>
        parseCommandRequest({
          operationId: '11111111-1111-4111-8111-111111111111',
          command: { type: 'task.create', scope: 'pessoal', title: 'Teste', dueDate: '2026-02-31' },
        }),
      (err: unknown) =>
        err instanceof DomainError &&
        err.code === 'VALIDATION_ERROR' &&
        err.field === 'dueDate' &&
        err.operation === 'command:task.create' &&
        err.retryable === false,
    );

    assert.throws(
      () => parseSettingsInput({ displayName: 'Matheus', timeZone: 'Mars/Olympus', hideFinanceValues: false }),
      (err: unknown) =>
        err instanceof DomainError && err.code === 'VALIDATION_ERROR' && err.field === 'timeZone',
    );

    assert.throws(
      () =>
        parseCalendarEventInput({
          title: 'Reunião',
          startDate: '2026-12-10',
          endDate: '2026-12-10',
          startTime: '15:00',
          endTime: '14:00',
        }),
      (err: unknown) =>
        err instanceof DomainError && err.code === 'VALIDATION_ERROR' && err.field === 'endTime',
    );

    assert.throws(
      () =>
        parseSchedulingPolicy({
          timezone: 'Invalid/Zone',
          restDays: [0, 6],
          planningStart: '09:00',
          planningEnd: '22:00',
          workWindowStart: '10:00',
          workWindowEnd: '18:00',
          workMinutes: 120,
          breakMinutes: null,
          restDayExceptions: [],
        }),
      (err: unknown) =>
        err instanceof DomainError && err.code === 'VALIDATION_ERROR' && err.field === 'timezone',
    );
  });

  it('never leaks raw internal error details in HTTP or MCP formatters and sets retryable accurately', () => {
    const rawSecretError = new Error('FATAL: password authentication failed for user "postgres" token=iv1_dot_secret123');

    const httpFormatted = formatHttpError(rawSecretError, 'POST /api/v1/tasks');
    assert.equal(httpFormatted.status, 503);
    assert.equal(httpFormatted.body.code, 'LOCAL_STORAGE_UNAVAILABLE');
    assert.equal(httpFormatted.body.operation, 'POST /api/v1/tasks');
    assert.equal(httpFormatted.body.retryable, true);
    assert.equal(httpFormatted.body.message.includes('postgres'), false);
    assert.equal(httpFormatted.body.message.includes('iv1_dot_secret123'), false);

    const mcpFormatted = formatMcpToolError(rawSecretError, 'imperador_create_task');
    assert.equal(mcpFormatted.code, 'INTERNAL_ERROR');
    assert.equal(mcpFormatted.operation, 'mcp:imperador_create_task');
    assert.equal(mcpFormatted.retryable, true);
    assert.equal(mcpFormatted.message.includes('postgres'), false);

    const conflict = formatHttpError(
      new DomainError('VERSION_CONFLICT', 'Registro mudou.'),
      'PATCH /api/v1/tasks/123',
    );
    assert.equal(conflict.status, 409);
    assert.equal(conflict.body.retryable, true);
  });
});

describe('V2 Foundation — Discovery, Effective TimeZone Propagation & REST/MCP Contract Parity', () => {
  it('propagates owner_settings timeZone across modules and matches REST & MCP discovery including missing permissions', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'imperador-v2-base-'));
    // Fixed clock: 2026-12-11T01:30:00Z -> 2026-12-11 in Europe/Madrid, 2026-12-10 in America/Sao_Paulo.
    const fixedNow = new Date('2026-12-11T01:30:00.000Z');
    const store = await createStore({
      dataDir: dir,
      clock: () => fixedNow,
    });

    const server = createServer();
    const v1Handler = createRequestHandler(
      { store },
      { localPort: () => (server.address() as AddressInfo).port },
    );
    server.on('request', (req: IncomingMessage, res: ServerResponse) => {
      if (req.url && (req.url === '/api/mcp' || req.url.startsWith('/api/mcp?'))) {
        void handleMcpRequest(req, res, store);
        return;
      }
      v1Handler(req, res);
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${port}`;

    try {
      // 1. Open human session and check initial identity (default Europe/Madrid).
      const sessionRes = await fetch(`${base}/api/session`);
      assert.equal(sessionRes.status, 200);
      const cookie = sessionRes.headers.get('set-cookie')?.split(';')[0] ?? '';
      const sessionBody = (await sessionRes.json()) as { csrfToken: string };

      const idRes = await fetch(`${base}/api/v1/identity`, { headers: { Cookie: cookie } });
      assert.equal(idRes.status, 200);
      const identity = (await idRes.json()) as ApiIdentity;

      assert.equal(identity.product.version, PRODUCT_VERSION);
      assert.equal(identity.contract.version, CONTRACT_VERSION);
      assert.deepEqual(identity.contract.mcpProtocolVersions, [...SUPPORTED_MCP_PROTOCOL_VERSIONS]);
      assert.equal(identity.instance.mode, 'local');
      assert.equal(identity.instance.runtime, 'process');
      assert.equal(identity.instance.storage, 'pglite');
      assert.equal(identity.timeZone.effective, DEFAULT_TIME_ZONE);
      assert.equal(identity.timeZone.source, 'default');
      assert.deepEqual(identity.limits, API_LIMITS);
      assert.equal(identity.permissions.role, 'owner');
      assert.equal(identity.permissions.fullAccess, true);
      assert.equal(identity.permissions.missingPermissions.length, 0);

      // Verify active modules include V2 modules and NEVER include discontinued modules.
      const moduleIds = identity.modules.map((m) => m.id);
      assert.deepEqual(moduleIds, [...ACTIVE_MODULE_IDS]);
      for (const discontinued of DISCONTINUED_MODULE_IDS) {
        assert.equal(moduleIds.includes(discontinued as never), false);
      }

      // /api/v1/capabilities returns the same discovery contract.
      const capRes = await fetch(`${base}/api/v1/capabilities`, { headers: { Cookie: cookie } });
      assert.equal(capRes.status, 200);
      const capabilities = (await capRes.json()) as ApiIdentity;
      assert.deepEqual(capabilities, identity);

      // 2. Update owner_settings timeZone to America/Sao_Paulo and verify propagation across active modules!
      const putSettingsRes = await fetch(`${base}/api/v1/settings?scope=pessoal`, {
        method: 'PUT',
        headers: {
          Cookie: cookie,
          Origin: 'http://127.0.0.1:8761',
          'Content-Type': 'application/json',
          'X-CSRF-Token': sessionBody.csrfToken,
          'Idempotency-Key': '22222222-2222-4222-8222-222222222222',
          'If-Match': '"0"',
        },
        body: JSON.stringify({
          displayName: 'Matheus',
          timeZone: 'America/Sao_Paulo',
          hideFinanceValues: false,
        }),
      });
      assert.equal(putSettingsRes.status, 201);

      const idAfterTz = (await (await fetch(`${base}/api/v1/identity`, { headers: { Cookie: cookie } })).json()) as ApiIdentity;
      assert.equal(idAfterTz.timeZone.effective, 'America/Sao_Paulo');
      assert.equal(idAfterTz.timeZone.source, 'owner_settings');

      const dayRes = (await (
        await fetch(`${base}/api/v1/day/overview?scope=pessoal`, { headers: { Cookie: cookie } })
      ).json()) as { day: string };
      assert.equal(dayRes.day, '2026-12-10');

      const noticesRes = (await (
        await fetch(`${base}/api/v1/notices?scope=pessoal`, { headers: { Cookie: cookie } })
      ).json()) as { timezone: string };
      assert.equal(noticesRes.timezone, 'America/Sao_Paulo');

      // 3. Invalid input over REST returns structured ApiError with field, operation and retryable: false.
      const badTaskRes = await fetch(`${base}/api/v1/tasks?scope=pessoal`, {
        method: 'POST',
        headers: {
          Cookie: cookie,
          Origin: 'http://127.0.0.1:8761',
          'Content-Type': 'application/json',
          'X-CSRF-Token': sessionBody.csrfToken,
          'Idempotency-Key': '33333333-3333-4333-8333-333333333333',
        },
        body: JSON.stringify({ title: 'Tarefa inválida', dueDate: '2026-02-31' }),
      });
      assert.equal(badTaskRes.status, 400);
      const badTaskErr = (await badTaskRes.json()) as ApiError;
      assert.equal(badTaskErr.code, 'VALIDATION_ERROR');
      assert.equal(badTaskErr.field, 'dueDate');
      assert.equal(badTaskErr.operation, 'command:task.create');
      assert.equal(badTaskErr.retryable, false);

      // 4. Issue a restricted Dot credential (only pessoal + tasks:read) and verify REST + MCP parity!
      const issued = await issueDotCredentialScoped(store, {
        scopes: ['pessoal'],
        grants: ['tasks:read'],
      });
      const bearer = `Bearer ${issued.token}`;

      const restAgentIdentity = (await (
        await fetch(`${base}/api/v1/identity`, { headers: { Authorization: bearer } })
      ).json()) as ApiIdentity;

      assert.equal(restAgentIdentity.permissions.role, 'agent');
      assert.equal(restAgentIdentity.permissions.fullAccess, false);
      assert.deepEqual(restAgentIdentity.permissions.scopes, ['pessoal']);
      assert.deepEqual(restAgentIdentity.permissions.grants, ['tasks:read']);
      assert.ok(
        restAgentIdentity.permissions.missingPermissions.some(
          (m) => m.scope === 'pessoal' && m.module === 'finance' && m.action === 'sensitive',
        ),
      );
      assert.ok(
        restAgentIdentity.permissions.missingPermissions.some(
          (m) => m.scope === 'pessoal' && m.module === 'tasks' && m.action === 'create',
        ),
      );
      const createTaskOp = restAgentIdentity.operations.find((op) => op.id === 'tasks.create');
      assert.equal(createTaskOp?.allowedByScope.pessoal, false);
      assert.equal(createTaskOp?.allowedByScope.profissional, false);

      // 5. MCP discovery metadata (GET /api/mcp) matches REST contract constants.
      const mcpMeta = (await (await fetch(`${base}/api/mcp`)).json()) as {
        version: string;
        contractVersion: string;
        activeModules: string[];
        limits: typeof API_LIMITS;
        protocolVersions: string[];
      };
      assert.equal(mcpMeta.version, PRODUCT_VERSION);
      assert.equal(mcpMeta.contractVersion, CONTRACT_VERSION);
      assert.deepEqual(mcpMeta.activeModules, [...ACTIVE_MODULE_IDS]);
      assert.deepEqual(mcpMeta.limits, API_LIMITS);
      assert.deepEqual(mcpMeta.protocolVersions, [...SUPPORTED_MCP_PROTOCOL_VERSIONS]);

      // 6. MCP initialize & imperador_get_identity match REST identity byte-for-byte for the same restricted agent!
      const mcpCall = async (method: string, params: Record<string, unknown> = {}) => {
        const res = await fetch(`${base}/api/mcp`, {
          method: 'POST',
          headers: { Authorization: bearer, 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        });
        assert.equal(res.status, 200);
        return (await res.json()) as { result?: any; error?: any };
      };

      const initRes = await mcpCall('initialize', { protocolVersion: '2025-03-26' });
      assert.equal(initRes.result.serverInfo.version, PRODUCT_VERSION);

      const mcpIdRes = await mcpCall('tools/call', { name: 'imperador_get_identity', arguments: {} });
      assert.equal(mcpIdRes.result.isError, false);
      const mcpAgentIdentity = JSON.parse(mcpIdRes.result.content[0].text) as ApiIdentity;
      assert.deepEqual(mcpAgentIdentity, restAgentIdentity);

      // 7. MCP resource imperador://identity also matches REST identity.
      const mcpResRead = await mcpCall('resources/read', { uri: 'imperador://identity' });
      const resourceIdentity = JSON.parse(mcpResRead.result.contents[0].text) as ApiIdentity;
      assert.deepEqual(resourceIdentity, restAgentIdentity);

      // 8. Calling a denied MCP tool returns standardized ApiError with FORBIDDEN_ACTION and retryable: false.
      const deniedRes = await mcpCall('tools/call', {
        name: 'imperador_get_finance',
        arguments: { scope: 'pessoal' },
      });
      assert.equal(deniedRes.result.isError, true);
      const deniedErr = JSON.parse(deniedRes.result.content[0].text) as ApiError & { error: string };
      assert.equal(deniedErr.code, 'FORBIDDEN_ACTION');
      assert.equal(deniedErr.operation, 'mcp:imperador_get_finance');
      assert.equal(deniedErr.retryable, false);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await store.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});
