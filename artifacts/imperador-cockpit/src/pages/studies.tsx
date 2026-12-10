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
  Clock3,
  GraduationCap,
  Layers,
  ListChecks,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  Timer,
} from 'lucide-react';
import type {
  CurriculumActivity,
  StudyActivityKind,
  StudyBlock,
  StudyCurriculum,
  StudyOverview,
  StudyReview,
  StudySession,
  StudySubject,
} from '@imperador/contracts';
import { useV1, useV1Query } from '@/lib/v1-context';
import { fmtDate, fmtDateTime, fmtMinutes, fmtSeconds, isoDate, itemsOf } from '@/lib/v1-api';
import { DarkSelect, DatePicker, Empty, ErrorState, Field, Modal, PageHead, Skeleton, Stat, TimePicker, tones } from '@/components/kit';

type Tab = 'schedules' | 'subjects' | 'sessions' | 'reviews';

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
  const { scope, state, run, pending } = useV1();
  const [, navigate] = useLocation();
  const [tab, setTab] = useState<Tab>('schedules');
  const [selectedSubjectFilter, setSelectedSubjectFilter] = useState('');
  const [selectedCurriculumId, setSelectedCurriculumId] = useState<string | null>(null);

  // Queries (API pageSize max = 100)
  const ov = useV1Query<StudyOverview>(`/api/v1/study/overview?scope=${scope}`);
  const subjects = useV1Query<unknown>(`/api/v1/study-subjects?scope=${scope}`);
  const curricula = useV1Query<unknown>(`/api/v1/study/curricula?scope=${scope}&pageSize=100`);
  const activitiesQ = useV1Query<unknown>(`/api/v1/study/activities?scope=${scope}&pageSize=100`);
  const blocksQ = useV1Query<unknown>(`/api/v1/study/blocks?scope=${scope}&pageSize=100`);
  const sessions = useV1Query<unknown>(`/api/v1/study/sessions?scope=${scope}&pageSize=100`);
  const reviews = useV1Query<unknown>(`/api/v1/study/reviews?scope=${scope}&pageSize=100`);

  const subjectList = itemsOf<StudySubject>(subjects.data).filter((s) => !s.archivedAt);
  const curriculaList = itemsOf<StudyCurriculum>(curricula.data).filter((c) => !c.archivedAt);
  const allActivities = itemsOf<CurriculumActivity>(activitiesQ.data).filter((a) => !a.archivedAt);
  const allBlocks = itemsOf<StudyBlock>(blocksQ.data).filter((b) => !b.archivedAt && b.status !== 'cancelled');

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

  const [reviewModal, setReviewModal] = useState(false);
  const [revForm, setRevForm] = useState({ subjectId: '', title: '', prompt: '', answer: '', date: isoDate() });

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
    const map = new Map<string, { total: number; done: number; partial: number; minutesLeft: number; curricula: number }>();
    for (const s of subjectList) {
      map.set(s.id, { total: 0, done: 0, partial: 0, minutesLeft: 0, curricula: 0 });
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
      }
    }
    return map;
  }, [subjectList, curriculaList, allActivities]);

  const totalActivitiesCount = allActivities.length;
  const totalDoneCount = allActivities.filter((a) => a.status === 'done').length;
  const globalPct = totalActivitiesCount ? Math.round((totalDoneCount / totalActivitiesCount) * 100) : 0;

  const createSubject = async () => {
    if (!subForm.name.trim()) return;
    const tags = subForm.tags.split(',').map((t) => t.trim()).filter(Boolean);
    const r = await run(
      { type: 'subject.create', scope, name: subForm.name.trim(), objective: subForm.objective.trim(), ...(tags.length ? { tags } : {}) } as never,
      'Matéria cadastrada.',
    );
    if (r) {
      setSubjectModal(false);
      setSubForm({ name: '', objective: '', tags: '' });
    }
  };

  // Schedules a real lesson/topic in the subject schedule AND automatically creates the linked task in Tarefas!
  const submitLessonSchedule = async () => {
    if (!lessonForm.subjectId || !lessonForm.title.trim() || !lessonForm.date) return;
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
    );
    if (r) {
      setScheduleLessonModal(false);
      setLessonForm({ subjectId: lessonForm.subjectId, activityId: '', title: '', kind: 'lesson', date: isoDate(), time: '', minutes: '50', notes: '' });
    }
  };

  // Creates a full curriculum (cronograma de aulas) with multiple lessons/topics
  const submitCurriculum = async () => {
    if (!currForm.subjectId || !currForm.title.trim()) return;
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
    );
    if (r) {
      setCurriculumModal(false);
      setSelectedCurriculumId(r.receipt.entityId);
      setCurrForm({ subjectId: currForm.subjectId, title: '', defaultKind: 'lesson', defaultMinutes: '50', lines: '', autoScheduleStart: '' });
    }
  };

  // Resolve linked task in Tarefas (from block.taskId or fallback by subjectId + title)
  const findLinkedTask = (curr: StudyCurriculum, act: CurriculumActivity) => {
    const blk = blockByActivity.get(act.id);
    if (blk?.taskId) {
      const byId = state?.tasks.find((t) => t.id === blk.taskId);
      if (byId) return byId;
    }
    return state?.tasks.find((t) => !t.archivedAt && t.studySubjectId === curr.subjectId && t.title === act.title);
  };

  // Marks a lesson/topic as done / partial / not_done and syncs the linked task in Tarefas!
  const markActivityStatus = async (curr: StudyCurriculum, act: CurriculumActivity, status: 'done' | 'partial' | 'not_done') => {
    const r = await run(
      {
        type: 'studyActivity.report',
        scope,
        curriculumId: curr.id,
        expectedVersion: curr.version,
        activityIds: [act.id],
        status,
        performedOn: isoDate(),
        completedPart: status === 'done' ? 'Concluído' : status === 'partial' ? 'Estudo parcial' : '',
        pendingPart: status === 'done' ? '' : 'Retomar revisão',
        note: '',
        correctsReportId: null,
      },
      status === 'done' ? 'Assunto marcado como concluído.' : status === 'partial' ? 'Assunto marcado como parcial.' : 'Assunto reaberto.',
    );
    if (r && status === 'done') {
      const linkedTask = findLinkedTask(curr, act);
      if (linkedTask && linkedTask.status !== 'completed') {
        await run({
          type: 'task.progress',
          scope,
          taskId: linkedTask.id,
          expectedVersion: linkedTask.version,
          kind: 'complete',
          note: 'Concluída via cronograma de Estudos.',
          resolveChecklist: true,
        }, 'Tarefa vinculada também concluída.');
      }
    }
  };

  const openScheduleExisting = (curr: StudyCurriculum, act: CurriculumActivity) => {
    setLessonForm({
      subjectId: curr.subjectId,
      activityId: act.id,
      title: act.title,
      kind: act.kind,
      date: act.originalDate || isoDate(),
      time: '',
      minutes: act.estimateMinutes ? String(act.estimateMinutes) : '50',
      notes: act.notes ?? '',
    });
    setScheduleLessonModal(true);
  };

  const today = isoDate();

  return (
    <>
      <PageHead
        kicker="Ambiente · Estudos · Pessoal"
        title="Estudos"
        sub="Matérias, cronogramas reais de aulas e assuntos com criação automática de tarefas, barras de progresso e foco no Pomodoro."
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
        <Stat tone="mint" icon={<CheckCircle2 size={13} />} label="Progresso geral" value={`${globalPct}%`} detail={`${totalDoneCount} de ${totalActivitiesCount} aulas concluídas`} testid="stat-study-progress" />
        <Stat tone="sky" icon={<GraduationCap size={13} />} label="Matérias ativas" value={subjectList.length} detail={`${curriculaList.length} cronograma(s)`} testid="stat-subjects" />
        <Stat tone="violet" icon={<Clock3 size={13} />} label="Tempo estudado" value={ov.data ? fmtSeconds(ov.data.measuredSeconds + ov.data.confirmedSeconds) : '··'} detail={`${ov.data?.completedSessions ?? 0} sessões`} testid="stat-study-time" />
        <Stat tone="gold" icon={<Brain size={13} />} label="Revisões FSRS" value={ov.data?.dueReviews ?? '··'} detail={ov.data?.nextReviewAt ? `Próxima ${fmtDateTime(ov.data.nextReviewAt)}` : 'Em dia'} testid="stat-due-reviews" />
      </section>

      <div className="c-tabs">
        <button data-active={tab === 'schedules'} aria-pressed={tab === 'schedules'} onClick={() => setTab('schedules')} data-testid="tab-schedules">
          <BookOpen size={13} style={{ display: 'inline', marginRight: 6 }} />Cronogramas de aulas ({curriculaList.length})
        </button>
        <button data-active={tab === 'subjects'} aria-pressed={tab === 'subjects'} onClick={() => setTab('subjects')} data-testid="tab-subjects">
          <GraduationCap size={13} style={{ display: 'inline', marginRight: 6 }} />Matérias e Progresso ({subjectList.length})
        </button>
        <button data-active={tab === 'sessions'} aria-pressed={tab === 'sessions'} onClick={() => setTab('sessions')} data-testid="tab-sessions">
          <Clock3 size={13} style={{ display: 'inline', marginRight: 6 }} />Sessões registradas
        </button>
        <button data-active={tab === 'reviews'} aria-pressed={tab === 'reviews'} onClick={() => setTab('reviews')} data-testid="tab-reviews">
          <Brain size={13} style={{ display: 'inline', marginRight: 6 }} />Revisões FSRS
        </button>
      </div>

      {tab === 'schedules' && (
        <>
          {subjectList.length === 0 ? (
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

              {curricula.isLoading || activitiesQ.isLoading ? (
                <Skeleton rows={4} />
              ) : curricula.isError ? (
                <ErrorState error={curricula.error} onRetry={() => curricula.refetch()} />
              ) : activitiesQ.isError ? (
                <ErrorState error={activitiesQ.error} onRetry={() => activitiesQ.refetch()} />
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
                <div className="c-split" style={{ gridTemplateColumns: '320px minmax(0,1fr)' }}>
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
                                <CalendarPlus size={12} /> Nova aula + tarefa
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
                          Clique em "Nova aula + tarefa" para agendar o primeiro assunto.
                        </Empty>
                      ) : (
                        <div className="c-list">
                          {activeActivities.map((act) => {
                            const blk = blockByActivity.get(act.id);
                            const linkedTask = findLinkedTask(activeCurriculum, act);
                            const done = act.status === 'done';
                            const badge = statusBadge[act.status];
                            return (
                              <div className="c-item" key={act.id} data-testid={`row-activity-${act.id}`} style={{ alignItems: 'center' }}>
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
                                    {(blk?.date || act.originalDate) && (
                                      <span>Data: {fmtDate(blk?.date ?? act.originalDate!)} {blk?.time ? `às ${blk.time}` : ''}</span>
                                    )}
                                    {linkedTask && (
                                      <Link href={`/tarefas?id=${linkedTask.id}`} className="c-tag" data-tone="mint" style={{ textDecoration: 'none' }}>
                                        <ListChecks size={10} /> Tarefa criada
                                      </Link>
                                    )}
                                  </div>
                                </div>
                                <div className="c-item-actions">
                                  {!linkedTask && !done && (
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
                                  {done && (
                                    <button className="c-secondary c-sm" disabled={pending} onClick={() => void markActivityStatus(activeCurriculum, act, 'not_done')}>
                                      <RotateCcw size={11} /> Reabrir
                                    </button>
                                  )}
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
        subjects.isLoading ? (
          <Skeleton rows={3} h={100} />
        ) : subjects.isError ? (
          <ErrorState error={subjects.error} onRetry={() => subjects.refetch()} />
        ) : subjectList.length === 0 ? (
          <Empty icon={<GraduationCap size={18} />} title="Nenhuma matéria cadastrada" action={<button className="c-primary" onClick={() => setSubjectModal(true)}><Plus size={13} /> Nova matéria</button>}>
            Cadastre suas matérias para organizar cronogramas de aulas, progresso e sessões Pomodoro.
          </Empty>
        ) : (
          <div className="c-projectgrid">
            {subjectList.map((s, idx) => {
              const st = subjectStats.get(s.id) ?? { total: 0, done: 0, partial: 0, minutesLeft: 0, curricula: 0 };
              const pct = st.total ? Math.round((st.done / st.total) * 100) : 0;
              const tone = tones[idx % tones.length];
              return (
                <article className="c-card c-pad" key={s.id} data-testid={`row-subject-${s.id}`}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className="c-tone-dot" data-tone={tone} />
                    <strong style={{ flex: 1, fontSize: 14 }}>{s.name}</strong>
                    <button
                      className="c-iconbtn"
                      title="Arquivar matéria"
                      onClick={() => void run({ type: 'subject.archive', scope, id: s.id, expectedVersion: s.version } as never, 'Matéria arquivada.')}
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
                    <span className="c-project-percent">{pct}%</span>
                    <span className="c-project-note">
                      {st.done}/{st.total} aulas · {st.curricula} cronograma(s)
                      {st.minutesLeft > 0 ? ` · resta ${fmtMinutes(st.minutesLeft)}` : ''}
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
          {sessions.isLoading ? <Skeleton rows={4} /> : itemsOf<StudySession>(sessions.data).length === 0 ? (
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

      {tab === 'reviews' && (
        <>
          <div className="c-toolbar">
            <span className="c-panel-sub c-grow">{itemsOf<StudyReview>(reviews.data).length} cartões FSRS</span>
            <button className="c-primary c-sm" onClick={() => setReviewModal(true)}><Plus size={13} /> Novo cartão FSRS</button>
          </div>
          {reviews.isLoading ? <Skeleton rows={4} /> : itemsOf<StudyReview>(reviews.data).length === 0 ? (
            <Empty icon={<Brain size={18} />} title="Nenhum cartão de revisão">Crie cartões para revisar assuntos com algoritmo de repetição espaçada FSRS.</Empty>
          ) : (
            <div className="c-list">
              {itemsOf<StudyReview>(reviews.data).map((r) => {
                const due = r.status === 'active' && r.dueAt.slice(0, 10) <= today;
                return (
                  <div className="c-item" key={r.id} data-testid={`row-review-${r.id}`}>
                    <Brain size={14} color={due ? 'var(--gold)' : 'var(--violet)'} />
                    <div className="c-item-main">
                      <div className="c-item-title">{r.title}</div>
                      <div className="c-item-sub">{subjectName(r.subjectId)} · {r.prompt} · vence {fmtDate(r.dueAt)} · {r.repetitions} repetições</div>
                    </div>
                    {due ? (
                      <div className="c-item-actions">
                        {([[1, 'De novo'], [2, 'Difícil'], [3, 'Bom'], [4, 'Fácil']] as const).map(([rating, label]) => (
                          <button
                            key={rating}
                            className={rating === 3 ? 'c-primary c-sm' : 'c-secondary c-sm'}
                            disabled={pending}
                            onClick={() => void run({ type: 'studyReview.record', scope, id: r.id, expectedVersion: r.version, rating, response: '', reviewedAt: new Date().toISOString(), nextDate: null }, `Revisão registrada: ${label}.`)}
                            data-testid={`button-rate-${r.id}-${rating}`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <span className="c-tag">{r.status === 'active' ? 'Agendada' : r.status === 'suspended' ? 'Suspensa' : 'Encerrada'}</span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Modal: Nova Matéria */}
      <Modal
        open={subjectModal}
        onClose={() => setSubjectModal(false)}
        kicker="Estudos · Matéria"
        title="Cadastrar nova matéria"
        footer={<><button className="c-secondary" onClick={() => setSubjectModal(false)}>Cancelar</button><button className="c-primary" disabled={!subForm.name.trim() || pending} onClick={createSubject} data-testid="button-submit-subject">Salvar matéria</button></>}
      >
        <Field label="Nome da matéria *"><input className="c-input" autoFocus value={subForm.name} onChange={(e) => setSubForm({ ...subForm, name: e.target.value })} placeholder="Ex.: Direito Constitucional, Cálculo II, Inglês B2" data-testid="input-subject-name" /></Field>
        <Field label="Objetivo de estudo"><textarea className="c-input" value={subForm.objective} onChange={(e) => setSubForm({ ...subForm, objective: e.target.value })} placeholder="O que você quer dominar ou qual prova está preparando?" data-testid="input-subject-objective" /></Field>
        <Field label="Tags (separadas por vírgula)"><input className="c-input" value={subForm.tags} onChange={(e) => setSubForm({ ...subForm, tags: e.target.value })} placeholder="Ex.: concurso, base, prioridade" /></Field>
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
              onChange={(v) => setLessonForm({ ...lessonForm, kind: v as StudyActivityKind })}
              options={(Object.keys(kindLabel) as StudyActivityKind[]).map((k) => ({ value: k, label: kindLabel[k] }))}
            />
          </Field>
        </div>
        <Field label="Título da aula / assunto *">
          <input className="c-input" autoFocus value={lessonForm.title} onChange={(e) => setLessonForm({ ...lessonForm, title: e.target.value })} placeholder="Ex.: Aula 04 — Derivadas parciais e regra da cadeia" data-testid="input-lesson-title" />
        </Field>
        <div className="c-row3">
          <Field label="Data *"><DatePicker value={lessonForm.date} onChange={(v) => setLessonForm({ ...lessonForm, date: v })} clearable={false} testId="input-lesson-date" /></Field>
          <Field label="Horário (opcional)"><TimePicker value={lessonForm.time} onChange={(v) => setLessonForm({ ...lessonForm, time: v })} /></Field>
          <Field label="Duração (min)"><input className="c-input" type="number" min={5} value={lessonForm.minutes} onChange={(e) => setLessonForm({ ...lessonForm, minutes: e.target.value })} data-testid="input-lesson-minutes" /></Field>
        </div>
        <Field label="Observações / páginas / link">
          <textarea className="c-input" value={lessonForm.notes} onChange={(e) => setLessonForm({ ...lessonForm, notes: e.target.value })} placeholder="Capítulo, lista de exercícios ou resumo..." />
        </Field>
      </Modal>

      {/* Modal: Criar Cronograma em Lote */}
      <Modal
        open={curriculumModal}
        onClose={() => setCurriculumModal(false)}
        kicker="Estudos · Cronograma em lote"
        title="Novo cronograma de aulas e assuntos"
        footer={<><button className="c-secondary" onClick={() => setCurriculumModal(false)}>Cancelar</button><button className="c-primary" disabled={!currForm.subjectId || !currForm.title.trim() || pending} onClick={submitCurriculum} data-testid="button-submit-curriculum">Criar cronograma</button></>}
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
      </Modal>

      {/* Modal: Sessão manual */}
      <Modal
        open={sessionModal}
        onClose={() => setSessionModal(false)}
        kicker="Estudos · Tempo"
        title="Registrar sessão manual"
        footer={<><button className="c-secondary" onClick={() => setSessionModal(false)}>Cancelar</button><button className="c-primary" disabled={!(Number(sessForm.minutes) > 0) || pending} onClick={async () => {
          const r = await run({ type: 'studySession.record', scope, subjectId: sessForm.subjectId || null, taskId: null, blockId: null, referenceId: null, topic: sessForm.topic.trim(), date: sessForm.date, seconds: Math.round(Number(sessForm.minutes) * 60), note: sessForm.note.trim() }, 'Sessão registrada.');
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
      </Modal>

      {/* Modal: Novo Cartão FSRS */}
      <Modal
        open={reviewModal}
        onClose={() => setReviewModal(false)}
        kicker="Estudos · FSRS"
        title="Novo cartão de revisão espaçada"
        footer={<><button className="c-secondary" onClick={() => setReviewModal(false)}>Cancelar</button><button className="c-primary" disabled={!revForm.title.trim() || !revForm.prompt.trim() || pending} onClick={async () => {
          const r = await run({ type: 'studyReview.create', scope, subjectId: revForm.subjectId || null, referenceId: null, sessionId: null, evaluationId: null, mode: 'fsrs', title: revForm.title.trim(), prompt: revForm.prompt.trim(), answer: revForm.answer.trim(), plannedDate: revForm.date }, 'Cartão FSRS criado.');
          if (r) { setReviewModal(false); setRevForm({ ...revForm, title: '', prompt: '', answer: '' }); }
        }}>Criar cartão</button></>}
      >
        <Field label="Matéria (opcional)">
          <DarkSelect
            value={revForm.subjectId}
            onChange={(v) => setRevForm({ ...revForm, subjectId: v })}
            options={[{ value: '', label: 'Tema livre' }, ...subjectList.map((s) => ({ value: s.id, label: s.name }))]}
          />
        </Field>
        <Field label="Título"><input className="c-input" value={revForm.title} onChange={(e) => setRevForm({ ...revForm, title: e.target.value })} /></Field>
        <Field label="Pergunta"><textarea className="c-input" value={revForm.prompt} onChange={(e) => setRevForm({ ...revForm, prompt: e.target.value })} /></Field>
        <Field label="Resposta"><textarea className="c-input" value={revForm.answer} onChange={(e) => setRevForm({ ...revForm, answer: e.target.value })} /></Field>
        <Field label="Primeira revisão"><DatePicker value={revForm.date} onChange={(v) => setRevForm({ ...revForm, date: v })} clearable={false} /></Field>
      </Modal>
    </>
  );
}
