import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type {
  Command,
  DeletionImpactPreview,
  Scope,
  TrashPurgePreview,
  TrashPage,
} from "@imperador/contracts";
import { DomainError } from "@imperador/domain";
import { createStore } from "../src/v1/store";
import { createRequestHandler } from "../src/v1/app";
import { issueDotCredentialScoped } from "../src/v1/agent-credentials";

const isCode = (expected: string) => (error: unknown) =>
  error instanceof DomainError && error.code === expected;

async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), "imperador-lifecycle-"));
  const now = new Date("2026-12-12T10:00:00Z");
  const store = await createStore({ dataDir: dir, clock: () => now });
  const run = (command: Command, source: "user" | "agent" = "user") =>
    source === "user"
      ? store.execute(store.owner.id, { command, operationId: randomUUID() })
      : store.execute(
          store.owner.id,
          { command, operationId: randomUUID() },
          { source: "agent", actorId: randomUUID(), label: "Bot" } as never,
        );
  const read = <T>(input: Record<string, unknown>, scope: Scope = "pessoal") =>
    store.queryOwnerData(store.owner.id, scope, input) as Promise<T>;
  const previewPurge = (items: Array<{ table: string; id: string }>) =>
    read<TrashPurgePreview>({ view: "portabilityPurgePreview", items });
  return {
    store,
    run,
    read,
    previewPurge,
    async close() {
      await store.close();
      await rm(dir, { recursive: true, force: true });
    },
  };
}

describe("v2.5.1 — Arquivamento, exclusão em cascata e purga na Lixeira", () => {
  it("calcula prévia de impacto e executa exclusão em cascata de tarefa com subtarefa, dependência e bloco de estudo", async () => {
    const f = await fixture();
    try {
      const subRes = await f.run({
        type: "subject.create",
        scope: "pessoal",
        name: "Direito Constitucional",
        objective: "Revisar controle de constitucionalidade",
      });
      const subjectId = subRes.receipt.entityId;

      await f.run({
        type: "studyActivity.schedule",
        scope: "pessoal",
        subjectId,
        activityId: null,
        title: "Aula 01 — Princípios",
        kind: "lesson",
        date: "2026-12-15",
        time: "09:00",
        minutes: 50,
      });
      const stateAfterSched = await f.store.getState(f.store.owner.id, "pessoal");
      const studyTaskId = stateAfterSched.tasks.find((t) =>
        t.title.includes("Aula 01"),
      )?.id;
      assert.ok(studyTaskId, "Agendar aula deve gerar tarefa vinculada");

      // Cria subtarefa e tarefa dependente
      const child = await f.run({
        type: "task.create",
        scope: "pessoal",
        projectId: null,
        title: "Fazer resumo da aula 01",
        parentTaskId: studyTaskId,
      });
      const other = await f.run({
        type: "task.create",
        scope: "pessoal",
        projectId: null,
        title: "Resolver questões pós-aula",
        dependencyIds: [studyTaskId],
      });
      assert.ok(child.receipt.entityId && other.receipt.entityId);

      // Prévia de impacto deve listar subtarefa, dependência e bloco de estudo
      const impact = await f.read<DeletionImpactPreview>({
        view: "deletionImpact",
        entity: "task",
        id: studyTaskId,
      });
      assert.equal(impact.requiresCascade, true);
      assert.equal(impact.canDeleteDirect, false);
      assert.equal(impact.canDeleteCascade, true);
      assert.ok(impact.impacts.some((i) => i.kind === "subtasks" && i.count === 1));
      assert.ok(impact.impacts.some((i) => i.kind === "dependencies" && i.count === 1));
      assert.ok(impact.impacts.some((i) => i.kind === "study_blocks" && i.count === 1));

      // Exclusão direta sem cascade continua bloqueando
      await assert.rejects(
        () =>
          f.run({
            type: "task.delete",
            scope: "pessoal",
            taskId: studyTaskId,
            expectedVersion: impact.version,
          }),
        isCode("DEPENDENCY_CONFLICT"),
      );

      // Exclusão com cascade: true envia tarefa, subtarefa e bloco para a Lixeira
      await f.run({
        type: "task.delete",
        scope: "pessoal",
        taskId: studyTaskId,
        expectedVersion: impact.version,
        cascade: true,
      });

      const trash = await f.read<TrashPage>({ view: "portabilityTrash" });
      assert.ok(trash.items.some((i) => i.table === "tasks" && i.id === studyTaskId));
      assert.ok(trash.items.some((i) => i.table === "tasks" && i.id === child.receipt.entityId));
      assert.ok(trash.items.some((i) => i.table === "study_blocks"));
    } finally {
      await f.close();
    }
  });

  it("permite arquivar/restaurar e excluir em cascata aula, cronograma e matéria em Estudos", async () => {
    const f = await fixture();
    try {
      const subRes = await f.run({
        type: "subject.create",
        scope: "pessoal",
        name: "Matemática Discreta",
        objective: "Grafos e combinatória",
      });
      const subjectId = subRes.receipt.entityId;

      // Arquiva e restaura matéria
      const archSub = await f.run({
        type: "subject.archive",
        scope: "pessoal",
        subjectId,
        expectedVersion: 1,
      });
      assert.equal(archSub.event.type, "subject.archived");
      const restSub = await f.run({
        type: "subject.restore",
        scope: "pessoal",
        subjectId,
        expectedVersion: 2,
      });
      assert.equal(restSub.event.type, "subject.restored");

      // Cria cronograma + 2 aulas + agendamento + cartão FSRS
      const currRes = await f.run({
        type: "studyCurriculum.create",
        scope: "pessoal",
        subjectId,
        title: "Módulo Grafos",
        activities: [
          { title: "Aula 1 — Conceitos", kind: "lesson", estimateMinutes: 45 },
          { title: "Aula 2 — Caminhos", kind: "lesson", estimateMinutes: 45 },
        ],
      });
      const curriculumId = currRes.receipt.entityId;

      // Arquiva e restaura cronograma
      await f.run({
        type: "studyCurriculum.archive",
        scope: "pessoal",
        id: curriculumId,
        expectedVersion: 1,
      });
      await f.run({
        type: "studyCurriculum.restore",
        scope: "pessoal",
        id: curriculumId,
        expectedVersion: 2,
      });

      // Cria cartão FSRS, arquiva e restaura
      const revRes = await f.run({
        type: "studyReview.create",
        scope: "pessoal",
        subjectId,
        mode: "fsrs",
        title: "Definição de árvore",
        prompt: "O que é uma árvore em grafos?",
        answer: "Grafo conexo acíclico.",
        plannedDate: "2026-12-13",
      });
      const reviewId = revRes.receipt.entityId;
      await f.run({
        type: "studyReview.archive",
        scope: "pessoal",
        id: reviewId,
        expectedVersion: 1,
      });
      await f.run({
        type: "studyReview.restore",
        scope: "pessoal",
        id: reviewId,
        expectedVersion: 2,
      });

      // Exclui uma aula com studyActivity.delete
      const acts = (await f.store.queryStudies(f.store.owner.id, "pessoal", {
        collection: "activities",
        curriculumId,
        archived: "active",
        pageSize: 25,
        cursor: null,
      })) as { items: Array<{ id: string; version: number }> };
      assert.equal(acts.items.length, 2);

      const actImpact = await f.read<DeletionImpactPreview>({
        view: "deletionImpact",
        entity: "studyActivity",
        id: acts.items[0].id,
      });
      assert.equal(actImpact.canDeleteDirect, true);
      await f.run({
        type: "studyActivity.delete",
        scope: "pessoal",
        id: acts.items[0].id,
        expectedVersion: actImpact.version,
      });

      // Prévia de impacto da matéria lista cronograma, aula restante e revisão
      const subImpact = await f.read<DeletionImpactPreview>({
        view: "deletionImpact",
        entity: "subject",
        id: subjectId,
      });
      assert.equal(subImpact.requiresCascade, true);
      assert.ok(subImpact.impacts.some((i) => i.kind === "curricula" && i.count === 1));
      assert.ok(subImpact.impacts.some((i) => i.kind === "activities" && i.count === 1));
      assert.ok(subImpact.impacts.some((i) => i.kind === "reviews" && i.count === 1));

      // Exclui matéria em cascata para a Lixeira
      await f.run({
        type: "subject.delete",
        scope: "pessoal",
        subjectId,
        expectedVersion: subImpact.version,
        cascade: true,
      });

      const trash = await f.read<TrashPage>({ view: "portabilityTrash" });
      assert.ok(trash.items.some((i) => i.table === "study_subjects" && i.id === subjectId));
      assert.ok(trash.items.some((i) => i.table === "study_curricula" && i.id === curriculumId));
      assert.ok(trash.items.some((i) => i.table === "study_reviews" && i.id === reviewId));
    } finally {
      await f.close();
    }
  });

  it("permite excluir projeto com histórico usando allowHistory preservando obrigações financeiras", async () => {
    const f = await fixture();
    try {
      const proj = await f.run({
        type: "project.create",
        scope: "pessoal",
        name: "Reforma Escritório",
      });
      const projectId = proj.receipt.entityId;
      const task = await f.run({
        type: "task.create",
        scope: "pessoal",
        projectId,
        title: "Comprar luminária",
      });
      await f.run({
        type: "task.progress",
        scope: "pessoal",
        taskId: task.receipt.entityId,
        expectedVersion: 1,
        kind: "complete",
        note: "Comprada",
      });

      // Prévia de impacto indica histórico + confirmação de nome
      const impact = await f.read<DeletionImpactPreview>({
        view: "deletionImpact",
        entity: "project",
        id: projectId,
      });
      assert.equal(impact.hasHistory, true);
      assert.equal(impact.requiresNameConfirm, true);
      assert.ok(impact.impacts.some((i) => i.kind === "tasks" && i.count === 1));

      // Sem allowHistory, project.discard continua recusando projeto com progresso
      await assert.rejects(
        () =>
          f.run({
            type: "project.discard",
            scope: "pessoal",
            projectId,
            expectedVersion: impact.version,
            confirmName: "Reforma Escritório",
          }),
        isCode("DEPENDENCY_CONFLICT"),
      );

      // Com allowHistory: true + confirmName exato, envia projeto e tarefa para a Lixeira
      await f.run({
        type: "project.discard",
        scope: "pessoal",
        projectId,
        expectedVersion: impact.version,
        confirmName: "Reforma Escritório",
        allowHistory: true,
      });

      const trash = await f.read<TrashPage>({ view: "portabilityTrash" });
      assert.ok(trash.items.some((i) => i.table === "projects" && i.id === projectId));
      assert.ok(trash.items.some((i) => i.table === "tasks" && i.id === task.receipt.entityId));
    } finally {
      await f.close();
    }
  });

  it("executa purga seletiva e esvaziar lixeira somente para proprietário e somente em itens na Lixeira", async () => {
    const f = await fixture();
    try {
      const t1 = await f.run({
        type: "task.create",
        scope: "pessoal",
        projectId: null,
        title: "Tarefa ativa protegida",
      });
      const t2 = await f.run({
        type: "task.create",
        scope: "pessoal",
        projectId: null,
        title: "Tarefa para purga individual",
      });
      const t3 = await f.run({
        type: "task.create",
        scope: "pessoal",
        projectId: null,
        title: "Tarefa para esvaziar lixeira",
      });

      // Não permite purga de item ainda ativo (fora da lixeira)
      await assert.rejects(
        () =>
          f.run({
            type: "portability.purge",
            scope: "pessoal",
            table: "tasks",
            id: t1.receipt.entityId,
            expectedVersion: 1,
          }),
        isCode("NOT_FOUND"),
      );

      // Envia t2 e t3 para a lixeira (lendo versão atual de t3 pois a exclusão de t2 reordena a fila)
      await f.run({ type: "task.delete", scope: "pessoal", taskId: t2.receipt.entityId, expectedVersion: 1 });
      const t3Current = (await f.store.getState(f.store.owner.id, "pessoal")).tasks.find(
        (t) => t.id === t3.receipt.entityId,
      )!;
      await f.run({ type: "task.delete", scope: "pessoal", taskId: t3.receipt.entityId, expectedVersion: t3Current.version });

      // Agente não pode purgar
      await assert.rejects(
        () =>
          f.run(
            {
              type: "portability.purge",
              scope: "pessoal",
              table: "tasks",
              id: t2.receipt.entityId,
              expectedVersion: 2,
            },
            "agent",
          ),
        isCode("FORBIDDEN_ACTION"),
      );

      // Proprietário purga t2 em lote sem remover t3, que não foi selecionada
      const selectedPreview = await f.previewPurge([
        { table: "tasks", id: t2.receipt.entityId },
      ]);
      const purgeSelected = await f.run({
        type: "portability.purgeAll",
        scope: "pessoal",
        confirm: "ESVAZIAR_LIXEIRA",
        items: [{ table: "tasks", id: t2.receipt.entityId }],
        previewToken: selectedPreview.previewToken,
      });
      assert.equal(purgeSelected.event.type, "portability.purged_all");

      const midTrash = await f.read<TrashPage>({ view: "portabilityTrash" });
      assert.equal(midTrash.items.some((i) => i.id === t2.receipt.entityId), false);
      assert.equal(midTrash.items.some((i) => i.id === t3.receipt.entityId), true);

      // Esvazia toda a lixeira
      const purgeAll = await f.run({
        type: "portability.purgeAll",
        scope: "pessoal",
        confirm: "ESVAZIAR_LIXEIRA",
      });
      assert.equal(purgeAll.event.type, "portability.purged_all");

      const endTrash = await f.read<TrashPage>({ view: "portabilityTrash" });
      assert.equal(endTrash.total, 0);

      // Tarefa ativa t1 continua intacta
      const state = await f.store.getState(f.store.owner.id, "pessoal");
      assert.ok(state.tasks.some((t) => t.id === t1.receipt.entityId));
    } finally {
      await f.close();
    }
  });

  it("mostra exatamente os registros em cascata que uma purga seletiva removerá", async () => {
    const f = await fixture();
    try {
      const parent = await f.run({
        type: "project.create",
        scope: "pessoal",
        name: "Projeto principal na lixeira",
      });
      const child = await f.run({
        type: "task.create",
        scope: "pessoal",
        projectId: parent.receipt.entityId,
        title: "Tarefa que será removida junto",
      });
      await f.run({
        type: "project.discard",
        scope: "pessoal",
        projectId: parent.receipt.entityId,
        expectedVersion: 1,
        confirmName: "Projeto principal na lixeira",
      });

      const preview = await f.previewPurge([
        { table: "projects", id: parent.receipt.entityId },
      ]);
      assert.match(preview.previewToken, /^[a-f0-9]{64}$/);
      assert.deepEqual(preview.items, [
        {
          table: "tasks",
          id: child.receipt.entityId,
          title: "Tarefa que será removida junto",
        },
      ]);

      const isolated = await f.run({
        type: "task.create",
        scope: "pessoal",
        projectId: null,
        title: "Tarefa sem dependências",
      });
      await f.run({
        type: "task.delete",
        scope: "pessoal",
        taskId: isolated.receipt.entityId,
        expectedVersion: 1,
      });
      const noDependencies = await f.previewPurge([
        { table: "tasks", id: isolated.receipt.entityId },
      ]);
      assert.deepEqual(noDependencies.items, []);
    } finally {
      await f.close();
    }
  });

  it("registra contagens e tabelas realmente removidas numa purga seletiva em cascata", async () => {
    const f = await fixture();
    try {
      const project = await f.run({
        type: "project.create",
        scope: "pessoal",
        name: "Projeto para purga seletiva",
      });
      const dependentTask = await f.run({
        type: "task.create",
        scope: "pessoal",
        projectId: project.receipt.entityId,
        title: "Tarefa dependente do projeto",
      });
      const unrelatedTask = await f.run({
        type: "task.create",
        scope: "pessoal",
        projectId: null,
        title: "Tarefa fora da seleção",
      });
      await f.run({
        type: "project.discard",
        scope: "pessoal",
        projectId: project.receipt.entityId,
        expectedVersion: 1,
        confirmName: "Projeto para purga seletiva",
      });
      const unrelatedState = await f.store.getState(f.store.owner.id, "pessoal");
      const unrelatedVersion = unrelatedState.tasks.find(
        (task) => task.id === unrelatedTask.receipt.entityId,
      )!.version;
      await f.run({
        type: "task.delete",
        scope: "pessoal",
        taskId: unrelatedTask.receipt.entityId,
        expectedVersion: unrelatedVersion,
      });

      const beforeCounts = await f.store.executeAtomic(
        f.store.owner.id,
        { source: "user", actorId: "test" },
        async (_run, tx) => ({
          projects: (
            await tx.query<{ count: number }>(
              "SELECT count(*)::integer AS count FROM projects WHERE id=$1",
              [project.receipt.entityId],
            )
          ).rows[0].count,
          tasks: (
            await tx.query<{ count: number }>(
              "SELECT count(*)::integer AS count FROM tasks WHERE id=$1",
              [dependentTask.receipt.entityId],
            )
          ).rows[0].count,
        }),
      );
      assert.deepEqual(beforeCounts, { projects: 1, tasks: 1 });

      const preview = await f.previewPurge([
        { table: "projects", id: project.receipt.entityId },
      ]);
      assert.deepEqual(preview.items, [
        {
          table: "tasks",
          id: dependentTask.receipt.entityId,
          title: "Tarefa dependente do projeto",
        },
      ]);
      const result = await f.run({
        type: "portability.purgeAll",
        scope: "pessoal",
        confirm: "ESVAZIAR_LIXEIRA",
        items: [{ table: "projects", id: project.receipt.entityId }],
        previewToken: preview.previewToken,
      });
      assert.equal(result.event.type, "portability.purged_all");

      const afterCounts = await f.store.executeAtomic(
        f.store.owner.id,
        { source: "user", actorId: "test" },
        async (_run, tx) => ({
          projects: (
            await tx.query<{ count: number }>(
              "SELECT count(*)::integer AS count FROM projects WHERE id=$1",
              [project.receipt.entityId],
            )
          ).rows[0].count,
          tasks: (
            await tx.query<{ count: number }>(
              "SELECT count(*)::integer AS count FROM tasks WHERE id=$1",
              [dependentTask.receipt.entityId],
            )
          ).rows[0].count,
        }),
      );
      assert.deepEqual(afterCounts, { projects: 0, tasks: 0 });

      const audit = await f.store.getMutationAudit(f.store.owner.id, "pessoal", 0, 100);
      const purgeAudit = audit.items.find(
        (item) => item.operationId === result.receipt.operationId,
      );
      assert.ok(purgeAudit);
      assert.equal(purgeAudit.eventType, "portability.purged_all");
      assert.equal(purgeAudit.outcome, "succeeded");
      const afterField = (field: string) =>
        purgeAudit.changedFields.find((changed) => changed.field === field)?.after;
      assert.equal(afterField("purgedCount"), 1);
      assert.equal(afterField("removedRows"), beforeCounts.projects + beforeCounts.tasks);
      assert.deepEqual(afterField("tables"), ["projects", "tasks"]);

      const remainingTrash = await f.read<TrashPage>({ view: "portabilityTrash" });
      assert.ok(
        remainingTrash.items.some(
          (item) => item.table === "tasks" && item.id === unrelatedTask.receipt.entityId,
        ),
        "a purga seletiva não deve remover itens fora da seleção",
      );
    } finally {
      await f.close();
    }
  });

  it("rejeita a confirmação quando a cascata muda desde a prévia", async () => {
    const f = await fixture();
    try {
      const project = await f.run({
        type: "project.create",
        scope: "pessoal",
        name: "Projeto na lixeira",
      });
      const firstTask = await f.run({
        type: "task.create",
        scope: "pessoal",
        projectId: project.receipt.entityId,
        title: "Tarefa inicial",
      });
      const laterTask = await f.run({
        type: "task.create",
        scope: "pessoal",
        projectId: null,
        title: "Tarefa adicionada depois",
      });
      await f.run({
        type: "project.discard",
        scope: "pessoal",
        projectId: project.receipt.entityId,
        expectedVersion: 1,
        confirmName: "Projeto na lixeira",
      });

      const selected = [{ table: "projects", id: project.receipt.entityId }];
      const originalPreview = await f.previewPurge(selected);
      assert.deepEqual(originalPreview.items.map(({ id }) => id), [
        firstTask.receipt.entityId,
      ]);

      await f.store.executeAtomic(
        f.store.owner.id,
        { source: "user", actorId: "test" },
        async (_run, tx) => {
          await tx.query(
            `UPDATE tasks SET project_id=$1, deleted_at=$2, version=version+1, updated_at=$2 WHERE id=$3`,
            [project.receipt.entityId, "2026-12-12T10:00:00.000Z", laterTask.receipt.entityId],
          );
        },
      );

      await assert.rejects(
        () =>
          f.run({
            type: "portability.purgeAll",
            scope: "pessoal",
            confirm: "ESVAZIAR_LIXEIRA",
            items: selected,
            previewToken: originalPreview.previewToken,
          }),
        isCode("DEPENDENCY_CONFLICT"),
      );

      const currentPreview = await f.previewPurge(selected);
      assert.deepEqual(
        currentPreview.items.map(({ id }) => id).sort(),
        [firstTask.receipt.entityId, laterTask.receipt.entityId].sort(),
      );
      await f.run({
        type: "portability.purgeAll",
        scope: "pessoal",
        confirm: "ESVAZIAR_LIXEIRA",
        items: selected,
        previewToken: currentPreview.previewToken,
      });
      assert.equal(
        (await f.read<TrashPage>({ view: "portabilityTrash" })).total,
        0,
      );
    } finally {
      await f.close();
    }
  });

  it("falha integralmente um lote com item não permitido, preservando o item válido na Lixeira", async () => {
    const f = await fixture();
    try {
      const task = await f.run({
        type: "task.create",
        scope: "pessoal",
        projectId: null,
        title: "Item válido que deve permanecer",
      });
      await f.run({
        type: "task.delete",
        scope: "pessoal",
        taskId: task.receipt.entityId,
        expectedVersion: 1,
      });
      const trashBefore = await f.read<TrashPage>({ view: "portabilityTrash" });
      const protectedEvent = (await f.store.getEvents(f.store.owner.id, "pessoal", 0, 100))
        .items.find((event) => event.entityId === task.receipt.entityId);
      assert.ok(protectedEvent);

      await assert.rejects(
        () =>
          f.run({
            type: "portability.purgeAll",
            scope: "pessoal",
            confirm: "ESVAZIAR_LIXEIRA",
            items: [
              { table: "tasks", id: task.receipt.entityId },
              { table: "domain_events", id: protectedEvent.id },
            ],
            previewToken: "a".repeat(64),
          }),
        isCode("VALIDATION_ERROR"),
      );

      const trashAfter = await f.read<TrashPage>({ view: "portabilityTrash" });
      assert.ok(trashAfter.items.some((item) => item.table === "tasks" && item.id === task.receipt.entityId));
      assert.ok(
        (await f.store.getEvents(f.store.owner.id, "pessoal", 0, 100)).items.some(
          (event) => event.id === protectedEvent.id,
        ),
      );
      assert.equal(trashAfter.total, trashBefore.total);
    } finally {
      await f.close();
    }
  });

  it("falha integralmente se um dos itens do lote já não estiver na Lixeira", async () => {
    const f = await fixture();
    try {
      const trashed = await f.run({
        type: "task.create",
        scope: "pessoal",
        projectId: null,
        title: "Item válido do lote",
      });
      const active = await f.run({
        type: "task.create",
        scope: "pessoal",
        projectId: null,
        title: "Item que já não está na Lixeira",
      });
      await f.run({
        type: "task.delete",
        scope: "pessoal",
        taskId: trashed.receipt.entityId,
        expectedVersion: 1,
      });

      await assert.rejects(
        () =>
          f.run({
            type: "portability.purgeAll",
            scope: "pessoal",
            confirm: "ESVAZIAR_LIXEIRA",
            items: [
              { table: "tasks", id: trashed.receipt.entityId },
              { table: "tasks", id: active.receipt.entityId },
            ],
            previewToken: "a".repeat(64),
          }),
        isCode("NOT_FOUND"),
      );

      const trashAfter = await f.read<TrashPage>({ view: "portabilityTrash" });
      assert.ok(trashAfter.items.some((item) => item.id === trashed.receipt.entityId));
      assert.ok(!trashAfter.items.some((item) => item.id === active.receipt.entityId));
      assert.ok(
        (await f.store.getState(f.store.owner.id, "pessoal")).tasks.some(
          (item) => item.id === active.receipt.entityId,
        ),
      );
    } finally {
      await f.close();
    }
  });

  it("restaura todos os registros da Lixeira se a purga falhar após iniciar a cascata", async () => {
    const f = await fixture();
    try {
      const project = await f.run({
        type: "project.create",
        scope: "pessoal",
        name: "Projeto cuja purga falhará",
      });
      const firstTask = await f.run({
        type: "task.create",
        scope: "pessoal",
        projectId: project.receipt.entityId,
        title: "Primeira tarefa da cascata",
      });
      const secondTask = await f.run({
        type: "task.create",
        scope: "pessoal",
        projectId: project.receipt.entityId,
        title: "Segunda tarefa da cascata",
      });
      await f.run({
        type: "project.discard",
        scope: "pessoal",
        projectId: project.receipt.entityId,
        expectedVersion: 1,
        confirmName: "Projeto cuja purga falhará",
      });
      const projectCreatedEvent = (await f.store.getEvents(
        f.store.owner.id,
        "pessoal",
        0,
        100,
      )).items.find(
        (event) =>
          event.type === "project.created" &&
          event.entityId === project.receipt.entityId,
      );
      assert.ok(projectCreatedEvent);
      assert.equal(projectCreatedEvent.projectId, project.receipt.entityId);

      const trashBefore = await f.read<TrashPage>({ view: "portabilityTrash" });
      assert.ok(
        trashBefore.items.some((item) => item.table === "projects" && item.id === project.receipt.entityId),
      );
      assert.ok(
        trashBefore.items.some((item) => item.table === "tasks" && item.id === firstTask.receipt.entityId),
      );
      assert.ok(
        trashBefore.items.some((item) => item.table === "tasks" && item.id === secondTask.receipt.entityId),
      );

      // hardDeleteRow removes dependent tasks before it deletes their project.
      // Fail at the project delete so the transaction must restore those tasks.
      await f.store.executeAtomic(
        f.store.owner.id,
        { source: "user", actorId: "test" },
        async (_run, tx) => {
          await tx.exec(`
            CREATE FUNCTION fail_project_purge() RETURNS trigger
            LANGUAGE plpgsql AS $$
            BEGIN
            IF NOT EXISTS (
              SELECT 1 FROM domain_events
              WHERE event_type = 'project.created'
                AND entity_id = OLD.id
                AND project_id IS NULL
            ) THEN
              RAISE EXCEPTION 'project audit reference was not detached before failure';
            END IF;
            RAISE EXCEPTION 'simulated project purge failure after audit detach';
            END;
            $$;
            CREATE TRIGGER fail_project_purge
            BEFORE DELETE ON projects
            FOR EACH ROW
            EXECUTE FUNCTION fail_project_purge();
          `);
        },
      );

      const selected = [{ table: "projects", id: project.receipt.entityId }];
      const preview = await f.previewPurge(selected);
      await assert.rejects(
        () =>
          f.run({
            type: "portability.purgeAll",
            scope: "pessoal",
            confirm: "ESVAZIAR_LIXEIRA",
            items: selected,
            previewToken: preview.previewToken,
          }),
        /simulated project purge failure after audit detach/,
      );

      const eventsAfter = await f.store.getEvents(f.store.owner.id, "pessoal", 0, 100);
      const restoredProjectEvent = eventsAfter.items.find(
        (event) => event.id === projectCreatedEvent.id,
      );
      assert.ok(restoredProjectEvent, "project audit event should remain after failed purge");
      assert.equal(
        restoredProjectEvent.projectId,
        project.receipt.entityId,
        "failed purge should restore the event's original project reference",
      );

      const trashAfter = await f.read<TrashPage>({ view: "portabilityTrash" });
      assert.equal(trashAfter.total, trashBefore.total);
      assert.ok(
        trashAfter.items.some((item) => item.table === "projects" && item.id === project.receipt.entityId),
      );
      assert.ok(
        trashAfter.items.some((item) => item.table === "tasks" && item.id === firstTask.receipt.entityId),
      );
      assert.ok(
        trashAfter.items.some((item) => item.table === "tasks" && item.id === secondTask.receipt.entityId),
      );
    } finally {
      await f.close();
    }
  });

  it("restaura projeto e dependentes na Lixeira se a purga individual falhar na cascata", async () => {
    const f = await fixture();
    try {
      const project = await f.run({
        type: "project.create",
        scope: "pessoal",
        name: "Projeto cuja purga individual falhará",
      });
      const firstTask = await f.run({
        type: "task.create",
        scope: "pessoal",
        projectId: project.receipt.entityId,
        title: "Primeira dependente da purga individual",
      });
      const secondTask = await f.run({
        type: "task.create",
        scope: "pessoal",
        projectId: project.receipt.entityId,
        title: "Segunda dependente da purga individual",
      });
      await f.run({
        type: "project.discard",
        scope: "pessoal",
        projectId: project.receipt.entityId,
        expectedVersion: 1,
        confirmName: "Projeto cuja purga individual falhará",
      });

      const trashBefore = await f.read<TrashPage>({ view: "portabilityTrash" });
      const trashedProject = trashBefore.items.find(
        (item) => item.table === "projects" && item.id === project.receipt.entityId,
      );
      assert.ok(trashedProject);
      assert.ok(
        trashBefore.items.some((item) => item.table === "tasks" && item.id === firstTask.receipt.entityId),
      );
      assert.ok(
        trashBefore.items.some((item) => item.table === "tasks" && item.id === secondTask.receipt.entityId),
      );
      const eventsBefore = await f.store.getEvents(f.store.owner.id, "pessoal", 0, 100);

      // hardDeleteRow removes dependent tasks before it deletes their project.
      // Fail at the project delete so the individual purge transaction restores them.
      await f.store.executeAtomic(
        f.store.owner.id,
        { source: "user", actorId: "test" },
        async (_run, tx) => {
          await tx.exec(`
            CREATE FUNCTION fail_individual_project_purge() RETURNS trigger
            LANGUAGE plpgsql AS $$
            BEGIN
              RAISE EXCEPTION 'simulated individual project purge failure';
            END;
            $$;
            CREATE TRIGGER fail_individual_project_purge
            BEFORE DELETE ON projects
            FOR EACH ROW
            EXECUTE FUNCTION fail_individual_project_purge();
          `);
        },
      );

      await assert.rejects(
        () =>
          f.run({
            type: "portability.purge",
            scope: "pessoal",
            table: "projects",
            id: project.receipt.entityId,
            expectedVersion: trashedProject.version,
          }),
        /simulated individual project purge failure/,
      );

      const eventsAfter = await f.store.getEvents(f.store.owner.id, "pessoal", 0, 100);
      assert.deepEqual(
        eventsAfter.items.map((event) => event.id),
        eventsBefore.items.map((event) => event.id),
        "failed individual purge must not add a completed purge event",
      );
      assert.ok(
        !eventsAfter.items.some(
          (event) =>
            event.type === "portability.purged" &&
            event.entityId === project.receipt.entityId,
        ),
        "failed individual purge must not appear as completed in history",
      );

      const trashAfter = await f.read<TrashPage>({ view: "portabilityTrash" });
      assert.equal(trashAfter.total, trashBefore.total);
      assert.ok(
        trashAfter.items.some((item) => item.table === "projects" && item.id === project.receipt.entityId),
      );
      assert.ok(
        trashAfter.items.some((item) => item.table === "tasks" && item.id === firstTask.receipt.entityId),
      );
      assert.ok(
        trashAfter.items.some((item) => item.table === "tasks" && item.id === secondTask.receipt.entityId),
      );
    } finally {
      await f.close();
    }
  });

  it("preserva tarefa, subtarefa e dependência na Lixeira se a purga individual falhar", async () => {
    const f = await fixture();
    try {
      const project = await f.run({
        type: "project.create",
        scope: "pessoal",
        name: "Projeto com relações na Lixeira",
      });
      const parent = await f.run({
        type: "task.create",
        scope: "pessoal",
        projectId: project.receipt.entityId,
        title: "Tarefa principal da purga",
      });
      const child = await f.run({
        type: "task.create",
        scope: "pessoal",
        projectId: project.receipt.entityId,
        parentTaskId: parent.receipt.entityId,
        title: "Subtarefa da purga",
      });
      const prerequisite = await f.run({
        type: "task.create",
        scope: "pessoal",
        projectId: project.receipt.entityId,
        title: "Pré-requisito da tarefa na Lixeira",
      });
      await f.run({
        type: "task.configure",
        scope: "pessoal",
        taskId: parent.receipt.entityId,
        expectedVersion: 1,
        priority: "normal",
        dueDate: null,
        estimateMinutes: null,
        parentTaskId: null,
        dependencyIds: [prerequisite.receipt.entityId],
      });
      const dependent = await f.run({
        type: "task.create",
        scope: "pessoal",
        projectId: project.receipt.entityId,
        dependencyIds: [parent.receipt.entityId],
        title: "Tarefa dependente da purga",
      });

      await f.run({
        type: "project.discard",
        scope: "pessoal",
        projectId: project.receipt.entityId,
        expectedVersion: 1,
        confirmName: "Projeto com relações na Lixeira",
      });

      const trashBefore = await f.read<TrashPage>({ view: "portabilityTrash" });
      const trashedParent = trashBefore.items.find(
        (item) => item.table === "tasks" && item.id === parent.receipt.entityId,
      );
      assert.ok(trashedParent);
      for (const id of [
        project.receipt.entityId,
        child.receipt.entityId,
        prerequisite.receipt.entityId,
        dependent.receipt.entityId,
      ])
        assert.ok(
          trashBefore.items.some(
            (item) =>
              (item.table === "projects" || item.table === "tasks") &&
              item.id === id,
          ),
          `Registro relacionado ${id} deve estar na Lixeira antes da purga`,
        );

      const relationsBefore = await f.store.executeAtomic(
        f.store.owner.id,
        { source: "user", actorId: "test" },
        async (_run, tx) => ({
          task: (
            await tx.query<{ parent_task_id: string | null }>(
              "SELECT parent_task_id FROM tasks WHERE id=$1",
              [child.receipt.entityId],
            )
          ).rows[0],
          dependency: (
            await tx.query<{ task_id: string; depends_on_id: string }>(
              "SELECT task_id,depends_on_id FROM task_dependencies WHERE task_id=$1 AND depends_on_id=$2",
              [dependent.receipt.entityId, parent.receipt.entityId],
            )
          ).rows[0],
          prerequisite: (
            await tx.query<{ task_id: string; depends_on_id: string }>(
              "SELECT task_id,depends_on_id FROM task_dependencies WHERE task_id=$1 AND depends_on_id=$2",
              [parent.receipt.entityId, prerequisite.receipt.entityId],
            )
          ).rows[0],
        }),
      );
      assert.equal(relationsBefore.task?.parent_task_id, parent.receipt.entityId);
      assert.deepEqual(relationsBefore.dependency, {
        task_id: dependent.receipt.entityId,
        depends_on_id: parent.receipt.entityId,
      });
      assert.deepEqual(relationsBefore.prerequisite, {
        task_id: parent.receipt.entityId,
        depends_on_id: prerequisite.receipt.entityId,
      });

      // The root-task trigger verifies the child and both dependency directions
      // were removed inside this transaction before raising the simulated failure.
      await f.store.executeAtomic(
        f.store.owner.id,
        { source: "user", actorId: "test" },
        async (_run, tx) => {
          await tx.exec(`
            CREATE FUNCTION fail_related_task_purge() RETURNS trigger
            LANGUAGE plpgsql AS $$
            BEGIN
              IF OLD.id = '${parent.receipt.entityId}'::uuid THEN
                IF EXISTS (SELECT 1 FROM tasks WHERE id='${child.receipt.entityId}'::uuid) THEN
                  RAISE EXCEPTION 'task cascade did not remove child before parent';
                END IF;
                IF EXISTS (
                  SELECT 1 FROM task_dependencies
                  WHERE task_id='${dependent.receipt.entityId}'::uuid
                    AND depends_on_id='${parent.receipt.entityId}'::uuid
                ) THEN
                  RAISE EXCEPTION 'task cascade did not remove dependent link before parent';
                END IF;
                IF EXISTS (
                  SELECT 1 FROM task_dependencies
                  WHERE task_id='${parent.receipt.entityId}'::uuid
                    AND depends_on_id='${prerequisite.receipt.entityId}'::uuid
                ) THEN
                  RAISE EXCEPTION 'task cascade did not remove prerequisite link before parent';
                END IF;
                RAISE EXCEPTION 'simulated individual task purge failure';
              END IF;
              RETURN OLD;
            END;
            $$;
            CREATE TRIGGER fail_related_task_purge
            BEFORE DELETE ON tasks
            FOR EACH ROW
            EXECUTE FUNCTION fail_related_task_purge();
          `);
        },
      );

      await assert.rejects(
        () =>
          f.run({
            type: "portability.purge",
            scope: "pessoal",
            table: "tasks",
            id: parent.receipt.entityId,
            expectedVersion: trashedParent.version,
          }),
        /simulated individual task purge failure/,
      );

      const trashAfter = await f.read<TrashPage>({ view: "portabilityTrash" });
      assert.equal(trashAfter.total, trashBefore.total);
      for (const [table, id] of [
        ["projects", project.receipt.entityId],
        ["tasks", parent.receipt.entityId],
        ["tasks", child.receipt.entityId],
        ["tasks", prerequisite.receipt.entityId],
        ["tasks", dependent.receipt.entityId],
      ])
        assert.ok(
          trashAfter.items.some(
            (item) => item.table === table && item.id === id,
          ),
          `Registro relacionado ${id} deve continuar na Lixeira após a falha`,
        );

      const relationsAfter = await f.store.executeAtomic(
        f.store.owner.id,
        { source: "user", actorId: "test" },
        async (_run, tx) => ({
          task: (
            await tx.query<{ parent_task_id: string | null }>(
              "SELECT parent_task_id FROM tasks WHERE id=$1",
              [child.receipt.entityId],
            )
          ).rows[0],
          dependency: (
            await tx.query<{ task_id: string; depends_on_id: string }>(
              "SELECT task_id,depends_on_id FROM task_dependencies WHERE task_id=$1 AND depends_on_id=$2",
              [dependent.receipt.entityId, parent.receipt.entityId],
            )
          ).rows[0],
          prerequisite: (
            await tx.query<{ task_id: string; depends_on_id: string }>(
              "SELECT task_id,depends_on_id FROM task_dependencies WHERE task_id=$1 AND depends_on_id=$2",
              [parent.receipt.entityId, prerequisite.receipt.entityId],
            )
          ).rows[0],
        }),
      );
      assert.deepEqual(relationsAfter, relationsBefore);
    } finally {
      await f.close();
    }
  });

  it("restaura bloco de estudo vinculado quando a purga individual da tarefa falha", async () => {
    const f = await fixture();
    try {
      const subject = await f.run({
        type: "subject.create",
        scope: "pessoal",
        name: "Matéria da tarefa na Lixeira",
      });
      await f.run({
        type: "studyActivity.schedule",
        scope: "pessoal",
        subjectId: subject.receipt.entityId,
        activityId: null,
        title: "Aula vinculada à tarefa na Lixeira",
        kind: "lesson",
        date: "2026-12-16",
        time: "09:00",
        minutes: 50,
      });
      const scheduledTask = (await f.store.getState(f.store.owner.id, "pessoal"))
        .tasks.find((task) => task.title === "Aula vinculada à tarefa na Lixeira");
      assert.ok(scheduledTask, "Agendar a aula deve gerar uma tarefa vinculada");
      const blockId = await f.store.executeAtomic(
        f.store.owner.id,
        { source: "user", actorId: "test" },
        async (_run, tx) =>
          (
            await tx.query<{ id: string }>(
              "SELECT id FROM study_blocks WHERE task_id=$1",
              [scheduledTask.id],
            )
          ).rows[0]?.id,
      );
      assert.ok(blockId, "A tarefa agendada deve ter um bloco vinculado");
      const session = await f.run({
        type: "studySession.record",
        scope: "pessoal",
        subjectId: subject.receipt.entityId,
        taskId: scheduledTask.id,
        blockId,
        referenceId: null,
        topic: "Revisão vinculada",
        date: "2026-12-12",
        seconds: 600,
        note: "Registro da sessão",
      });

      await f.run({
        type: "task.delete",
        scope: "pessoal",
        taskId: scheduledTask.id,
        expectedVersion: scheduledTask.version,
        cascade: true,
      });

      const trashBefore = await f.read<TrashPage>({ view: "portabilityTrash" });
      const trashedTask = trashBefore.items.find(
        (item) => item.table === "tasks" && item.id === scheduledTask.id,
      );
      assert.ok(trashedTask, "A tarefa deve estar na Lixeira antes da purga");

      const blockBefore = await f.store.executeAtomic(
        f.store.owner.id,
        { source: "user", actorId: "test" },
        async (_run, tx) =>
          (
            await tx.query<{
              id: string;
              task_id: string | null;
              deleted_at: string | null;
              version: number;
            }>(
              "SELECT id,task_id,deleted_at,version FROM study_blocks WHERE task_id=$1",
              [scheduledTask.id],
            )
          ).rows[0],
      );
      assert.equal(blockBefore?.task_id, scheduledTask.id);
      assert.ok(blockBefore?.deleted_at);
      assert.ok(blockBefore, "A tarefa deve manter seu bloco de estudo na Lixeira");
      const sessionBefore = await f.store.executeAtomic(
        f.store.owner.id,
        { source: "user", actorId: "test" },
        async (_run, tx) =>
          (
            await tx.query<{
              id: string;
              task_id: string | null;
              block_id: string | null;
              deleted_at: string | null;
              version: number;
            }>(
              "SELECT id,task_id,block_id,deleted_at,version FROM study_sessions WHERE id=$1",
              [session.receipt.entityId],
            )
          ).rows[0],
      );
      assert.equal(sessionBefore?.block_id, blockBefore.id);
      assert.equal(sessionBefore?.task_id, null);
      assert.ok(sessionBefore, "A sessão vinculada deve permanecer visível");
      assert.ok(
        trashBefore.items.some(
          (item) => item.table === "study_blocks" && item.id === blockBefore.id,
        ),
        "O bloco vinculado deve estar na Lixeira antes da purga",
      );

      // The task-delete trigger confirms the linked block was deleted first.
      await f.store.executeAtomic(
        f.store.owner.id,
        { source: "user", actorId: "test" },
        async (_run, tx) => {
          await tx.exec(`
            CREATE FUNCTION fail_study_block_task_purge() RETURNS trigger
            LANGUAGE plpgsql AS $$
            BEGIN
              IF OLD.id = '${scheduledTask.id}'::uuid THEN
                IF EXISTS (
                  SELECT 1 FROM study_blocks
                  WHERE id='${blockBefore.id}'::uuid
                ) THEN
                  RAISE EXCEPTION 'task purge did not remove linked study block first';
                END IF;
                IF NOT EXISTS (
                  SELECT 1 FROM study_sessions
                  WHERE id='${session.receipt.entityId}'::uuid
                    AND block_id IS NULL
                ) THEN
                  RAISE EXCEPTION 'task purge did not detach linked study session from block';
                END IF;
                RAISE EXCEPTION 'simulated task purge failure after study block deletion';
              END IF;
              RETURN OLD;
            END;
            $$;
            CREATE TRIGGER fail_study_block_task_purge
            BEFORE DELETE ON tasks
            FOR EACH ROW
            EXECUTE FUNCTION fail_study_block_task_purge();
          `);
        },
      );

      await assert.rejects(
        () =>
          f.run({
            type: "portability.purge",
            scope: "pessoal",
            table: "tasks",
            id: scheduledTask.id,
            expectedVersion: trashedTask.version,
          }),
        /simulated task purge failure after study block deletion/,
      );

      const trashAfter = await f.read<TrashPage>({ view: "portabilityTrash" });
      assert.equal(trashAfter.total, trashBefore.total);
      assert.ok(
        trashAfter.items.some(
          (item) => item.table === "tasks" && item.id === scheduledTask.id,
        ),
        "A tarefa deve continuar na Lixeira após a falha",
      );
      assert.ok(
        trashAfter.items.some(
          (item) => item.table === "study_blocks" && item.id === blockBefore.id,
        ),
        "O bloco vinculado deve continuar na Lixeira após a falha",
      );

      const blockAfter = await f.store.executeAtomic(
        f.store.owner.id,
        { source: "user", actorId: "test" },
        async (_run, tx) =>
          (
            await tx.query<{
              id: string;
              task_id: string | null;
              deleted_at: string | null;
              version: number;
            }>(
              "SELECT id,task_id,deleted_at,version FROM study_blocks WHERE id=$1",
              [blockBefore.id],
            )
          ).rows[0],
      );
      assert.deepEqual(blockAfter, blockBefore);
      const sessionAfter = await f.store.executeAtomic(
        f.store.owner.id,
        { source: "user", actorId: "test" },
        async (_run, tx) =>
          (
            await tx.query<{
              id: string;
              task_id: string | null;
              block_id: string | null;
              deleted_at: string | null;
              version: number;
            }>(
              "SELECT id,task_id,block_id,deleted_at,version FROM study_sessions WHERE id=$1",
              [session.receipt.entityId],
            )
          ).rows[0],
      );
      assert.deepEqual(sessionAfter, sessionBefore);
    } finally {
      await f.close();
    }
  });

  it("serve a prévia de purga seletiva somente para sessão do proprietário", async () => {
    const f = await fixture();
    const server = createServer();
    server.on(
      "request",
      createRequestHandler(
        { store: f.store },
        { localPort: () => (server.address() as AddressInfo).port },
      ),
    );
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const project = await f.run({
        type: "project.create",
        scope: "pessoal",
        name: "Projeto da prévia HTTP",
      });
      const task = await f.run({
        type: "task.create",
        scope: "pessoal",
        projectId: project.receipt.entityId,
        title: "Tarefa dependente na lixeira",
      });
      await f.run({
        type: "project.discard",
        scope: "pessoal",
        projectId: project.receipt.entityId,
        expectedVersion: 1,
        confirmName: "Projeto da prévia HTTP",
      });
      const items = [{ table: "projects", id: project.receipt.entityId }];
      const path = "/api/v1/portability/purge-all/preview?scope=pessoal";

      const unauthenticated = await fetch(`${base}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items }),
      });
      assert.equal(unauthenticated.status, 401);

      const sessionResponse = await fetch(`${base}/api/session`);
      assert.equal(sessionResponse.status, 200);
      const session = (await sessionResponse.json()) as { csrfToken: string };
      const cookie = sessionResponse.headers.get("set-cookie")?.split(";")[0];
      assert.ok(cookie);

      const previewResponse = await fetch(`${base}${path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: cookie,
          Origin: base,
          "X-CSRF-Token": session.csrfToken,
        },
        body: JSON.stringify({ items }),
      });
      const previewText = await previewResponse.text();
      assert.equal(previewResponse.status, 200, `Prévia recusada: ${previewText}`);
      const preview = JSON.parse(previewText) as {
        scope: Scope;
        items: Array<{ table: string; id: string; title: string }>;
      };
      assert.equal(preview.scope, "pessoal");
      assert.deepEqual(preview.items, [
        {
          table: "tasks",
          id: task.receipt.entityId,
          title: "Tarefa dependente na lixeira",
        },
      ]);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await f.close();
    }
  });

  it("esvazia a lixeira de projeto sem apagar o histórico de eventos protegido", async () => {
    const f = await fixture();
    try {
      const project = await f.run({
        type: "project.create",
        scope: "pessoal",
        name: "Projeto com histórico de auditoria",
      });
      const task = await f.run({
        type: "task.create",
        scope: "pessoal",
        projectId: project.receipt.entityId,
        title: "Tarefa vinculada ao projeto",
      });

      await f.run({
        type: "project.discard",
        scope: "pessoal",
        projectId: project.receipt.entityId,
        expectedVersion: 1,
        confirmName: "Projeto com histórico de auditoria",
      });

      const before = await f.read<TrashPage>({ view: "portabilityTrash" });
      assert.ok(before.items.some((item) => item.table === "projects"));
      assert.ok(before.items.some((item) => item.table === "tasks" && item.id === task.receipt.entityId));

      await f.run({
        type: "portability.purgeAll",
        scope: "pessoal",
        confirm: "ESVAZIAR_LIXEIRA",
      });

      const after = await f.read<TrashPage>({ view: "portabilityTrash" });
      assert.equal(after.total, 0);

      const events = await f.store.getEvents(f.store.owner.id, "pessoal", 0, 100);
      const projectEvent = events.items.find(
        (item) => item.type === "project.created" && item.entityId === project.receipt.entityId,
      );
      const taskEvent = events.items.find(
        (item) => item.type === "task.created" && item.entityId === task.receipt.entityId,
      );
      assert.ok(projectEvent, "project audit event should remain after purge");
      assert.ok(taskEvent, "task audit event should remain after purge");
      assert.equal(projectEvent.projectId, null);
      assert.equal(taskEvent.projectId, null);
    } finally {
      await f.close();
    }
  });

  it("bloqueia GET /api/v1/deletion-impact para credenciais de agente e conta subtarefas recursivas", async () => {
    const f = await fixture();
    const server = createServer();
    server.on(
      "request",
      createRequestHandler(
        { store: f.store },
        { localPort: () => (server.address() as AddressInfo).port },
      ),
    );
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;
    try {
      const root = await f.run({
        type: "task.create",
        scope: "pessoal",
        projectId: null,
        title: "Tarefa raiz",
      });
      const child = await f.run({
        type: "task.create",
        scope: "pessoal",
        projectId: null,
        title: "Subtarefa nível 1",
        parentTaskId: root.receipt.entityId,
      });
      await f.run({
        type: "task.create",
        scope: "pessoal",
        projectId: null,
        title: "Subtarefa 2",
        parentTaskId: root.receipt.entityId,
      });

      const impact = await f.read<DeletionImpactPreview>({
        view: "deletionImpact",
        entity: "task",
        id: root.receipt.entityId,
      });
      assert.ok(
        impact.impacts.some((i) => i.kind === "subtasks" && i.count === 2),
        "Prévia deve contar todos os descendentes recursivos",
      );

      // Credencial de agente restrita não pode consultar deletion-impact
      const cred = await issueDotCredentialScoped(f.store, {
        scopes: ["pessoal", "profissional"],
        grants: ["tasks:read"],
      });
      const res = await fetch(
        `http://127.0.0.1:${port}/api/v1/deletion-impact?scope=pessoal&entity=task&id=${root.receipt.entityId}`,
        { headers: { Authorization: `Bearer ${cred.token}` } },
      );
      assert.equal(res.status, 403);
      const body = (await res.json()) as {
        code?: string;
        error?: string | { code?: string };
      };
      assert.ok(
        body.code === "FORBIDDEN_ACTION" ||
          (typeof body.error === "object" &&
            body.error?.code === "FORBIDDEN_ACTION"),
        `Expected FORBIDDEN_ACTION, received ${JSON.stringify(body)}`,
      );
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await f.close();
    }
  });
});
