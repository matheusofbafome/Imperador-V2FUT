import assert from "node:assert/strict";
import { it } from "node:test";
import { postCommand } from "../../imperador-cockpit/src/lib/v1-api";

it("V2 #27 retentativa após resposta perdida preserva operação; sucesso libera um novo intento", async () => {
  const original = globalThis.fetch;
  const ids: string[] = [];
  let lost = true;
  globalThis.fetch = async (_input, init) => {
    ids.push(JSON.parse(String(init?.body)).operationId);
    if (lost) {
      lost = false;
      throw new TypeError("Resposta perdida");
    }
    return new Response(
      JSON.stringify({
        receipt: { operationId: ids.at(-1), replayed: ids.length === 2 },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };
  try {
    const command = {
      type: "task.create",
      scope: "pessoal",
      projectId: null,
      title: "Tarefa",
      dueDate: null,
    } as const;
    await assert.rejects(postCommand("csrf-sintetico", command));
    assert.equal(
      (await postCommand("csrf-sintetico", command)).receipt.replayed,
      true,
    );
    assert.equal(ids[0], ids[1]);
    await postCommand("csrf-sintetico", command);
    assert.notEqual(ids[1], ids[2]);
  } finally {
    globalThis.fetch = original;
  }
});
