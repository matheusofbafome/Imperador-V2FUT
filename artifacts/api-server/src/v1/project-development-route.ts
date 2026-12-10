import type { Scope } from "@imperador/contracts";
import { DomainError, parseId, record } from "@imperador/domain";
import { RouteError, type Context, type RouteResponse } from "./semantic-api";
export async function projectDevelopmentRoute(
  context: Context,
  scope: Scope,
): Promise<RouteResponse | null> {
  const { request, url, store, actor, readJson } = context;
  const match =
    /^\/api\/v1\/projects\/([^/]+)\/development(?:\/notes(?:\/([^/]+))?)?$/.exec(
      url.pathname,
    );
  if (!match) return null;
  for (const key of url.searchParams.keys())
    if (key !== "scope" || url.searchParams.getAll(key).length !== 1)
      throw new DomainError(
        "VALIDATION_ERROR",
        "Parâmetro inválido ou repetido.",
      );
  const projectId = parseId(match[1], "Projeto");
  if (url.pathname.endsWith("/development")) {
    if (request.method !== "GET")
      throw new RouteError(405, "METHOD_NOT_ALLOWED", "Use GET.");
    return {
      status: 200,
      body: await store.queryProjectDevelopment(
        store.owner.id,
        scope,
        projectId,
        actor,
      ),
    };
  }
  const id = match[2] ? parseId(match[2], "Nota") : null;
  if (request.method !== (id ? "PUT" : "POST"))
    throw new RouteError(
      405,
      "METHOD_NOT_ALLOWED",
      id ? "Use PUT." : "Use POST.",
    );
  const rawVersion = request.headers["if-match"];
  if (rawVersion === undefined)
    throw new RouteError(
      428,
      "VERSION_REQUIRED",
      'Informe If-Match, usando "0" para nota nova.',
    );
  const version =
    typeof rawVersion === "string" ? /^"(0|[1-9]\d*)"$/.exec(rawVersion) : null;
  if (!version) throw new DomainError("VALIDATION_ERROR", "Versão inválida.");
  const body = record(await readJson(), ["definition"]);
  const result = await store.execute(
    store.owner.id,
    {
      operationId: parseId(
        request.headers["idempotency-key"],
        "Idempotency-Key",
      ),
      command: {
        type: "projectNote.save",
        scope,
        projectId,
        id,
        expectedVersion: Number(version[1]),
        definition: body.definition,
      },
    },
    actor,
  );
  return { status: result.receipt.replayed ? 200 : 201, body: result };
}
