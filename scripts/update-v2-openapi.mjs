import ts from "typescript";
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import path from "node:path";
const root = process.cwd(),
  dir = path.join(root, "lib/imperador-contracts/src");
const target = path.join(root, "lib/imperador-contracts/openapi.local.json");
const spec = JSON.parse(readFileSync(target, "utf8"));
const files = [
  "advanced-studies",
  "automations",
  "calendar-interaction",
  "goals",
  "portability",
  "project-development",
  "treatments",
];
const program = ts.createProgram(
  readdirSync(dir)
    .filter((n) => n.endsWith(".ts"))
    .map((n) => path.join(dir, n)),
  {
    strictNullChecks: true,
    target: ts.ScriptTarget.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    module: ts.ModuleKind.ESNext,
    skipLibCheck: true,
  },
);
const checker = program.getTypeChecker(),
  declarations = new Map();
for (const file of files)
  for (const n of program.getSourceFile(path.join(dir, file + ".ts"))
    .statements)
    if (ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n))
      declarations.set(n.name.text, n);
const schemas = spec.components.schemas;
const ref = (n) => ({ $ref: "#/components/schemas/" + n });
function schema(t, nested = true, depth = 0) {
  if (depth > 32) throw Error("Schema recursion " + checker.typeToString(t));
  const name = t.aliasSymbol?.name ?? t.symbol?.name;
  if (nested && name && (schemas[name] || declarations.has(name)))
    return ref(name);
  if (t.flags & ts.TypeFlags.StringLiteral)
    return { type: "string", const: t.value };
  if (t.flags & ts.TypeFlags.NumberLiteral)
    return { type: "number", const: t.value };
  if (t.flags & ts.TypeFlags.BooleanLiteral)
    return { type: "boolean", const: t.intrinsicName === "true" };
  if (t.flags & ts.TypeFlags.String) return { type: "string" };
  if (t.flags & ts.TypeFlags.Number) return { type: "number" };
  if (t.flags & ts.TypeFlags.Boolean) return { type: "boolean" };
  if (t.flags & ts.TypeFlags.Null) return { type: "null" };
  if (t.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) return {};
  if (t.isUnion()) {
    const parts = t.types.filter((x) => !(x.flags & ts.TypeFlags.Undefined));
    return parts.length === 1
      ? schema(parts[0], true, depth + 1)
      : { anyOf: parts.map((x) => schema(x, true, depth + 1)) };
  }
  if (checker.isArrayType(t) || checker.isTupleType(t))
    return {
      type: "array",
      items: schema(checker.getTypeArguments(t)[0], true, depth + 1),
    };
  if (t.flags & ts.TypeFlags.Object || t.isIntersection()) {
    const properties = {},
      required = [];
    for (const p of checker.getPropertiesOfType(t)) {
      const d = p.valueDeclaration ?? p.declarations?.[0];
      if (!d) throw Error("No declaration " + p.name);
      const propertyType = checker.getTypeOfSymbolAtLocation(p, d);
      // Optional properties declared only as `undefined` are absent from JSON;
      // omit them instead of trying to encode a non-JSON TypeScript value.
      if (propertyType.flags & ts.TypeFlags.Undefined) {
        if (!(p.flags & ts.SymbolFlags.Optional))
          throw Error("Required property is undefined: " + p.name);
        continue;
      }
      properties[p.name] = schema(
        propertyType,
        true,
        depth + 1,
      );
      if (!(p.flags & ts.SymbolFlags.Optional)) required.push(p.name);
    }
    const index = checker.getIndexTypeOfType(t, ts.IndexKind.String);
    return {
      type: "object",
      properties,
      ...(required.length ? { required } : {}),
      ...(index
        ? { additionalProperties: schema(index, true, depth + 1) }
        : {}),
    };
  }
  throw Error("Unsupported " + checker.typeToString(t));
}
for (const [name, node] of declarations) {
  schemas[name] = {
    ...schema(checker.getTypeAtLocation(node), false),
    "x-typescript-source": `src/${path.basename(node.getSourceFile().fileName)}#${name}`,
  };
}
const obj = (properties, required = Object.keys(properties)) => ({
  type: "object",
  additionalProperties: false,
  properties,
  required,
});
const str = { type: "string" },
  id = { type: "string", format: "uuid" },
  num = { type: "integer", minimum: 0 },
  bool = { type: "boolean" },
  arr = (x) => ({ type: "array", items: x });
const scope = {
  name: "scope",
  in: "query",
  required: true,
  schema: { type: "string", enum: ["pessoal", "profissional"] },
};
function route(
  p,
  method,
  summary,
  response,
  {
    body,
    human = false,
    query = [],
    headers = [],
    code = "200",
    description = "",
  } = {},
) {
  const parameters = [
    scope,
    ...[...p.matchAll(/\{([^}]+)\}/g)].map((m) => ({
      name: m[1],
      in: "path",
      required: true,
      schema: id,
    })),
    ...query,
    ...headers,
  ];
  const op = {
    operationId: "v2_" + method + "_" + p.replace(/[^a-zA-Z0-9]+/g, "_"),
    summary,
    description,
    "x-implementation-status": "implemented-local",
    "x-human-only": human,
    parameters,
    responses: {
      [code]: {
        description: "Resultado confirmado pelo servidor",
        content: { "application/json": { schema: response } },
      },
      400: { description: "Entrada inválida" },
      401: { description: "Autenticação exigida" },
      403: { description: "Âmbito, permissão ou consentimento insuficiente" },
      409: { description: "Versão ou prévia obsoleta; nada foi aplicado" },
    },
  };
  if (human) op.security = [{ LocalSession: [] }];
  if (body)
    op.requestBody = {
      required: true,
      content: { "application/json": { schema: body } },
    };
  (spec.paths[p] ??= {})[method] = op;
}
const q = (name, schema = str) => ({
  name,
  in: "query",
  required: false,
  schema,
});
const headers = [
    { name: "Idempotency-Key", in: "header", required: true, schema: id },
  ],
  version = {
    name: "If-Match",
    in: "header",
    required: true,
    schema: { type: "string", pattern: '^"[0-9]+"$' },
  };
route(
  "/api/v1/goals",
  "get",
  "Metas e progresso por evidências",
  obj({ items: arr(ref("GoalProgress")) }),
  { human: true },
);
route(
  "/api/v1/weekly-review",
  "get",
  "Revisão semanal nas fontes originais",
  ref("WeeklyReview"),
  { human: true, query: [q("from", { type: "string", format: "date" })] },
);
route(
  "/api/v1/automations",
  "get",
  "Regras, execuções e falhas",
  obj({
    rules: arr(ref("AutomationRule")),
    history: arr(ref("AutomationRun")),
    failures: arr({ type: "object" }),
  }),
  { human: true },
);
route(
  "/api/v1/automations/{id}/preview",
  "post",
  "Simular regra sem gerar avisos",
  ref("AutomationPreview"),
  { human: true },
);
route(
  "/api/v1/treatments",
  "get",
  "Fila diária e cobertura de tratamento",
  ref("TreatmentQueue"),
  { human: true },
);
route(
  "/api/v1/treatments/history",
  "get",
  "Histórico de tratamento de uma tarefa",
  arr(ref("TaskTreatment")),
  { human: true, query: [{ ...q("taskId", id), required: true }] },
);
route(
  "/api/v1/portability/trash",
  "get",
  "Registros recuperáveis",
  ref("TrashPage"),
  {
    human: true,
    query: [
      q("offset", num),
      q("limit", { type: "integer", minimum: 1, maximum: 100 }),
    ],
  },
);
route(
  "/api/v1/portability/import/preview",
  "post",
  "Validar arquivo sem aplicar",
  ref("PortabilityPreview"),
  { human: true, body: obj({ file: ref("ExportFile") }) },
);
route(
  "/api/v1/portability/restore/preview",
  "post",
  "Verificar relações para restauração",
  ref("TrashRestorePreview"),
  { human: true, body: obj({ table: str, id }) },
);
route(
  "/api/v1/portability/import",
  "post",
  "Importar após prévia válida",
  ref("CommandResult"),
  {
    human: true,
    body: obj({ file: ref("ExportFile"), previewToken: str }),
    headers,
    code: "201",
    description:
      "Máximo 20 MiB no transporte. IDs divergentes são recusados. Repetição idempotente pode responder 200.",
  },
);
route(
  "/api/v1/portability/restore",
  "post",
  "Restaurar registro e relações verificadas",
  ref("CommandResult"),
  {
    human: true,
    body: obj({ table: str, id, previewToken: str }),
    headers: [...headers, version],
    code: "201",
  },
);
route(
  "/api/v1/study/advanced",
  "get",
  "Preparação acadêmica e evidências distintas",
  ref("AdvancedStudiesOverview"),
  { query: [q("subjectId", id)] },
);
route(
  "/api/v1/study/paths",
  "get",
  "Trilhas com currículos originais",
  obj({
    items: arr(ref("StudyPath")),
    total: num,
    nextCursor: { type: ["string", "null"] },
    revision: num,
  }),
  {
    query: [
      q("subjectId", id),
      q("pageSize", num),
      q("cursor"),
      q("records", { type: "string", enum: ["active", "archived", "all"] }),
    ],
  },
);
route(
  "/api/v1/calendar/interaction-preview",
  "post",
  "Simular movimento ou edição da agenda",
  ref("CalendarInteractionPreview"),
  { body: obj({ change: ref("CalendarInteractionChange") }) },
);
route(
  "/api/v1/calendar/interaction-apply",
  "post",
  "Confirmar movimento sem alterar prazo externo",
  ref("CalendarInteractionResult"),
  {
    body: obj({
      change: ref("CalendarInteractionChange"),
      operationId: id,
      fingerprint: str,
      confirmed: bool,
    }),
  },
);
route(
  "/api/v1/projects/{id}/development",
  "get",
  "Desenvolvimento do projeto",
  ref("ProjectDevelopment"),
  {
    description:
      "Agentes recebem apenas notas MCP autorizadas, exigindo grant e consentimento revogável por projeto. Visão completa somente humana.",
  },
);
for (const [p, method] of [
  ["/api/v1/projects/{id}/development/notes", "post"],
  ["/api/v1/projects/{id}/development/notes/{noteId}", "put"],
])
  route(p, method, "Salvar nota no desenvolvimento", ref("CommandResult"), {
    body: obj({ definition: ref("ProjectNoteDefinition") }),
    headers: [...headers, version],
    code: "201",
  });
const batchSchema = Object.entries(schemas).find(
  ([n, s]) => s?.properties?.type?.const === "task.batch",
)?.[0];
const batch = batchSchema
  ? ref(batchSchema)
  : {
      type: "object",
      "x-typescript-source": "src/task-depth.ts#TaskDepthCommand",
      description:
        "Somente o comando task.batch; mesmo parser de /api/commands.",
    };
route(
  "/api/v1/task-batches/preview",
  "post",
  "Simular lote com regras reais e rollback",
  obj({
    revision: num,
    fingerprint: str,
    command: batch,
    changes: arr(obj({ before: ref("Task"), after: ref("Task") })),
    undo: str,
  }),
  { body: obj({ command: batch }) },
);
route(
  "/api/v1/task-batches/apply-preview",
  "post",
  "Confirmar lote com prévia vigente",
  ref("CommandResult"),
  {
    body: obj({
      command: batch,
      operationId: id,
      revision: num,
      fingerprint: str,
      confirmed: bool,
    }),
  },
);
// Editor drafts follow explicit parser schemas; these transports compose existing commands atomically.
const nullable = (x) => ({ anyOf: [x, { type: "null" }] });
const taskDraft = {
  title: str,
  projectId: nullable(id),
  stageId: nullable(id),
  priority: {
    type: "string",
    enum: ["none", "low", "normal", "high", "urgent"],
  },
  dueDate: nullable(str),
  dueTime: nullable(str),
  dueKind: str,
  dueSource: str,
  plannedDate: nullable(str),
  plannedTime: nullable(str),
  planningFlexible: bool,
  estimateMinutes: nullable(num),
  parentTaskId: nullable(id),
  dependencyIds: arr(id),
};
const createDraft = obj({
  ...taskDraft,
  inbox: bool,
  notes: str,
  checklist: arr(obj({ text: str, required: bool })),
});
route(
  "/api/v1/tasks/editor/create",
  "post",
  "Criar tarefa completa atomicamente",
  obj({ item: ref("Task") }),
  { body: obj({ operationId: id, draft: createDraft }), code: "201" },
);
route(
  "/api/v1/tasks/{id}/editor",
  "post",
  "Salvar editor completo da tarefa",
  obj({ item: ref("Task"), result: ref("CommandResult") }),
  {
    body: obj({
      operationId: id,
      expectedVersion: { type: "integer", minimum: 1 },
      draft: obj(
        { ...taskDraft, status: str, waitingReason: str, notes: str },
        [...Object.keys(taskDraft), "status", "waitingReason"],
      ),
    }),
    code: "200",
  },
);
route(
  "/api/v1/projects/{id}/editor",
  "post",
  "Salvar editor completo do projeto",
  obj({ item: ref("Project"), result: ref("CommandResult") }),
  {
    body: obj({
      operationId: id,
      expectedVersion: { type: "integer", minimum: 1 },
      draft: obj({
        name: str,
        outcome: str,
        description: str,
        criteria: str,
        lifecycle: str,
        targetPrecision: str,
        targetValue: nullable(str),
      }),
    }),
    code: "200",
  },
);
if (schemas.Task?.properties)
  schemas.Task.properties.notes = {
    type: "string",
    description: "Observações de contexto; não representam execução.",
  };
spec.info = {
  ...spec.info,
  title: "Imperador V2 — API implementada",
  version: "2.0.0",
  description:
    "Superfície executável local. Contratos TypeScript e parsers de domínio são canônicos; anotações locais não comprovam publicação. Comandos V2 de metas, automações, trilhas, desenvolvimento e tratamento usam /api/commands, exigem versão/idempotência e aplicam restrições humanas declaradas em discovery.",
};
for (const name of [
  "GoalCommand",
  "AutomationCommand",
  "AdvancedStudiesCommand",
  "ProjectDevelopmentCommand",
  "TreatmentCommand",
  "PortabilityCommand",
])
  if (!schemas[name]) throw Error("Missing command " + name);
for (const name of [
  "GoalCommand",
  "AutomationCommand",
  "AdvancedStudiesCommand",
  "ProjectDevelopmentCommand",
  "TreatmentCommand",
  "PortabilityCommand",
]) {
  const variants = schemas.CommandRequest?.properties?.command?.oneOf;
  if (variants && !variants.some((v) => v.$ref === ref(name).$ref))
    variants.push(ref(name));
}
function refs(x) {
  if (!x || typeof x !== "object") return;
  for (const [k, v] of Object.entries(x)) {
    if (
      k === "$ref" &&
      v.startsWith("#/components/schemas/") &&
      !schemas[v.split("/").at(-1)]
    )
      throw Error("Unresolved " + v);
    refs(v);
  }
}
refs(spec);
writeFileSync(target, JSON.stringify(spec, null, 2) + "\n");
console.log(
  `V2 OpenAPI synchronized: ${declarations.size} contract types; ${Object.keys(spec.paths).length} paths. Runtime domain validation remains authoritative.`,
);
