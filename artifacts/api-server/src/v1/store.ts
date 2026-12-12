import { readProjectDevelopment } from './project-development';
import { recordAutomationFailure } from './automations';
import { reconcileStudyPrograms } from './preparation-resources';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

function resolveDatabaseFile(file: string): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(here, '../database', file),
    resolve(here, '../../database', file),
    resolve(here, '../../../database', file),
    resolve(process.cwd(), 'database', file),
    resolve(process.cwd(), 'artifacts/api-server/database', file),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return candidates[0];
}
import type { Transaction } from '@electric-sql/pglite';
import { openDatabase, type DatabaseTarget, type InstanceLockMode, type PgModule, type SqlDatabase } from './db-driver';
import { lockKeyForSchema, verifySchemaCurrent, withDatabaseSerialization, type MigrationMode, type SerializationMode } from './serverless-db';
import { reconcileFollowups } from './followups';
import { readProjectReview, previewStructure } from './project-depth';
import { readProjectTemplates } from './project-templates';
import { previewProjectPreparation } from './project-preparation';
import { parseProjectPreparationDraft } from '@imperador/domain/src/project-preparation';
import type { ProjectPreparationPreview } from '@imperador/contracts';
import type { KnowledgeQueryResult, StudiesResult, StudyPreview } from '@imperador/contracts';
import { parseKnowledgeQuery } from '@imperador/domain/src/knowledge';
import { parseStudiesQuery, parseStudyPreviewRequest } from '@imperador/domain/src/studies';
import { readKnowledge } from './knowledge';
import { readStudies, previewStudies } from './studies';
import {
  loadPolicy,
  readCalendar,
  readDayOverview,
  readDayPlanBatch,
  readReplanPreview,
} from './day-plan';
import { previewFinanceSeries, readFinance } from './finance';
import { queryPlanning } from './planning-queries';
import { readRoutine } from './routine';
import { readFocus } from './focus';
import { generateNotices, readNoticeSettings, readNotices } from './notices';
import type { NoticeList, NoticeRunResult, StoredNoticeSettings } from '@imperador/contracts';
import { readHealth } from './health';
import { readOwnerData } from './settings';
import { readEffectiveTimeZone } from './timezone';
import { AtenaProviderError, openAiProvider, type AtenaProvider } from './atena-openai';
import {
  completeAtenaMessage,
  decideAtenaProposal,
  prepareAtenaMessage,
  readAtenaContext,
  readAtenaConversation,
  readAtenaSettings,
  readAtenaUsage,
  saveAtenaSettings,
} from './atena';
import { ATENA_MAX_OUTPUT_TOKENS } from '@imperador/domain';
import type { AtenaContext, AtenaConversation, AtenaMessage, AtenaProposal, AtenaSettings, AtenaUsage } from '@imperador/contracts';
import { parseReplanRequest } from '@imperador/domain/src/day-plan';
import type {
  CalendarItem,
  DayOverview,
  DayPlanBatch,
  FinanceSeriesPreviewItem,
  ReplanPreview,
  StoredSchedulingPolicy,
} from '@imperador/contracts';
import type { ProjectReview, ProjectStructurePreview } from '@imperador/contracts';
import type {
  ActivityPage,
  CommandResult,
  ActivityEntry,
  EffectiveTimeZone,
  OnboardingActionResult,
  OnboardingState,
  OperationSource,
  Scope,
  WorkspaceState,
} from '@imperador/contracts';
import { DomainError, integer, parseCommandRequest, parseId, parseScope } from '@imperador/domain';
import { executeCommand, localUser, type TrustedActor } from './executor';
import { recordAgentFailure } from './agent-governance';
import { applyOnboardingAction, readOnboarding } from './onboarding';
import { iso, readState, receiptQuery, resultFromRow, type ReceiptRow } from './read-model';
export interface StoreOptions {
  /** PGlite local (padrão). Ignorado quando `database` aponta para PostgreSQL. */
  dataDir?: string;
  /** Item 6: alvo explícito (PGlite ou PostgreSQL gerenciado, ver db-driver.ts). */
  database?: DatabaseTarget;
  /** Item 6: carregador do pacote `pg` (injetado nos testes com um driver falso). */
  loadPg?: () => Promise<PgModule>;
  clock?: () => Date;
  /** Item 5: injected in tests (mock); defaults to OpenAI with OPENAI_API_KEY from the server environment. */
  atenaProvider?: AtenaProvider;
  /** G7: 'process' (padrão, fila em memória) ou 'database' (também pg_advisory_xact_lock em cada transação). */
  serialization?: SerializationMode;
  /** G7: 'apply' (padrão, migra na abertura) ou 'verify' (serverless: só confere schema_version). */
  migrations?: MigrationMode;
  /** G7: repassado ao db-driver; 'none' só no serverless. */
  instanceLock?: InstanceLockMode;
}
/** ARQ-09: um campo alterado numa operação confirmada, com valores anterior/posterior (redigidos se sensível). */
export interface MutationAuditField {
  field: string;
  before: unknown;
  after: unknown;
}
export interface MutationAuditEntry {
  operationId: string;
  /** V2: identificador de correlação (X-Request-Id ou operação-pai). */
  correlationId: string;
  targetType: string;
  entityId: string;
  commandType: string;
  eventType: string;
  revision: number;
  /** V2: versões do registro antes e depois da mutação (null quando criação/sem versão). */
  beforeVersion: number | null;
  afterVersion: number | null;
  occurredAt: string;
  source: 'user' | 'atena' | 'dot';
  actorId: string;
  /** V2: resultado da operação confirmada. */
  outcome: 'succeeded';
  projectId: string | null;
  /** Campos cujo valor mudou; para módulos sensíveis os valores vêm como '[oculto]'. */
  changedFields: MutationAuditField[];
  sensitive: boolean;
}
export interface MutationAuditPage {
  items: MutationAuditEntry[];
  nextCursor: number | null;
}
export interface CredentialMetadata {
  id: string;
  actorId: 'agent:dot';
  source: 'dot';
  createdAt: string;
  revokedAt: string | null;
  replacesId: string | null;
}
export interface Store {
  readonly storageKind: 'pglite' | 'postgres';
  getEffectiveTimeZone(ownerId: string): Promise<EffectiveTimeZone>;
  reconcile(): Promise<void>;
  /** G1: uma passada do agendador de avisos (idempotente; use runScheduledWork de notices.ts). */
  generateNotices(now?: Date): Promise<NoticeRunResult>;
  queryNotices(ownerId: string, scope: Scope, input: unknown): Promise<NoticeList>;
  getNoticeSettings(ownerId: string, scope: Scope): Promise<StoredNoticeSettings>;
  readonly owner: Readonly<{ id: string; name: string }>;
  getState(ownerId: string, scope: Scope): Promise<WorkspaceState>;
  queryKnowledge(ownerId: string, scope: Scope, input: unknown): Promise<KnowledgeQueryResult>;
  queryStudies(ownerId: string, scope: Scope, input: unknown): Promise<StudiesResult>;
  previewStudies(ownerId: string, scope: Scope, input: unknown): Promise<StudyPreview>;
  getSchedulingPolicy(ownerId: string): Promise<StoredSchedulingPolicy>;
  getDayOverview(ownerId: string, scope: Scope): Promise<DayOverview>;
  getCalendar(
    ownerId: string,
    scope: Scope,
    from: unknown,
    to: unknown,
  ): Promise<{ from: string; to: string; today: string; items: CalendarItem[] }>;
  previewReplan(ownerId: string, scope: Scope, input: unknown): Promise<ReplanPreview>;
  getDayPlanBatch(ownerId: string, scope: Scope, id: string): Promise<DayPlanBatch>;
  /** ACO/CEN/CAL: leituras de planejamento (histórico de checagens, compromissos, conflitos, proposta). */
  queryPlanning(ownerId: string, scope: Scope, input: unknown): Promise<unknown>;
  queryFinance(ownerId: string, scope: Scope, input: unknown): Promise<unknown>;
  queryRoutine(ownerId: string, scope: Scope, input: unknown): Promise<unknown>;
  queryFocus(ownerId: string, scope: Scope, input: unknown): Promise<unknown>;
  queryHealth(ownerId: string, scope: Scope, input: unknown): Promise<unknown>;
  /** G2: configurações, busca global e exportação (somente leitura; ver settings.ts). */
  queryProjectDevelopment(ownerId:string,scope:Scope,projectId:string,actor:TrustedActor):Promise<unknown>;
  queryOwnerData(ownerId: string, scope: Scope, input: unknown): Promise<unknown>;
  previewFinanceSeries(ownerId: string, scope: Scope, input: unknown): Promise<FinanceSeriesPreviewItem[]>;
  getProjectReview(ownerId: string, scope: Scope, id: string): Promise<ProjectReview>;
  getProjectStructure(ownerId: string, scope: Scope, id: string): Promise<ProjectStructurePreview>;
  queryProjectTemplates(ownerId: string, scope: Scope, input: unknown): Promise<unknown>;
  previewProjectPreparation(
    ownerId: string,
    scope: Scope,
    draft: unknown,
  ): Promise<ProjectPreparationPreview>;
  execute(ownerId: string, request: unknown, actor?: TrustedActor): Promise<CommandResult>;
  /** V2: executa uma sequência composta de comandos na MESMA transação usando o mesmo executor. */
  executeAtomic<T>(
    ownerId: string,
    actor: TrustedActor,
    work: (run: (request: unknown) => Promise<CommandResult>, tx: Transaction, now: Date) => Promise<T>,
  ): Promise<T>;
  getReceipt(ownerId: string, scope: Scope, operationId: string): Promise<CommandResult | null>;
  getEvents(
    ownerId: string,
    scope: Scope,
    after?: number,
    limit?: number,
    source?: OperationSource,
    order?: 'asc' | 'desc',
  ): Promise<ActivityPage>;
  getOnboarding(ownerId: string, scope: Scope): Promise<OnboardingState>;
  actOnboarding(ownerId: string, input: unknown): Promise<OnboardingActionResult>;
  authenticateAgent(token: string): Promise<TrustedActor | null>;
  registerDotCredential(token: string, replacesId?: string): Promise<CredentialMetadata>;
  revokeDotCredential(id: string): Promise<void>;
  listDotCredentials(): Promise<CredentialMetadata[]>;
  /** Human session only (enforced by the HTTP layer). The token is returned once and only its hash is stored. */
  issueDotCredential(replacesId?: string): Promise<{ credential: CredentialMetadata; token: string }>;
  /** ARQ-09: lê a trilha de auditoria de mutações (campos alterados, autor/origem/agente). */
  getMutationAudit(ownerId: string, scope: Scope, after?: number, limit?: number): Promise<MutationAuditPage>;
  /** ARQ-08: sessões locais persistidas em arquivo (sobrevivem a reinício). Somente PGlite. */
  readLocalSessions(): Promise<Record<string, { csrfToken: string; expiresAt: number }>>;
  persistLocalSessions(sessions: Record<string, { csrfToken: string; expiresAt: number }>): Promise<void>;
  getAtenaConversation(ownerId: string, scope: Scope, before: number | null): Promise<AtenaConversation>;
  getAtenaContext(ownerId: string, scope: Scope): Promise<AtenaContext>;
  getAtenaUsage(ownerId: string): Promise<AtenaUsage>;
  getAtenaSettings(ownerId: string): Promise<AtenaSettings>;
  saveAtenaSettings(ownerId: string, input: unknown): Promise<AtenaSettings>;
  sendAtenaMessage(ownerId: string, scope: Scope, input: unknown): Promise<AtenaMessage>;
  decideAtenaProposal(
    ownerId: string,
    scope: Scope,
    proposalId: string,
    decision: 'accept' | 'dismiss',
  ): Promise<{ proposal: AtenaProposal; result: CommandResult | null }>;
  /** Item 6: transação na fila do banco para a autenticação hospedada (hosted-auth.ts). */
  runHostedAuth<T>(work: (tx: Transaction) => Promise<T>): Promise<T>;
  /** G3: transação na fila do banco para metadados de arquivos privados (library-files.ts). */
  runLibraryFiles<T>(work: (tx: Transaction) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}
const tokenPattern = /^iv1_dot_[A-Za-z0-9_-]{64}$/;
const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');
/** ARQ-09 / V2: módulos cujos valores são sensíveis; o diff expõe os campos, mas não os valores. */
const SENSITIVE_AUDIT_TARGETS = new Set(['finance', 'health', 'settings', 'projectNote']);
const SENSITIVE_AUDIT_FIELD_PATTERN = /(?:token|secret|password|hash|credential|totp|mfa|api_?key|authorization|cookie|csrf)/i;
const REDACTED = '[oculto]';

interface StoredAuditMeta {
  correlationId?: string;
  beforeVersion?: number | null;
  afterVersion?: number | null;
  outcome?: 'succeeded';
}

function readVersionNumber(value: unknown): number | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = (value as Record<string, unknown>).version;
  return typeof v === 'number' && Number.isInteger(v) ? v : null;
}

function extractAuditMeta(before: unknown, after: unknown, operationId: string): {
  correlationId: string;
  beforeVersion: number | null;
  afterVersion: number | null;
  outcome: 'succeeded';
} {
  const afterObj = after && typeof after === 'object' && !Array.isArray(after) ? (after as Record<string, unknown>) : null;
  const meta =
    afterObj?._auditMeta && typeof afterObj._auditMeta === 'object' && !Array.isArray(afterObj._auditMeta)
      ? (afterObj._auditMeta as StoredAuditMeta)
      : null;
  return {
    correlationId: typeof meta?.correlationId === 'string' && meta.correlationId ? meta.correlationId : operationId,
    beforeVersion: meta?.beforeVersion !== undefined ? meta.beforeVersion : readVersionNumber(before),
    afterVersion: meta?.afterVersion !== undefined ? meta.afterVersion : readVersionNumber(after),
    outcome: meta?.outcome ?? 'succeeded',
  };
}

/** ARQ-09: campos de nível superior que mudaram entre o estado anterior e o posterior. */
function diffAudit(before: unknown, after: unknown, sensitive: boolean): MutationAuditField[] {
  const asObject = (value: unknown): Record<string, unknown> =>
    value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const b = asObject(before);
  const a = asObject(after);
  const changed: MutationAuditField[] = [];
  for (const key of new Set([...Object.keys(b), ...Object.keys(a)])) {
    if (key === '_auditMeta') continue;
    const beforeValue = b[key];
    const afterValue = a[key];
    if (JSON.stringify(beforeValue) === JSON.stringify(afterValue)) continue;
    const redact = sensitive || SENSITIVE_AUDIT_FIELD_PATTERN.test(key);
    changed.push({
      field: key,
      before: redact ? REDACTED : (beforeValue === undefined ? null : beforeValue),
      after: redact ? REDACTED : (afterValue === undefined ? null : afterValue),
    });
  }
  return changed.sort((x, y) => x.field.localeCompare(y.field));
}
/** Local PostgreSQL store. Every public read/write shares the transaction queue. */
export async function createStore({
  dataDir,
  database: target,
  loadPg,
  clock = () => new Date(),
  atenaProvider = openAiProvider(),
  serialization = 'process',
  migrations = 'apply',
  instanceLock,
}: StoreOptions): Promise<Store> {
  // Item 6: abertura e bloqueio de instância ficam em db-driver.ts (PGlite padrão ou PostgreSQL).
  const opened = await openDatabase(target ?? { kind: 'pglite', dataDir: dataDir ?? '' }, { loadPg, instanceLock });
  const releaseLock = opened.release;
  // ARQ-08: só o PGlite local persiste sessão em arquivo; no PostgreSQL a sessão humana é do modo hospedado.
  const localSessionsFile =
    target?.kind === 'pglite' || !target
      ? join(resolve(target && target.kind === 'pglite' ? target.dataDir : dataDir ?? ''), 'local-sessions.json')
      : null;
  const rawDatabase = opened.db;
  let db: SqlDatabase | undefined;
  try {
    db = rawDatabase;
    // G7: serialização entre instâncias e verificação sem migrar (serverless-db.ts).
    if (serialization === 'database') {
      db = withDatabaseSerialization(
        db,
        lockKeyForSchema(target?.kind === 'postgres' ? target.schema : undefined),
      );
    }
    if (migrations === 'verify') await verifySchemaCurrent(db);
    const schema = await db.query<{ name: string | null }>(
      "SELECT to_regclass(format('%I.schema_version', current_schema()))::text AS name",
    );
    if (!schema.rows[0].name) {
      const tables = await db.query<{ count: number }>(
        "SELECT count(*)::integer AS count FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'",
      );
      if (tables.rows[0].count !== 0)
        throw new Error(
          'Este diretório contém um banco sem o schema da V1. A abertura foi interrompida.',
        );
      const sql = await readFile(
        resolveDatabaseFile('001_initial.sql'),
        'utf8',
      );
      await db.transaction(async (tx) => {
        await tx.exec(sql);
      });
    }
    const version = await db.query<{ version: number }>(
      'SELECT version FROM schema_version WHERE singleton = true',
    );
    if (version.rows[0]?.version === 1) {
      const migration = await readFile(
        resolveDatabaseFile('002_dot_onboarding.sql'),
        'utf8',
      );
      await db.transaction(async (tx) => {
        await tx.exec(migration);
      });
    }
    if ([1, 2].includes(version.rows[0]?.version)) {
      const migration = await readFile(
        resolveDatabaseFile('003_standalone_tasks.sql'),
        'utf8',
      );
      await db.transaction(async (tx) => {
        await tx.exec(migration);
      });
    }
    if ([1, 2, 3].includes(version.rows[0]?.version)) {
      const migration = await readFile(
        resolveDatabaseFile('004_task_planning.sql'),
        'utf8',
      );
      await db.transaction(async (tx) => {
        await tx.exec(migration);
      });
    }
    if ([1, 2, 3, 4].includes(version.rows[0]?.version)) {
      const migration = await readFile(
        resolveDatabaseFile('005_deadlines_followups.sql'),
        'utf8',
      );
      await db.transaction(async (tx) => {
        await tx.exec(migration);
      });
    }
    if ([1, 2, 3, 4, 5].includes(version.rows[0]?.version)) {
      const migration = await readFile(
        resolveDatabaseFile('006_project_structure.sql'),
        'utf8',
      );
      await db.transaction(async (tx) => {
        await tx.exec(migration);
      });
    }
    for (const [number, file] of [
      [7, '007_project_depth.sql'],
      [8, '008_task_depth.sql'],
      [9, '009_depth_contracts.sql'],
      [10, '010_preparation_resources.sql'],
      [11, '011_project_preparation.sql'],
      [12, '012_knowledge.sql'],
      [13, '013_studies.sql'],
      [14, '014_learning_contracts.sql'],
      [15, '015_day_plan.sql'],
      [16, '016_finance.sql'],
      [17, '017_routine.sql'],
      [18, '018_focus.sql'],
      [19, '019_health.sql'],
      [20, '020_atena.sql'],
      [21, '021_extensible_checks.sql'],
      [22, '022_f1_projetos_tarefas.sql'],
      [23, '023_f2_estudos_saude.sql'],
      [24, '024_f3_financeiro.sql'],
      [25, '025_f4_hospedagem.sql'],
      [26, '026_g1_calendario_avisos.sql'],
      [27, '027_g2_configuracoes_dados.sql'],
      [28, '028_g3_biblioteca_arquivos.sql'],
      [29, '029_g4_projetos_financas.sql'],
      [30, '030_g5_plataforma.sql'],
      [31, '031_l1_estudos.sql'],
      [32, '032_l2_central_tarefas.sql'],
      [33, '033_l3_projetos_foco.sql'],
      [34, '034_tarefas_sem_prazo.sql'],
      [35, '035_checklist_necessario.sql'],
      [36, '036_tar_recorrencia.sql'],
      [37, '037_tar_lote_desfazer.sql'],
      [38, '038_est_sessao_classificar.sql'],
      [39, '039_est_programa_flexivel.sql'],
      [40, '040_est_programa_recorrencia.sql'],
      [41, '041_bib_biblioteca.sql'],
      [42, '042_pro_projetos.sql'],
      [43, '043_bib_conexoes.sql'],
      [44, '044_pro_abandonado.sql'],
      [45, '045_aco_acompanhamentos.sql'],
      [46, '046_cal_eventos.sql'],
      [47, '047_fin_lancamento_direto.sql'],
      [48, '048_fin_importacao_cambio.sql'],
      [49, '049_rot_rotina_flexivel.sql'],
      [50, '050_foc_sessao_motor.sql'],
      [51, '051_sau_saude.sql'],
      [53, '053_age_credentials.sql'],
      [54, '054_fin_linha_original.sql'],
      [58, '058_est_cartao_sem_materia.sql'],
      [59, '059_fin_gasto_sem_conta.sql'],
      [60, '060_est_cronograma_materia.sql'],
      [61, '061_mcp_oauth.sql'],
      [62, '062_v2_followups_context.sql'],
      [63, '063_v2_agent_failures.sql'],
      [64, '064_v2_project_templates.sql'],
      [65, '065_v2_portability.sql'],
      [66, '066_v2_automations.sql'],
      [67, '067_v2_goals.sql'],
      [68, '068_v2_advanced_studies.sql'],
      [69, '069_v2_treatments.sql'],
      [70, '070_v2_project_development.sql'],
      [71, '071_v2_entity_editor_receipts.sql'],
      [72, '072_v2_intelligent_notices.sql'],
      [73, '073_oauth_consent_permissions.sql'],
      [74, '074_v251_lifecycle_deletion.sql'],
    ] as const) {
      if (version.rows[0]?.version < number) {
        const sql = await readFile(resolveDatabaseFile(file), 'utf8');
        await db.transaction((tx) => tx.exec(sql));
      }
    }
    if (![1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 53, 54, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74].includes(version.rows[0]?.version))
      throw new Error('A versão deste banco não é compatível com esta aplicação V1.');
    const owner = await db.transaction(async (tx) => {
      const result = await tx.query<{ id: string; name: string }>(
        'SELECT o.id, o.name FROM local_identity l JOIN owners o ON o.id = l.owner_id WHERE l.singleton = true',
      );
      if (result.rows[0]) return result.rows[0];
      const identity = { id: randomUUID(), name: 'Proprietário local' };
      await tx.query('INSERT INTO owners (id, name) VALUES ($1, $2)', [identity.id, identity.name]);
      await tx.query('INSERT INTO local_identity (owner_id) VALUES ($1)', [identity.id]);
      await tx.query(
        "INSERT INTO workspace_revisions (owner_id, scope) VALUES ($1, 'pessoal'), ($1, 'profissional')",
        [identity.id],
      );
      return identity;
    });
    const database = db;
    let tail: Promise<unknown> = Promise.resolve();
    let closing: Promise<void> | undefined;
    const pendingReads = new Set<Promise<unknown>>();
    const queue = <T>(work: () => Promise<T>): Promise<T> => {
      if (closing) return Promise.reject(new Error('O banco local está encerrando.'));
      const result = tail.then(work);
      tail = result.catch(() => undefined);
      return result;
    };
    const trackRead = <T>(work: () => Promise<T>): Promise<T> => {
      if (closing) return Promise.reject(new Error('O banco local está encerrando.'));
      const result = Promise.resolve().then(work);
      pendingReads.add(result);
      void result.finally(() => pendingReads.delete(result)).catch(() => undefined);
      return result;
    };
    const authorize = (ownerId: string) => {
      if (ownerId !== owner.id)
        throw new DomainError('UNAUTHORIZED', 'A sessão local não tem acesso a estes dados.');
    };
    const storageKind: 'pglite' | 'postgres' = target?.kind === 'postgres' ? 'postgres' : 'pglite';
    // PostgreSQL MVCC allows concurrent read-only snapshots without contending on the write advisory lock or in-process queue.
    const readTx = <T>(work: (tx: Transaction) => Promise<T>): Promise<T> => {
      if (closing) return Promise.reject(new Error('O banco local está encerrando.'));
      if (storageKind === 'postgres') return trackRead(() => rawDatabase.transaction(work));
      return queue(() => database.transaction(work));
    };
    const readQuery = <T>(work: () => Promise<T>): Promise<T> => {
      if (closing) return Promise.reject(new Error('O banco local está encerrando.'));
      if (storageKind === 'postgres') return trackRead(work);
      return queue(work);
    };
    const api: Store = {
      storageKind,
      owner: Object.freeze({ ...owner }),
      getEffectiveTimeZone(ownerId) {
        return readTx(async (tx) => {
          authorize(ownerId);
          return readEffectiveTimeZone(tx, ownerId);
        });
      },
      reconcile() {
        return queue(async () => {
          for (const scope of ['pessoal', 'profissional'] as const)
            await database.transaction(async (tx) => {
              await reconcileFollowups(tx, owner.id, scope, clock());
              await reconcileStudyPrograms(tx, owner.id, scope, clock());
            });
        });
      },
      generateNotices(now) {
        return queue(() => database.transaction((tx) => generateNotices(tx, owner.id, now ?? clock())));
      },
      queryNotices(ownerId, scope, input) {
        return readTx(async (tx) => {
          authorize(ownerId);
          const checked = parseScope(scope);
          return readNotices(tx, ownerId, checked, input, clock());
        });
      },
      getNoticeSettings(ownerId, scope) {
        return readTx(async (tx) => {
          authorize(ownerId);
          const checked = parseScope(scope);
          return readNoticeSettings(tx, ownerId, checked);
        });
      },
      getState(ownerId, scope) {
        return readTx(async (tx) => {
          authorize(ownerId);
          const checked = parseScope(scope);
          // ARQ-04: leitura pura — reconciliação (followups/programas) fica no job periódico (reconcile()).
          return readState(tx, ownerId, checked, clock());
        });
      },
      queryKnowledge(ownerId, scope, input) {
        return readTx(async (tx) => {
          authorize(ownerId);
          const checked = parseScope(scope),
            query = parseKnowledgeQuery(input);
          return readKnowledge(tx, ownerId, checked, query, clock());
        });
      },
      queryStudies(ownerId, scope, input) {
        return readTx(async (tx) => {
          authorize(ownerId);
          const checked = parseScope(scope),
            query = parseStudiesQuery(input);
          return readStudies(tx, ownerId, checked, query, clock());
        });
      },
      previewStudies(ownerId, scope, input) {
        return readTx(async (tx) => {
          authorize(ownerId);
          const checked = parseScope(scope),
            query = parseStudyPreviewRequest(input);
          return previewStudies(tx, ownerId, checked, query, clock());
        });
      },
      getSchedulingPolicy(ownerId) {
        return readTx(async (tx) => {
          authorize(ownerId);
          return loadPolicy(tx, ownerId);
        });
      },
      getDayOverview(ownerId, scope) {
        return readTx(async (tx) => {
          authorize(ownerId);
          const checked = parseScope(scope);
          // ARQ-04: leitura pura — sem reconciliação dentro do GET.
          return readDayOverview(tx, ownerId, checked, clock());
        });
      },
      getCalendar(ownerId, scope, from, to) {
        return readTx(async (tx) => {
          authorize(ownerId);
          const checked = parseScope(scope);
          return readCalendar(tx, ownerId, checked, from, to, clock());
        });
      },
      previewReplan(ownerId, scope, input) {
        return readTx(async (tx) => {
          authorize(ownerId);
          const checked = parseScope(scope),
            request = parseReplanRequest(input);
          // Pure preview: no task, batch, receipt or event is written.
          return readReplanPreview(tx, ownerId, checked, request, clock());
        });
      },
      queryFinance(ownerId, scope, input) {
        return readTx(async (tx) => {
          authorize(ownerId);
          const checked = parseScope(scope);
          return readFinance(tx, ownerId, checked, input, clock());
        });
      },
      queryHealth(ownerId, scope, input) {
        return readTx(async (tx) => {
          authorize(ownerId);
          const checked = parseScope(scope);
          return readHealth(tx, ownerId, checked, input, clock());
        });
      },
      queryProjectDevelopment(ownerId,scope,projectId,actor){
        return readTx(async(tx)=>{authorize(ownerId);return readProjectDevelopment(tx,ownerId,parseScope(scope),parseId(projectId),clock(),actor);});
      },
      queryOwnerData(ownerId, scope, input) {
        return readTx(async (tx) => {
          authorize(ownerId);
          const checked = parseScope(scope);
          return readOwnerData(tx, ownerId, checked, input, clock());
        });
      },
      queryFocus(ownerId, scope, input) {
        return readTx(async (tx) => {
          authorize(ownerId);
          const checked = parseScope(scope);
          return readFocus(tx, ownerId, checked, input, clock());
        });
      },
      queryRoutine(ownerId, scope, input) {
        return readTx(async (tx) => {
          authorize(ownerId);
          const checked = parseScope(scope);
          return readRoutine(tx, ownerId, checked, input, clock());
        });
      },
      previewFinanceSeries(ownerId, scope, input) {
        return readQuery(async () => {
          authorize(ownerId);
          parseScope(scope);
          return previewFinanceSeries(input);
        });
      },
      queryPlanning(ownerId, scope, input) {
        return readTx(async (tx) => {
          authorize(ownerId);
          const checked = parseScope(scope);
          return queryPlanning(tx, ownerId, checked, input, clock());
        });
      },
      getDayPlanBatch(ownerId, scope, id) {
        return readTx(async (tx) => {
          authorize(ownerId);
          return readDayPlanBatch(tx, ownerId, parseScope(scope), parseId(id));
        });
      },
      getProjectReview(ownerId, scope, id) {
        return readTx(async (tx) => {
          authorize(ownerId);
          return readProjectReview(tx, ownerId, parseScope(scope), parseId(id));
        });
      },
      getProjectStructure(ownerId, scope, id) {
        return readTx(async (tx) => {
          authorize(ownerId);
          return previewStructure(tx, ownerId, parseScope(scope), parseId(id));
        });
      },
      queryProjectTemplates(ownerId, scope, input) {
        return readTx(async (tx) => {
          authorize(ownerId);
          const checked = parseScope(scope);
          // Pure reads: listing, detail and the preparation draft never write.
          return readProjectTemplates(tx, ownerId, checked, input);
        });
      },
      previewProjectPreparation(ownerId, scope, value) {
        return readTx(async (tx) => {
          authorize(ownerId);
          const checked = parseScope(scope),
            draft = parseProjectPreparationDraft(value, checked);
          // Pure snapshot: no scheduler, receipt, draft persistence, or entity creation.
          return previewProjectPreparation(tx, ownerId, checked, draft, clock());
        });
      },
      getReceipt(ownerId, scope, operationId) {
        return readQuery(async () => {
          authorize(ownerId);
          const result = await rawDatabase.query<ReceiptRow>(`${receiptQuery} AND r.scope=$3`, [
            ownerId,
            parseId(operationId, 'Operação'),
            parseScope(scope),
          ]);
          return result.rows[0] ? resultFromRow(result.rows[0], true) : null;
        });
      },
      execute(ownerId, input, actor = localUser) {
        return queue(async () => {
          authorize(ownerId);
          const parsed = parseCommandRequest(input);
          try {
            return await database.transaction((tx) => executeCommand(tx, ownerId, parsed, actor, clock()));
          } catch (error) {
            if (actor.source === 'dot') await database.transaction(tx => recordAgentFailure(tx, ownerId, actor, parsed.command, error)).catch(() => undefined);
            if (actor.source === 'user') await database.transaction(tx => recordAutomationFailure(tx,ownerId,parsed.command,error,clock(),parsed.operationId)).catch(()=>undefined);
            throw error;
          }
        });
      },
      executeAtomic(ownerId, actor, work) {
        return queue(async () => {
          authorize(ownerId);
          const transactionTime = clock();
          let attempted: ReturnType<typeof parseCommandRequest>['command'] | null = null;
          try { return await database.transaction((tx) =>
            work(async (input) => {
              const parsed = parseCommandRequest(input);
              attempted = parsed.command;
              return executeCommand(tx, ownerId, parsed, actor, transactionTime);
            }, tx, transactionTime),
          ); } catch (error) {
            if (actor.source === 'dot') await database.transaction(tx => recordAgentFailure(tx, ownerId, actor, attempted, error)).catch(() => undefined);
            throw error;
          }
        });
      },
      getEvents(ownerId, scope, after = 0, limit = 50, source, order = 'asc') {
        return readTx(async (tx) => {
          authorize(ownerId);
          parseScope(scope);
          integer(after, 'Cursor');
          integer(limit, 'Limite', 1);
          if (
            limit > 100 ||
            !['asc', 'desc'].includes(order) ||
            (source !== undefined && !['user', 'atena', 'dot'].includes(source))
          )
            throw new DomainError('VALIDATION_ERROR', 'Filtro de atividade inválido.');
          // Only validated fixed SQL fragments vary; cursors and filters remain parameters.
          const boundary =
            order === 'desc' ? '($3::bigint = 0 OR e.revision < $3)' : 'e.revision > $3';
          const rows = await tx.query<ActivityEntry>(
            `SELECT e.id,e.event_type AS type,e.entity_id AS "entityId",e.project_id AS "projectId",e.operation_id AS "operationId",e.revision,e.occurred_at AS "occurredAt",e.source,e.actor_id AS "actorId",
              CASE WHEN p.id IS NOT NULL THEN jsonb_build_object('type','project','id',p.id,'label',p.name)
                WHEN t.id IS NOT NULL THEN jsonb_build_object('type','task','id',t.id,'label',t.title)
                WHEN ta.id IS NOT NULL THEN jsonb_build_object('type','task','id',ta.id,'label',ta.title)
                WHEN f.id IS NOT NULL THEN jsonb_build_object('type','followup','id',f.id,'label',f.title)
                WHEN sp.id IS NOT NULL THEN jsonb_build_object('type','project','id',sp.id,'label',sp.name)
                WHEN kr.id IS NOT NULL THEN jsonb_build_object('type','reference','id',kr.id,'label',kr.title)
                WHEN ssb.id IS NOT NULL THEN jsonb_build_object('type','subject','id',ssb.id,'label',ssb.name)
                WHEN sc.id IS NOT NULL THEN jsonb_build_object('type','curriculum','id',sc.id,'label',sc.data->>'title')
                WHEN ses.id IS NOT NULL THEN jsonb_build_object('type','session','id',ses.id,'label',ses.data->>'topic')
                WHEN ev.id IS NOT NULL THEN jsonb_build_object('type','evaluation','id',ev.id,'label',ev.data->>'title')
                WHEN rv.id IS NOT NULL THEN jsonb_build_object('type','review','id',rv.id,'label',rv.data->>'title')
                ELSE NULL END AS record
              FROM domain_events e
              LEFT JOIN followups f ON e.event_type LIKE 'followup.%' AND f.id=e.entity_id AND f.owner_id=e.owner_id AND f.scope=e.scope AND f.deleted_at IS NULL
              LEFT JOIN projects p ON e.event_type LIKE 'project.%' AND p.id=e.entity_id AND p.owner_id=e.owner_id AND p.scope=e.scope AND p.deleted_at IS NULL
              LEFT JOIN projects sp ON (e.event_type LIKE 'stage.%' OR e.event_type LIKE 'milestone.%' OR e.event_type IN ('project.relation_created','project.relation_deleted')) AND sp.id=e.project_id AND sp.owner_id=e.owner_id AND sp.scope=e.scope AND sp.deleted_at IS NULL
              LEFT JOIN tasks t ON (e.event_type LIKE 'task.%' OR e.event_type LIKE 'checklist.%') AND t.id=e.entity_id AND t.owner_id=e.owner_id AND t.scope=e.scope AND t.deleted_at IS NULL
              LEFT JOIN task_activity a ON e.event_type LIKE 'activity.%' AND a.id=e.entity_id AND a.owner_id=e.owner_id AND a.scope=e.scope AND a.deleted_at IS NULL
              LEFT JOIN tasks ta ON ta.id=a.task_id AND ta.owner_id=e.owner_id AND ta.scope=e.scope AND ta.deleted_at IS NULL
              LEFT JOIN study_materials sm ON e.event_type LIKE 'studyMaterial.%' AND sm.id=e.entity_id AND sm.owner_id=e.owner_id AND sm.scope=e.scope AND sm.deleted_at IS NULL
              LEFT JOIN knowledge_references kr ON kr.id=CASE WHEN e.event_type LIKE 'knowledge.%' OR e.event_type LIKE 'reference.%' THEN e.entity_id ELSE sm.reference_id END AND kr.owner_id=e.owner_id AND kr.scope=e.scope AND kr.deleted_at IS NULL
              LEFT JOIN study_programs prog ON e.event_type LIKE 'studyProgram.%' AND prog.id=e.entity_id AND prog.owner_id=e.owner_id AND prog.scope=e.scope AND prog.deleted_at IS NULL
              LEFT JOIN study_subjects ssb ON ssb.id=CASE WHEN e.event_type LIKE 'subject.%' THEN e.entity_id ELSE prog.subject_id END AND ssb.owner_id=e.owner_id AND ssb.scope=e.scope AND ssb.deleted_at IS NULL
              LEFT JOIN study_reports sr ON e.event_type='studyActivity.reported' AND sr.id=e.entity_id AND sr.owner_id=e.owner_id AND sr.scope=e.scope
              LEFT JOIN study_replans rp ON e.event_type IN ('studyCurriculum.replanned','studyCurriculum.undone') AND rp.id=e.entity_id AND rp.owner_id=e.owner_id AND rp.scope=e.scope
              LEFT JOIN study_curricula sc ON sc.id=coalesce(sr.curriculum_id,rp.curriculum_id,CASE WHEN e.event_type LIKE 'studyCurriculum.%' THEN e.entity_id ELSE NULL END) AND sc.owner_id=e.owner_id AND sc.scope=e.scope AND sc.deleted_at IS NULL
              LEFT JOIN study_sessions ses ON e.event_type LIKE 'studySession.%' AND ses.id=e.entity_id AND ses.owner_id=e.owner_id AND ses.scope=e.scope AND ses.deleted_at IS NULL
              LEFT JOIN study_evaluations ev ON e.event_type LIKE 'studyEvaluation.%' AND ev.id=e.entity_id AND ev.owner_id=e.owner_id AND ev.scope=e.scope AND ev.deleted_at IS NULL
              LEFT JOIN study_reviews rv ON e.event_type LIKE 'studyReview.%' AND rv.id=e.entity_id AND rv.owner_id=e.owner_id AND rv.scope=e.scope AND rv.deleted_at IS NULL
              WHERE e.owner_id=$1 AND e.scope=$2 AND e.event_type<>'studySession.heartbeat' AND ${boundary} AND ($4::text IS NULL OR e.source=$4)
              ORDER BY e.revision ${order === 'desc' ? 'DESC' : 'ASC'} LIMIT $5`,
            [ownerId, scope, after, source ?? null, limit + 1],
          );
          const version = await tx.query<{ revision: number }>(
            'SELECT revision FROM workspace_revisions WHERE owner_id=$1 AND scope=$2',
            [ownerId, scope],
          );
          const items = rows.rows
            .slice(0, limit)
            .map((row) => ({ ...row, occurredAt: iso(row.occurredAt) }));
          return {
            items,
            nextCursor: rows.rows.length > limit ? items.at(-1)!.revision : null,
            revision: version.rows[0].revision,
          };
        });
      },
      getOnboarding(ownerId, scope) {
        return readTx(async (tx) => {
          authorize(ownerId);
          return readOnboarding(tx, ownerId, parseScope(scope));
        });
      },
      actOnboarding(ownerId, input) {
        return queue(async () => {
          authorize(ownerId);
          return database.transaction((tx) => applyOnboardingAction(tx, ownerId, input));
        });
      },
      authenticateAgent(token) {
        return readQuery(async () => {
          if (typeof token !== 'string' || !tokenPattern.test(token)) return null;
          const result = await rawDatabase.query<{ id: string }>(
            'SELECT id FROM agent_credentials WHERE owner_id=$1 AND token_hash=$2 AND revoked_at IS NULL',
            [owner.id, tokenHash(token)],
          );
          return result.rows[0]
            ? { source: 'dot', actorId: 'agent:dot', credentialId: result.rows[0].id }
            : null;
        });
      },
      registerDotCredential(token, replacesId) {
        return queue(async () => {
          if (!tokenPattern.test(token))
            throw new DomainError('VALIDATION_ERROR', 'Formato de credencial inválido.');
          return database.transaction(async (tx) => {
            if (replacesId) {
              const changed = await tx.query(
                'UPDATE agent_credentials SET revoked_at=now() WHERE owner_id=$1 AND id=$2 AND revoked_at IS NULL',
                [owner.id, parseId(replacesId, 'Credencial')],
              );
              if (changed.affectedRows !== 1)
                throw new DomainError('NOT_FOUND', 'Credencial ativa não encontrada para rotação.');
            }
            const id = randomUUID();
            const createdAt = new Date().toISOString();
            await tx.query(
              "INSERT INTO agent_credentials(id,owner_id,actor_id,source,token_hash,created_at,replaces_id) VALUES($1,$2,'agent:dot','dot',$3,$4,$5)",
              [id, owner.id, tokenHash(token), createdAt, replacesId ?? null],
            );
            return {
              id,
              actorId: 'agent:dot',
              source: 'dot',
              createdAt,
              revokedAt: null,
              replacesId: replacesId ?? null,
            };
          });
        });
      },
      revokeDotCredential(id) {
        return queue(async () => {
          const changed = await database.query(
            'UPDATE agent_credentials SET revoked_at=COALESCE(revoked_at,now()) WHERE owner_id=$1 AND id=$2',
            [owner.id, parseId(id, 'Credencial')],
          );
          if (changed.affectedRows !== 1)
            throw new DomainError('NOT_FOUND', 'Credencial não encontrada.');
        });
      },
      listDotCredentials() {
        return readQuery(async () => {
          const rows = await rawDatabase.query<{ id: string; created_at: string | Date; revoked_at: string | Date | null; replaces_id: string | null }>(
            'SELECT id, created_at, revoked_at, replaces_id FROM agent_credentials WHERE owner_id=$1 ORDER BY created_at DESC, id LIMIT 50',
            [owner.id],
          );
          return rows.rows.map((r) => ({
            id: r.id,
            actorId: 'agent:dot' as const,
            source: 'dot' as const,
            createdAt: iso(r.created_at),
            revokedAt: r.revoked_at ? iso(r.revoked_at) : null,
            replacesId: r.replaces_id,
          }));
        });
      },
      async issueDotCredential(replacesId) {
        const token = `iv1_dot_${randomBytes(48).toString('base64url')}`;
        return { credential: await api.registerDotCredential(token, replacesId), token };
      },
      getAtenaConversation(ownerId, scope, before) {
        return readTx(async (tx) => {
          authorize(ownerId);
          const checked = parseScope(scope);
          return readAtenaConversation(tx, ownerId, checked, before);
        });
      },
      getAtenaContext(ownerId, scope) {
        return readTx(async (tx) => {
          authorize(ownerId);
          const checked = parseScope(scope);
          return readAtenaContext(tx, ownerId, checked, clock());
        });
      },
      getAtenaUsage(ownerId) {
        return readTx(async (tx) => {
          authorize(ownerId);
          return readAtenaUsage(tx, ownerId, clock(), atenaProvider.configured());
        });
      },
      getAtenaSettings(ownerId) {
        return readTx(async (tx) => {
          authorize(ownerId);
          return readAtenaSettings(tx, ownerId);
        });
      },
      saveAtenaSettings(ownerId, input) {
        return queue(async () => {
          authorize(ownerId);
          return database.transaction((tx) => saveAtenaSettings(tx, ownerId, input, clock()));
        });
      },
      async sendAtenaMessage(ownerId, scope, input) {
        const checked = parseScope(scope);
        const prepared = await queue(async () => {
          authorize(ownerId);
          return database.transaction((tx) =>
            prepareAtenaMessage(tx, ownerId, checked, input, clock(), atenaProvider.configured()),
          );
        });
        if ('done' in prepared) return prepared.done;
        // The provider call runs outside the queue: the budget is already reserved in the database.
        let outcome: Parameters<typeof completeAtenaMessage>[4];
        try {
          const completion = await atenaProvider.complete({
            model: prepared.call.model,
            messages: prepared.call.messages,
            maxOutputTokens: ATENA_MAX_OUTPUT_TOKENS,
            signal: AbortSignal.timeout(25_000),
          });
          outcome = { ok: true, ...completion };
        } catch (error) {
          outcome =
            error instanceof AtenaProviderError
              ? { ok: false, message: error.message, possiblyBilled: error.possiblyBilled }
              : { ok: false, message: 'Falha inesperada ao consultar o provedor.', possiblyBilled: true };
        }
        return queue(() =>
          database.transaction((tx) => completeAtenaMessage(tx, ownerId, checked, prepared.call, outcome, clock())),
        );
      },
      decideAtenaProposal(ownerId, scope, proposalId, decision) {
        return queue(async () => {
          authorize(ownerId);
          const checked = parseScope(scope);
          if (decision !== 'accept' && decision !== 'dismiss')
            throw new DomainError('VALIDATION_ERROR', 'Decisão inválida.');
          return database.transaction((tx) => decideAtenaProposal(tx, ownerId, checked, proposalId, decision, clock()));
        });
      },
      runHostedAuth(work) {
        return queue(() => database.transaction(work));
      },
      runLibraryFiles(work) {
        return queue(() => database.transaction(work));
      },
      getMutationAudit(ownerId, scope, after = 0, limit = 50) {
        return readTx(async (tx) => {
          authorize(ownerId);
          const checked = parseScope(scope);
          integer(after, 'Cursor');
          integer(limit, 'Limite', 1);
          if (limit > 100) throw new DomainError('VALIDATION_ERROR', 'Limite de auditoria inválido.');
          const rows = await tx.query<{
              operationId: string;
              targetType: string;
              entityId: string;
              commandType: string;
              eventType: string;
              revision: number;
              occurredAt: string | Date;
              source: 'user' | 'atena' | 'dot';
              actorId: string;
              projectId: string | null;
              beforeState: unknown;
              afterState: unknown;
            }>(
              `SELECT a.operation_id AS "operationId", a.target_type AS "targetType", r.entity_id AS "entityId",
                 r.command_type AS "commandType", e.event_type AS "eventType", r.revision, r.created_at AS "occurredAt",
                 r.source, r.actor_id AS "actorId", e.project_id AS "projectId", a.before_state AS "beforeState", a.after_state AS "afterState"
               FROM mutation_audit a
               JOIN command_receipts r ON r.owner_id = a.owner_id AND r.operation_id = a.operation_id
               JOIN domain_events e ON e.owner_id = a.owner_id AND e.operation_id = a.operation_id
               WHERE a.owner_id=$1 AND r.scope=$2 AND ($3::bigint = 0 OR r.revision < $3)
               ORDER BY r.revision DESC, a.operation_id DESC LIMIT $4`,
              [ownerId, checked, after, limit + 1],
            );
          const items = rows.rows.slice(0, limit).map((row) => {
            const sensitive = SENSITIVE_AUDIT_TARGETS.has(row.targetType);
            const meta = extractAuditMeta(row.beforeState, row.afterState, row.operationId);
            return {
              operationId: row.operationId,
              correlationId: meta.correlationId,
              targetType: row.targetType,
              entityId: row.entityId,
              commandType: row.commandType,
              eventType: row.eventType,
              revision: row.revision,
              beforeVersion: meta.beforeVersion,
              afterVersion: meta.afterVersion,
              occurredAt: iso(row.occurredAt),
              source: row.source,
              actorId: row.actorId,
              outcome: meta.outcome,
              projectId: row.projectId,
              changedFields: diffAudit(row.beforeState, row.afterState, sensitive),
              sensitive,
            };
          });
          return {
            items,
            nextCursor: rows.rows.length > limit ? items.at(-1)!.revision : null,
          };
        });
      },
      async readLocalSessions() {
        if (!localSessionsFile) return {};
        try {
          const raw = await readFile(localSessionsFile, 'utf8');
          const parsed = JSON.parse(raw) as Record<string, { csrfToken?: unknown; expiresAt?: unknown }>;
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
          const now = Date.now();
          const out: Record<string, { csrfToken: string; expiresAt: number }> = {};
          for (const [id, value] of Object.entries(parsed)) {
            if (!/^[A-Za-z0-9_-]{43}$/.test(id)) continue;
            if (typeof value?.csrfToken !== 'string' || typeof value?.expiresAt !== 'number') continue;
            if (value.expiresAt <= now) continue;
            out[id] = { csrfToken: value.csrfToken, expiresAt: value.expiresAt };
          }
          return out;
        } catch {
          return {};
        }
      },
      async persistLocalSessions(sessions) {
        if (!localSessionsFile) return;
        const now = Date.now();
        const live: Record<string, { csrfToken: string; expiresAt: number }> = {};
        for (const [id, value] of Object.entries(sessions))
          if (value.expiresAt > now) live[id] = value;
        const tmp = `${localSessionsFile}.tmp`;
        await writeFile(tmp, JSON.stringify(live), { mode: 0o600 });
        await rename(tmp, localSessionsFile);
      },
      close() {
        closing ??= (async () => {
          await tail;
          await Promise.allSettled([...pendingReads]);
          await database.close();
          await releaseLock();
        })();
        return closing;
      },
    };
    return api;
  } catch (error) {
    if (db) await db.close().catch(() => undefined);
    await releaseLock();
    throw error;
  }
}
