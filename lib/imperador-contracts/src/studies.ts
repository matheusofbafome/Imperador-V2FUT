import type { OperationSource, Scope } from './index';

export interface StudyEntity {
  id: string;
  scope: 'pessoal';
  version: number;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}
export interface StudyMaterialInput {
  subjectId: string;
  referenceId: string;
  course: string;
  module: string;
  pages: number[];
}
export interface StudyMaterial extends StudyEntity, StudyMaterialInput {
  referenceTitle: string;
}
export type StudyActivityStatus = 'unknown' | 'not_done' | 'partial' | 'done';
export type StudyActivityKind =
  'lesson' | 'reading' | 'exercise' | 'review' | 'assessment' | 'other';
export interface CurriculumActivityInput {
  id?: string;
  afterId?: string | null;
  title: string;
  kind: StudyActivityKind;
  pages: number[];
  referenceIds: string[];
  originalDate: string | null;
  /** EST-08: profundidade na hierarquia (0 = raiz; até 5). Ausente preserva o valor atual. */
  level?: number;
  /** EST-08: estimativa de estudo em minutos (1 a 1440); null limpa. Ausente preserva. */
  estimateMinutes?: number | null;
  /** EST-08: dependências pedagógicas opcionais (atividades do mesmo currículo, sem ciclos). */
  dependsOn?: string[];
  notes?: string;
}
export interface CurriculumActivity extends StudyEntity {
  curriculumId: string;
  position: number;
  title: string;
  kind: StudyActivityKind;
  pages: number[];
  referenceIds: string[];
  originalDate: string | null;
  level?: number;
  estimateMinutes?: number | null;
  dependsOn?: string[];
  notes?: string;
  sourceHash: string | null;
  status: StudyActivityStatus;
  completedPart: string;
  pendingPart: string;
  reportId: string | null;
  performedOn: string | null;
  planned: boolean;
}
export interface StudyCurriculumInput {
  subjectId: string;
  projectId: string | null;
  referenceId: string | null;
  title: string;
  sourceHash: string | null;
  activities: CurriculumActivityInput[];
}
export interface StudyCurriculum extends StudyEntity {
  subjectId: string;
  projectId: string | null;
  referenceId: string | null;
  title: string;
  sourceHash: string | null;
  contentRevision: number;
  activityCount: number;
  doneCount: number;
  partialCount: number;
  unplannedCount: number;
}
export interface StudyBlockInput {
  curriculumId: string;
  activityIds: string[];
  date: string;
  time: string | null;
  plannedMinutes: number | null;
  taskId: string | null;
}
export interface StudyBlock extends StudyEntity, StudyBlockInput {
  subjectId: string;
  status: 'planned' | 'cancelled';
  remainingMinutes: number | null;
  reservedMinutes: number | null;
  category?: StudyBlockCategory;
}
export interface StudyReport {
  id: string;
  curriculumId: string;
  activityIds: string[];
  status: Exclude<StudyActivityStatus, 'unknown'>;
  performedOn: string;
  completedPart: string;
  pendingPart: string;
  /** EST-16: páginas efetivamente estudadas neste relato. */
  pagesStudied?: number[];
  note: string;
  correctsReportId: string | null;
  source: OperationSource;
  createdAt: string;
}
export interface StudySessionInput {
  /** L1: null = tema livre (sessão sem matéria, sem Programa nem Currículo). */
  subjectId: string | null;
  taskId: string | null;
  blockId: string | null;
  referenceId: string | null;
  topic: string;
  /** Vínculos explícitos para estudo de atividade ainda sem bloco planejado. */
  curriculumId?: string | null;
  activityIds?: string[];
  pomodoro?: { focusMinutes: number; breakMinutes: number } | null;
}
export interface StudyTaskUpdate {
  taskId: string;
  expectedVersion: number;
  action: 'complete' | 'reopen' | 'progress';
  note: string;
  resolveChecklist?: boolean;
}
/** Resultado humano; sua gravação não cria tempo nem declara domínio. */
export interface StudyActivityReportInput {
  curriculumId: string;
  expectedVersion: number;
  activityIds: string[];
  status: Exclude<StudyActivityStatus, 'unknown'>;
  performedOn: string;
  completedPart: string;
  pendingPart: string;
  note: string;
  correctsReportId: string | null;
  pagesStudied?: number[];
  rescheduleOn?: string | null;
  taskUpdates?: StudyTaskUpdate[];
  sessionId?: string | null;
}
export interface StudySegment {
  id: string;
  startedAt: string;
  endedAt: string;
  seconds: number;
  measurement: 'measured' | 'confirmed';
  note: string;
}
export interface StudySession extends StudyEntity, StudySessionInput {
  curriculumId: string | null;
  /** EST-02: projeto vinculado na classificação (opcional). */
  projectId?: string | null;
  activityIds: string[];
  date: string;
  status: 'active' | 'paused' | 'recovery_required' | 'completed' | 'discarded';
  measurementMode: 'measured' | 'reported';
  source: OperationSource;
  measuredSeconds: number;
  confirmedSeconds: number;
  effectiveSeconds: number;
  startedAt: string | null;
  finishedAt: string | null;
  lastHeartbeatAt: string | null;
  recoveryFrom: string | null;
  recoveryTo: string | null;
  segments: StudySegment[];
  note: string;
  lastCorrectionId: string | null;
  pausedAt?: string | null;
  resumedAt?: string | null;
  /** Falha no resultado preserva a sessão medida; relato e tarefas são atômicos entre si. */
  outcome?: {
    status: 'recorded' | 'pending';
    reportId?: string;
    error?: { code: string; message: string };
    request?: StudyActivityReportInput;
  };
}
export interface StudySessionCorrection {
  id: string;
  sessionId: string;
  previousCorrectionId: string | null;
  previousSeconds: number;
  seconds: number;
  reason: string;
  source: OperationSource;
  createdAt: string;
}
export interface StudyEvaluationInput {
  sessionId?: string | null;
  responses?: import('./advanced-studies').StudyQuestionResponse[];
  preparation?: import('./advanced-studies').StudyExamPreparation;
  subjectId: string;
  curriculumId: string | null;
  referenceId: string | null;
  title: string;
  performedOn: string;
  result: string;
  evidence: string;
  score: number | null;
  maxScore: number | null;
  reviewTopics: string;
  /** EST-25: `planned` = prova futura (sem resultado); `done` (padrão) = avaliação realizada. */
  phase?: 'planned' | 'done';
  kind?: 'exam' | 'mock' | 'quiz';
  topicWeights?: Array<{ topic: string; weight: number }>;
  targetScore?: number | null;
  questions?: number | null;
  correct?: number | null;
  difficulties?: string;
}
export interface StudyEvaluation extends StudyEntity, StudyEvaluationInput {}
export interface StoredFsrsState {
  algorithm: 'FSRS-7';
  packageVersion: '6.0.1';
  config: Record<string, unknown>;
  card: Record<string, unknown>;
  dueAt: string;
  lastReviewAt: string | null;
}
export interface StudyReviewInput {
  /** One review per question can coexist with the evaluation summary review. */
  questionId?: string | null;
  /** EST-02: cartão avulso e cartões de sessão de tema livre podem não ter matéria (null). */
  subjectId: string | null;
  referenceId: string | null;
  sessionId: string | null;
  evaluationId: string | null;
  mode: 'manual' | 'fsrs';
  title: string;
  prompt: string;
  answer: string;
  plannedDate: string;
  /** EST-22: tipo do cartão (padrão: pergunta e resposta). Lacunas usam {{c1::texto}} na pergunta. */
  cardType?: StudyCardType;
  /** EST-22: atividade de origem; várias revisões independentes podem apontar para a mesma. */
  activityId?: string | null;
  tags?: string[];
  /** EST-22: sugestões de IA entram como `ai_suggestion` e ficam não validadas até a pessoa confirmar. */
  origin?: 'manual' | 'ai_suggestion' | 'import';
}
export type StudyCardType = 'qa' | 'definition' | 'cloze' | 'concept';
export interface StudyReviewContentEdit {
  at: string;
  kind: 'typo' | 'complement' | 'presentation';
  prompt: string;
  answer: string;
}
/** EST-20: prévia do próximo intervalo por nota (FSRS), sem avançar o cartão. */
export interface StudyReviewInterval {
  rating: 1 | 2 | 3 | 4;
  dueAt: string;
  intervalDays: number;
}
export interface StudyReview extends StudyEntity, StudyReviewInput {
  eligibility?: {
    canReview: boolean;
    reason: string | null;
    message: string | null;
    serverNow: string;
    today: string;
    timezone: string;
  };
  /** F2: presente quando a revisão foi gerada a partir de uma atividade estudada. */
  activityId?: string | null;
  curriculumId?: string | null;
  /** EST-22: false em sugestões de IA até a confirmação humana. */
  validated?: boolean;
  /** EST-23: edições que preservaram o histórico (conteúdo anterior guardado). */
  contentEdits?: StudyReviewContentEdit[];
  /** EST-20: prévia do próximo intervalo por nota (somente na leitura de um cartão ativo FSRS). */
  nextIntervals?: StudyReviewInterval[];
  status: 'active' | 'suspended' | 'closed';
  fsrs: StoredFsrsState | null;
  dueAt: string;
  repetitions: number;
}
export interface StudyReviewLog {
  id: string;
  reviewId: string;
  rating: 1 | 2 | 3 | 4 | null;
  response: string;
  reviewedAt: string;
  before: StudyReview;
  after: StudyReview;
  source: OperationSource;
  algorithmLog?: Record<string, unknown>;
}
/** EST-11: fixo não é movido por replanejamento nem pelo planejador; flexível pode ser remanejado; ausente = flexível. */
export type StudyBlockCategory = 'fixed' | 'flexible';
export interface StudyReplanMove {
  activityIds: string[];
  date: string;
  time: string | null;
  minutes: number | null;
  category?: StudyBlockCategory;
}
export interface StudyReplanRequest {
  curriculumId: string;
  expectedVersion: number;
  moves: StudyReplanMove[];
}
export interface StudyContentRequest {
  curriculumId: string;
  expectedVersion: number;
  sourceHash: string | null;
  activities: CurriculumActivityInput[];
  removeIds: string[];
  /** EST-10: arquiva (sai das listas e do plano) preservando relatos, sessões e histórico. */
  archiveIds?: string[];
}
/** F2: atividade lida de uma nova versão do currículo (uma por linha). null = não informado. */
export interface StudyOutlineItem {
  title: string;
  kind: StudyActivityKind | null;
  pages: number[] | null;
  /** EST-08/09: nível inferido de numeração, recuo ou título Markdown (0 = raiz). */
  level?: number;
}
/** F2: diferença entre a versão atual e a nova versão importada. Protegidos não podem ser alterados. */
export interface StudyImportEntry {
  key: string;
  /** G3: renamed = atividade existente com título novo (similaridade + posição/tipo); exige confirmação. */
  action: 'unchanged' | 'changed' | 'added' | 'removed' | 'renamed';
  activityId: string | null;
  protected: boolean;
  reason: string | null;
  before: { title: string; kind: StudyActivityKind; pages: number[]; status: StudyActivityStatus } | null;
  after: { title: string; kind: StudyActivityKind; pages: number[] } | null;
  /** Pronto para studyCurriculum.content quando selecionado (changed/added). */
  activity: CurriculumActivityInput | null;
}
export interface StudyPreview {
  kind: 'replan' | 'content' | 'import';
  curriculumId: string;
  revision: number;
  fingerprint: string;
  changes: Array<{ id: string; before: unknown; after: unknown; reason?: string }>;
  warnings: string[];
  newEndDate: string | null;
  /** F2: somente em kind=import. */
  entries?: StudyImportEntry[];
  curriculumVersion?: number;
}
export interface StudyReplanBatch {
  id: string;
  curriculumId: string;
  createdAt: string;
  undoneAt: string | null;
  version: number;
  before: StudyBlock[];
  after: StudyBlock[];
  curriculumVersion: number;
}
export type StudiesCollection =
  | 'paths'
  | 'materials'
  | 'curricula'
  | 'activities'
  | 'blocks'
  | 'reports'
  | 'sessions'
  | 'session-corrections'
  | 'evaluations'
  | 'reviews'
  | 'review-logs'
  | 'replans';
export interface StudiesQuery {
  outcomeStatus?: 'pending' | 'recorded';
  collection: StudiesCollection | 'overview' | 'advanced';
  id?: string;
  subjectId?: string;
  curriculumId?: string;
  sessionId?: string;
  reviewId?: string;
  referenceId?: string;
  status?: string;
  search?: string;
  course?: string;
  module?: string;
  from?: string;
  to?: string;
  /** Revisões: `now` filtra pelo vencimento real (dueAt <= agora), não pela data planejada. */
  due?: 'now' | 'later';
  archived: 'active' | 'archived' | 'all';
  pageSize: number;
  cursor: string | null;
}
export interface StudyPage<T> {
  items: T[];
  total: number;
  nextCursor: string | null;
  revision: number;
}
export interface StudyOverview {
  serverNow?: string;
  today?: string;
  timezoneEffective?: string;
  revision: number;
  activeSession: StudySession | null;
  materials: number;
  curricula: number;
  activities: number;
  doneActivities: number;
  partialActivities: number;
  measuredSeconds: number;
  confirmedSeconds: number;
  correctedSeconds: number;
  completedSessions: number;
  dueReviews: number;
  /** EST-26: indicadores separados; nenhum deles afirma domínio do conteúdo. */
  indicators?: StudyIndicators;
  /** EST-21: preferências de revisão e carga/previsão da fila. */
  settings?: StudySettings;
  /** EST-01: progresso e carga restante por matéria. */
  subjectProgress?: StudySubjectProgress[];
  reviewLoad?: StudyReviewLoad;
  /** EST-12: sugestão do que cabe nos próximos dias (não confirmada). */
  plan?: StudyPlanProposal;
  /** EST-01: "onde parei" — última sessão concluída (null se nunca houve). */
  lastSession?: { id: string; subjectId: string; subjectName: string; topic: string; date: string } | null;
  /** EST-19: cartões já vencidos pelo algoritmo, mas apresentados em outro dia pela política de descanso. */
  deferredReviews?: number;
  /** EST-20: próximo vencimento exato (dueAt) de um cartão ativo ainda não vencido; null se não houver. */
  nextReviewAt?: string | null;
  /** L1 — o que está previsto para Hoje e Amanhã (fuso e descanso da política salva). */
  agenda?: StudyAgenda;
  /** L1 — colisões de horário com reservas de estudo: aviso informativo, nunca bloqueio. */
  scheduleWarnings?: StudyScheduleWarning[];
}
/** EST-21: configuração de revisão espaçada; grupos sobrepõem o padrão para as matérias listadas. */
export interface StudySettingsGroup {
  id: string;
  name: string;
  desiredRetention: number;
  newCardsPerDay: number;
  subjectIds: string[];
}
export interface StudySettings {
  desiredRetention: number;
  newCardsPerDay: number;
  maxReviewsPerDay: number | null;
  groups: StudySettingsGroup[];
  version: number;
}
export interface StudySubjectProgress {
  subjectId: string;
  name: string;
  activities: number;
  done: number;
  /** Soma das estimativas das atividades não concluídas; atividades sem estimativa não entram. */
  remainingMinutes: number;
  unestimated: number;
}
export interface StudyReviewLoad {
  newDueNow: number;
  reviewsDueNow: number;
  newStudiedToday: number;
  reviewsDoneToday: number;
  /** Cartões previstos por dia nos próximos 14 dias. */
  forecast: Array<{ date: string; count: number }>;
}
export interface StudyIndicators {
  plannedEvaluations: number;
  nextEvaluationOn: string | null;
  doneEvaluations: number;
  /** Média de score/máximo das avaliações realizadas com nota (0-100), ou null. */
  averageScorePercent: number | null;
  questions: number;
  correct: number;
  reviewsAnswered30d: number;
  reviewsAgain30d: number;
  remainingActivities: number;
}
export interface StudyAgendaItem {
  kind: 'session' | 'review' | 'block' | 'plan';
  id: string;
  subjectId: string | null;
  subjectName: string;
  title: string;
  time: string | null;
  minutes: number | null;
  blockId: string | null;
  sessionId: string | null;
  reviewId: string | null;
  /** L1: tarefa agendada associada (program-generated ou vinculada à matéria); null quando projetada. */
  taskId: string | null;
  /** L1: programa que originou a sessão prevista, quando ainda não virou tarefa. */
  programId: string | null;
}
export interface StudyAgendaDay {
  date: string;
  restDay: boolean;
  items: StudyAgendaItem[];
}
export interface StudyAgenda {
  today: StudyAgendaDay;
  tomorrow: StudyAgendaDay;
  /** EST-01: hoje e os 6 dias seguintes (revisões futuras só no dia planejado). */
  week?: StudyAgendaDay[];
}
export interface StudyScheduleWarning {
  kind: 'study' | 'task' | 'program' | 'projected';
  date: string;
  message: string;
}
export type StudiesRecord =
  | import('./advanced-studies').StudyPath
  | StudyMaterial
  | StudyCurriculum
  | CurriculumActivity
  | StudyBlock
  | StudyReport
  | StudySession
  | StudySessionCorrection
  | StudyEvaluation
  | StudyReview
  | StudyReviewLog
  | StudyReplanBatch;
export type StudiesResult = StudyOverview | StudyPage<StudiesRecord> | import('./advanced-studies').AdvancedStudiesOverview;
type Base = { scope: Scope };
type Version = Base & { id: string; expectedVersion: number };
export type StudiesCommand =
  | (Base & StudyMaterialInput & { type: 'studyMaterial.create' })
  | (Version & StudyMaterialInput & { type: 'studyMaterial.update' })
  | (Version & { type: 'studyMaterial.archive' | 'studyMaterial.restore' | 'studyMaterial.delete' })
  | (Base & StudyCurriculumInput & { type: 'studyCurriculum.create' })
  | (Version & { type: 'studyCurriculum.update'; title: string; projectId: string | null })
  | (Version & {
      type: 'studyCurriculum.archive' | 'studyCurriculum.restore';
    })
  | (Version & {
      type: 'studyCurriculum.delete';
      cascade?: boolean;
    })
  | (Version & {
      type: 'studyActivity.delete';
      cascade?: boolean;
    })
  | (Base &
      StudyContentRequest & {
        type: 'studyCurriculum.content';
        fingerprint: string;
        expectedRevision: number;
      })
  | (Base &
      StudyReplanRequest & {
        type: 'studyCurriculum.replan';
        fingerprint: string;
        expectedRevision: number;
      })
  | (Version & { type: 'studyCurriculum.undo' })
  | (Base & StudyActivityReportInput & { type: 'studyActivity.report' })
  /** Cronograma na matéria: cria (ou agenda) uma atividade e gera a tarefa vinculada. Projeto/programa opcionais. */
  | (Base & {
      type: 'studyActivity.schedule';
      subjectId: string;
      /** null = cria nova atividade com `title`/`kind`; senão agenda a atividade existente. */
      activityId: string | null;
      title: string;
      kind: StudyActivityKind;
      date: string;
      time: string | null;
      minutes: number | null;
      notes?: string;
    })
  | (Base & StudySessionInput & { type: 'studySession.start' })
  | (Base &
      StudySessionInput & {
        type: 'studySession.record';
        date: string;
        seconds: number;
        note: string;
      })
  | (Version & {
      type:
        | 'studySession.heartbeat'
        | 'studySession.pause'
        | 'studySession.resume'
        | 'studySession.recover'
        | 'studySession.discard';
    })
  | (Version & { type: 'studySession.confirmRecovery'; seconds: number; note: string })
  | (Version & { type: 'studySession.finish'; note: string; outcome?: StudyActivityReportInput })
  /** EST-02: classifica depois (matéria, tópico, tarefa, fonte) sem alterar o tempo registrado. */
  | (Version & {
      type: 'studySession.classify';
      subjectId: string | null;
      topic: string;
      taskId: string | null;
      referenceId: string | null;
      /** Ausente = preserva o vínculo atual; null = remove. */
      curriculumId?: string | null;
      projectId?: string | null;
    })
  | (Version & {
      type: 'studySession.correct';
      seconds: number;
      reason: string;
      previousCorrectionId: string | null;
    })
  | (Base & StudyEvaluationInput & { type: 'studyEvaluation.create' })
  | (Version & StudyEvaluationInput & { type: 'studyEvaluation.update' })
  | (Version & { type: 'studyEvaluation.archive' | 'studyEvaluation.restore' })
  | (Base & StudyReviewInput & { type: 'studyReview.create' })
  | (Version & {
      type: 'studyReview.update';
      title: string;
      prompt: string;
      answer: string;
      plannedDate: string;
    })
  | (Version & { type: 'studyReview.state'; status: 'active' | 'suspended' | 'closed' })
  | (Version & { type: 'studyReview.archive' | 'studyReview.restore' })
  | (Base & {
      type: 'studyReview.generate';
      /** null só com sessionId de uma sessão sem matéria. */
      subjectId: string | null;
      sessionId: string | null;
      activityIds: string[];
      plannedDate: string;
    })
  | (Version & {
      type: 'studyReview.record';
      rating: 1 | 2 | 3 | 4 | null;
      response: string;
      reviewedAt: string;
      nextDate: string | null;
    })
  | (Base & {
      type: 'studySettings.save';
      desiredRetention: number;
      newCardsPerDay: number;
      maxReviewsPerDay: number | null;
      groups: StudySettingsGroup[];
    });
export type StudiesEvent =
  | 'studySettings.saved'
  | 'studyMaterial.created'
  | 'studyMaterial.updated'
  | 'studyMaterial.archived'
  | 'studyMaterial.restored'
  | 'studyMaterial.deleted'
  | 'studyCurriculum.created'
  | 'studyCurriculum.updated'
  | 'studyCurriculum.archived'
  | 'studyCurriculum.restored'
  | 'studyCurriculum.deleted'
  | 'studyCurriculum.content_updated'
  | 'studyCurriculum.replanned'
  | 'studyCurriculum.undone'
  | 'studyActivity.reported'
  | 'studyActivity.scheduled'
  | 'studyActivity.deleted'
  | 'studySession.started'
  | 'studySession.recorded'
  | 'studySession.heartbeat'
  | 'studySession.paused'
  | 'studySession.resumed'
  | 'studySession.recovered'
  | 'studySession.recovery_confirmed'
  | 'studySession.finished'
  | 'studySession.discarded'
  | 'studySession.corrected'
  | 'studySession.classified'
  | 'studyEvaluation.created'
  | 'studyEvaluation.updated'
  | 'studyEvaluation.archived'
  | 'studyEvaluation.restored'
  | 'studyReview.created'
  | 'studyReview.updated'
  | 'studyReview.state_changed'
  | 'studyReview.archived'
  | 'studyReview.restored'
  | 'studyReview.recorded'
  | 'studyReview.generated';
/** F2: resultado de studyReview.generate (receipt.after). */
export interface StudyReviewGeneration {
  created: StudyReview[];
  skipped: Array<{ activityId: string; title: string; reason: string }>;
}
/** EST-12: proposta determinística. Nunca é um compromisso confirmado nem altera prazos externos. */
export interface StudyPlanSuggestion {
  activityId: string;
  curriculumId: string;
  subjectId: string;
  title: string;
  minutes: number;
  /** true quando a atividade foi dividida e esta é só uma parte. */
  partial: boolean;
}
export interface StudyPlanDay {
  date: string;
  restDay: boolean;
  /** Minutos de estudo declarados no cronograma semanal das matérias para o dia da semana. */
  capacityMinutes: number;
  /** Minutos já comprometidos por sessões, blocos e práticas do dia. */
  committedMinutes: number;
  freeMinutes: number;
  suggestions: StudyPlanSuggestion[];
}
export type StudyPlanReason = 'no_estimate' | 'blocked_dependency' | 'no_capacity';
export interface StudyPlanUnplaced {
  activityId: string;
  subjectId: string;
  title: string;
  reason: StudyPlanReason;
  /** Minutos que ficaram sem lugar no horizonte (só para no_capacity). */
  minutes: number | null;
}
export interface StudyPlanExam {
  evaluationId: string;
  subjectId: string;
  title: string;
  date: string;
  /** Soma das estimativas das atividades pendentes da matéria (só as que têm estimativa). */
  remainingMinutes: number;
  /** Atividades pendentes sem estimativa: a carga real pode ser maior. */
  unestimatedActivities: number;
  /** Capacidade declarada até a prova, descontados blocos já programados. */
  availableMinutes: number;
  enough: boolean | null;
  shortageMinutes: number;
}
export interface StudyPlanProposal {
  horizonDays: number;
  days: StudyPlanDay[];
  unplaced: StudyPlanUnplaced[];
  shortageMinutes: number;
  exams: StudyPlanExam[];
}
