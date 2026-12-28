import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { grantAuthorized, type AgentAction, type AgentModule } from '../src/v1/agent-authz';
import { AGENT_PERMISSION_PROFILES } from '../src/v1/agent-credentials';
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

test('OAuth consent applies the selected profile and scopes through refresh-token rotation', async () => {
  const fx = await startMultiUserFixture();
  try {
    const registration = await fetch(`${fx.origin}/api/accounts/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: fx.origin },
      body: JSON.stringify({
        name: 'OAuth Owner',
        email: 'oauth-owner@imperador.local',
        password: 'SenhaForte123!',
      }),
    });
    assert.equal(registration.status, 201);
    const cookie = extractCookie(registration);
    const { account } = await registration.json();
    const redirectUri = 'https://chatgpt.com/connector_platform_oauth_redirect';
    const verifier = 'oauth-consent-test-verifier-012345678901234567890123456789';
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const authorizeUrl = new URL(`${fx.origin}/api/oauth/authorize`);
    authorizeUrl.searchParams.set('response_type', 'code');
    authorizeUrl.searchParams.set('client_id', 'imperador-chatgpt-mcp');
    authorizeUrl.searchParams.set('redirect_uri', redirectUri);
    authorizeUrl.searchParams.set('code_challenge', challenge);
    authorizeUrl.searchParams.set('code_challenge_method', 'S256');
    authorizeUrl.searchParams.set('scope', 'imperador offline_access');

    const consentResponse = await fetch(authorizeUrl, { headers: { Cookie: cookie } });
    assert.equal(consentResponse.status, 200);
    const consentHtml = await consentResponse.text();
    assert.match(consentHtml, /name="permission_profile"/);
    assert.match(consentHtml, /value="leitor_operacional" selected/);
    assert.match(consentHtml, /Permissões efetivas/);
    assert.match(consentHtml, /Grants exatos que serão emitidos/);
    assert.match(consentHtml, /profileSelect\.addEventListener\('change',updateEffectivePermissions\)/);
    assert.match(consentHtml, /input\.addEventListener\('change',updateEffectivePermissions\)/);
    const scriptNonce = consentResponse.headers.get('content-security-policy')?.match(/script-src 'nonce-([^']+)'/)?.[1];
    assert.ok(scriptNonce);
    assert.ok(consentHtml.includes(`<script nonce="${scriptNonce}">`));
    const summaryPayload = consentHtml.match(/const profiles=(\[.*?\]);\s*const form/s)?.[1];
    assert.ok(summaryPayload);
    const summaries = JSON.parse(summaryPayload) as Array<{
      id: string;
      grants: string[];
      modules: Array<{ id: AgentModule; actions: Array<{ id: AgentAction }>; sensitive: boolean }>;
    }>;
    const modules: AgentModule[] = [
      'identity', 'planning', 'projects', 'tasks', 'followups', 'calendar', 'studies',
      'focus', 'notices', 'finance', 'settings', 'export', 'routine', 'health', 'library',
    ];
    const actions: AgentAction[] = [
      'read', 'preview', 'create', 'update', 'delete', 'archive', 'restore', 'execute', 'export',
    ];
    for (const profile of AGENT_PERMISSION_PROFILES) {
      assert.match(consentHtml, new RegExp(`value="${profile.id}"`));
      const summary = summaries.find((entry) => entry.id === profile.id);
      assert.ok(summary);
      assert.deepEqual(summary.grants, [...profile.grants]);
      assert.deepEqual(
        summary.modules.filter((module) => module.sensitive).map((module) => module.id),
        profile.grants
          .filter((grant) => grant.endsWith(':sensitive'))
          .map((grant) => grant.slice(0, grant.indexOf(':'))),
      );
      assert.deepEqual(
        summary.modules.map((module) => ({
          id: module.id,
          actions: module.actions.map((action) => action.id),
        })),
        modules.flatMap((module) => {
          const allowed = actions.filter((action) =>
            grantAuthorized(profile.grants, ['pessoal', 'profissional'], 'pessoal', module, action),
          );
          return allowed.length ? [{ id: module, actions: allowed }] : [];
        }),
      );
    }
    assert.match(consentHtml, /name="scope_pessoal"/);
    assert.match(consentHtml, /name="scope_profissional"/);
    const requestId = consentHtml.match(/name="request_id" value="([^"]+)"/)?.[1];
    const csrf = consentHtml.match(/name="csrf" value="([^"]+)"/)?.[1];
    assert.ok(requestId);
    assert.ok(csrf);

    const approval = await fetch(`${fx.origin}/api/oauth/authorize`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Origin: fx.origin,
        Cookie: cookie,
      },
      body: new URLSearchParams({
        request_id: requestId,
        csrf,
        decision: 'allow',
        permission_profile: 'leitor_operacional',
        scope_pessoal: 'on',
      }),
    });
    assert.equal(approval.status, 302);
    const code = new URL(approval.headers.get('location')!).searchParams.get('code');
    assert.ok(code);

    const ownerTarget = await fx.multiUser.resolveMcpTarget({ slug: account.slug });
    assert.ok(ownerTarget);
    const codeSelection = await ownerTarget.store.runHostedAuth(async (tx) => {
      const result = await tx.query<{ permission_profile: string; scopes: string[] }>(
        'SELECT permission_profile, scopes FROM mcp_oauth_authorization_codes WHERE code_hash=$1',
        [createHash('sha256').update(code).digest('hex')],
      );
      return result.rows[0];
    });
    assert.deepEqual(codeSelection, { permission_profile: 'leitor_operacional', scopes: ['pessoal'] });

    const tokenUrl = `${fx.origin}/api/oauth/token`;
    const tokenResponse = await fetch(tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: 'imperador-chatgpt-mcp',
        code,
        redirect_uri: redirectUri,
        code_verifier: verifier,
      }),
    });
    assert.equal(tokenResponse.status, 200);
    const firstTokens = await tokenResponse.json();
    assert.equal(typeof firstTokens.refresh_token, 'string');
    const expectedGrants = [...AGENT_PERMISSION_PROFILES.find((profile) => profile.id === 'leitor_operacional')!.grants];
    const firstTarget = await fx.multiUser.resolveMcpTarget({ bearerToken: firstTokens.access_token });
    assert.ok(firstTarget);
    const firstCredential = await firstTarget.store.runHostedAuth(async (tx) => {
      const result = await tx.query<{ scopes: string[]; grants: string[] }>(
        'SELECT credentials.scopes, credentials.grants FROM mcp_oauth_access_tokens AS access JOIN agent_credentials AS credentials ON credentials.id=access.credential_id WHERE access.token_hash=$1',
        [createHash('sha256').update(firstTokens.access_token).digest('hex')],
      );
      return result.rows[0];
    });
    assert.deepEqual(firstCredential, { scopes: ['pessoal'], grants: expectedGrants });

    const refreshResponse = await fetch(tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: 'imperador-chatgpt-mcp',
        refresh_token: firstTokens.refresh_token,
      }),
    });
    assert.equal(refreshResponse.status, 200);
    const renewedTokens = await refreshResponse.json();
    const renewedTarget = await fx.multiUser.resolveMcpTarget({ bearerToken: renewedTokens.access_token });
    assert.ok(renewedTarget);
    const renewedCredential = await renewedTarget.store.runHostedAuth(async (tx) => {
      const result = await tx.query<{ scopes: string[]; grants: string[]; permission_profile: string }>(
        'SELECT credentials.scopes, credentials.grants, refresh.permission_profile FROM mcp_oauth_access_tokens AS access JOIN agent_credentials AS credentials ON credentials.id=access.credential_id JOIN mcp_oauth_refresh_tokens AS refresh ON refresh.credential_id=credentials.id WHERE access.token_hash=$1',
        [createHash('sha256').update(renewedTokens.access_token).digest('hex')],
      );
      return result.rows[0];
    });
    assert.deepEqual(renewedCredential, {
      scopes: ['pessoal'],
      grants: expectedGrants,
      permission_profile: 'leitor_operacional',
    });
  } finally {
    await fx.close();
  }
});

test('invite codes can be created with unlimited validity and still allow registration', async () => {
  const fx = await startMultiUserFixture();
  try {
    const adminRegistration = await fetch(`${fx.origin}/api/accounts/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: fx.origin },
      body: JSON.stringify({
        name: 'Admin Convites',
        email: 'admin-convites@imperador.local',
        password: 'SenhaForte123!',
      }),
    });
    assert.equal(adminRegistration.status, 201);
    const adminCookie = extractCookie(adminRegistration);
    const adminData = await adminRegistration.json();

    const inviteResponse = await fetch(`${fx.origin}/api/accounts/invites`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: fx.origin,
        Cookie: adminCookie,
        'X-CSRF-Token': adminData.csrfToken,
      },
      body: JSON.stringify({ label: 'Acesso sem expiração', expiresInDays: null }),
    });
    assert.equal(inviteResponse.status, 201);
    const { invite, code } = await inviteResponse.json();
    assert.equal(invite.expiresAt, null);
    assert.equal(invite.status, 'active');

    const listResponse = await fetch(`${fx.origin}/api/accounts/invites`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(listResponse.status, 200);
    const listing = await listResponse.json();
    const listedInvite = listing.invites.find((entry: { id: string }) => entry.id === invite.id);
    assert.equal(listedInvite?.expiresAt, null);
    assert.equal(listedInvite?.status, 'active');

    const memberRegistration = await fetch(`${fx.origin}/api/accounts/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: fx.origin },
      body: JSON.stringify({
        name: 'Membro Convites',
        email: 'membro-convites@imperador.local',
        password: 'OutraSenha123!',
        inviteCode: code,
      }),
    });
    assert.equal(memberRegistration.status, 201);
  } finally {
    await fx.close();
  }
});

test('OAuth rejects unknown profiles and empty data scopes without issuing codes or tokens', async () => {
  const fx = await startMultiUserFixture();
  try {
    const registration = await fetch(`${fx.origin}/api/accounts/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: fx.origin },
      body: JSON.stringify({
        name: 'OAuth Validation Owner',
        email: 'oauth-validation-owner@imperador.local',
        password: 'SenhaForte123!',
      }),
    });
    assert.equal(registration.status, 201);
    const cookie = extractCookie(registration);
    const { account } = await registration.json();
    const ownerTarget = await fx.multiUser.resolveMcpTarget({ slug: account.slug });
    assert.ok(ownerTarget);

    const selections = [
      { permission_profile: 'perfil_desconhecido', scope_pessoal: 'on' },
      { permission_profile: 'leitor_operacional' },
    ];
    for (const selection of selections) {
      const authorizeUrl = new URL(`${fx.origin}/api/oauth/authorize`);
      authorizeUrl.searchParams.set('response_type', 'code');
      authorizeUrl.searchParams.set('client_id', 'imperador-chatgpt-mcp');
      authorizeUrl.searchParams.set('redirect_uri', 'https://chatgpt.com/connector_platform_oauth_redirect');
      authorizeUrl.searchParams.set('code_challenge', 'A'.repeat(43));
      authorizeUrl.searchParams.set('code_challenge_method', 'S256');
      authorizeUrl.searchParams.set('scope', 'imperador offline_access');

      const consent = await fetch(authorizeUrl, { headers: { Cookie: cookie } });
      assert.equal(consent.status, 200);
      const consentHtml = await consent.text();
      const requestId = consentHtml.match(/name="request_id" value="([^"]+)"/)?.[1];
      const csrf = consentHtml.match(/name="csrf" value="([^"]+)"/)?.[1];
      assert.ok(requestId);
      assert.ok(csrf);

      const response = await fetch(`${fx.origin}/api/oauth/authorize`, {
        method: 'POST',
        redirect: 'manual',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Origin: fx.origin,
          Cookie: cookie,
        },
        body: new URLSearchParams({
          request_id: requestId,
          csrf,
          decision: 'allow',
          ...selection,
        }),
      });
      assert.equal(response.status, 400);
      assert.equal(response.headers.get('location'), null);
      assert.equal((await response.json()).error, 'invalid_request');

      const issued = await ownerTarget.store.runHostedAuth(async (tx) => {
        const [codes, accessTokens, refreshTokens, credentials] = await Promise.all([
          tx.query('SELECT code_hash FROM mcp_oauth_authorization_codes WHERE owner_id=$1', [ownerTarget.store.owner.id]),
          tx.query('SELECT token_hash FROM mcp_oauth_access_tokens WHERE owner_id=$1', [ownerTarget.store.owner.id]),
          tx.query('SELECT token_hash FROM mcp_oauth_refresh_tokens WHERE owner_id=$1', [ownerTarget.store.owner.id]),
          tx.query("SELECT id FROM agent_credentials WHERE owner_id=$1 AND source='dot'", [ownerTarget.store.owner.id]),
        ]);
        return {
          codes: codes.rows.length,
          accessTokens: accessTokens.rows.length,
          refreshTokens: refreshTokens.rows.length,
          credentials: credentials.rows.length,
        };
      });
      assert.deepEqual(issued, { codes: 0, accessTokens: 0, refreshTokens: 0, credentials: 0 });
    }
  } finally {
    await fx.close();
  }
});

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
