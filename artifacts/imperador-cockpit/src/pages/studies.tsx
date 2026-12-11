import { useMemo, useState } from 'react';
import { Link, useLocation } from 'wouter';
import {
  Archive,
  BookOpen,
  Brain,
  CalendarDays,
  CalendarPlus,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock3,
  GraduationCap,
  Layers,
  ListChecks,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  Timer,
  Pencil,
} from 'lucide-react';
import type {
  CurriculumActivity,
  StudyActivityKind,
  StudyBlock,
  StudyCurriculum,
  StudyEvaluation,
  StudyOverview,
  StudyReview,
  StudySession,
  StudySubject,
} from '@imperador/contracts';
import { useV1, useV1Query } from '@/lib/v1-context';
import { useStudyCollection } from '@/lib/use-study-collection';
import { StudyActivityResult, type StudyResultTarget } from '@/components/study-activity-result';
import { StudyEvaluations } from '@/components/study-evaluations';
import { AdvancedStudiesPanel } from '@/components/advanced-studies-panel';
import { StudyReviewResult } from '@/components/study-review-result';
import { StudyReviewPlan } from '@/components/study-review-plan';
import { StudyBlockPlan } from '@/components/study-block-plan';
import '@/components/studies.css';
import { fmtDate, fmtDateTime, fmtMinutes, fmtSeconds, isoDate, itemsOf, messageOf } from '@/lib/v1-api';
import { DarkSelect, DatePicker, Empty, ErrorState, Field, Modal, PageHead, Skeleton, Stat, TimePicker, tones } from '@/components/kit';

type Tab = 'schedules' | 'subjects' | 'sessions' | 'evaluations' | 'reviews' | 'advanced';
type StudyForm = 'subject' | 'lesson' | 'curriculum' | 'session' | 'review';

const kindLabel: Record<StudyActivityKind, string> = {
  lesson: 'Aula',
  reading: 'Leitura',
  exercise: 'Exercícios',
  review: 'Revisão',
  assessment: 'Avaliação',
  other: 'Outro',
};

const statusBadge: Record<CurriculumActivity['status'], { label: string; tone: string }> = {
  done: { label: 'Concluída', tone: 'mint' },
  partial: { label: 'Parcial', tone: 'gold' },
  not_done: { label: 'Pendente', tone: 'sky' },
  unknown: { label: 'A estudar', tone: 'sky' },
};

export default function Studies() {
  const { scope, setScope } = useV1();
  if (scope !== 'pessoal')
    return (
      <>
        <PageHead kicker="Ambiente · Estudos" title="Estudos" sub="Matérias, cronogramas de aulas com tarefas automáticas, barras de progresso e foco integrado." />
        <Empty
          icon={<ShieldCheck size={18} />}
          title="Estudos vivem no âmbito Pessoal"
          action={<button className="c-primary" onClick={() => setScope('pessoal')} data-testid="button-switch-pessoal">Alternar para Pessoal</button>}
        >
          O isolamento de âmbitos mantém o seu aprendizado separado do trabalho. Alterne para Pessoal para gerenciar matérias, cronogramas e sessões.
        </Empty>
      </>
    );
  return <StudiesInner />;
}

function StudiesInner() {
  const { scope, state, stateQuery, run, pending } = useV1();
  const [, navigate] = useLocation();
  const [tab, setTab] = useState<Tab>('schedules');
  const [selectedSubjectFilter, setSelectedSubjectFilter] = useState('');
  const [selectedCurriculumId, setSelectedCurriculumId] = useState<string | null>(null);
  const [formErrors, setFormErrors] = useState<Partial<Record<StudyForm, string>>>({});
  const clearFormError = (key: StudyForm) => setFormErrors((errors) => ({ ...errors, [key]: '' }));
  const formErrorHandler = (key: StudyForm) => (error: unknown) => setFormErrors((errors) => ({ ...errors, [key]: messageOf(error) }));

  // Read every page before displaying totals or resolving relationships.
  const ov = useV1Query<StudyOverview>(`/api/v1/study/overview?scope=${scope}`);
  const subjects = useStudyCollection<StudySubject>(`/api/v1/study-subjects?scope=${scope}`);
  const curricula = useStudyCollection<StudyCurriculum>(`/api/v1/study/curricula?scope=${scope}`);
  const activitiesQ = useStudyCollection<CurriculumActivity>(`/api/v1/study/activities?scope=${scope}`);
  const blocksQ = useStudyCollection<StudyBlock>(`/api/v1/study/blocks?scope=${scope}`);
  const sessions = useStudyCollection<StudySession>(`/api/v1/study/sessions?scope=${scope}`);
  const reviews = useStudyCollection<StudyReview>(`/api/v1/study/reviews?scope=${scope}`);
  const today = ov.data?.today ?? isoDate();

  const subjectList = itemsOf<StudySubject>(subjects.data).filter((s) => !s.archivedAt);
  const curriculaList = itemsOf<StudyCurriculum>(curricula.data).filter((c) => !c.archivedAt);
  const allActivities = itemsOf<CurriculumActivity>(activitiesQ.data).filter((a) => !a.archivedAt);
  const historicalBlocks = itemsOf<StudyBlock>(blocksQ.data).filter((b) => !b.archivedAt);
  const allBlocks = historicalBlocks.filter((b) => b.status !== 'cancelled');

  const subjectName = (id: string | null) => subjectList.find((s) => s.id === id)?.name ?? 'Tema livre';

  // Map activityId -> StudyBlock (which holds the auto-created taskId!)
  const blockByActivity = useMemo(() => {
    const map = new Map<string, StudyBlock>();
    for (const b of allBlocks) {
      for (const aid of b.activityIds) {
        if (!map.has(aid)) map.set(aid, b);
      }
    }
    return map;
  }, [allBlocks]);

  // Modals
  const [subjectModal, setSubjectModal] = useState(false);
  const [editingSubject, setEditingSubject] = useState<StudySubject | null>(null);
  const [subForm, setSubForm] = useState({ name: '', objective: '', tags: '' });

  const [scheduleLessonModal, setScheduleLessonModal] = useState(false);
  const [lessonForm, setLessonForm] = useState({
    subjectId: '',
    activityId: '' as string,
    title: '',
    kind: 'lesson' as StudyActivityKind,
    date: isoDate(),
    time: '',
    minutes: '50',
    notes: '',
  });

  const [curriculumModal, setCurriculumModal] = useState(false);
  const [currForm, setCurrForm] = useState({
    subjectId: '',
    title: '',
    defaultKind: 'lesson' as StudyActivityKind,
    defaultMinutes: '50',
    lines: '',
    autoScheduleStart: '',
  });

  const [sessionModal, setSessionModal] = useState(false);
  const [sessForm, setSessForm] = useState({ subjectId: '', topic: '', date: isoDate(), minutes: '45', note: '' });
  const [reportTarget, setReportTarget] = useState<StudyResultTarget | null>(null);
  const [reviewTarget, setReviewTarget] = useState<StudyReview | null>(null);
  const [reviewPlanTarget, setReviewPlanTarget] = useState<StudyReview | null>(null);
  const [evalAutoOpen, setEvalAutoOpen] = useState(false);
  const [reviewArchiveId, setReviewArchiveId] = useState<string | null>(null);
  const [blockPlanTarget, setBlockPlanTarget] = useState<{ block: StudyBlock; curriculum: StudyCurriculum } | null>(null);

  const [reviewModal, setReviewModal] = useState(false);
  const emptyReview = { subjectId: '', title: '', prompt: '', answer: '', date: today, evaluationId: null as string | null, activityId: null as string | null };
  const [revForm, setRevForm] = useState(emptyReview);
  const createEvaluationReview = (evaluation: StudyEvaluation) => {
    setRevForm({ ...emptyReview, subjectId: evaluation.subjectId, title: evaluation.title, prompt: evaluation.reviewTopics, evaluationId: evaluation.id });
    setReviewModal(true);
  };

  const filteredCurricula = curriculaList.filter((c) =>
    selectedSubjectFilter ? c.subjectId === selectedSubjectFilter : true,
  );

  const activeCurriculum =
    filteredCurricula.find((c) => c.id === selectedCurriculumId) ?? filteredCurricula[0] ?? null;

  const activeActivities = useMemo(
    () =>
      activeCurriculum
        ? allActivities
            .filter((a) => a.curriculumId === activeCurriculum.id)
            .sort((a, b) => a.position - b.position)
        : [],
    [activeCurriculum, allActivities],
  );

  // Subject progress calculation (combines overview + live activities)
  const subjectStats = useMemo(() => {
    const map = new Map<string, { total: number; done: number; partial: number; minutesLeft: number; missingEstimates: number; curricula: number }>();
    for (const s of subjectList) {
      map.set(s.id, { total: 0, done: 0, partial: 0, minutesLeft: 0, missingEstimates: 0, curricula: 0 });
    }
    const currSubject = new Map(curriculaList.map((c) => [c.id, c.subjectId]));
    for (const c of curriculaList) {
      const entry = map.get(c.subjectId);
      if (entry) entry.curricula += 1;
    }
    for (const a of allActivities) {
      const sid = currSubject.get(a.curriculumId);
      if (!sid) continue;
      const entry = map.get(sid);
      if (!entry) continue;
      entry.total += 1;
      if (a.status === 'done') entry.done += 1;
      else {
        if (a.status === 'partial') entry.partial += 1;
        if (a.estimateMinutes) entry.minutesLeft += a.estimateMinutes;
        else entry.missingEstimates += 1;
      }
    }
    return map;
  }, [subjectList, curriculaList, allActivities]);

  const totalActivitiesCount = allActivities.length;
  const totalDoneCount = allActivities.filter((a) => a.status === 'done').length;
  const collectionReady = subjects.isSuccess && curricula.isSuccess && activitiesQ.isSuccess;
  const globalPct = collectionReady && totalActivitiesCount ? Math.round((totalDoneCount / totalActivitiesCount) * 100) : null;

  const createSubject = async () => {
    if (!subForm.name.trim()) return;
    clearFormError('subject');
    const tags = subForm.tags.split(',').map((t) => t.trim()).filter(Boolean);
    const r = await run(
      (editingSubject
        ? { type: 'subject.update', scope, subjectId: editingSubject.id, expectedVersion: editingSubject.version, name: subForm.name.trim(), objective: subForm.objective.trim(), tags }
        : { type: 'subject.create', scope, name: subForm.name.trim(), objective: subForm.objective.trim(), ...(tags.length ? { tags } : {}) }) as never,
      editingSubject ? 'Matéria atualizada.' : 'Matéria cadastrada.',
      { onError: formErrorHandler('subject') },
    );
    if (r) {
      setSubjectModal(false);
      setEditingSubject(null);
      setSubForm({ name: '', objective: '', tags: '' });
    }
  };

  // Schedules a real lesson/topic in the subject schedule AND automatically creates the linked task in Tarefas!
  const submitLessonSchedule = async () => {
    if (!lessonForm.subjectId || !lessonForm.title.trim() || !lessonForm.date) return;
    clearFormError('lesson');
    const r = await run(
      {
        type: 'studyActivity.schedule',
        scope,
        subjectId: lessonForm.subjectId,
        activityId: lessonForm.activityId || null,
        title: lessonForm.title.trim(),
        kind: lessonForm.kind,
        date: lessonForm.date,
        time: lessonForm.time || null,
        minutes: lessonForm.minutes ? Number(lessonForm.minutes) : null,
        notes: lessonForm.notes.trim(),
      },
      'Aula agendada no cronograma e tarefa criada automaticamente em Tarefas.',
      { onError: formErrorHandler('lesson') },
    );
    if (r) {
      setScheduleLessonModal(false);
      setLessonForm({ subjectId: lessonForm.subjectId, activityId: '', title: '', kind: 'lesson', date: isoDate(), time: '', minutes: '50', notes: '' });
    }
  };

  // Creates a full curriculum (cronograma de aulas) with multiple lessons/topics
  const submitCurriculum = async () => {
    if (!currForm.subjectId || !currForm.title.trim() || !currForm.lines.trim()) return;
    clearFormError('curriculum');
    const lines = currForm.lines.split('\n').map((l) => l.trim()).filter(Boolean);
    const est = currForm.defaultMinutes ? Number(currForm.defaultMinutes) : null;
    const r = await run(
      {
        type: 'studyCurriculum.create',
        scope,
        subjectId: currForm.subjectId,
        projectId: null,
        referenceId: null,
        title: currForm.title.trim(),
        sourceHash: null,
        activities: lines.map((title) => ({
          title,
          kind: currForm.defaultKind,
          pages: [],
          referenceIds: [],
          originalDate: currForm.autoScheduleStart || null,
          estimateMinutes: est,
        })),
      },
      'Cronograma criado com todas as aulas.',
      { onError: formErrorHandler('curriculum') },
    );
    if (r) {
      setCurriculumModal(false);
      setSelectedCurriculumId(r.receipt.entityId);
      setCurrForm({ subjectId: currForm.subjectId, title: '', defaultKind: 'lesson', defaultMinutes: '50', lines: '', autoScheduleStart: '' });
    }
  };

  // Cancelled blocks retain the exact relationship for correcting an earlier report.
  const linkedTasks = (act: CurriculumActivity) => {
    const ids = new Set(historicalBlocks.filter((block) => block.curriculumId === act.curriculumId && block.activityIds.includes(act.id)).map((block) => block.taskId));
    return state?.tasks.filter((task) => ids.has(task.id) && task.scope === scope && !task.archivedAt) ?? [];
  };
  const markActivityStatus = (curriculum: StudyCurriculum, activity: CurriculumActivity, status: StudyResultTarget['status']) => {
    setReportTarget({ curriculum, activity, status, tasks: linkedTasks(activity) });
  };
  const refreshReportTarget = async () => {
    if (!reportTarget) return false;
    const [curriculaResult, activitiesResult, blocksResult, stateResult] = await Promise.all([
      curricula.refetch(), activitiesQ.refetch(), blocksQ.refetch(), stateQuery.refetch(),
    ]);
    if ([curriculaResult, activitiesResult, blocksResult, stateResult].some((result) => result.isError)) return false;
    const curriculum = curriculaResult.data?.find((item) => item.id === reportTarget.curriculum.id && !item.archivedAt);
    const activity = activitiesResult.data?.find((item) => item.id === reportTarget.activity.id && !item.archivedAt);
    if (!curriculum || !activity) return false;
    const ids = new Set(blocksResult.data?.filter((block) => !block.archivedAt && block.curriculumId === curriculum.id && block.activityIds.includes(activity.id)).map((block) => block.taskId));
    setReportTarget({ ...reportTarget, curriculum, activity, tasks: stateResult.data?.tasks.filter((task) => ids.has(task.id) && !task.archivedAt && task.scope === scope) ?? [] });
    return true;
  };

  const openScheduleExisting = (curr: StudyCurriculum, act: CurriculumActivity) => {
    setLessonForm({
      subjectId: curr.subjectId,
      activityId: act.id,
      title: act.title,
      kind: act.kind,
      date: today,
      time: '',
      minutes: act.estimateMinutes ? String(act.estimateMinutes) : '',
      notes: act.notes ?? '',
    });
    setScheduleLessonModal(true);
  };

  return (
    <>
      <PageHead
        kicker="Ambiente · Estudos · Pessoal"
        title="Estudos"
        sub="Planeje atividades, registre o que realizou, avalie resultados e revise. Concluir uma atividade não comprova domínio."
      >
        <button className="c-secondary" onClick={() => setSubjectModal(true)} data-testid="button-new-subject">
          <GraduationCap size={14} /> Nova matéria
        </button>
        <button
          className="c-secondary"
          disabled={subjectList.length === 0}
          onClick={() => {
            setCurrForm((prev) => ({ ...prev, subjectId: prev.subjectId || subjectList[0]?.id || '' }));
            setCurriculumModal(true);
          }}
          data-testid="button-new-curriculum"
        >
          <Layers size={14} /> Novo cronograma (lote)
        </button>
        <button
          className="c-primary"
          disabled={subjectList.length === 0}
          onClick={() => {
            setLessonForm({
              subjectId: selectedSubjectFilter || subjectList[0]?.id || '',
              activityId: '',
              title: '',
              kind: 'lesson',
              date: isoDate(),
              time: '',
              minutes: '50',
              notes: '',
            });
            setScheduleLessonModal(true);
          }}
          data-testid="button-schedule-lesson"
        >
          <CalendarPlus size={14} /> Agendar aula + tarefa
        </button>
      </PageHead>

      <section className="c-overview">
        <Stat tone="mint" icon={<CheckCircle2 size={13} />} label="Atividades realizadas" value={globalPct === null ? '—' : `${globalPct}%`} detail={collectionReady ? `${totalDoneCount} de ${totalActivitiesCount} atividades concluídas` : 'Aguardando dados completos'} testid="stat-study-progress" />
        <Stat tone="sky" icon={<GraduationCap size={13} />} label="Matérias ativas" value={subjects.isSuccess ? subjectList.length : '—'} detail={curricula.isSuccess ? `${curriculaList.length} cronograma(s)` : 'Cronogramas indisponíveis'} testid="stat-subjects" />
        <Stat tone="violet" icon={<Clock3 size={13} />} label="Tempo estudado" value={ov.isSuccess ? fmtSeconds(ov.data.measuredSeconds + ov.data.confirmedSeconds) : '—'} detail={ov.isSuccess ? `${ov.data.completedSessions} sessões · tempo medido e relatado` : 'Resumo indisponível'} testid="stat-study-time" />
        <Stat tone="gold" icon={<Brain size={13} />} label="Revisões vencidas" value={ov.isSuccess ? ov.data.dueReviews : '—'} detail={ov.isSuccess ? (ov.data.nextReviewAt ? `Próximo vencimento: ${fmtDateTime(ov.data.nextReviewAt)}` : 'Sem próximo vencimento informado') : 'Resumo indisponível'} testid="stat-due-reviews" />
      </section>
      {ov.isError && <ErrorState error={ov.error} onRetry={() => ov.refetch()} />}

      <div className="c-tabs">
        <button data-active={tab === 'advanced'} aria-pressed={tab === 'advanced'} onClick={() => setTab('advanced')} data-testid="tab-advanced">Preparação e evidências</button>
        <button data-active={tab === 'schedules'} aria-pressed={tab === 'schedules'} onClick={() => setTab('schedules')} data-testid="tab-schedules">
          <BookOpen size={13} style={{ display: 'inline', marginRight: 6 }} />Cronogramas de aulas ({curriculaList.length})
        </button>
        <button data-active={tab === 'subjects'} aria-pressed={tab === 'subjects'} onClick={() => setTab('subjects')} data-testid="tab-subjects">
          <GraduationCap size={13} style={{ display: 'inline', marginRight: 6 }} />Matérias e Progresso ({subjectList.length})
        </button>
        <button data-active={tab === 'sessions'} aria-pressed={tab === 'sessions'} onClick={() => setTab('sessions')} data-testid="tab-sessions">
          <Clock3 size={13} style={{ display: 'inline', marginRight: 6 }} />Sessões registradas
        </button>
        <button data-active={tab === 'evaluations'} aria-pressed={tab === 'evaluations'} onClick={() => setTab('evaluations')} data-testid="tab-evaluations">
          <ClipboardCheck size={13} style={{ display: 'inline', marginRight: 6 }} />Avaliações
        </button>
        <button data-active={tab === 'reviews'} aria-pressed={tab === 'reviews'} onClick={() => setTab('reviews')} data-testid="tab-reviews">
          <Brain size={13} style={{ display: 'inline', marginRight: 6 }} />Revisões
        </button>
      </div>

      {tab === 'schedules' && (
        <>
          {subjects.isLoading ? <Skeleton rows={3} /> : subjects.isError ? <ErrorState error={subjects.error} onRetry={() => subjects.refetch()} /> : subjectList.length === 0 ? (
            <Empty
              icon={<GraduationCap size={18} />}
              title="Comece cadastrando sua primeira matéria"
              action={<button className="c-primary" onClick={() => setSubjectModal(true)}><Plus size={13} /> Cadastrar matéria</button>}
            >
              Cada matéria agrupa cronogramas de aulas e assuntos, barras de progresso e tarefas geradas automaticamente.
            </Empty>
          ) : (
            <>
              <div className="c-toolbar">
                <div className="c-filter">
                  <button data-active={!selectedSubjectFilter} onClick={() => setSelectedSubjectFilter('')}>Todas matérias</button>
                  {subjectList.map((s) => (
                    <button key={s.id} data-active={selectedSubjectFilter === s.id} onClick={() => setSelectedSubjectFilter(s.id)}>
                      {s.name}
                    </button>
                  ))}
                </div>
              </div>

              {curricula.isLoading || activitiesQ.isLoading || blocksQ.isLoading ? (
                <Skeleton rows={4} />
              ) : curricula.isError ? (
                <ErrorState error={curricula.error} onRetry={() => curricula.refetch()} />
              ) : activitiesQ.isError ? (
                <ErrorState error={activitiesQ.error} onRetry={() => activitiesQ.refetch()} />
              ) : blocksQ.isError ? (
                <ErrorState error={blocksQ.error} onRetry={() => blocksQ.refetch()} />
              ) : filteredCurricula.length === 0 ? (
                <Empty
                  icon={<CalendarDays size={18} />}
                  title="Nenhum cronograma de aulas ainda"
                  action={
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button className="c-primary" onClick={() => { setLessonForm((p) => ({ ...p, subjectId: selectedSubjectFilter || subjectList[0]?.id || '' })); setScheduleLessonModal(true); }}>
                        <CalendarPlus size={13} /> Agendar primeira aula + tarefa
                      </button>
                      <button className="c-secondary" onClick={() => { setCurrForm((p) => ({ ...p, subjectId: selectedSubjectFilter || subjectList[0]?.id || '' })); setCurriculumModal(true); }}>
                        <Layers size={13} /> Criar cronograma em lote
                      </button>
                    </div>
                  }
                >
                  Agende aulas e assuntos vinculados a uma matéria para gerar automaticamente tarefas no módulo de Tarefas e acompanhá-los no Pomodoro.
                </Empty>
              ) : (
                <div className="c-split c-studies-split">
                  {/* Left: Curricula list with progress bars */}
                  <aside className="c-list">
                    {filteredCurricula.map((c, idx) => {
                      const pct = c.activityCount ? Math.round((c.doneCount / c.activityCount) * 100) : 0;
                      const tone = tones[idx % tones.length];
                      const active = activeCurriculum?.id === c.id;
                      return (
                        <button
                          key={c.id}
                          className="c-project"
                          data-active={active}
                          onClick={() => setSelectedCurriculumId(c.id)}
                          data-testid={`card-curriculum-${c.id}`}
                        >
                          <div className="c-project-top">
                            <span className="c-tone-dot" data-tone={tone} />
                            <span className="c-projectname" style={{ flex: 1 }}>{c.title}</span>
                          </div>
                          <div className="c-item-sub" style={{ marginTop: 4 }}>{subjectName(c.subjectId)}</div>
                          <div className="c-project-bottom">
                            <span className="c-project-percent">{pct}%</span>
                            <span className="c-project-note">{c.doneCount}/{c.activityCount} aulas</span>
                          </div>
                          <div className="c-progress-lg">
                            <div className="c-progress" data-tone={tone} style={{ width: `${pct}%` }} />
                          </div>
                        </button>
                      );
                    })}
                  </aside>

                  {/* Right: Selected Curriculum Lessons & Topics */}
                  {activeCurriculum && (
                    <section className="c-card c-pad" data-testid="panel-curriculum-detail">
                      {(() => {
                        const pct = activeCurriculum.activityCount
                          ? Math.round((activeCurriculum.doneCount / activeCurriculum.activityCount) * 100)
                          : 0;
                        return (
                          <div style={{ marginBottom: 16, paddingBottom: 14, borderBottom: '1px solid var(--line)' }}>
                            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                              <div>
                                <div className="c-panel-sub">{subjectName(activeCurriculum.subjectId)} · CRONOGRAMA</div>
                                <h2 style={{ margin: '4px 0 2px', fontSize: 19, fontWeight: 700 }}>{activeCurriculum.title}</h2>
                                <div className="c-item-sub">
                                  {activeCurriculum.doneCount} concluídas · {activeCurriculum.partialCount} parciais · {Math.max(0, activeCurriculum.activityCount - activeCurriculum.doneCount - activeCurriculum.partialCount)} pendentes
                                </div>
                              </div>
                              <button
                                className="c-primary c-sm"
                                onClick={() => {
                                  setLessonForm({
                                    subjectId: activeCurriculum.subjectId,
                                    activityId: '',
                                    title: '',
                                    kind: 'lesson',
                                    date: isoDate(),
                                    time: '',
                                    minutes: '50',
                                    notes: '',
                                  });
                                  setScheduleLessonModal(true);
                                }}
                              >
                                <CalendarPlus size={12} /> Agendar outra aula da matéria
                              </button>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 10 }}>
                              <div className="c-progress-lg" style={{ flex: 1, marginTop: 0 }}>
                                <div className="c-progress" data-tone="mint" style={{ width: `${pct}%` }} />
                              </div>
                              <span className="c-mono" style={{ fontSize: 14, fontWeight: 700, color: 'var(--mint)' }}>{pct}%</span>
                            </div>
                          </div>
                        );
                      })()}

                      {activeActivities.length === 0 ? (
                        <Empty icon={<BookOpen size={18} />} title="Nenhuma aula cadastrada neste cronograma">
                          Este cronograma ainda não contém atividades. O agendamento de novas aulas fica no cronograma da matéria.
                        </Empty>
                      ) : (
                        <div className="c-list">
                          {activeActivities.map((act) => {
                            const blk = blockByActivity.get(act.id);
                            const activityTasks = linkedTasks(act);
                            const linkedTask = activityTasks.find((task) => task.id === blk?.taskId) ?? activityTasks[0];
                            const done = act.status === 'done';
                            const badge = statusBadge[act.status];
                            return (
                              <div className="c-item c-study-activity" key={act.id} data-testid={`row-activity-${act.id}`} style={{ alignItems: 'center' }}>
                                <button
                                  className="c-check"
                                  data-done={done}
                                  disabled={pending}
                                  onClick={() => void markActivityStatus(activeCurriculum, act, done ? 'not_done' : 'done')}
                                  aria-label={done ? 'Reabrir aula' : 'Concluir aula'}
                                  title={done ? 'Reabrir assunto' : 'Marcar assunto como concluído'}
                                >
                                  <Check size={11} />
                                </button>
                                <div className="c-item-main">
                                  <div className="c-item-title" style={{ textDecoration: done ? 'line-through' : 'none', opacity: done ? 0.65 : 1 }}>
                                    {act.title}
                                  </div>
                                  <div className="c-item-sub" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 3 }}>
                                    <span className="c-tag">{kindLabel[act.kind]}</span>
                                    <span className="c-tag" data-tone={badge.tone}>{badge.label}</span>
                                    {act.estimateMinutes && <span>{fmtMinutes(act.estimateMinutes)}</span>}
                                    {blk && <span>Planejada: {fmtDate(blk.date)} {blk.time ? `às ${blk.time}` : ''}</span>}
                                    {act.originalDate && <span>Data original: {fmtDate(act.originalDate)}</span>}
                                    {act.performedOn && <span>{act.status === 'not_done' ? 'Resultado informado' : 'Realizada'}: {fmtDate(act.performedOn)}</span>}
                                    {linkedTask && (
                                      <Link href={`/tarefas?id=${linkedTask.id}`} className="c-tag" data-tone="mint" style={{ textDecoration: 'none' }}>
                                        <ListChecks size={10} /> Tarefa {linkedTask.status === 'completed' ? 'concluída' : 'vinculada'}
                                      </Link>
                                    )}
                                  </div>
                                </div>
                                <div className="c-item-actions">
                                  {blk && !done && <button className="c-secondary c-sm" disabled={pending} onClick={() => setBlockPlanTarget({ block: blk, curriculum: activeCurriculum })} data-testid={`button-replan-activity-${act.id}`}><CalendarDays size={11} /> Reagendar bloco</button>}
                                  {!blk && !done && (
                                    <button
                                      className="c-secondary c-sm"
                                      onClick={() => openScheduleExisting(activeCurriculum, act)}
                                      title="Agendar no calendário e criar tarefa automática em Tarefas"
                                    >
                                      <CalendarPlus size={11} /> Agendar + Tarefa
                                    </button>
                                  )}
                                  {!done && (
                                    <button
                                      className="c-primary c-sm"
                                      onClick={() => navigate(`/foco?curriculo=${activeCurriculum.id}&atividade=${act.id}`)}
                                      data-testid={`button-pomodoro-activity-${act.id}`}
                                    >
                                      <Timer size={11} /> Estudar no Pomodoro
                                    </button>
                                  )}
                                  {act.status !== 'partial' && !done && (
                                    <button className="c-secondary c-sm" disabled={pending} onClick={() => void markActivityStatus(activeCurriculum, act, 'partial')}>
                                      Parcial
                                    </button>
                                  )}
                                  {(done || act.status === 'partial') && (
                                    <button className="c-secondary c-sm" disabled={pending} onClick={() => void markActivityStatus(activeCurriculum, act, 'not_done')}>
                                      <RotateCcw size={11} /> Reabrir
                                    </button>
                                  )}
                                  {(done || act.status === 'partial') && <button className="c-secondary c-sm" onClick={() => {
                                    setRevForm({ ...emptyReview, subjectId: activeCurriculum.subjectId, title: act.title, activityId: act.id });
                                    setReviewModal(true);
                                  }}><Brain size={11} /> Criar revisão</button>}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  )}
                </div>
              )}
            </>
          )}
        </>
      )}

      {tab === 'subjects' && (
        subjects.isLoading || curricula.isLoading || activitiesQ.isLoading ? (
          <Skeleton rows={3} h={100} />
        ) : subjects.isError ? (
          <ErrorState error={subjects.error} onRetry={() => subjects.refetch()} />
        ) : curricula.isError ? (
          <ErrorState error={curricula.error} onRetry={() => curricula.refetch()} />
        ) : activitiesQ.isError ? (
          <ErrorState error={activitiesQ.error} onRetry={() => activitiesQ.refetch()} />
        ) : subjectList.length === 0 ? (
          <Empty icon={<GraduationCap size={18} />} title="Nenhuma matéria cadastrada" action={<button className="c-primary" onClick={() => setSubjectModal(true)}><Plus size={13} /> Nova matéria</button>}>
            Cadastre suas matérias para organizar cronogramas de aulas, progresso e sessões Pomodoro.
          </Empty>
        ) : (
          <div className="c-projectgrid">
            {subjectList.map((s, idx) => {
              const st = subjectStats.get(s.id) ?? { total: 0, done: 0, partial: 0, minutesLeft: 0, missingEstimates: 0, curricula: 0 };
              const pct = st.total ? Math.round((st.done / st.total) * 100) : 0;
              const tone = tones[idx % tones.length];
              return (
                <article className="c-card c-pad" key={s.id} data-testid={`row-subject-${s.id}`}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className="c-tone-dot" data-tone={tone} />
                    <strong style={{ flex: 1, fontSize: 14 }}>{s.name}</strong>
                    <button
                      className="c-iconbtn"
                      title="Editar nome e objetivo"
                      aria-label={`Editar matéria ${s.name}`}
                      onClick={() => { setEditingSubject(s); setSubForm({ name: s.name, objective: s.objective, tags: s.tags.join(', ') }); setSubjectModal(true); }}
                      data-testid={`button-edit-subject-${s.id}`}
                    >
                      <Pencil size={13} />
                    </button>
                    <button
                      className="c-iconbtn"
                      title="Arquivar matéria"
                      aria-label={`Arquivar matéria ${s.name}`}
                      onClick={() => void run({ type: 'subject.archive', scope, subjectId: s.id, expectedVersion: s.version }, 'Matéria arquivada.')}
                    >
                      <Archive size={13} />
                    </button>
                  </div>
                  <p style={{ margin: '6px 0 10px', fontSize: 12, color: 'var(--muted-c)', minHeight: 32 }}>
                    {s.objective || 'Sem objetivo declarado.'}
                  </p>
                  {s.tags.length > 0 && (
                    <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginBottom: 10 }}>
                      {s.tags.map((t) => <span key={t} className="c-tag">{t}</span>)}
                    </div>
                  )}
                  <div className="c-project-bottom" style={{ marginTop: 4 }}>
                    <span className="c-project-percent">{st.total ? `${pct}%` : '—'}</span>
                    <span className="c-project-note">
                      {st.done}/{st.total} aulas · {st.curricula} cronograma(s)
                      {st.minutesLeft > 0 ? ` · ${fmtMinutes(st.minutesLeft)} estimados para atividades pendentes e parciais` : ''}
                      {st.missingEstimates > 0 ? ` · ${st.missingEstimates} sem estimativa` : ''}
                    </span>
                  </div>
                  <div className="c-progress-lg">
                    <div className="c-progress" data-tone={tone} style={{ width: `${pct}%` }} />
                  </div>
                  <div style={{ display: 'flex', gap: 6, marginTop: 12 }}>
                    <button
                      className="c-primary c-sm"
                      style={{ flex: 1 }}
                      onClick={() => {
                        setLessonForm({ subjectId: s.id, activityId: '', title: '', kind: 'lesson', date: isoDate(), time: '', minutes: '50', notes: '' });
                        setScheduleLessonModal(true);
                      }}
                    >
                      <CalendarPlus size={12} /> Agendar aula
                    </button>
                    <button
                      className="c-secondary c-sm"
                      onClick={() => { setSelectedSubjectFilter(s.id); setTab('schedules'); }}
                    >
                      Ver cronogramas
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )
      )}

      {tab === 'sessions' && (
        <>
          <div className="c-toolbar">
            <span className="c-panel-sub c-grow">{itemsOf<StudySession>(sessions.data).length} sessões registradas</span>
            <button className="c-primary c-sm" onClick={() => setSessionModal(true)}><Plus size={13} /> Registrar sessão manual</button>
          </div>
          {sessions.isLoading ? <Skeleton rows={4} /> : sessions.isError ? <ErrorState error={sessions.error} onRetry={() => sessions.refetch()} /> : itemsOf<StudySession>(sessions.data).length === 0 ? (
            <Empty icon={<Clock3 size={18} />} title="Nenhuma sessão registrada" action={<button className="c-primary" onClick={() => navigate('/foco')}><Play size={13} /> Ir para Pomodoro</button>}>
              Estude um assunto pelo Pomodoro ou registre sessões manuais para contabilizar seu tempo.
            </Empty>
          ) : (
            <div className="c-list">
              {itemsOf<StudySession>(sessions.data).map((s) => (
                <div className="c-item" key={s.id} data-testid={`row-session-${s.id}`}>
                  <Clock3 size={14} color="var(--mint)" />
                  <div className="c-item-main">
                    <div className="c-item-title">{s.topic || subjectName(s.subjectId)}</div>
                    <div className="c-item-sub">{fmtDate(s.date)} · {subjectName(s.subjectId)} · {s.measurementMode === 'measured' ? 'medida' : 'relatada'}{s.note ? ` · ${s.note}` : ''}</div>
                  </div>
                  <span className="c-tag" data-tone={s.status === 'completed' ? 'mint' : 'gold'}>{fmtSeconds(s.effectiveSeconds)}</span>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {tab === 'evaluations' && <StudyEvaluations autoOpen={evalAutoOpen} onAutoOpened={() => setEvalAutoOpen(false)} subjects={subjectList} curricula={curriculaList} today={today} onCreateReview={createEvaluationReview} />}
      {tab === 'advanced' && <AdvancedStudiesPanel subjects={subjectList} curricula={curriculaList} onOpenEvaluations={()=>{setEvalAutoOpen(true);setTab('evaluations')}} />}

      {tab === 'reviews' && (
        <>
          <div className="c-toolbar">
            <span className="c-panel-sub c-grow">{reviews.isSuccess ? `${reviews.data.length} cartões de revisão` : 'Carregando cartões'} · limites aplicados por matéria e configuração</span>
            <button className="c-primary c-sm" onClick={() => { setRevForm(emptyReview); setReviewModal(true); }}><Plus size={13} /> Novo cartão de revisão</button>
          </div>
          {reviews.isLoading ? <Skeleton rows={4} /> : reviews.isError ? <ErrorState error={reviews.error} onRetry={() => reviews.refetch()} /> : itemsOf<StudyReview>(reviews.data).length === 0 ? (
            <Empty icon={<Brain size={18} />} title="Nenhum cartão de revisão">Crie cartões para revisar assuntos com algoritmo de repetição espaçada FSRS.</Empty>
          ) : (
            <div className="c-list">
              {itemsOf<StudyReview>(reviews.data).map((r) => {
                const due = r.eligibility?.canReview === true;
                return (
                  <div className="c-item c-study-review" key={r.id} data-testid={`row-review-${r.id}`}>
                    <Brain size={14} color={due ? 'var(--gold)' : 'var(--violet)'} />
                    <div className="c-item-main">
                      <div className="c-item-title">{r.title}</div>
                      <div className="c-item-sub">{subjectName(r.subjectId)} · {r.mode === 'fsrs' ? 'FSRS' : 'Manual'} · intervalo até {fmtDateTime(r.dueAt)} · planejada {fmtDate(r.plannedDate)} · {r.repetitions} revisões realizadas</div>
                      {!due && <div className="c-item-sub">{r.eligibility?.message ?? 'Disponibilidade ainda não confirmada. Atualize os dados antes de revisar.'}</div>}
                    </div>
                    {due ? (
                      <div className="c-item-actions">
                        <button className="c-primary c-sm" disabled={pending} onClick={() => setReviewTarget(r)} data-testid={`button-review-${r.id}`}>Revisar agora</button>
                      </div>
                    ) : (
                      <span className="c-tag">{r.status === 'active' ? 'Agendada' : r.status === 'suspended' ? 'Suspensa' : 'Encerrada'}</span>
                    )}
                    {r.status === 'active' && <button className="c-secondary c-sm" onClick={() => setReviewPlanTarget(r)}>Replanejar</button>}
                    <details className="c-more c-row-menu" data-testid={`menu-review-${r.id}`}>
                      <summary aria-label={`Ações do cartão ${r.title}`}>Ações</summary>
                      <div style={{ display: 'grid', gap: 4, marginTop: 6 }}>
                        {r.status !== 'closed' && (
                          <button className="c-secondary c-sm" disabled={pending} data-testid={`button-review-state-${r.id}`}
                            onClick={() => void run({ type: 'studyReview.state', scope, id: r.id, expectedVersion: r.version, status: r.status === 'active' ? 'suspended' : 'active' }, r.status === 'active' ? 'Cartão suspenso. O histórico foi preservado.' : 'Cartão reativado.')}>
                            {r.status === 'active' ? 'Suspender' : 'Reativar'}
                          </button>
                        )}
                        {reviewArchiveId === r.id ? (
                          <>
                            <span className="c-item-sub">Arquivar tira o cartão da fila; o histórico de revisões permanece. Dá para restaurar.</span>
                            <button className="c-secondary c-sm c-danger" disabled={pending} data-testid={`button-review-archive-confirm-${r.id}`}
                              onClick={async () => { const ok = await run({ type: 'studyReview.archive', scope, id: r.id, expectedVersion: r.version }, 'Cartão arquivado.'); if (ok) setReviewArchiveId(null); }}>Confirmar arquivamento</button>
                            <button className="c-secondary c-sm" onClick={() => setReviewArchiveId(null)}>Voltar</button>
                          </>
                        ) : (
                          <button className="c-secondary c-sm c-danger" onClick={() => setReviewArchiveId(r.id)} data-testid={`button-review-archive-${r.id}`}>Arquivar</button>
                        )}
                      </div>
                    </details>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {reportTarget && <StudyActivityResult target={reportTarget} today={today} onRefresh={refreshReportTarget} onClose={() => setReportTarget(null)} />}
      {reviewTarget && <StudyReviewResult review={reviewTarget} receivedAt={reviews.dataUpdatedAt} onClose={() => setReviewTarget(null)} />}
      {reviewPlanTarget && <StudyReviewPlan review={reviewPlanTarget} today={today} onClose={() => setReviewPlanTarget(null)} />}
      {blockPlanTarget && <StudyBlockPlan {...blockPlanTarget} activities={allActivities} today={today} onClose={() => setBlockPlanTarget(null)} />}

      {/* Modal: Nova Matéria */}
      <Modal
        open={subjectModal}
        onClose={() => { setSubjectModal(false); setEditingSubject(null); setSubForm({ name: '', objective: '', tags: '' }); }}
        kicker="Estudos · Matéria"
        title={editingSubject ? 'Editar matéria' : 'Cadastrar nova matéria'}
        footer={<><button className="c-secondary" onClick={() => { setSubjectModal(false); setEditingSubject(null); setSubForm({ name: '', objective: '', tags: '' }); }}>Cancelar</button><button className="c-primary" disabled={!subForm.name.trim() || pending} onClick={createSubject} data-testid="button-submit-subject">Salvar matéria</button></>}
      >
        <Field label="Nome da matéria *"><input className="c-input" autoFocus value={subForm.name} onChange={(e) => setSubForm({ ...subForm, name: e.target.value })} placeholder="Ex.: Direito Constitucional, Cálculo II, Inglês B2" data-testid="input-subject-name" /></Field>
        <Field label="Objetivo de estudo"><textarea className="c-input" value={subForm.objective} onChange={(e) => setSubForm({ ...subForm, objective: e.target.value })} placeholder="O que você quer dominar ou qual prova está preparando?" data-testid="input-subject-objective" /></Field>
        <Field label="Tags (separadas por vírgula)"><input className="c-input" value={subForm.tags} onChange={(e) => setSubForm({ ...subForm, tags: e.target.value })} placeholder="Ex.: concurso, base, prioridade" /></Field>
        {formErrors.subject && <p role="alert">{formErrors.subject}</p>}
      </Modal>

      {/* Modal: Agendar Aula + Criar Tarefa Automática */}
      <Modal
        open={scheduleLessonModal}
        onClose={() => setScheduleLessonModal(false)}
        kicker="Cronograma real · Tarefa automática"
        title={lessonForm.activityId ? 'Agendar assunto e criar tarefa' : 'Agendar aula / assunto no cronograma'}
        footer={<><button className="c-secondary" onClick={() => setScheduleLessonModal(false)}>Cancelar</button><button className="c-primary" disabled={!lessonForm.subjectId || !lessonForm.title.trim() || !lessonForm.date || pending} onClick={submitLessonSchedule} data-testid="button-submit-lesson">Agendar e criar tarefa</button></>}
      >
        <p style={{ margin: 0, fontSize: 12.5, color: '#9fc5b1', background: '#102119', border: '1px solid #285a45', borderRadius: 7, padding: '8px 11px' }}>
          Ao confirmar, esta aula entra no cronograma da matéria e uma <b>tarefa vinculada é criada automaticamente</b> no módulo de Tarefas e no Calendário.
        </p>
        <div className="c-row">
          <Field label="Matéria *">
            <DarkSelect
              value={lessonForm.subjectId}
              disabled={!!lessonForm.activityId}
              onChange={(v) => setLessonForm({ ...lessonForm, subjectId: v })}
              options={[{ value: '', label: 'Escolha a matéria' }, ...subjectList.map((s) => ({ value: s.id, label: s.name }))]}
              testId="select-lesson-subject"
            />
          </Field>
          <Field label="Tipo de atividade">
            <DarkSelect
              value={lessonForm.kind}
              disabled={!!lessonForm.activityId}
              onChange={(v) => setLessonForm({ ...lessonForm, kind: v as StudyActivityKind })}
              options={(Object.keys(kindLabel) as StudyActivityKind[]).map((k) => ({ value: k, label: kindLabel[k] }))}
            />
          </Field>
        </div>
        <Field label="Título da aula / assunto *">
          <input className="c-input" autoFocus disabled={!!lessonForm.activityId} value={lessonForm.title} onChange={(e) => setLessonForm({ ...lessonForm, title: e.target.value })} placeholder="Ex.: Aula 04 — Derivadas parciais e regra da cadeia" data-testid="input-lesson-title" />
        </Field>
        <div className="c-row3">
          <Field label="Data *"><DatePicker value={lessonForm.date} onChange={(v) => setLessonForm({ ...lessonForm, date: v })} clearable={false} testId="input-lesson-date" /></Field>
          <Field label="Horário (opcional)"><TimePicker value={lessonForm.time} onChange={(v) => setLessonForm({ ...lessonForm, time: v })} /></Field>
          <Field label="Duração (min)"><input className="c-input" type="number" min={5} value={lessonForm.minutes} onChange={(e) => setLessonForm({ ...lessonForm, minutes: e.target.value })} data-testid="input-lesson-minutes" /></Field>
        </div>
        <Field label="Observações / páginas / link">
          <textarea className="c-input" value={lessonForm.notes} onChange={(e) => setLessonForm({ ...lessonForm, notes: e.target.value })} placeholder="Capítulo, lista de exercícios ou resumo..." />
        </Field>
        {formErrors.lesson && <p role="alert">{formErrors.lesson}</p>}
      </Modal>

      {/* Modal: Criar Cronograma em Lote */}
      <Modal
        open={curriculumModal}
        onClose={() => setCurriculumModal(false)}
        kicker="Estudos · Cronograma em lote"
        title="Novo cronograma de aulas e assuntos"
        footer={<><button className="c-secondary" onClick={() => setCurriculumModal(false)}>Cancelar</button><button className="c-primary" disabled={!currForm.subjectId || !currForm.title.trim() || !currForm.lines.trim() || pending} onClick={submitCurriculum} data-testid="button-submit-curriculum">Criar cronograma</button></>}
      >
        <div className="c-row">
          <Field label="Matéria *">
            <DarkSelect
              value={currForm.subjectId}
              onChange={(v) => setCurrForm({ ...currForm, subjectId: v })}
              options={[{ value: '', label: 'Escolha a matéria' }, ...subjectList.map((s) => ({ value: s.id, label: s.name }))]}
            />
          </Field>
          <Field label="Título do cronograma *">
            <input className="c-input" value={currForm.title} onChange={(e) => setCurrForm({ ...currForm, title: e.target.value })} placeholder="Ex.: Módulo 1 — Fundamentos" />
          </Field>
        </div>
        <div className="c-row3">
          <Field label="Tipo padrão">
            <DarkSelect
              value={currForm.defaultKind}
              onChange={(v) => setCurrForm({ ...currForm, defaultKind: v as StudyActivityKind })}
              options={(Object.keys(kindLabel) as StudyActivityKind[]).map((k) => ({ value: k, label: kindLabel[k] }))}
            />
          </Field>
          <Field label="Estimativa por aula (min)">
            <input className="c-input" type="number" min={5} value={currForm.defaultMinutes} onChange={(e) => setCurrForm({ ...currForm, defaultMinutes: e.target.value })} />
          </Field>
          <Field label="Data-base (opcional)">
            <DatePicker value={currForm.autoScheduleStart} onChange={(v) => setCurrForm({ ...currForm, autoScheduleStart: v })} />
          </Field>
        </div>
        <Field label="Aulas e assuntos (um por linha)">
          <textarea className="c-input" style={{ minHeight: 130 }} value={currForm.lines} onChange={(e) => setCurrForm({ ...currForm, lines: e.target.value })} placeholder={'Aula 01 — Introdução ao tema\nAula 02 — Conceitos essenciais\nAula 03 — Exercícios guiados'} />
        </Field>
        {formErrors.curriculum && <p role="alert">{formErrors.curriculum}</p>}
      </Modal>

      {/* Modal: Sessão manual */}
      <Modal
        open={sessionModal}
        onClose={() => setSessionModal(false)}
        kicker="Estudos · Tempo"
        title="Registrar sessão manual"
        footer={<><button className="c-secondary" onClick={() => setSessionModal(false)}>Cancelar</button><button className="c-primary" disabled={!(Number(sessForm.minutes) > 0) || pending} onClick={async () => {
          clearFormError('session');
          const r = await run({ type: 'studySession.record', scope, subjectId: sessForm.subjectId || null, taskId: null, blockId: null, referenceId: null, topic: sessForm.topic.trim(), date: sessForm.date, seconds: Math.round(Number(sessForm.minutes) * 60), note: sessForm.note.trim() }, 'Sessão registrada.', { onError: formErrorHandler('session') });
          if (r) { setSessionModal(false); setSessForm({ ...sessForm, topic: '', note: '' }); }
        }}>Salvar</button></>}
      >
        <Field label="Matéria (opcional)">
          <DarkSelect
            value={sessForm.subjectId}
            onChange={(v) => setSessForm({ ...sessForm, subjectId: v })}
            options={[{ value: '', label: 'Tema livre' }, ...subjectList.map((s) => ({ value: s.id, label: s.name }))]}
          />
        </Field>
        <Field label="Tópico estudado"><input className="c-input" value={sessForm.topic} onChange={(e) => setSessForm({ ...sessForm, topic: e.target.value })} /></Field>
        <div className="c-row">
          <Field label="Data"><DatePicker value={sessForm.date} onChange={(v) => setSessForm({ ...sessForm, date: v })} clearable={false} /></Field>
          <Field label="Minutos"><input className="c-input" type="number" min={1} value={sessForm.minutes} onChange={(e) => setSessForm({ ...sessForm, minutes: e.target.value })} /></Field>
        </div>
        <Field label="Nota"><input className="c-input" value={sessForm.note} onChange={(e) => setSessForm({ ...sessForm, note: e.target.value })} /></Field>
        {formErrors.session && <p role="alert">{formErrors.session}</p>}
      </Modal>

      {/* Modal: Novo Cartão FSRS */}
      <Modal
        open={reviewModal}
        onClose={() => setReviewModal(false)}
        kicker="Estudos · FSRS"
        title="Novo cartão de revisão espaçada"
        footer={<><button className="c-secondary" onClick={() => setReviewModal(false)}>Cancelar</button><button className="c-primary" disabled={!revForm.title.trim() || !revForm.prompt.trim() || pending} onClick={async () => {
          clearFormError('review');
          const r = await run({ type: 'studyReview.create', scope, subjectId: revForm.subjectId || null, referenceId: null, sessionId: null, evaluationId: revForm.evaluationId, activityId: revForm.activityId, mode: 'fsrs', title: revForm.title.trim(), prompt: revForm.prompt.trim(), answer: revForm.answer.trim(), plannedDate: revForm.date }, 'Cartão FSRS criado.', { onError: formErrorHandler('review') });
          if (r) { setReviewModal(false); setRevForm(emptyReview); }
        }}>Criar cartão</button></>}
      >
        {(revForm.evaluationId || revForm.activityId) && <p className="c-item-sub">Esta revisão manterá o vínculo com {revForm.evaluationId ? 'a avaliação realizada' : 'a atividade selecionada'}. Confirme a pergunta e a resposta antes de criar.</p>}
        <Field label="Matéria (opcional)">
          <DarkSelect
            value={revForm.subjectId}
            disabled={!!revForm.evaluationId || !!revForm.activityId}
            onChange={(v) => setRevForm({ ...revForm, subjectId: v })}
            options={[{ value: '', label: 'Tema livre' }, ...subjectList.map((s) => ({ value: s.id, label: s.name }))]}
          />
        </Field>
        <Field label="Título"><input className="c-input" value={revForm.title} onChange={(e) => setRevForm({ ...revForm, title: e.target.value })} /></Field>
        <Field label="Pergunta"><textarea className="c-input" value={revForm.prompt} onChange={(e) => setRevForm({ ...revForm, prompt: e.target.value })} /></Field>
        <Field label="Resposta"><textarea className="c-input" value={revForm.answer} onChange={(e) => setRevForm({ ...revForm, answer: e.target.value })} /></Field>
        <Field label="Primeira revisão"><DatePicker value={revForm.date} onChange={(v) => setRevForm({ ...revForm, date: v })} clearable={false} /></Field>
        {formErrors.review && <p role="alert">{formErrors.review}</p>}
      </Modal>
    </>
  );
}
