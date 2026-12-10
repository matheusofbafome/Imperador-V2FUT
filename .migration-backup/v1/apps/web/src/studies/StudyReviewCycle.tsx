// F2 — ciclo de revisão espaçada (fila do dia, gerar do estudado) e nova versão de currículo com
// atualização seletiva. FSRS é calculado no servidor; a interface só registra a resposta confirmada.
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type {
  CurriculumActivity,
  StudyCurriculum,
  StudyImportEntry,
  StudyOverview,
  StudyPage,
  StudyPreview,
  StudyReview,
  StudySession,
} from '@imperador/contracts';
import {
  Button,
  CheckboxField,
  Disclosure,
  SelectField,
  TextAreaField,
} from '@imperador/interface-engine/controls';
import { EmptyState, SectionHeader, Surface } from '@imperador/interface-engine/primitives';
import { useApp } from '../state';
import { PageTitle, useDraftGuard } from '../ui';
import { messageOf, request } from '../api';
import { EnvironmentBoundary, useEnvironmentRead } from '../environment-ui';
import { CivilField, SourceLink, studyPath, today } from './shared';

const ratings = [
  { value: 1, label: 'Não lembrei', help: 'Volta em poucos minutos.' },
  { value: 2, label: 'Difícil', help: 'Lembrei com esforço.' },
  { value: 3, label: 'Bom', help: 'Lembrei com alguma hesitação.' },
  { value: 4, label: 'Fácil', help: 'Lembrei sem esforço.' },
] as const;
const kindLabels: Record<string, string> = {
  lesson: 'Aula',
  reading: 'Leitura',
  exercise: 'Exercícios',
  review: 'Revisão',
  assessment: 'Avaliação',
  other: 'Outra atividade',
};
/** Amanhã (dia civil seguinte). O descanso é validado no servidor pela política salva. */
export function nextStudyDay(day = today()) {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}
/** EST-20: rótulo humano para o intervalo em dias (fracionário nos passos de aprendizagem). */
export function intervalLabel(days: number | undefined): string {
  if (days === undefined) return '';
  if (days <= 0) return 'agora';
  if (days < 1 / 24) return `${Math.max(1, Math.round(days * 1440))} min`;
  if (days < 1) return `${Math.max(1, Math.round(days * 24))} h`;
  if (days < 30) return `${Math.round(days)} d`;
  if (days < 365) return `${Math.round(days / 30)} m`;
  return `${Math.round(days / 365)} a`;
}

export function ReviewQueue() {
  const { scope, save, busy, pending, blocked } = useApp(),
    day = today();
  const read = useEnvironmentRead<StudyPage<StudyReview>>(
    // L1 (A12): só entram cartões vencidos de fato (dueAt <= agora); passos de 1 e 10 minutos esperam.
    studyPath('reviews', scope, { status: 'active', due: 'now', pageSize: 100 }),
  );
  // EST-20: próximo cartão ainda não vencido (horário exato do algoritmo) quando a fila esvazia.
  const later = useEnvironmentRead<StudyPage<StudyReview>>(
    studyPath('reviews', scope, { status: 'active', due: 'later', pageSize: 1 }),
  );
  const refreshQueue = read.refresh,
    refreshLater = later.refresh;
  useEffect(() => {
    const timer = window.setInterval(() => {
      refreshQueue();
      refreshLater();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [refreshQueue, refreshLater]);
  // EST-19: o vencimento do cartão (dueAt) é do algoritmo; a data de apresentação respeita o descanso.
  // Cartões vencidos mas adiados pelo descanso ficam fora da fila normal e podem ser revistos
  // voluntariamente, sem alterar o histórico de memória.
  const [includeDeferred, setIncludeDeferred] = useState(false);
  const all = useMemo(
    () =>
      [...(read.data?.items ?? [])].sort(
        (a, b) => a.dueAt.localeCompare(b.dueAt) || a.plannedDate.localeCompare(b.plannedDate),
      ),
    [read.data],
  );
  const deferredCount = all.filter((item) => item.plannedDate > day).length;
  const [subjectFilter, setSubjectFilter] = useState('all'),
    [paused, setPaused] = useState(false);
  const { state } = useApp();
  const dueAvailable = includeDeferred ? all : all.filter((item) => item.plannedDate <= day);
  // EST-21: limites diários (cartões novos e carga total) vêm das preferências; o excedente fica para outro dia.
  const overview = useEnvironmentRead<StudyOverview>(studyPath('overview', scope));
  const limits = overview.data?.settings,
    doneToday = overview.data?.reviewLoad;
  let newLeft = limits ? Math.max(0, limits.newCardsPerDay - (doneToday?.newStudiedToday ?? 0)) : Infinity,
    loadLeft =
      limits?.maxReviewsPerDay != null
        ? Math.max(0, limits.maxReviewsPerDay - (doneToday?.newStudiedToday ?? 0) - (doneToday?.reviewsDoneToday ?? 0))
        : Infinity;
  const available = dueAvailable.filter((item) => {
    if (loadLeft <= 0) return false;
    if (item.repetitions === 0) {
      if (newLeft <= 0) return false;
      newLeft -= 1;
    }
    loadLeft -= 1;
    return true;
  });
  const limitedCount = dueAvailable.length - available.length;
  // EST-20: filtros por matéria, currículo e grupo de configuração (grupos definidos em Revisão espaçada).
  const [curriculumFilter, setCurriculumFilter] = useState('all'),
    [groupFilter, setGroupFilter] = useState('all');
  const curricula = useEnvironmentRead<StudyPage<StudyCurriculum>>(
    studyPath('curricula', scope, { pageSize: 100 }),
  );
  const group = limits?.groups.find((item) => item.id === groupFilter);
  const queue = available.filter(
    (item) =>
      (subjectFilter === 'all' || item.subjectId === subjectFilter) &&
      (curriculumFilter === 'all' || item.curriculumId === curriculumFilter) &&
      (groupFilter === 'all' || Boolean(item.subjectId && group?.subjectIds.includes(item.subjectId))),
  );
  const current = paused ? undefined : queue[0];
  const blockedOnReview = blocked({ type: 'studyReview.record', scope, id: current?.id ?? '' });
  // EST-20: prévia do próximo intervalo por nota (FSRS), calculada no servidor para o cartão atual.
  const currentDetail = useEnvironmentRead<StudyReview>(
    current && current.mode === 'fsrs' ? studyPath(`reviews/${current.id}`, scope) : null,
  );
  const intervals = currentDetail.data?.nextIntervals;
  const nextAt = later.data?.items[0]?.dueAt ?? null;
  const [shown, setShown] = useState(false),
    [response, setResponse] = useState(''),
    [error, setError] = useState(''),
    [done, setDone] = useState(0);
  const { confirmLeave } = useDraftGuard(Boolean(response));
  useEffect(() => {
    setShown(false);
    setResponse('');
    setError('');
  }, [current?.id]);
  async function rate(rating: 1 | 2 | 3 | 4) {
    if (!current) return;
    setError('');
    try {
      const result = await save({
        type: 'studyReview.record',
        scope,
        id: current.id,
        expectedVersion: current.version,
        rating,
        response,
        reviewedAt: new Date().toISOString(),
        nextDate: null,
      });
      if (result) {
        setDone((value) => value + 1);
        setResponse('');
        read.refresh();
        overview.refresh();
      }
    } catch (reason) {
      setError(messageOf(reason));
    }
  }
  async function suspend() {
    if (!current) return;
    setError('');
    try {
      if (
        await save({
          type: 'studyReview.state',
          scope,
          id: current.id,
          expectedVersion: current.version,
          status: 'suspended',
        })
      )
        read.refresh();
    } catch (reason) {
      setError(messageOf(reason));
    }
  }
  // EST-20: atalhos — Espaço/Enter mostram a resposta; 1 a 4 avaliam a lembrança.
  const stage = useRef({ current, shown, rate, busy: busy || Boolean(pending) });
  stage.current = { current, shown, rate, busy: busy || Boolean(pending) };
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        target?.closest('textarea, input, select, [contenteditable="true"], [role="dialog"]')
      )
        return;
      const now = stage.current;
      if (!now.current || now.current.mode !== 'fsrs' || now.busy) return;
      if (!now.shown && (event.key === ' ' || event.key === 'Enter')) {
        event.preventDefault();
        setShown(true);
      } else if (now.shown && ['1', '2', '3', '4'].includes(event.key)) {
        event.preventDefault();
        void now.rate(Number(event.key) as 1 | 2 | 3 | 4);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <>
      {confirmLeave}
      <PageTitle
        eyebrow="Estudos / Revisão"
        title="Revisões de hoje"
        description="Tente lembrar antes de conferir. A próxima data é calculada no servidor pela sua resposta; isso não comprova domínio."
        actions={
          <>
            <Button asChild>
              <Link to="/estudos/revisoes/gerar">Gerar do estudado</Link>
            </Button>
            <Button asChild variant="text">
              <Link to="/estudos/revisoes">Todas as revisões</Link>
            </Button>
          </>
        }
      />
      <EnvironmentBoundary data={read.data} error={read.error} refresh={read.refresh}>
        {read.data && (
          <Surface label="Fila do dia">
            <SectionHeader
              title={
                current
                  ? `${queue.length} revisão(ões) para hoje`
                  : done
                    ? 'Fila de hoje concluída'
                    : 'Nada para revisar hoje'
              }
              description={done ? `${done} resposta(s) registrada(s) nesta visita.` : undefined}
            />
            {limitedCount > 0 && (
              <p className="field-help">
                {limitedCount} cartão(ões) ficam para outro dia pelo limite diário configurado em Estudos.
              </p>
            )}
            {deferredCount > 0 && (
              <p className="field-help">
                {includeDeferred
                  ? `Incluindo ${deferredCount} revisão(ões) vencida(s) que o seu dia de descanso adiou.`
                  : `${deferredCount} revisão(ões) já venceram, mas foram adiadas pelo seu dia de descanso.`}{' '}
                <Button
                  size="compact"
                  variant="text"
                  onClick={() => setIncludeDeferred((value) => !value)}
                >
                  {includeDeferred ? 'Voltar à fila normal' : 'Revisar mesmo assim'}
                </Button>
              </p>
            )}
            {(state?.subjects ?? []).length > 0 && (
              <label>
                Matéria
                <SelectField
                  aria-label="Filtrar revisões por matéria"
                  value={subjectFilter}
                  onValueChange={setSubjectFilter}
                  options={[
                    { value: 'all', label: 'Todas as matérias' },
                    ...(state?.subjects ?? [])
                      .filter((item) => !item.archivedAt)
                      .map((item) => ({ value: item.id, label: item.name })),
                  ]}
                />
              </label>
            )}
            {(curricula.data?.items ?? []).some((c) => !c.archivedAt) && (
              <label>
                Currículo
                <SelectField
                  aria-label="Filtrar revisões por currículo"
                  value={curriculumFilter}
                  onValueChange={setCurriculumFilter}
                  options={[
                    { value: 'all', label: 'Todos os currículos' },
                    ...(curricula.data?.items ?? [])
                      .filter((c) => !c.archivedAt)
                      .map((c) => ({ value: c.id, label: c.title })),
                  ]}
                />
              </label>
            )}
            {(limits?.groups.length ?? 0) > 0 && (
              <label>
                Grupo
                <SelectField
                  aria-label="Filtrar revisões por grupo"
                  value={groupFilter}
                  onValueChange={setGroupFilter}
                  options={[
                    { value: 'all', label: 'Todos os grupos' },
                    ...(limits?.groups ?? []).map((g) => ({ value: g.id, label: g.name })),
                  ]}
                />
              </label>
            )}
            {queue.length > 0 && (
              <p className="field-help" role="status">
                {queue.length} restante(s) · cerca de{' '}
                {Math.max(1, Math.round((queue.length * 30) / 60))} min (estimativa de 30 s por
                cartão).{' '}
                <Button size="compact" variant="text" onClick={() => setPaused((value) => !value)}>
                  {paused ? 'Retomar revisão' : 'Pausar revisão'}
                </Button>
              </p>
            )}
            {paused ? (
              <EmptyState
                title="Revisão pausada"
                description="Nada foi respondido nem alterado. Retome quando quiser."
              />
            ) : !current ? (
              <EmptyState
                title="Sem revisões pendentes"
                description={
                  nextAt
                    ? `Próximo cartão disponível às ${new Date(nextAt).toLocaleTimeString('pt-BR', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}${nextAt.slice(0, 10) !== new Date().toISOString().slice(0, 10) ? ` de ${new Date(nextAt).toLocaleDateString('pt-BR')}` : ''}. Cartões errados esperam o tempo do algoritmo.`
                    : 'Gere revisões a partir de atividades relatadas ou de sessões encerradas.'
                }
              />
            ) : (
              <div className="study-review-card" aria-live="polite">
                <p className="field-help">
                  {current.title} · prevista {current.plannedDate} · {current.repetitions}{' '}
                  resposta(s) anteriores
                </p>
                <p className="prose study-review-prompt">
                  {current.prompt || 'Recupere o conteúdo da fonte vinculada.'}
                </p>
                <SourceLink id={current.referenceId} />
                <label>
                  Sua resposta (opcional, fica no histórico)
                  <TextAreaField
                    rows={3}
                    maxLength={4000}
                    value={response}
                    disabled={blockedOnReview}
                    onChange={(event) => setResponse(event.target.value)}
                  />
                </label>
                {current.mode !== 'fsrs' ? (
                  <div className="actions">
                    <p className="field-help">
                      Revisão manual: escolha a próxima data na página dela.
                    </p>
                    <Button asChild>
                      <Link to={`/estudos/revisoes/${current.id}`}>Abrir revisão manual</Link>
                    </Button>
                  </div>
                ) : !shown ? (
                  <div className="actions">
                    <Button variant="primary" onClick={() => setShown(true)}>
                      Mostrar resposta
                    </Button>
                  </div>
                ) : (
                  <>
                    <p className="prose study-review-answer">
                      {current.answer || 'Nenhuma resposta de referência foi cadastrada.'}
                    </p>
                    <div className="study-rating" role="group" aria-label="Como foi lembrar?">
                      {ratings.map((rating) => (
                        <Button
                          key={rating.value}
                          variant={rating.value === 3 ? 'primary' : undefined}
                          disabled={blockedOnReview}
                          title={`${rating.help} (tecla ${rating.value})`}
                          onClick={() => void rate(rating.value)}
                        >
                          {rating.label}
                        </Button>
                      ))}
                    </div>
                    {intervals?.length ? (
                      <p className="field-help">
                        Próximo intervalo estimado:{' '}
                        {ratings
                          .map(
                            (rating) =>
                              `${rating.label}: ${intervalLabel(intervals.find((item) => item.rating === rating.value)?.intervalDays)}`,
                          )
                          .join(' · ')}
                      </p>
                    ) : null}
                  </>
                )}
                <div className="actions">
                  <Button
                    size="compact"
                    variant="text"
                    disabled={blockedOnReview}
                    onClick={() => void suspend()}
                  >
                    Suspender cartão
                  </Button>
                  <Button asChild size="compact" variant="text">
                    <Link to={`/estudos/revisoes/${current.id}/editar`}>Corrigir conteúdo</Link>
                  </Button>
                </div>
                <p className="field-help">Atalhos: Espaço mostra a resposta; 1 a 4 avaliam.</p>
                {error && (
                  <p role="alert" className="error">
                    {error}
                  </p>
                )}
              </div>
            )}
          </Surface>
        )}
      </EnvironmentBoundary>
    </>
  );
}

export function ReviewGenerate() {
  const { scope, save, busy, pending, blocked } = useApp(),
    navigate = useNavigate();
  const params = new URLSearchParams(location.search),
    curriculumId = params.get('curriculumId'),
    sessionId = params.get('sessionId');
  const curriculum = useEnvironmentRead<StudyCurriculum>(
    curriculumId ? studyPath(`curricula/${curriculumId}`, scope) : null,
  );
  const session = useEnvironmentRead<StudySession>(
    sessionId ? studyPath(`sessions/${sessionId}`, scope) : null,
  );
  const activities = useEnvironmentRead<StudyPage<CurriculumActivity>>(
    curriculumId ? studyPath('activities', scope, { curriculumId, pageSize: 100 }) : null,
  );
  const studied = (activities.data?.items ?? []).filter(
    (item) => item.status === 'done' || item.status === 'partial',
  );
  const [selected, setSelected] = useState<string[] | null>(null),
    [plannedDate, setPlannedDate] = useState(nextStudyDay()),
    [error, setError] = useState('');
  const chosen = selected ?? studied.map((item) => item.id);
  const subjectId = curriculum.data?.subjectId ?? session.data?.subjectId ?? null;
  // EST-02: sessão de tema livre sem matéria também gera cartões (um pelo tema), sem matéria.
  const canGenerate = Boolean(subjectId) || (!curriculumId && Boolean(session.data));
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (!canGenerate) return;
    try {
      const result = await save(
        {
          type: 'studyReview.generate',
          scope,
          subjectId,
          sessionId: sessionId ?? null,
          activityIds: curriculumId ? chosen : [],
          plannedDate,
        },
        '/estudos/revisoes/hoje',
      );
      if (result) navigate('/estudos/revisoes/hoje');
    } catch (reason) {
      setError(messageOf(reason));
    }
  }
  return (
    <>
      <PageTitle
        eyebrow="Estudos / Revisão"
        title="Gerar revisões do estudado"
        description="Cada atividade relatada vira um cartão de repetição espaçada. O que já tem revisão aberta é mantido como está."
      />
      {!curriculumId && !sessionId ? (
        <Surface>
          <EmptyState
            title="Escolha a origem"
            description="Abra um currículo ou uma sessão encerrada e use “Gerar revisões”."
          />
          <div className="actions">
            <Button asChild>
              <Link to="/estudos/curriculos">Consultar currículos</Link>
            </Button>
            <Button asChild>
              <Link to="/estudos/sessoes">Consultar sessões</Link>
            </Button>
          </div>
        </Surface>
      ) : (
        <EnvironmentBoundary
          data={curriculumId ? curriculum.data && activities.data : session.data}
          error={curriculum.error ?? activities.error ?? session.error}
          refresh={() => {
            curriculum.refresh();
            activities.refresh();
            session.refresh();
          }}
        >
          <Surface>
            <form className="record-form" onSubmit={(event) => void submit(event)}>
              <fieldset disabled={blocked({ type: 'studyReview.generate', scope, subjectId: subjectId ?? '' })}>
                <legend className="engine-sr-only">Origem das revisões</legend>
                {curriculumId ? (
                  studied.length ? (
                    <div className="preparation-check-list">
                      {studied.map((item) => (
                        <CheckboxField
                          key={item.id}
                          label={`${item.title} · ${item.status === 'done' ? 'concluída' : 'parcial'}`}
                          checked={chosen.includes(item.id)}
                          onCheckedChange={(checked) =>
                            setSelected(
                              checked
                                ? [...chosen, item.id]
                                : chosen.filter((value) => value !== item.id),
                            )
                          }
                        />
                      ))}
                    </div>
                  ) : (
                    <EmptyState
                      title="Nada relatado ainda"
                      description="Relate atividades concluídas ou parciais neste currículo antes de gerar revisões."
                    />
                  )
                ) : (
                  <p className="prose">
                    Sessão: {session.data?.topic}
                    {session.data?.activityIds.length
                      ? ` · ${session.data.activityIds.length} atividade(s) vinculada(s)`
                      : ' · uma revisão pelo tema da sessão'}
                  </p>
                )}
                <CivilField
                  label="Primeira revisão em"
                  value={plannedDate}
                  onChange={setPlannedDate}
                />
                <p className="field-help">Use um dia útil a partir de hoje.</p>
                {error && (
                  <p role="alert" className="error">
                    {error}
                  </p>
                )}
                <div className="actions">
                  <Button
                    type="submit"
                    variant="primary"
                    disabled={!canGenerate || (Boolean(curriculumId) && !chosen.length)}
                  >
                    Gerar revisões
                  </Button>
                </div>
              </fieldset>
            </form>
          </Surface>
        </EnvironmentBoundary>
      )}
    </>
  );
}

async function sha256(value: string) {
  const bytes = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)),
  );
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
const describe = (value: StudyImportEntry['after'] | StudyImportEntry['before']) =>
  value
    ? `${value.title} · ${kindLabels[value.kind] ?? value.kind}${value.pages.length ? ` · p. ${value.pages.join(', ')}` : ''}`
    : '';
const actionLabels: Record<StudyImportEntry['action'], string> = {
  added: 'Nova',
  changed: 'Alterada',
  removed: 'Ausente na nova versão',
  renamed: 'Provavelmente renomeada',
  unchanged: 'Igual',
};

export function CurriculumImport() {
  const { id } = useParams(),
    { scope } = useApp(),
    read = useEnvironmentRead<StudyCurriculum>(studyPath(`curricula/${id}`, scope));
  return (
    <>
      <PageTitle
        eyebrow="Estudos / Currículo"
        title="Atualizar com nova versão"
        description="Cole a nova versão, compare e aplique só o que escolher. Atividades com progresso, sessões, relatos ou revisões são protegidas."
      />
      <EnvironmentBoundary data={read.data} error={read.error} refresh={read.refresh}>
        {read.data && <ImportForm key={read.data.id} curriculum={read.data} />}
      </EnvironmentBoundary>
    </>
  );
}
function ImportForm({ curriculum }: { curriculum: StudyCurriculum }) {
  const { scope, session, state, save, busy, pending, blocked } = useApp(),
    navigate = useNavigate();
  const [outline, setOutline] = useState(''),
    [diff, setDiff] = useState<StudyPreview | null>(null),
    [selected, setSelected] = useState<string[]>([]),
    [confirmed, setConfirmed] = useState<{
      preview: StudyPreview;
      body: Record<string, unknown>;
    } | null>(null),
    [error, setError] = useState(''),
    [working, setWorking] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const { release, confirmLeave } = useDraftGuard(Boolean(outline || selected.length));
  async function post<T>(path: string, body: unknown) {
    if (!session) throw new Error('Sessão expirada. Recarregue a página.');
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    return request<T>(studyPath(path, scope), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrfToken },
      body: JSON.stringify(body),
      signal: abort.signal,
    });
  }
  async function compare() {
    setWorking(true);
    setError('');
    setConfirmed(null);
    try {
      const result = await post<StudyPreview>(`curricula/${curriculum.id}/import-preview`, {
        outline,
      });
      setDiff(result);
      setSelected(
        (result.entries ?? [])
          .filter(
            (entry) => !entry.protected && (entry.action === 'added' || entry.action === 'changed'),
          )
          .map((entry) => entry.key),
      );
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setWorking(false);
    }
  }
  function choose(key: string, checked: boolean) {
    setConfirmed(null);
    setSelected(checked ? [...selected, key] : selected.filter((value) => value !== key));
  }
  async function confirm() {
    if (!diff) return;
    setWorking(true);
    setError('');
    try {
      const chosen = (diff.entries ?? []).filter((entry) => selected.includes(entry.key));
      const body = {
        expectedVersion: diff.curriculumVersion ?? curriculum.version,
        sourceHash: await sha256(outline),
        activities: chosen.flatMap((entry) => (entry.activity ? [entry.activity] : [])),
        removeIds: chosen.flatMap((entry) =>
          entry.action === 'removed' && entry.activityId ? [entry.activityId] : [],
        ),
      };
      const preview = await post<StudyPreview>(`curricula/${curriculum.id}/content-preview`, body);
      setConfirmed({ preview, body });
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setWorking(false);
    }
  }
  async function apply() {
    if (!confirmed) return;
    setError('');
    try {
      const body = confirmed.body as {
        expectedVersion: number;
        sourceHash: string;
        activities: NonNullable<StudyImportEntry['activity']>[];
        removeIds: string[];
      };
      const result = await save(
        {
          type: 'studyCurriculum.content',
          scope,
          curriculumId: curriculum.id,
          ...body,
          fingerprint: confirmed.preview.fingerprint,
          expectedRevision: confirmed.preview.revision,
        },
        `/estudos/curriculos/${curriculum.id}`,
      );
      if (result) {
        release();
        navigate(`/estudos/curriculos/${curriculum.id}`);
      }
    } catch (reason) {
      setError(messageOf(reason));
    }
  }
  const entries = diff?.entries ?? [];
  const unchanged = entries.filter((entry) => entry.action === 'unchanged');
  const relevant = entries.filter((entry) => entry.action !== 'unchanged');
  const stale = Boolean(confirmed && (state?.revision ?? 0) > confirmed.preview.revision);
  const blockedOnCurriculum = blocked({ type: 'studyCurriculum.content', scope, curriculumId: curriculum.id });
  return (
    <>
      {confirmLeave}
      <Surface>
        <div className="study-fields" data-dirty={Boolean(outline || selected.length)}>
          <label>
            Nova versão (uma atividade por linha)
            <TextAreaField
              rows={10}
              maxLength={200000}
              value={outline}
              placeholder={
                'Ex.: [Fictício] Aula 1 — Introdução | aula | p. 1-12\n[Fictício] Lista de exercícios 1 | exercícios'
              }
              onChange={(event) => {
                setOutline(event.target.value);
                setDiff(null);
                setConfirmed(null);
              }}
            />
          </label>
          <p className="field-help">
            Tipo (aula, leitura, exercícios, revisão, avaliação, outra) e páginas são opcionais,
            separados por “|”. Sem tipo ou páginas, o valor atual é mantido. As linhas são
            comparadas pelo título.
          </p>
          <div className="actions">
            <Button
              disabled={!outline.trim() || working || blockedOnCurriculum}
              onClick={() => void compare()}
            >
              {working && !diff ? 'Comparando…' : 'Comparar com o currículo atual'}
            </Button>
          </div>
        </div>
      </Surface>
      {diff && (
        <Surface label="Diferenças encontradas">
          <SectionHeader
            title="Diferenças encontradas"
            description={`${relevant.length} diferença(s) · ${unchanged.length} atividade(s) iguais`}
          />
          {diff.warnings.map((warning) => (
            <p key={warning} className="field-help">
              {warning}
            </p>
          ))}
          {relevant.length === 0 ? (
            <EmptyState
              title="Nada a atualizar"
              description="A nova versão coincide com o currículo atual."
            />
          ) : (
            <ul className="study-import-list">
              {relevant.map((entry) => (
                <li key={entry.key} className="study-record" data-protected={entry.protected}>
                  <span className="status">
                    {actionLabels[entry.action]}
                    {entry.protected ? ' · Protegida' : ''}
                  </span>
                  {entry.before && entry.after ? (
                    <p>
                      Antes: {describe(entry.before)}
                      <br />
                      Depois: {describe(entry.after)}
                    </p>
                  ) : (
                    <p>{describe(entry.after ?? entry.before)}</p>
                  )}
                  {entry.protected ? (
                    <p className="field-help">{entry.reason} Permanece exatamente como está.</p>
                  ) : (
                    <CheckboxField
                      label={
                        entry.action === 'removed'
                          ? 'Remover do currículo'
                          : entry.action === 'renamed'
                            ? 'Confirmar como renomeação (mantém identidade, histórico e agenda)'
                            : entry.action === 'added'
                              ? 'Incluir no currículo'
                              : 'Aplicar esta alteração'
                      }
                      checked={selected.includes(entry.key)}
                      onCheckedChange={(checked) => choose(entry.key, checked === true)}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
          {unchanged.length > 0 && (
            <Disclosure label={`Atividades iguais (${unchanged.length})`}>
              <ul>
                {unchanged.map((entry) => (
                  <li key={entry.key}>
                    {describe(entry.after)}
                    {entry.protected ? ` · protegida (${entry.reason})` : ''}
                  </li>
                ))}
              </ul>
            </Disclosure>
          )}
          <div className="actions">
            <Button
              disabled={!selected.length || working || blockedOnCurriculum}
              onClick={() => void confirm()}
            >
              Conferir {selected.length} mudança(s) selecionada(s)
            </Button>
          </div>
          {confirmed && (
            <section aria-label="Prévia confirmada" className="study-fields">
              <p>
                {confirmed.preview.changes.length} mudança(s) conferida(s) pelo servidor. O que não
                foi selecionado permanece.
              </p>
              {confirmed.preview.warnings.map((warning) => (
                <p key={warning} className="field-help">
                  {warning}
                </p>
              ))}
              {stale && <p role="alert">O contexto mudou. Confira a seleção novamente.</p>}
              <div className="actions">
                <Button
                  variant="primary"
                  disabled={stale || blockedOnCurriculum}
                  onClick={() => void apply()}
                >
                  Aplicar mudanças selecionadas
                </Button>
              </div>
            </section>
          )}
        </Surface>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </>
  );
}
