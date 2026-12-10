// G1 — superfície HTTP dos avisos para paridade com o Dot (mesmo executor da interface).
import type { Scope } from "@imperador/contracts";
import { DomainError, parseId, record } from "@imperador/domain";
import {
  version,
  RouteError,
  type Context,
  type RouteResponse,
} from "./semantic-api";

function only(url: URL, allowed: string[]) {
  for (const key of url.searchParams.keys())
    if (!allowed.includes(key) || url.searchParams.getAll(key).length !== 1)
      throw new DomainError(
        "VALIDATION_ERROR",
        "Parâmetro ausente, repetido ou inválido.",
      );
}
const idempotency = (context: Context) =>
  parseId(context.request.headers["idempotency-key"], "Idempotency-Key");
/** If-Match "N"; "0" só para criar as primeiras preferências do âmbito. */
function settingsVersion(context: Context) {
  return context.request.headers["if-match"] === '"0"'
    ? 0
    : version(context.request);
}

export async function noticesRoute(
  context: Context,
  scope: Scope,
): Promise<RouteResponse | null> {
  const { request, url, store, actor, readJson } = context;
  const path = url.pathname,
    method = request.method,
    owner = store.owner.id;
  const run = async (command: Record<string, unknown>) => {
    const result = await store.execute(
      owner,
      { operationId: idempotency(context), command: { ...command, scope } },
      actor,
    );
    return { status: result.receipt.replayed ? 200 : 201, body: result };
  };
  if (path === "/api/v1/notices") {
    if (method !== "GET")
      throw new RouteError(405, "METHOD_NOT_ALLOWED", "Use GET.");
    only(url, ["scope", "status", "offset", "limit"]);
    const status = url.searchParams.get("status");
    return {
      status: 200,
      body: await store.queryNotices(owner, scope, {
        ...(status === null ? {} : { status }),
        ...(url.searchParams.has("offset")
          ? { offset: Number(url.searchParams.get("offset")) }
          : {}),
        ...(url.searchParams.has("limit")
          ? { limit: Number(url.searchParams.get("limit")) }
          : {}),
      }),
    };
  }
  if (path === "/api/v1/notice-settings") {
    only(url, ["scope"]);
    if (method === "GET") {
      const stored = await store.getNoticeSettings(owner, scope);
      return {
        status: 200,
        body: stored,
        headers: { ETag: `"${stored.version}"` },
      };
    }
    if (method !== "PUT")
      throw new RouteError(405, "METHOD_NOT_ALLOWED", "Use GET ou PUT.");
    const body = record(
      await readJson(),
      ["quietStart", "quietEnd", "mutedKinds"],
      ["deliveryMode", "digestTime"],
    );
    return run({
      type: "noticeSettings.save",
      expectedVersion: settingsVersion(context),
      ...body,
    });
  }
  const item = /^\/api\/v1\/notices\/([^/]+)\/(snooze|dismiss)$/.exec(path);
  if (!item) return null;
  if (method !== "POST")
    throw new RouteError(405, "METHOD_NOT_ALLOWED", "Use POST.");
  only(url, ["scope"]);
  const id = parseId(item[1], "Aviso");
  if (item[2] === "snooze") {
    const body = record(await readJson(), ["until"]);
    return run({
      type: "notice.snooze",
      id,
      expectedVersion: version(request),
      until: body.until,
    });
  }
  record(await readJson(), []);
  return run({ type: "notice.dismiss", id, expectedVersion: version(request) });
}
