import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { it } from "node:test";
import type {
  AutomationPreview,
  AutomationRule,
  Command,
} from "@imperador/contracts";
import { createStore } from "../src/v1/store";
import { issueDotCredentialScoped } from "../src/v1/agent-credentials";

it("V2 #21 simulação não grava; consentimento, limite, idempotência e pausa protegem regras sem executar tarefas", async () => {
  const dir = await mkdtemp(join(tmpdir(), "imperador-automations-"));
  const now = new Date("2026-12-10T10:00:00Z");
  const store = await createStore({ dataDir: dir, clock: () => new Date(now) });
  const run = (command: Command, operationId = randomUUID()) =>
    store.execute(store.owner.id, { command, operationId });
  const preview = (id: string) =>
    store.queryOwnerData(store.owner.id, "pessoal", {
      view: "automationPreview",
      id,
    }) as Promise<AutomationPreview>;
  try {
    const taskId = (
      await run({
        type: "task.create",
        scope: "pessoal",
        projectId: null,
        title: "Prazo atrasado",
        dueDate: "2026-12-09",
      })
    ).receipt.entityId;
    const definition = {
      name: "Revisar atrasos",
      description: "Só sugestão",
      trigger: "task_overdue",
      action: "suggest_replan",
      delayDays: 0,
      minimumPriority: "any",
      dailyLimit: 1,
    } as const;
    const ruleId = (
      await run({
        type: "automation.save",
        scope: "pessoal",
        id: null,
        expectedVersion: 0,
        definition,
      })
    ).receipt.entityId;
    const before = await store.getState(store.owner.id, "pessoal");
    const p = await preview(ruleId);
    assert.equal(p.candidates.length, 1);
    assert.equal(p.rule.enabled, false);
    assert.deepEqual(await store.getState(store.owner.id, "pessoal"), before);
    await assert.rejects(
      run({
        type: "automation.setEnabled",
        scope: "pessoal",
        id: ruleId,
        expectedVersion: 1,
        enabled: true,
        confirmed: false,
      }),
      /Confirme/,
    );
    now.setTime(now.getTime() + 60000);
    await run({
      type: "automation.setEnabled",
      scope: "pessoal",
      id: ruleId,
      expectedVersion: 1,
      enabled: true,
      confirmed: true,
    });
    await store.generateNotices(now);
    assert.equal(
      (
        await store.queryNotices(store.owner.id, "pessoal", { status: "all" })
      ).items.filter((n) => n.kind === "automation").length,
      0,
      "ativação não executa retroativo",
    );
    const fresh = await preview(ruleId);
    await assert.rejects(
      run({
        type: "automation.run",
        scope: "pessoal",
        id: ruleId,
        expectedVersion: 2,
        fingerprint: p.fingerprint,
        confirmed: true,
      }),
      /simulação mudou/,
    );
    const request = {
      type: "automation.run",
      scope: "pessoal",
      id: ruleId,
      expectedVersion: 2,
      fingerprint: fresh.fingerprint,
      confirmed: true,
    } as const;
    const operationId = randomUUID();
    await run(request, operationId);
    assert.equal((await run(request, operationId)).receipt.replayed, true);
    assert.equal(
      (
        await store.queryNotices(store.owner.id, "pessoal", { status: "all" })
      ).items.filter((n) => n.kind === "automation").length,
      1,
    );
    assert.equal(
      (await store.getState(store.owner.id, "pessoal")).tasks.find(
        (t) => t.id === taskId,
      )?.version,
      1,
    );
    now.setTime(now.getTime() + 60000);
    await run({
      type: "task.create",
      scope: "pessoal",
      projectId: null,
      title: "Outro prazo",
      dueDate: "2026-12-09",
    });
    await store.generateNotices(now);
    assert.equal((await preview(ruleId)).remainingLimit, 0);
    now.setTime(Date.parse("2026-12-11T10:00:00Z"));
    await store.generateNotices(now);
    await store.generateNotices(now);
    const notices = (
      await store.queryNotices(store.owner.id, "pessoal", { status: "all" })
    ).items.filter((n) => n.kind === "automation");
    assert.equal(notices.length, 2, "novos avisos não geram loops");
    await run({
      type: "automation.setEnabled",
      scope: "pessoal",
      id: ruleId,
      expectedVersion: 2,
      enabled: false,
      confirmed: false,
    });
    now.setTime(Date.parse("2026-12-12T10:00:00Z"));
    await run({
      type: "task.create",
      scope: "pessoal",
      projectId: null,
      title: "Não disparar em pausa",
      dueDate: "2026-12-11",
    });
    await store.generateNotices(now);
    assert.equal(
      (
        await store.queryNotices(store.owner.id, "pessoal", { status: "all" })
      ).items.filter((n) => n.kind === "automation").length,
      2,
    );
    const report = (await store.queryOwnerData(store.owner.id, "pessoal", {
      view: "automations",
    })) as { rules: AutomationRule[]; history: unknown[] };
    assert.ok(
      (report as typeof report & { failures: unknown[] }).failures.length >= 1,
    );
    assert.equal(report.history.length, 2);
    assert.equal(report.rules[0].enabled, false);
    const readOnly = await issueDotCredentialScoped(store, {
      scopes: ["pessoal"],
      grants: ["settings:read"],
    });
    const actor = (await store.authenticateAgent(readOnly.token))!;
    await assert.rejects(
      store.execute(
        store.owner.id,
        {
          operationId: randomUUID(),
          command: {
            type: "automation.save",
            scope: "pessoal",
            id: null,
            expectedVersion: 0,
            definition,
          },
        },
        actor,
      ),
      { code: "FORBIDDEN_ACTION" },
    );
  } finally {
    await store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

it("V2 #21 gatilhos leem saldo de meses anteriores, revisões e espera; silêncio impede geração automática", async () => {
  const dir = await mkdtemp(join(tmpdir(), "imperador-automation-sources-"));
  const now = new Date("2026-12-10T10:00:00Z");
  const store = await createStore({ dataDir: dir, clock: () => new Date(now) });
  const run = (command: Command) =>
    store.execute(store.owner.id, { command, operationId: randomUUID() });
  const createRule = async (
    trigger: "task_waiting" | "finance_due" | "study_review",
  ) =>
    (
      await run({
        type: "automation.save",
        scope: "pessoal",
        id: null,
        expectedVersion: 0,
        definition: {
          name: trigger,
          description: "",
          trigger,
          action: "notice",
          delayDays: 0,
          minimumPriority: "any",
          dailyLimit: 5,
        },
      })
    ).receipt.entityId;
  const preview = (id: string) =>
    store.queryOwnerData(store.owner.id, "pessoal", {
      view: "automationPreview",
      id,
    }) as Promise<AutomationPreview>;
  try {
    const categoryId = (
      await run({
        type: "financeCategory.create",
        scope: "pessoal",
        name: "Sintética",
        nature: "expense",
      })
    ).receipt.entityId;
    const obligationId = (
      await run({
        type: "financeObligation.create",
        scope: "pessoal",
        description: "Pendente desde novembro",
        amountCents: 10000,
        currency: "EUR",
        dueDate: "2026-11-15",
        competence: "2026-11",
        categoryId,
        projectIds: [],
        direction: "pay",
      })
    ).receipt.entityId;
    const financeRule = await createRule("finance_due");
    assert.deepEqual(
      (await preview(financeRule)).candidates.map((c) => c.sourceId),
      [obligationId],
    );
    const taskId = (
      await run({
        type: "task.create",
        scope: "pessoal",
        projectId: null,
        title: "Aguardar retorno",
        dueDate: null,
      })
    ).receipt.entityId;
    await run({
      type: "task.state",
      scope: "pessoal",
      taskId: taskId,
      expectedVersion: 1,
      status: "waiting",
      waitingReason: "Resposta externa",
    });
    const waitingRule = await createRule("task_waiting");
    assert.equal((await preview(waitingRule)).candidates[0].sourceId, taskId);
    const subjectId = (
      await run({
        type: "subject.create",
        scope: "pessoal",
        name: "Teste de revisão",
      })
    ).receipt.entityId;
    const reviewId = (
      await run({
        type: "studyReview.create",
        scope: "pessoal",
        subjectId,
        referenceId: null,
        sessionId: null,
        evaluationId: null,
        mode: "fsrs",
        title: "Revisão",
        prompt: "Pergunta",
        answer: "Resposta",
        plannedDate: "2026-12-10",
      })
    ).receipt.entityId;
    const studyRule = await createRule("study_review");
    assert.equal((await preview(studyRule)).candidates[0].sourceId, reviewId);
    await assert.rejects(
      run({
        type: "automation.save",
        scope: "pessoal",
        id: null,
        expectedVersion: 0,
        definition: {
          name: "Inválida",
          description: "",
          trigger: "finance_due",
          action: "suggest_study",
          delayDays: 0,
          minimumPriority: "any",
          dailyLimit: 1,
        },
      }),
      /corresponder/,
    );
    await run({
      type: "settings.update",
      scope: "pessoal",
      expectedVersion: 0,
      displayName: "Teste",
      timeZone: "UTC",
      hideFinanceValues: false,
    });
    await run({
      type: "noticeSettings.save",
      scope: "pessoal",
      expectedVersion: 0,
      quietStart: "09:00",
      quietEnd: "11:00",
      mutedKinds: [],
    });
    await run({
      type: "automation.setEnabled",
      scope: "pessoal",
      id: waitingRule,
      expectedVersion: 1,
      enabled: true,
      confirmed: true,
    });
    now.setTime(now.getTime() + 60000);
    await run({
      type: "task.update",
      scope: "pessoal",
      taskId: taskId,
      expectedVersion: 2,
      title: "Aguardar novo retorno",
    });
    await store.generateNotices(now);
    assert.equal(
      (
        await store.queryNotices(store.owner.id, "pessoal", { status: "all" })
      ).items.filter((n) => n.kind === "automation").length,
      0,
    );
    now.setTime(Date.parse("2026-12-10T12:00:00Z"));
    await store.generateNotices(now);
    assert.equal(
      (
        await store.queryNotices(store.owner.id, "pessoal", { status: "all" })
      ).items.filter((n) => n.kind === "automation").length,
      1,
    );
  } finally {
    await store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

it("V2 #21 ocorrência se torna elegível depois da ativação sem executar retrospectivamente", async () => {
  const dir = await mkdtemp(join(tmpdir(), "imperador-automation-date-"));
  const now = new Date("2026-12-10T12:00:00Z");
  const store = await createStore({ dataDir: dir, clock: () => new Date(now) });
  const run = (command: Command) =>
    store.execute(store.owner.id, { command, operationId: randomUUID() });
  try {
    const taskId = (
      await run({
        type: "task.create",
        scope: "pessoal",
        projectId: null,
        title: "Vence no dia da ativação",
        dueDate: "2026-12-10",
      })
    ).receipt.entityId;
    const id = (
      await run({
        type: "automation.save",
        scope: "pessoal",
        id: null,
        expectedVersion: 0,
        definition: {
          name: "Atrasos novos",
          description: "",
          trigger: "task_overdue",
          action: "notice",
          delayDays: 0,
          minimumPriority: "any",
          dailyLimit: 5,
        },
      })
    ).receipt.entityId;
    now.setTime(now.getTime() + 60000);
    await run({
      type: "automation.setEnabled",
      scope: "pessoal",
      id,
      expectedVersion: 1,
      enabled: true,
      confirmed: true,
    });
    await store.generateNotices(now);
    assert.equal(
      (
        await store.queryNotices(store.owner.id, "pessoal", { status: "all" })
      ).items.some((n) => n.kind === "automation"),
      false,
    );
    now.setTime(Date.parse("2026-12-11T12:00:00Z"));
    await store.generateNotices(now);
    assert.equal(
      (
        await store.queryNotices(store.owner.id, "pessoal", { status: "all" })
      ).items.filter((n) => n.kind === "automation" && n.sourceId === taskId)
        .length,
      1,
    );
  } finally {
    await store.close();
    await rm(dir, { recursive: true, force: true });
  }
});
