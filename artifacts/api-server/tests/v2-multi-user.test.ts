import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createApp } from '../src/v1/app';
import { createMultiUserManager } from '../src/v1/multi-user';
import { createStore } from '../src/v1/store';

async function startMultiUserFixture() {
  const dir = await mkdtemp(join(tmpdir(), 'imperador-multi-user-'));
  const primaryStore = await createStore({ database: { kind: 'pglite', dataDir: dir } });
  const multiUser = await createMultiUserManager({
    primaryStore,
    baseDatabase: { kind: 'pglite', dataDir: dir },
  });
  const server = createApp({ store: primaryStore, multiUser });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  const origin = `http://127.0.0.1:${port}`;
  return {
    origin,
    multiUser,
    async close() {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await multiUser.close();
      await primaryStore.close();
      await rm(dir, { recursive: true, force: true });
    },
  };
}

function extractCookie(res: Response): string {
  const raw = res.headers.get('set-cookie') ?? '';
  return raw.split(';')[0] ?? '';
}

test('multi-user: bootstrap admin, invite-only registration, isolated databases, lock screen and per-user MCP routing', async () => {
  const fx = await startMultiUserFixture();
  try {
    // 1. Initial status: no users yet
    const s0 = await fetch(`${fx.origin}/api/accounts/status`).then((r) => r.json());
    assert.equal(s0.multiUserEnabled, true);
    assert.equal(s0.hasUsers, false);
    assert.equal(s0.authenticated, false);

    // 2. First user registers without invite -> becomes admin
    const regAdmin = await fetch(`${fx.origin}/api/accounts/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: fx.origin },
      body: JSON.stringify({
        name: 'Matheus Admin',
        email: 'matheus@imperador.local',
        password: 'SenhaForte123!',
      }),
    });
    assert.equal(regAdmin.status, 201);
    const adminCookie = extractCookie(regAdmin);
    assert.match(adminCookie, /^imperador_account_session=/);
    const adminData = await regAdmin.json();
    assert.equal(adminData.isBootstrapAdmin, true);
    assert.equal(adminData.account.role, 'admin');
    assert.match(adminData.account.mcpPath, /^\/api\/mcp\/u\//);

    // A logged-in account cookie must establish the OAuth consent session.
    const oauthConsent = await fetch(
      `${fx.origin}/api/oauth/authorize?response_type=code&client_id=imperador-chatgpt-mcp&redirect_uri=${encodeURIComponent('https://chatgpt.com/connector_platform_oauth_redirect')}&code_challenge=${'A'.repeat(43)}&code_challenge_method=S256&scope=imperador%20offline_access`,
      { headers: { Cookie: adminCookie } },
    );
    assert.equal(oauthConsent.status, 200);
    assert.match(await oauthConsent.text(), /Autorizar|Permitir|ChatGPT/i);

    // 3. Admin creates a task in their own database
    const adminCreateTask = await fetch(`${fx.origin}/api/commands`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: fx.origin,
        Cookie: adminCookie,
        'X-CSRF-Token': adminData.csrfToken,
      },
      body: JSON.stringify({
        operationId: '00000000-0000-4000-8000-000000000001',
        command: {
          type: 'task.create',
          scope: 'profissional',
          projectId: null,
          title: 'Tarefa exclusiva do Admin',
          priority: 'high',
          dueDate: null,
          estimateMinutes: 30,
        },
      }),
    });
    assert.equal(adminCreateTask.status, 201);

    // 4. Unauthenticated request is now rejected with 401
    const unauthState = await fetch(`${fx.origin}/api/state?scope=profissional`);
    assert.equal(unauthState.status, 401);

    // 5. Second user cannot register without an invite code
    const regNoInvite = await fetch(`${fx.origin}/api/accounts/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: fx.origin },
      body: JSON.stringify({
        name: 'Convidado Sem Codigo',
        email: 'sem@imperador.local',
        password: 'SenhaForte123!',
      }),
    });
    assert.equal(regNoInvite.status, 403);

    // 6. Admin generates an invite code
    const createInv = await fetch(`${fx.origin}/api/accounts/invites`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: fx.origin,
        Cookie: adminCookie,
        'X-CSRF-Token': adminData.csrfToken,
      },
      body: JSON.stringify({ label: 'Convidado 1', expiresInDays: 7 }),
    });
    assert.equal(createInv.status, 201);
    const invBody = await createInv.json();
    assert.match(invBody.code, /^IMP-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);

    // 7. Second user registers with valid invite code
    const regMember = await fetch(`${fx.origin}/api/accounts/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: fx.origin },
      body: JSON.stringify({
        name: 'Maria Membro',
        email: 'maria@imperador.local',
        password: 'OutraSenha123!',
        inviteCode: invBody.code,
      }),
    });
    assert.equal(regMember.status, 201);
    const memberCookie = extractCookie(regMember);
    const memberData = await regMember.json();
    assert.equal(memberData.account.role, 'member');
    assert.notEqual(memberData.account.tenantId, adminData.account.tenantId);

    // 8. Isolation check: Maria sees 0 tasks (cannot see Admin's task!)
    const memberState1 = await fetch(`${fx.origin}/api/state?scope=profissional`, {
      headers: { Cookie: memberCookie },
    }).then((r) => r.json());
    assert.equal(memberState1.tasks.length, 0);

    // 9. Maria creates her own task -> Admin still sees only Admin's task
    const memberCreateTask = await fetch(`${fx.origin}/api/commands`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: fx.origin,
        Cookie: memberCookie,
        'X-CSRF-Token': memberData.csrfToken,
      },
      body: JSON.stringify({
        operationId: '00000000-0000-4000-8000-000000000002',
        command: {
          type: 'task.create',
          scope: 'profissional',
          projectId: null,
          title: 'Tarefa exclusiva da Maria',
          priority: 'normal',
          dueDate: null,
          estimateMinutes: 20,
        },
      }),
    });
    assert.equal(memberCreateTask.status, 201);

    const adminState = await fetch(`${fx.origin}/api/state?scope=profissional`, {
      headers: { Cookie: adminCookie },
    }).then((r) => r.json());
    assert.deepEqual(
      adminState.tasks.map((t: { title: string }) => t.title),
      ['Tarefa exclusiva do Admin'],
    );

    // 10. Server-enforced Lock Screen
    const lockRes = await fetch(`${fx.origin}/api/accounts/lock`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: fx.origin,
        Cookie: adminCookie,
        'X-CSRF-Token': adminData.csrfToken,
      },
      body: '{}',
    });
    assert.equal(lockRes.status, 200);

    const lockedState = await fetch(`${fx.origin}/api/state?scope=profissional`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(lockedState.status, 423);

    // Wrong password cannot unlock
    const badUnlock = await fetch(`${fx.origin}/api/accounts/unlock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: fx.origin, Cookie: adminCookie },
      body: JSON.stringify({ password: 'SenhaErrada' }),
    });
    assert.equal(badUnlock.status, 401);

    // Right password unlocks
    const goodUnlock = await fetch(`${fx.origin}/api/accounts/unlock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: fx.origin, Cookie: adminCookie },
      body: JSON.stringify({ password: 'SenhaForte123!' }),
    });
    assert.equal(goodUnlock.status, 200);

    const unlockedState = await fetch(`${fx.origin}/api/state?scope=profissional`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(unlockedState.status, 200);

    // 11. Per-user MCP routing isolation
    const memberCred = await fetch(`${fx.origin}/api/agents/dot/credentials`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: fx.origin,
        Cookie: memberCookie,
        'X-CSRF-Token': memberData.csrfToken,
      },
      body: JSON.stringify({
        scopes: ['profissional'],
        grants: ['tasks:read', 'tasks:write'],
      }),
    });
    assert.equal(memberCred.status, 201);
    const { token: memberToken } = await memberCred.json();

    const mcpByToken = await fx.multiUser.resolveMcpTarget({ bearerToken: memberToken });
    assert.equal(mcpByToken?.account?.email, 'maria@imperador.local');
    const mcpState = await mcpByToken!.store.getState(mcpByToken!.store.owner.id, 'profissional');
    assert.deepEqual(
      mcpState.tasks.map((t) => t.title),
      ['Tarefa exclusiva da Maria'],
    );

    const mcpBySlug = await fx.multiUser.resolveMcpTarget({ slug: adminData.account.slug });
    assert.equal(mcpBySlug?.account?.email, 'matheus@imperador.local');
    const adminMcpState = await mcpBySlug!.store.getState(mcpBySlug!.store.owner.id, 'profissional');
    assert.deepEqual(
      adminMcpState.tasks.map((t) => t.title),
      ['Tarefa exclusiva do Admin'],
    );
  } finally {
    await fx.close();
  }
});
