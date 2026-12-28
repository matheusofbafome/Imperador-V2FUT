import type {
  CurriculumActivityInput,
  StudiesCommand,
  StudiesQuery,
  StudyContentRequest,
  StudyCurriculumInput,
  StudyEvaluationInput,
  StudyMaterialInput,
  StudyReplanRequest,
  StudyReviewInput,
  StudySessionInput,
  StudyActivityKind,
  StudyOutlineItem,
} from '../../imperador-contracts/src/studies';
import { DomainError, integer, parseId, parseScope, record, text } from './index';
import { requiredDueDate } from './followups';
import { parseCivilDate } from './task-planning';
import { parseTaskTime } from './task-depth';
import { parseQuestionResponses, parseExamPreparation } from './advanced-studies';

const fail = (message: string): never => {
  throw new DomainError('VALIDATION_ERROR', message);
};
export const studiesCommandTypes = [
  'studyMaterial.create',
  'studyMaterial.update',
  'studyMaterial.archive',
  'studyMaterial.restore',
  'studyMaterial.delete',
  'studyCurriculum.create',
  'studyCurriculum.update',
  'studyCurriculum.archive',
  'studyCurriculum.restore',
  'studyCurriculum.delete',
  'studyCurriculum.content',
  'studyCurriculum.replan',
  'studyCurriculum.undo',
  'studyActivity.report',
  'studyActivity.schedule',
  'studyActivity.delete',
  'studySession.start',
  'studySession.record',
  'studySession.heartbeat',
  'studySession.pause',
  'studySession.resume',
  'studySession.recover',
  'studySession.discard',
  'studySession.confirmRecovery',
  'studySession.finish',
  'studySession.correct',
  'studySession.classify',
  'studyEvaluation.create',
  'studyEvaluation.update',
  'studyEvaluation.archive',
  'studyEvaluation.restore',
  'studyReview.create',
  'studyReview.update',
  'studyReview.state',
  'studyReview.archive',
  'studyReview.restore',
  'studyReview.record',
  'studyReview.generate',
  'studySettings.save',
] as const;
export function isStudies(value: { type: string }): value is StudiesCommand {
  return (studiesCommandTypes as readonly string[]).includes(value.type);
}
const nullableId = (value: unknown) => (value == null ? null : parseId(value));
const ids = (value: unknown, min = 0, max = 2000): string[] => {
  if (!Array.isArray(value) || value.length < min || value.length > max)
    return fail('Selecione uma quantidade válida de registros.');
  const found = value.map((v) => parseId(v));
  if (new Set(found).size !== found.length) fail('Não repita o mesmo registro.');
  return found;
};
const pages = (value: unknown): number[] => {
  if (!Array.isArray(value) || value.length > 100) return fail('Informe até 100 páginas.');
  const result = value.map((v) => integer(v, 'Página', 1));
  if (result.some((v) => v > 100000) || new Set(result).size !== result.length)
    fail('Páginas repetidas ou inválidas.');
  return result;
};
export const studySearchKey = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('pt')
    .trim();
/** Similaridade de Dice por bigramas (0 a 1) sobre a chave de busca sem acentos/caixa; determinística, sem IA. */
export function studyTextSimilarity(a: string, b: string): number {
  const grams = (value: string) => {
    const text = ` ${studySearchKey(value).replace(/\s+/g, ' ')} `,
      list: string[] = [];
    for (let i = 0; i < text.length - 1; i++) list.push(text.slice(i, i + 2));
    return list;
  };
  const left = grams(a),
    right = grams(b);
  if (!left.length || !right.length) return 0;
  const pool = new Map<string, number>();
  for (const gram of right) pool.set(gram, (pool.get(gram) ?? 0) + 1);
  let common = 0;
  for (const gram of left) {
    const count = pool.get(gram) ?? 0;
    if (count) {
      common++;
      pool.set(gram, count - 1);
    }
  }
  return (2 * common) / (left.length + right.length);
}
const sourceHash = (value: unknown): string | null =>
  value === null
    ? null
    : typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
      ? value
      : fail('Hash de origem inválido. Ausência deve ser null.');
export function parseStudyMaterialInput(value: unknown): StudyMaterialInput {
  const r = record(value, ['subjectId', 'referenceId'], ['course', 'module', 'pages']);
  return {
    subjectId: parseId(r.subjectId),
    referenceId: parseId(r.referenceId),
    course: text(r.course ?? '', 'Curso', 140, false),
    module: text(r.module ?? '', 'Módulo', 140, false),
    pages: pages(r.pages ?? []),
  };
}
export function parseCurriculumActivityInput(value: unknown): CurriculumActivityInput {
  const r = record(
    value,
    ['title', 'kind'],
    ['id', 'afterId', 'pages', 'referenceIds', 'originalDate', 'level', 'estimateMinutes', 'dependsOn', 'notes'],
  );
  const level = r.level === undefined ? undefined : integer(r.level, 'Nível', 0);
  if (level !== undefined && level > 5) fail('Use até 6 níveis de hierarquia.');
  const estimateMinutes =
    r.estimateMinutes === undefined || r.estimateMinutes === null
      ? r.estimateMinutes
      : integer(r.estimateMinutes, 'Estimativa', 1);
  if (typeof estimateMinutes === 'number' && estimateMinutes > 1440) fail('A estimativa aceita até 1.440 minutos.');
  const dependsOn = r.dependsOn === undefined ? undefined : ids(r.dependsOn, 0, 20);
  if (!['lesson', 'reading', 'exercise', 'review', 'assessment', 'other'].includes(String(r.kind)))
    fail('Tipo de atividade inválido.');
  return {
    ...(r.id === undefined ? {} : { id: parseId(r.id) }),
    ...(r.afterId === undefined ? {} : { afterId: nullableId(r.afterId) }),
    title: text(r.title, 'Atividade', 500, true),
    kind: r.kind as CurriculumActivityInput['kind'],
    pages: pages(r.pages ?? []),
    referenceIds: ids(r.referenceIds ?? [], 0, 50),
    originalDate: parseCivilDate(r.originalDate ?? null),
    ...(level !== undefined ? { level } : {}),
    ...(estimateMinutes !== undefined ? { estimateMinutes: estimateMinutes as number | null } : {}),
    ...(dependsOn ? { dependsOn } : {}),
    ...(r.notes !== undefined ? { notes: text(r.notes, 'Notas', 2000, false) } : {}),
  };
}
function activities(value: unknown) {
  if (!Array.isArray(value) || value.length > 2000)
    return fail('Edite até 2.000 atividades por confirmação.');
  const result = value.map(parseCurriculumActivityInput),
    known = result.flatMap((x) => (x.id ? [x.id] : []));
  if (new Set(known).size !== known.length) fail('Atividades repetidas.');
  return result;
}
export function parseStudyCurriculumInput(value: unknown): StudyCurriculumInput {
  const r = record(
    value,
    ['subjectId', 'title'],
    ['projectId', 'referenceId', 'sourceHash', 'activities'],
  );
  return {
    subjectId: parseId(r.subjectId),
    projectId: nullableId(r.projectId),
    referenceId: nullableId(r.referenceId),
    title: text(r.title, 'Currículo', 200, true),
    sourceHash: sourceHash(r.sourceHash ?? null),
    activities: activities(r.activities ?? []),
  };
}
export function parseStudySessionInput(value: unknown): StudySessionInput {
  const r = record(value, ['subjectId', 'topic'], ['taskId', 'blockId', 'referenceId', 'curriculumId', 'activityIds', 'pomodoro']);
  const subjectId = r.subjectId === null || r.subjectId === '' ? null : parseId(r.subjectId),
    taskId = nullableId(r.taskId),
    blockId = nullableId(r.blockId);
  // L1: uma sessão de estudo livre dispensa matéria, mas tarefa/bloco exigem a matéria para ancorar o vínculo.
  if (!subjectId && (taskId || blockId || r.curriculumId || (Array.isArray(r.activityIds) && r.activityIds.length)))
    fail('Escolha uma matéria para vincular a tarefa ou o bloco.');
  let pomodoro: StudySessionInput['pomodoro'];
  if (r.pomodoro != null) {
    const config = record(r.pomodoro, ['focusMinutes', 'breakMinutes']);
    const focusMinutes = integer(config.focusMinutes, 'Minutos de foco', 1);
    const breakMinutes = integer(config.breakMinutes, 'Minutos de pausa', 1);
    if (focusMinutes > 240 || breakMinutes > 120) fail('Revise a duração do ciclo de estudo.');
    pomodoro = { focusMinutes, breakMinutes };
  }
  return {
    subjectId,
    taskId,
    blockId,
    referenceId: nullableId(r.referenceId),
    topic: text(r.topic, 'Tópico', 200, true),
    ...(r.curriculumId !== undefined ? { curriculumId: nullableId(r.curriculumId) } : {}),
    ...(r.activityIds !== undefined ? { activityIds: ids(r.activityIds) } : {}),
    ...(r.pomodoro !== undefined ? { pomodoro: pomodoro ?? null } : {}),
  };
}
export function parseStudyEvaluationInput(value: unknown): StudyEvaluationInput {
  const r = record(
    value,
    ['subjectId', 'title', 'performedOn', 'result'],
    ['curriculumId', 'referenceId', 'evidence', 'score', 'maxScore', 'reviewTopics', 'phase', 'kind', 'topicWeights', 'targetScore', 'questions', 'correct', 'difficulties', 'sessionId', 'responses', 'preparation'],
  );
  const phase = r.phase === undefined ? 'done' : String(r.phase);
  if (phase !== 'planned' && phase !== 'done') fail('Fase da avaliação inválida.');
  if (r.kind !== undefined && !['exam', 'mock', 'quiz'].includes(String(r.kind)))
    fail('Tipo de avaliação inválido.');
  const count = (value: unknown, label: string) => {
    if (value === undefined || value === null) return null;
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 100000)
      return fail(`${label} deve ser um inteiro não negativo.`);
    return value;
  };
  let questions = count(r.questions, 'Questões'),
    correct = count(r.correct, 'Acertos');
  const responses=parseQuestionResponses(r.responses),preparation=parseExamPreparation(r.preparation);
  if(responses?.length){
    const graded=responses.filter(q=>q.correct!==null),right=graded.filter(q=>q.correct).length;
    if(questions!==null&&(questions!==graded.length||correct!==right))fail('Os totais devem corresponder às questões corrigidas.');
    questions=graded.length||null;correct=graded.length?right:null;
    if(phase==='planned'&&responses.some(q=>q.correct!==null||q.answer.trim()))fail('Uma prova futura ainda não tem respostas nem correções.');
  }
  if ((questions === null) !== (correct === null)) fail('Informe questões e acertos juntos.');
  if (questions !== null && correct! > questions) fail('Acertos não podem exceder as questões.');
  if (phase === 'planned' && (r.score != null || r.maxScore != null || questions !== null))
    fail('Uma prova futura ainda não tem nota, questões nem acertos.');
  let topicWeights: Array<{ topic: string; weight: number }> | undefined;
  if (r.topicWeights !== undefined) {
    if (!Array.isArray(r.topicWeights) || r.topicWeights.length > 50) fail('Use até 50 tópicos com peso.');
    topicWeights = (r.topicWeights as unknown[]).map((entry) => {
      const t = record(entry, ['topic', 'weight']);
      if (typeof t.weight !== 'number' || !Number.isFinite(t.weight) || t.weight <= 0 || t.weight > 1000)
        return fail('O peso do tópico deve ser positivo.');
      return { topic: text(t.topic, 'Tópico', 200, true), weight: t.weight };
    });
  }
  const targetScore = r.targetScore ?? null;
  if (targetScore !== null && (typeof targetScore !== 'number' || !Number.isFinite(targetScore) || targetScore < 0 || targetScore > 1000000))
    fail('Meta de desempenho inválida.');
  const score = r.score ?? null,
    maxScore = r.maxScore ?? null;
  if (!(
    (score === null && maxScore === null) ||
    (typeof score === 'number' &&
      Number.isFinite(score) &&
      typeof maxScore === 'number' &&
      Number.isFinite(maxScore) &&
      score >= 0 &&
      maxScore > 0 &&
      score <= maxScore &&
      maxScore <= 1000000)
  ))
    fail('Informe nota e máximo juntos; zero é uma nota válida.');
  return {
    subjectId: parseId(r.subjectId),
    curriculumId: nullableId(r.curriculumId),
    referenceId: nullableId(r.referenceId),
    title: text(r.title, 'Avaliação', 200, true),
    performedOn: requiredDueDate(r.performedOn),
    // Prova futura ainda não tem resultado; a realizada exige o resultado observado.
    result: text(phase === 'planned' ? (r.result ?? '') : r.result, 'Resultado observado', 4000, phase === 'done'),
    evidence: text(r.evidence ?? '', 'Evidência', 2000, false),
    score: score as number | null,
    maxScore: maxScore as number | null,
    reviewTopics: text(r.reviewTopics ?? '', 'Tópicos de revisão', 2000, false),
    ...(r.sessionId!==undefined?{sessionId:nullableId(r.sessionId)}:{}),
    ...(responses!==undefined?{responses}:{}),
    ...(preparation?{preparation}:{}),
    ...(phase === 'planned' ? { phase: 'planned' as const } : {}),
    ...(r.kind ? { kind: r.kind as 'exam' | 'mock' | 'quiz' } : {}),
    ...(topicWeights ? { topicWeights } : {}),
    ...(targetScore !== null ? { targetScore: targetScore as number } : {}),
    ...(questions !== null ? { questions, correct } : {}),
    ...(r.difficulties ? { difficulties: text(r.difficulties, 'Dificuldades', 2000, false) } : {}),
  };
}
export function parseStudyReviewInput(value: unknown): StudyReviewInput {
  const r = record(
    value,
    ['subjectId', 'mode', 'title', 'plannedDate'],
    ['referenceId', 'sessionId', 'evaluationId', 'prompt', 'answer', 'cardType', 'activityId', 'tags', 'origin', 'questionId'],
  );
  if (r.mode !== 'manual' && r.mode !== 'fsrs') fail('Escolha revisão manual ou FSRS.');
  const cardType = r.cardType === undefined ? undefined : String(r.cardType);
  if (cardType !== undefined && !['qa', 'definition', 'cloze', 'concept'].includes(cardType))
    fail('Tipo de cartão inválido.');
  const origin = r.origin === undefined ? undefined : String(r.origin);
  if (origin !== undefined && !['manual', 'ai_suggestion', 'import'].includes(origin))
    fail('Origem do cartão inválida.');
  const prompt = text(r.prompt ?? '', 'Pergunta', 4000, false);
  if (cardType === 'cloze' && !/\{\{(?:c\d+::)?[^{}]+\}\}/.test(prompt))
    fail('Cartão de lacunas: marque o trecho oculto como {{c1::texto}}.');
  const answer = text(r.answer ?? '', 'Resposta de referência', 8000, false);
  // EST-22: cartão FSRS precisa de algo a recordar (pergunta OU conteúdo); a revisão manual pode ser só um lembrete com título.
  if (r.mode === 'fsrs' && !prompt.trim() && !answer.trim())
    fail('Cartão FSRS: preencha a pergunta ou o conteúdo (resposta).');
  let tags: string[] | undefined;
  if (r.tags !== undefined) {
    if (!Array.isArray(r.tags) || r.tags.length > 20) fail('Use até 20 etiquetas.');
    tags = [...new Set((r.tags as unknown[]).map((tag) => text(tag, 'Etiqueta', 40, true)))];
  }
  return {
    ...(cardType ? { cardType: cardType as StudyReviewInput['cardType'] } : {}),
    ...(r.activityId !== undefined ? { activityId: nullableId(r.activityId) } : {}),
    ...(tags ? { tags } : {}),
    ...(origin ? { origin: origin as StudyReviewInput['origin'] } : {}),
    subjectId: nullableId(r.subjectId),
    referenceId: nullableId(r.referenceId),
    sessionId: nullableId(r.sessionId),
    evaluationId: nullableId(r.evaluationId),
    ...(r.questionId!==undefined?{questionId:nullableId(r.questionId)}:{}),
    mode: r.mode as 'manual' | 'fsrs',
    title: text(r.title, 'Revisão', 200, true),
    prompt,
    answer,
    plannedDate: requiredDueDate(r.plannedDate),
  };
}
export function parseStudyReplanRequest(value: unknown): StudyReplanRequest {
  const r = record(value, ['curriculumId', 'expectedVersion', 'moves']);
  if (!Array.isArray(r.moves) || !r.moves.length || r.moves.length > 500)
    fail('Escolha de 1 a 500 blocos por replanejamento.');
  const moves = (r.moves as unknown[]).map((value) => {
    const m = record(value, ['activityIds', 'date', 'time', 'minutes'], ['category']);
    if (m.category !== undefined && m.category !== 'fixed' && m.category !== 'flexible')
      fail('Categoria do bloco inválida.');
    const minutes = m.minutes === null ? null : integer(m.minutes, 'Minutos planejados', 1),
      time = parseTaskTime(m.time);
    if ((minutes !== null && minutes > 1440) || (time && minutes === null))
      fail('Um horário exige duração conhecida.');
    if (time && minutes !== null) {
      const [h, min] = time.split(':').map(Number);
      if (h * 60 + min + minutes > 1440) fail('O bloco não pode atravessar a meia-noite.');
    }
    return {
      activityIds: ids(m.activityIds, 1),
      date: requiredDueDate(m.date),
      time,
      minutes,
      ...(m.category ? { category: m.category as 'fixed' | 'flexible' } : {}),
    };
  });
  const selected = moves.flatMap((x) => x.activityIds);
  if (new Set(selected).size !== selected.length) fail('Uma atividade só pode ocupar um bloco.');
  return {
    curriculumId: parseId(r.curriculumId),
    expectedVersion: integer(r.expectedVersion, 'Versão', 1),
    moves,
  };
}
export function parseStudyContentRequest(value: unknown): StudyContentRequest {
  const r = record(
    value,
    ['curriculumId', 'expectedVersion', 'sourceHash', 'activities'],
    ['removeIds', 'archiveIds'],
  );
  const archiveIds = ids(r.archiveIds ?? []);
  return {
    curriculumId: parseId(r.curriculumId),
    expectedVersion: integer(r.expectedVersion, 'Versão', 1),
    sourceHash: sourceHash(r.sourceHash),
    activities: activities(r.activities),
    removeIds: ids(r.removeIds ?? []),
    ...(archiveIds.length ? { archiveIds } : {}),
  };
}
export type StudyPreviewRequest =
  | { kind: 'replan'; request: StudyReplanRequest }
  | { kind: 'content'; request: StudyContentRequest }
  | { kind: 'import'; request: { curriculumId: string; items: StudyOutlineItem[] } };
export function parseStudyPreviewRequest(value: unknown): StudyPreviewRequest {
  const r = record(value, ['kind', 'request']);
  if (r.kind === 'replan') return { kind: 'replan', request: parseStudyReplanRequest(r.request) };
  if (r.kind === 'content')
    return { kind: 'content', request: parseStudyContentRequest(r.request) };
  if (r.kind === 'import') {
    // Aceita o texto colado (HTTP) ou itens já interpretados (reaplicação idempotente no store).
    const request = record(r.request, ['curriculumId'], ['outline', 'items']);
    if ((request.outline === undefined) === (request.items === undefined))
      fail('Cole a nova versão do currículo.');
    return {
      kind: 'import',
      request: {
        curriculumId: parseId(request.curriculumId),
        items:
          request.outline !== undefined
            ? parseCurriculumOutline(request.outline)
            : parseOutlineItems(request.items),
      },
    };
  }
  return fail('Prévia de estudo desconhecida.');
}
const pick = (raw: Record<string, unknown>, keys: string[]) =>
  Object.fromEntries(keys.filter((k) => Object.hasOwn(raw, k)).map((k) => [k, raw[k]]));
export function parseStudiesCommand(value: unknown): StudiesCommand | null {
  if (!value || typeof value !== 'object' || !isStudies(value as { type: string })) return null;
  const raw = value as Record<string, unknown>,
    type = String(raw.type),
    scope = parseScope(raw.scope);
  if (scope !== 'pessoal') fail('Estudos pertencem ao âmbito pessoal.');
  const base = { type, scope };
  const parse = (required: string[], optional: string[] = [], versioned = true) => {
    const r = record(
      raw,
      ['type', 'scope', ...(versioned ? ['id', 'expectedVersion'] : []), ...required],
      optional,
    );
    return {
      ...base,
      ...(versioned
        ? { id: parseId(r.id), expectedVersion: integer(r.expectedVersion, 'Versão', 1) }
        : {}),
      ...pick(r, [...required, ...optional]),
    };
  };
  const input = (parser: (v: unknown) => object, fields: string[], optional: string[] = []) => {
    const versioned = type.endsWith('.update'),
      v = parse(fields, optional, versioned);
    return { ...v, ...parser(pick(raw, [...fields, ...optional])) };
  };
  let out: unknown;
  switch (type) {
    case 'studyMaterial.create':
    case 'studyMaterial.update':
      out = input(
        parseStudyMaterialInput,
        ['subjectId', 'referenceId'],
        ['course', 'module', 'pages'],
      );
      break;
    case 'studyCurriculum.create':
      out = input(
        parseStudyCurriculumInput,
        ['subjectId', 'title'],
        ['projectId', 'referenceId', 'sourceHash', 'activities'],
      );
      break;
    case 'studyCurriculum.update':
      out = {
        ...parse(['title', 'projectId']),
        title: text(raw.title, 'Currículo', 200, true),
        projectId: nullableId(raw.projectId),
      };
      break;
    case 'studyCurriculum.content':
    case 'studyCurriculum.replan': {
      const fields = type.endsWith('.content') ? ['sourceHash', 'activities'] : ['moves'];
      const v = parse(
        ['curriculumId', 'expectedVersion', 'fingerprint', 'expectedRevision', ...fields],
        type.endsWith('.content') ? ['removeIds', 'archiveIds'] : [],
        false,
      );
      const request = type.endsWith('.content')
        ? parseStudyContentRequest(
            pick(raw, ['curriculumId', 'expectedVersion', ...fields, 'removeIds', 'archiveIds']),
          )
        : parseStudyReplanRequest(pick(raw, ['curriculumId', 'expectedVersion', ...fields]));
      out = {
        ...v,
        ...request,
        fingerprint: sourceHash(raw.fingerprint) ?? fail('Prévia ausente.'),
        expectedRevision: integer(raw.expectedRevision, 'Revisão', 0),
      };
      break;
    }
    case 'studyActivity.report': {
      const v = parse(
        ['curriculumId', 'expectedVersion', 'activityIds', 'status', 'performedOn'],
        ['completedPart', 'pendingPart', 'note', 'correctsReportId', 'pagesStudied', 'rescheduleOn', 'taskUpdates', 'sessionId'],
        false,
      );
      const rescheduleOn = raw.rescheduleOn == null ? null : requiredDueDate(raw.rescheduleOn);
      if (rescheduleOn && raw.status !== 'partial')
        fail('Só é possível reagendar o restante de uma atividade parcial.');
      if (!['not_done', 'partial', 'done'].includes(String(raw.status)))
        fail('Informe o que foi realizado.');
      const completedPart = text(raw.completedPart ?? '', 'Parte realizada', 4000, false),
        pendingPart = text(raw.pendingPart ?? '', 'Parte pendente', 4000, false);
      if (
        (raw.status === 'partial' && (!completedPart || !pendingPart)) ||
        (raw.status === 'done' && pendingPart) ||
        (raw.status === 'not_done' && completedPart)
      )
        fail('As partes precisam corresponder ao relato.');
      const taskUpdates = raw.taskUpdates === undefined ? undefined : (() => {
        if (!Array.isArray(raw.taskUpdates) || raw.taskUpdates.length > 100) return fail('Revise as tarefas do relato.');
        const updates = raw.taskUpdates.map((item) => {
          const r = record(item, ['taskId', 'expectedVersion', 'action', 'note'], ['resolveChecklist']);
          if (!['complete', 'reopen', 'progress'].includes(String(r.action))) fail('Decisão de tarefa inválida.');
          if ((r.action === 'complete' && raw.status !== 'done') || (r.action === 'reopen' && raw.status !== 'not_done') || (r.action === 'progress' && raw.status !== 'partial'))
            fail('A decisão da tarefa precisa corresponder ao resultado informado.');
          if (r.resolveChecklist !== undefined && (typeof r.resolveChecklist !== 'boolean' || r.action !== 'complete'))
            fail('A confirmação do checklist só vale para conclusão explícita.');
          return {
            taskId: parseId(r.taskId), expectedVersion: integer(r.expectedVersion, 'Versão da tarefa', 1),
            action: r.action as 'complete' | 'reopen' | 'progress', note: text(r.note, 'Observação da tarefa', 2000, false),
            ...(r.resolveChecklist !== undefined ? { resolveChecklist: r.resolveChecklist as boolean } : {}),
          };
        });
        if (new Set(updates.map((u) => u.taskId)).size !== updates.length) fail('Uma tarefa só pode ter uma decisão no relato.');
        return updates;
      })();
      out = {
        ...v,
        curriculumId: parseId(raw.curriculumId),
        expectedVersion: integer(raw.expectedVersion, 'Versão', 1),
        activityIds: ids(raw.activityIds, 1),
        performedOn: requiredDueDate(raw.performedOn),
        completedPart,
        pendingPart,
        note: text(raw.note ?? '', 'Observação', 2000, false),
        correctsReportId: nullableId(raw.correctsReportId),
        ...(raw.pagesStudied !== undefined ? { pagesStudied: pages(raw.pagesStudied) } : {}),
        ...(rescheduleOn ? { rescheduleOn } : {}),
        ...(taskUpdates !== undefined ? { taskUpdates } : {}),
        ...(raw.sessionId !== undefined ? { sessionId: nullableId(raw.sessionId) } : {}),
      };
      break;
    }
    case 'studyActivity.schedule': {
      const minutes = raw.minutes == null ? null : integer(raw.minutes, 'Duração', 1);
      const time = parseTaskTime(raw.time);
      if (time && minutes === null) fail('Um horário exige duração estimada.');
      if (minutes !== null && minutes > 1440) fail('A duração não pode passar de 24 horas.');
      const kind = String(raw.kind);
      if (!['lesson', 'reading', 'exercise', 'review', 'assessment', 'other'].includes(kind))
        fail('Tipo de atividade inválido.');
      out = {
        ...parse(
          ['subjectId', 'title', 'kind', 'date'],
          ['activityId', 'time', 'minutes', 'notes'],
          false,
        ),
        subjectId: parseId(raw.subjectId),
        activityId: nullableId(raw.activityId),
        title: text(raw.title, 'Atividade', 200, true),
        kind,
        date: requiredDueDate(raw.date),
        time,
        minutes,
        ...(raw.notes ? { notes: text(raw.notes, 'Observação', 2000, false) } : {}),
      };
      break;
    }
    case 'studySession.start':
    case 'studySession.record': {
      const fields = [
          'subjectId',
          'topic',
          ...(type.endsWith('.record') ? ['date', 'seconds'] : []),
        ],
        optional = [
          'taskId',
          'blockId',
          'referenceId',
          'curriculumId',
          'activityIds',
          'pomodoro',
          ...(type.endsWith('.record') ? ['note'] : []),
        ];
      const v = parse(fields, optional, false),
        session = parseStudySessionInput(
          pick(raw, ['subjectId', 'topic', 'taskId', 'blockId', 'referenceId', 'curriculumId', 'activityIds', 'pomodoro']),
        );
      const seconds = type.endsWith('.record') ? integer(raw.seconds, 'Segundos', 1) : 0;
      if (seconds > 86400) fail('Registre até um dia por sessão.');
      out = {
        ...v,
        ...session,
        ...(type.endsWith('.record')
          ? {
              date: requiredDueDate(raw.date),
              seconds,
              note: text(raw.note ?? '', 'Observação', 2000, false),
            }
          : {}),
      };
      break;
    }
    case 'studySession.classify': {
      // EST-02: classificação posterior (matéria, tópico, tarefa, fonte); o tempo registrado não muda.
      const v = parse(['subjectId', 'topic'], ['taskId', 'referenceId', 'curriculumId', 'projectId']);
      const { blockId: _blockId, ...session } = parseStudySessionInput(
        pick(raw, ['subjectId', 'topic', 'taskId', 'referenceId']),
      );
      out = {
        ...v,
        ...session,
        ...(raw.curriculumId !== undefined ? { curriculumId: nullableId(raw.curriculumId) } : {}),
        ...(raw.projectId !== undefined ? { projectId: nullableId(raw.projectId) } : {}),
      };
      break;
    }
    case 'studySession.finish': {
      const v = parse([], ['note', 'outcome']);
      let outcome;
      if (raw.outcome !== undefined) {
        if (!raw.outcome || typeof raw.outcome !== 'object' || Array.isArray(raw.outcome)) fail('Informe o resultado de estudo.');
        const fields = raw.outcome as Record<string, unknown>;
        if ('type' in fields || 'scope' in fields) fail('O resultado usa o mesmo âmbito da sessão.');
        const parsed = parseStudiesCommand({ ...fields, type: 'studyActivity.report', scope });
        if (parsed?.type !== 'studyActivity.report') fail('Resultado de estudo inválido.');
        const { type: _type, scope: _scope, ...report } = parsed!;
        outcome = report;
      }
      out = { ...v, note: text(raw.note ?? '', 'Observação', 2000, false), ...(outcome ? { outcome } : {}) };
      break;
    }
    case 'studySession.confirmRecovery':
    case 'studySession.correct': {
      const correction = type.endsWith('.correct'),
        v = parse(['seconds', ...(correction ? ['reason', 'previousCorrectionId'] : ['note'])]);
      const seconds = integer(raw.seconds, 'Segundos', 0);
      if (seconds > 86400) fail('Duração acima de um dia.');
      out = {
        ...v,
        seconds,
        ...(correction
          ? {
              reason: text(raw.reason, 'Motivo', 2000, true),
              previousCorrectionId: nullableId(raw.previousCorrectionId),
            }
          : { note: text(raw.note, 'Explicação', 2000, seconds > 0) }),
      };
      break;
    }
    case 'studyEvaluation.create':
    case 'studyEvaluation.update':
      out = input(
        parseStudyEvaluationInput,
        ['subjectId', 'title', 'performedOn', 'result'],
        ['curriculumId', 'referenceId', 'evidence', 'score', 'maxScore', 'reviewTopics', 'phase', 'kind', 'topicWeights', 'targetScore', 'questions', 'correct', 'difficulties', 'sessionId', 'responses', 'preparation'],
      );
      break;
    case 'studyReview.create':
      out = input(
        parseStudyReviewInput,
        ['subjectId', 'mode', 'title', 'plannedDate'],
        ['referenceId', 'sessionId', 'evaluationId', 'prompt', 'answer', 'cardType', 'activityId', 'tags', 'origin', 'questionId'],
      );
      break;
    case 'studyReview.update':
      out = {
        ...parse(['title', 'prompt', 'answer', 'plannedDate']),
        title: text(raw.title, 'Revisão', 200, true),
        prompt: text(raw.prompt, 'Pergunta', 4000, false),
        answer: text(raw.answer, 'Resposta de referência', 8000, false),
        plannedDate: requiredDueDate(raw.plannedDate),
      };
      break;
    case 'studyReview.state':
      if (!['active', 'suspended', 'closed'].includes(String(raw.status))) fail('Estado inválido.');
      out = parse(['status']);
      break;
    case 'studyReview.generate': {
      const v = parse(['subjectId', 'plannedDate'], ['sessionId', 'activityIds'], false);
      const activityIds = ids(raw.activityIds ?? [], 0, 100);
      const sessionId = nullableId(raw.sessionId);
      if (!activityIds.length && !sessionId)
        fail('Escolha a sessão ou as atividades estudadas que viram revisão.');
      // EST-02: sessão de tema livre ainda sem matéria gera cartões sem matéria (só pela sessão, nunca por atividades).
      const subjectId = nullableId(raw.subjectId);
      if (subjectId === null && (activityIds.length || !sessionId))
        fail('Sem matéria, gere os cartões a partir da sessão encerrada (atividades exigem matéria).');
      out = {
        ...v,
        subjectId,
        sessionId,
        activityIds,
        plannedDate: requiredDueDate(raw.plannedDate),
      };
      break;
    }
    case 'studyReview.record': {
      const v = parse(['rating', 'response', 'reviewedAt', 'nextDate']);
      if (raw.rating !== null && ![1, 2, 3, 4].includes(Number(raw.rating)))
        fail('Informe uma resposta de revisão válida.');
      if (typeof raw.reviewedAt !== 'string' || !Number.isFinite(Date.parse(raw.reviewedAt)))
        fail('Instante da revisão inválido.');
      out = {
        ...v,
        rating: raw.rating === null ? null : integer(raw.rating, 'Resposta', 1),
        response: text(raw.response, 'Resposta declarada', 4000, false),
        reviewedAt: new Date(raw.reviewedAt as string).toISOString(),
        nextDate: parseCivilDate(raw.nextDate),
      };
      break;
    }
    case 'studySettings.save': {
      const v = parse(['desiredRetention', 'newCardsPerDay', 'maxReviewsPerDay', 'groups'], [], false);
      const retention = (x: unknown) => {
        if (typeof x !== 'number' || !Number.isFinite(x) || x < 0.7 || x > 0.99)
          fail('A retenção desejada deve ficar entre 70% e 99%.');
        return x as number;
      };
      const perDay = integer(raw.newCardsPerDay, 'Cartões novos por dia', 0);
      if (perDay > 500) fail('O limite de cartões novos por dia vai até 500.');
      const maxReviews = raw.maxReviewsPerDay === null ? null : integer(raw.maxReviewsPerDay, 'Limite de revisões', 1);
      if (maxReviews !== null && maxReviews > 2000) fail('O limite de revisões por dia vai até 2000.');
      if (!Array.isArray(raw.groups) || raw.groups.length > 30) fail('Use até 30 grupos de configuração.');
      const seen = new Set<string>();
      const groups = (raw.groups as unknown[]).map((item) => {
        const g = record(item, ['id', 'name', 'desiredRetention', 'newCardsPerDay', 'subjectIds']);
        const id = text(g.id, 'Grupo', 40, true);
        if (seen.has(id)) fail('Grupos repetidos.');
        seen.add(id);
        const n = integer(g.newCardsPerDay, 'Cartões novos do grupo', 0);
        if (n > 500) fail('O limite de cartões novos por dia vai até 500.');
        return {
          id,
          name: text(g.name, 'Nome do grupo', 80, true),
          desiredRetention: retention(g.desiredRetention),
          newCardsPerDay: n,
          subjectIds: ids(g.subjectIds, 0, 200),
        };
      });
      out = { ...v, desiredRetention: retention(raw.desiredRetention), newCardsPerDay: perDay, maxReviewsPerDay: maxReviews, groups };
      break;
    }
    case 'studyCurriculum.delete':
    case 'studyActivity.delete': {
      const v = parse([], ['cascade']);
      if (raw.cascade !== undefined && typeof raw.cascade !== 'boolean')
        fail('Cascata deve ser verdadeiro ou falso.');
      out = { ...v, ...(raw.cascade ? { cascade: true } : {}) };
      break;
    }
    default:
      out = parse([]);
  }
  return out as StudiesCommand;
}
export function parseStudiesQuery(value: unknown): StudiesQuery {
  const r = record(
    value,
    ['collection'],
    [
      'id',
      'subjectId',
      'curriculumId',
      'sessionId',
      'reviewId',
      'referenceId',
      'status',
      'search',
      'course',
      'module',
      'from',
      'to',
      'due',
      'outcomeStatus',
      'archived',
      'pageSize',
      'cursor',
    ],
  );
  const collections = [
    'overview',
    'advanced',
    'paths',
    'materials',
    'curricula',
    'activities',
    'blocks',
    'reports',
    'sessions',
    'session-corrections',
    'evaluations',
    'reviews',
    'review-logs',
    'replans',
  ];
  if (!collections.includes(String(r.collection))) fail('Coleção de Estudos desconhecida.');
  const pageSize = integer(r.pageSize ?? 25, 'Tamanho da página', 1);
  if (pageSize > 100) fail('Leia até 100 registros por página.');
  const archived = r.archived ?? 'active';
  if (!['active', 'archived', 'all'].includes(String(archived)))
    fail('Filtro de arquivo inválido.');
  const result: StudiesQuery = {
    collection: r.collection as StudiesQuery['collection'],
    archived: archived as StudiesQuery['archived'],
    pageSize,
    cursor: r.cursor == null ? null : text(r.cursor, 'Cursor', 2000, true),
  };
  for (const key of [
    'id',
    'subjectId',
    'curriculumId',
    'sessionId',
    'reviewId',
    'referenceId',
  ] as const)
    if (r[key] !== undefined) result[key] = parseId(r[key]);
  for (const key of ['status', 'search', 'course', 'module'] as const)
    if (r[key] !== undefined) result[key] = text(r[key], key, 200, false);
  for (const key of ['from', 'to'] as const)
    if (r[key] !== undefined) result[key] = requiredDueDate(r[key]);
  if (r.due !== undefined) {
    if (r.due !== 'now' && r.due !== 'later') fail('Filtro de vencimento inválido.');
    result.due = r.due as 'now' | 'later';
  }
  if (r.outcomeStatus !== undefined) {
    if (r.collection !== 'sessions' || !['pending', 'recorded'].includes(String(r.outcomeStatus))) fail('O filtro de resultado pertence às sessões.');
    result.outcomeStatus = r.outcomeStatus as 'pending' | 'recorded';
  }
  if (result.from && result.to && result.from > result.to)
    fail('O fim deve ser posterior ao início.');
  return result;
}

// F2 — nova versão de currículo colada como texto: uma atividade por linha.
// Formato: "Título | tipo | p. 12-14"; tipo e páginas são opcionais (ausência preserva o valor atual).
const outlineKinds: Record<string, StudyActivityKind> = {
  aula: 'lesson',
  leitura: 'reading',
  exercicio: 'exercise',
  exercicios: 'exercise',
  revisao: 'review',
  avaliacao: 'assessment',
  prova: 'assessment',
  outra: 'other',
  outro: 'other',
};
function outlinePages(value: string): number[] | null {
  const clean = value.replace(/^(?:pp?\.?|pag(?:inas?)?\.?|pág(?:inas?)?\.?)\s*/i, '').trim();
  if (!/^\d+(?:\s*-\s*\d+)?(?:\s*,\s*\d+(?:\s*-\s*\d+)?)*$/.test(clean)) return null;
  const pages = new Set<number>();
  for (const part of clean.split(',')) {
    const [a, b] = part.split('-').map((x) => Number(x.trim()));
    const end = b ?? a;
    if (a < 1 || end < a || end > 100000 || end - a > 100) fail('Intervalo de páginas inválido.');
    for (let n = a; n <= end; n++) pages.add(n);
  }
  if (pages.size > 100) fail('Informe até 100 páginas por atividade.');
  return [...pages];
}
/** EST-09: divide uma linha CSV simples (aspas duplas opcionais) pelo separador dado. */
function csvFields(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let current = '',
    quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else current += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) {
      out.push(current.trim());
      current = '';
    } else current += ch;
  }
  out.push(current.trim());
  return out;
}
/**
 * Aceita lista simples, sumário numerado (preserva 1.1, 1.2 quando há hierarquia), Markdown (#, -, [ ]),
 * "Título | tipo | p. 12-14" e CSV/TSV com cabeçalho "título;tipo;páginas". Tipo e páginas são opcionais
 * (ausência preserva o valor atual); páginas finais "(p. 10-20)" são reconhecidas quando evidentes.
 */
export function parseCurriculumOutline(value: unknown): StudyOutlineItem[] {
  if (typeof value !== 'string' || value.length > 200_000)
    return fail('Cole a nova versão com até 200.000 caracteres.');
  const lines = value.split(/\r?\n/);
  const hierarchical = lines.some((line) => /^\s*(?:#+\s*)?(?:[-*•]\s*)?\d+(?:\.\d+)+[.)]?\s+\S/.test(line));
  let csv: { delimiter: string; columns: string[] } | null = null;
  const header = /^\s*(t[ií]tulo|atividade|conte[uú]do)\s*([;\t,])/i.exec(lines.find((l) => l.trim()) ?? '');
  if (header)
    csv = {
      delimiter: header[2],
      columns: csvFields(lines.find((l) => l.trim())!, header[2]).map((c) => studySearchKey(c)),
    };
  const items: StudyOutlineItem[] = [];
  let skippedHeader = false;
  for (const line of lines) {
    if (csv && !skippedHeader && line.trim()) {
      skippedHeader = true;
      continue;
    }
    const heading = /^\s*(#+)\s/.exec(line),
      indent = /^[ 	]*/.exec(line)![0].replace(/	/g, '  ').length;
    let clean = line
      .replace(/^\s*#+\s*/, '')
      .replace(/^\s*(?:[-*•]\s*)(?:\[[ xX]\]\s*)?/, '')
      .trim();
    if (!hierarchical || !/^\d+(?:\.\d+)*[.)]?\s/.test(clean)) clean = clean.replace(/^\d+[.)]\s+/, '');
    if (!clean) continue;
    let parts: string[];
    if (csv) {
      const fields = csvFields(line, csv.delimiter);
      const col = (names: string[]) => fields[csv!.columns.findIndex((c) => names.includes(c))] ?? '';
      parts = [
        col(['titulo', 'atividade', 'conteudo']),
        col(['tipo']),
        col(['paginas', 'pagina', 'pags']),
      ].filter((x, i) => i === 0 || x);
      if (!parts[0]) continue;
    } else if (clean.includes('|')) parts = clean.split('|').map((part) => part.trim());
    else if (clean.includes('\t')) parts = clean.split('\t').map((part) => part.trim()).filter(Boolean);
    else parts = [clean];
    const [first, ...rest] = parts;
    let kind: StudyActivityKind | null = null,
      pages: number[] | null = null,
      title = first;
    for (const part of rest) {
      const key = studySearchKey(part);
      const parsedPages = outlinePages(part);
      if (outlineKinds[key]) kind = outlineKinds[key];
      else if (parsedPages) pages = parsedPages;
      else if (part)
        fail(
          `Não reconheci "${part}" em "${first}". Use tipo (aula, leitura, exercícios, revisão, avaliação, outra) ou páginas.`,
        );
    }
    // Páginas finais evidentes: "Título (p. 10-20)" ou "Título - pp. 10-20".
    const tail = /^(.*?)\s*[(\-–]\s*(pp?\.?\s*\d[\d\s,-]*)\)?$/i.exec(title);
    if (tail && pages === null) {
      const found = outlinePages(tail[2]);
      if (found) {
        pages = found;
        title = tail[1].trim() || title;
      }
    }
    // EST-08: nível pela numeração (1.1.2 = 2), por títulos Markdown ou por recuo (2 espaços = 1).
    const numbering = /^(\d+(?:\.\d+)*)[.)]?\s/.exec(title);
    const level = Math.min(
      5,
      hierarchical && numbering
        ? numbering[1].split('.').length - 1
        : heading
          ? heading[1].length - 1
          : Math.floor(indent / 2),
    );
    items.push({ title: text(title, 'Atividade', 500, true), kind, pages, ...(level > 0 ? { level } : {}) });
    if (items.length > 2000) fail('Importe até 2.000 atividades por vez.');
  }
  if (!items.length) fail('Cole ao menos uma atividade.');
  return items;
}
function parseOutlineItems(value: unknown): StudyOutlineItem[] {
  if (!Array.isArray(value) || !value.length || value.length > 2000)
    return fail('Importe de 1 a 2.000 atividades por vez.');
  return value.map((entry) => {
    const r = record(entry, ['title', 'kind', 'pages'], ['level']);
    if (r.kind !== null && !Object.values(outlineKinds).includes(r.kind as StudyActivityKind))
      fail('Tipo de atividade inválido.');
    return {
      title: text(r.title, 'Atividade', 500, true),
      kind: r.kind as StudyActivityKind | null,
      pages: r.pages === null ? null : pages(r.pages),
      ...(r.level === undefined ? {} : { level: Math.min(5, integer(r.level, 'Nível', 0)) }),
    };
  });
}
