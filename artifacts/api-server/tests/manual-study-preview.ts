import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { AddressInfo } from "node:net";
import type {
  Command,
  CurriculumActivity,
  StudyBlock,
  StudyCurriculum,
  StudyPage,
} from "@imperador/contracts";
import { createStore } from "../src/v1/store";
import { createRequestHandler } from "../src/v1/app";

const root = process.env.IMPERADOR_PREVIEW_ROOT;
if (!root)
  throw new Error(
    "Start this disposable preview through scripts/start-study-preview.mjs.",
  );
const dataDir = await mkdtemp(path.join(tmpdir(), "imperador-study-preview-"));
const baseInstant = Date.parse("2026-12-10T12:00:00Z");
const startedAt = Date.now();
const store = await createStore({
  dataDir,
  clock: () => new Date(baseInstant + Date.now() - startedAt),
  atenaProvider: {
    configured: () => false,
    async complete() {
      throw new Error("External AI is disabled in this disposable preview.");
    },
  },
});
const run = (command: Command) =>
  store.execute(store.owner.id, { operationId: randomUUID(), command });
const collection = async <T>(name: string, extra = {}) =>
  (await store.queryStudies(store.owner.id, "pessoal", {
    collection: name,
    pageSize: 100,
    ...extra,
  })) as StudyPage<T>;

// Every record below is synthetic and belongs only to the new temporary store.
const subject = await run({
  type: "subject.create",
  scope: "pessoal",
  name: "Física — teste descartável",
});
const subjectId = subject.receipt.entityId;
const curriculum = await run({
  type: "studyCurriculum.create",
  scope: "pessoal",
  subjectId,
  projectId: null,
  referenceId: null,
  title: "Mecânica — validação local",
  sourceHash: null,
  activities: [
    {
      title: "Vetores e forças",
      kind: "lesson",
      pages: [],
      referenceIds: [],
      originalDate: "2026-12-09",
      estimateMinutes: 45,
    },
    {
      title: "Movimento retilíneo",
      kind: "exercise",
      pages: [],
      referenceIds: [],
      originalDate: "2026-12-11",
      estimateMinutes: 30,
    },
  ],
});
const curriculumId = curriculum.receipt.entityId;
const activities = await collection<CurriculumActivity>("activities", {
  curriculumId,
});
const activity = activities.items.find(
  (item) => item.title === "Vetores e forças",
)!;
await run({
  type: "studyActivity.schedule",
  scope: "pessoal",
  subjectId,
  activityId: activity.id,
  title: activity.title,
  kind: "lesson",
  date: "2026-12-10",
  time: "14:00",
  minutes: 45,
});
const block = (await collection<StudyBlock>("blocks", { curriculumId }))
  .items[0];
const twin = await run({
  type: "task.create",
  scope: "pessoal",
  projectId: null,
  title: activity.title,
  dueDate: null,
});
const current = (
  await collection<StudyCurriculum>("curricula", { id: curriculumId })
).items[0];
await run({
  type: "studyActivity.report",
  scope: "pessoal",
  curriculumId,
  expectedVersion: current.version,
  activityIds: [activity.id],
  status: "partial",
  performedOn: "2026-12-10",
  completedPart: "Conceitos e exemplos iniciais",
  pendingPart: "Resolver os exercícios finais",
  note: "Registro sintético para homologação local.",
  correctsReportId: null,
});
await run({
  type: "studySession.record",
  scope: "pessoal",
  subjectId,
  taskId: block.taskId,
  blockId: block.id,
  curriculumId,
  activityIds: [activity.id],
  referenceId: null,
  topic: activity.title,
  date: "2026-12-10",
  seconds: 600,
  note: "Dez minutos sintéticos confirmados no ambiente descartável.",
});
await run({
  type: "studyReview.create",
  scope: "pessoal",
  subjectId,
  referenceId: null,
  sessionId: null,
  evaluationId: null,
  mode: "fsrs",
  title: "Segunda lei de Newton",
  prompt: "Como força, massa e aceleração se relacionam?",
  answer: "F = m · a.",
  plannedDate: "2026-12-10",
});
await run({
  type: "studyReview.create",
  scope: "pessoal",
  subjectId,
  referenceId: null,
  sessionId: null,
  evaluationId: null,
  mode: "fsrs",
  title: "Revisão futura",
  prompt: "Cartão ainda não elegível.",
  answer: "Aguardar a data.",
  plannedDate: "2026-12-12",
});
await run({
  type: "studyEvaluation.create",
  scope: "pessoal",
  subjectId,
  curriculumId,
  referenceId: null,
  title: "Avaliação diagnóstica — vetores",
  performedOn: "2026-12-10",
  result:
    "Exemplos básicos corretos; decomposição vetorial precisa de reforço.",
  evidence: "Dados sintéticos de homologação.",
  score: 6,
  maxScore: 10,
  reviewTopics: "Decomposição vetorial",
  kind: "quiz",
});

// Seed in-app notices once; scheduled work remains disabled during interactive QA.
await store.generateNotices(new Date(baseInstant + Date.now() - startedAt));
const server = createServer();
const handler = createRequestHandler(
  { store },
  { localPort: () => (server.address() as AddressInfo).port },
);
let frontend:
  | {
      middlewares: (req: unknown, res: unknown, next?: () => void) => void;
      close(): Promise<void>;
    }
  | undefined;
server.on("request", (req, res) => {
  if (req.url?.startsWith("/api/")) {
    handler(req, res);
    return;
  }
  if (frontend) frontend.middlewares(req, res);
  else {
    res.writeHead(503);
    res.end("Preparing disposable preview.");
  }
});
await new Promise<void>((resolve, reject) => {
  server.once("error", reject);
  server.listen(0, "127.0.0.1", () => {
    server.off("error", reject);
    resolve();
  });
});
const port = (server.address() as AddressInfo).port;
process.env.PORT = String(port);
process.env.BASE_PATH = "/";
const cockpit = path.join(root, "artifacts/imperador-cockpit");
const requireCockpit = createRequire(path.join(cockpit, "package.json"));
const vite = await import(pathToFileURL(requireCockpit.resolve("vite")).href);
frontend = await vite.createServer({
  root: cockpit,
  configFile: path.join(cockpit, "vite.config.ts"),
  envDir: false,
  server: {
    middlewareMode: true,
    host: "127.0.0.1",
    allowedHosts: ["127.0.0.1", "localhost"],
    hmr: { server },
    fs: { allow: [root] },
  },
});
const url = `http://127.0.0.1:${port}`;
const runId = randomUUID();
const infoPath = path.join(root, ".local/study-preview.json");
const controlPath = path.join(root, ".local/study-preview-control.json");
const info = {
  runId,
  pid: process.pid,
  url,
  dataDir,
  clockStartsAt: new Date(baseInstant).toISOString(),
  subjectId,
  curriculumId,
  activityId: activity.id,
  blockId: block.id,
  linkedTaskId: block.taskId,
  unrelatedHomonymousTaskId: twin.receipt.entityId,
};
await mkdir(path.join(root, ".local"), { recursive: true });
await writeFile(infoPath, JSON.stringify(info, null, 2));
console.log(`Disposable study preview: ${url}`);
console.log(
  "Synthetic data only; HTTP bound to loopback; external AI and scheduled work disabled.",
);

let closing = false;
const control = setInterval(() => {
  void readFile(controlPath, "utf8")
    .then((text) => {
      const request = JSON.parse(text);
      if (request.runId === runId && request.action === "stop") void shutdown();
    })
    .catch(() => undefined);
}, 500);
control.unref();
async function shutdown() {
  if (closing) return;
  closing = true;
  clearInterval(control);
  await frontend?.close();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  handler.dispose();
  await store.close();
  const resolved = path.resolve(dataDir);
  if (
    path.dirname(resolved) !== path.resolve(tmpdir()) ||
    !path.basename(resolved).startsWith("imperador-study-preview-")
  )
    throw new Error("Refusing to remove an unexpected preview directory.");
  await rm(resolved, { recursive: true, force: true });
  const current = JSON.parse(
    await readFile(infoPath, "utf8").catch(() => "{}"),
  );
  if (current.runId === runId) await rm(infoPath, { force: true });
  const request = JSON.parse(
    await readFile(controlPath, "utf8").catch(() => "{}"),
  );
  if (request.runId === runId) await rm(controlPath, { force: true });
  console.log("Disposable preview stopped and its temporary database removed.");
  process.exit(0);
}
process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
