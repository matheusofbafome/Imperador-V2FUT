// F2 — atualização seletiva de currículo: compara uma nova versão colada com o conteúdo atual.
// Somente leitura. A aplicação continua por studyCurriculum.content (prévia + impressão digital),
// que recusa alterar ou remover atividades com progresso, sessão, relato, revisão ou avaliação.
import type {
  CurriculumActivityInput,
  StudyActivityKind,
  StudyActivityStatus,
  StudyImportEntry,
  StudyOutlineItem,
  StudyPreview,
} from '../../../packages/contracts/src/studies';
import { studySearchKey } from '../../../packages/domain/src/studies';
import type { Queryable } from './read-model';
import { curriculumRows, protectedStudyActivities } from './studies-curriculum';
import { studyActive, studyHash, studyLoad, studyRevision, type StudyRow } from './studies-storage';

const key = (title: string) => studySearchKey(title).replace(/\s+/g, ' ');
const samePages = (a: number[], b: number[]) =>
  a.length === b.length && a.every((value, index) => value === b[index]);

/** Similaridade de Dice por bigramas sobre a chave de busca (sem acentos/caixa). */
export function titleSimilarity(a: string, b: string): number {
  const grams = (value: string) => {
    const text = ` ${key(value)} `;
    const list: string[] = [];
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
      common += 1;
      pool.set(gram, count - 1);
    }
  }
  return (2 * common) / (left.length + right.length);
}
/**
 * G3 — renomeação: uma atividade "nova" e uma "ausente" no mesmo lugar (mesma âncora anterior ou
 * posição vizinha), do mesmo tipo e com títulos parecidos viram uma entrada `renamed`, que preserva o
 * identificador ao ser aplicada. Nada é selecionado sozinho: a pessoa confirma.
 */
function detectRenames(entries: StudyImportEntry[], activities: StudyRow[], items: StudyOutlineItem[]) {
  const order = new Map(activities.map((row, index) => [row.id, index]));
  for (const added of entries.filter((entry) => entry.action === 'added')) {
    const anchorIndex = added.activity?.afterId ? (order.get(added.activity.afterId) ?? -1) : -1;
    let best: { entry: StudyImportEntry; score: number } | null = null;
    for (const removed of entries) {
      if (removed.action !== 'removed' || !removed.activityId || !removed.before) continue;
      const at = order.get(removed.activityId) ?? -99;
      const near = at === anchorIndex + 1 || Math.abs(at - (anchorIndex + 1)) <= 1;
      const declared = items[Number(added.key.slice(4))]?.kind ?? null;
      if (!near || (declared !== null && removed.before.kind !== declared)) continue;
      const score = titleSimilarity(removed.before.title, added.after!.title);
      if (score >= 0.55 && (!best || score > best.score)) best = { entry: removed, score };
    }
    if (!best) continue;
    const old = activities.find((row) => row.id === best!.entry.activityId)!;
    const reason = best.entry.reason;
    Object.assign(added, {
      key: `rename:${old.id}`,
      action: 'renamed',
      activityId: old.id,
      protected: Boolean(reason),
      reason,
      before: best.entry.before,
      after: {
        ...added.after!,
        kind: (items[Number(added.key.slice(4))]?.kind ?? best.entry.before!.kind) as StudyActivityKind,
      },
      activity: reason
        ? null
        : {
            id: old.id,
            title: added.after!.title,
            kind: (items[Number(added.key.slice(4))]?.kind ?? best.entry.before!.kind) as StudyActivityKind,
            pages: added.after!.pages.length ? added.after!.pages : best.entry.before!.pages,
            referenceIds: (old.data.referenceIds as string[]) ?? [],
            originalDate: (old.data.originalDate as string | null) ?? null,
          },
    } satisfies Partial<StudyImportEntry>);
    entries.splice(entries.indexOf(best.entry), 1);
  }
}

export async function compileStudyImport(
  tx: Queryable,
  owner: string,
  request: { curriculumId: string; items: StudyOutlineItem[] },
): Promise<StudyPreview> {
  const curriculum = await studyLoad(tx, owner, 'study_curricula', request.curriculumId);
  studyActive(curriculum);
  const activities = await curriculumRows(tx, owner, curriculum.id),
    reasons = await protectedStudyActivities(tx, owner, curriculum.id, activities),
    revision = await studyRevision(tx, owner);
  const pool = new Map<string, StudyRow[]>();
  for (const activity of activities) {
    const k = key(String(activity.data.title));
    pool.set(k, [...(pool.get(k) ?? []), activity]);
  }
  const entries: StudyImportEntry[] = [],
    used = new Set<string>(),
    warnings: string[] = [];
  let anchor: string | null = null,
    lastPosition = -1,
    reordered = false;
  request.items.forEach((item, index) => {
    const old = pool.get(key(item.title))?.find((candidate) => !used.has(candidate.id));
    if (!old) {
      const activity: CurriculumActivityInput = {
        title: item.title,
        kind: item.kind ?? 'lesson',
        pages: item.pages ?? [],
        referenceIds: [],
        originalDate: null,
        ...(item.level ? { level: item.level } : {}),
        afterId: anchor,
      };
      entries.push({
        key: `add:${index}`,
        action: 'added',
        activityId: null,
        protected: false,
        reason: null,
        before: null,
        after: { title: activity.title, kind: activity.kind, pages: activity.pages },
        activity,
      });
      return;
    }
    used.add(old.id);
    anchor = old.id;
    if (Number(old.position) < lastPosition) reordered = true;
    lastPosition = Number(old.position);
    const before = {
      title: String(old.data.title),
      kind: old.data.kind as StudyActivityKind,
      pages: (old.data.pages as number[]) ?? [],
      status: old.status as StudyActivityStatus,
    };
    const after = {
      title: item.title,
      kind: item.kind ?? before.kind,
      pages: item.pages ?? before.pages,
    };
    const changed =
      after.title !== before.title ||
      after.kind !== before.kind ||
      !samePages(after.pages, before.pages);
    const reason = reasons.get(old.id) ?? null;
    entries.push({
      key: `${changed ? 'change' : 'keep'}:${old.id}`,
      action: changed ? 'changed' : 'unchanged',
      activityId: old.id,
      protected: Boolean(reason),
      reason,
      before,
      after,
      activity:
        changed && !reason
          ? {
              id: old.id,
              title: after.title,
              kind: after.kind,
              pages: after.pages,
              referenceIds: (old.data.referenceIds as string[]) ?? [],
              originalDate: (old.data.originalDate as string | null) ?? null,
            }
          : null,
    });
  });
  for (const old of activities) {
    if (used.has(old.id)) continue;
    const reason = reasons.get(old.id) ?? null;
    entries.push({
      key: `remove:${old.id}`,
      action: 'removed',
      activityId: old.id,
      protected: Boolean(reason),
      reason,
      before: {
        title: String(old.data.title),
        kind: old.data.kind as StudyActivityKind,
        pages: (old.data.pages as number[]) ?? [],
        status: old.status as StudyActivityStatus,
      },
      after: null,
      activity: null,
    });
  }
  detectRenames(entries, activities, request.items);
  const blocked = entries.filter((e) => e.protected && e.action !== 'unchanged').length;
  if (blocked)
    warnings.push(
      `${blocked} item(ns) com progresso, sessão, relato, revisão ou avaliação ficam como estão e não podem ser selecionados.`,
    );
  if (reordered)
    warnings.push(
      'A nova versão muda a ordem de atividades existentes; a ordem atual é preservada e só novas atividades são posicionadas.',
    );
  if (entries.some((e) => e.action === 'added'))
    warnings.push('Atividades novas entram sem programação até você organizar os blocos.');
  return {
    kind: 'import',
    curriculumId: curriculum.id,
    revision,
    fingerprint: studyHash({ items: request.items, revision, version: curriculum.version }),
    changes: [],
    warnings,
    newEndDate: null,
    entries,
    curriculumVersion: curriculum.version,
  };
}
