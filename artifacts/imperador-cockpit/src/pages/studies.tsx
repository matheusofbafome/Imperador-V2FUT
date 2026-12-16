import { useMemo, useState } from 'react';
import { Link, useLocation } from 'wouter';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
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
  MoreHorizontal,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  Timer,
  Trash2,
} from 'lucide-react';
import {
  Alert,
  AlertDescription,
} from '@workspace/imperador-design-system/components/ui/alert';
import { Button } from '@workspace/imperador-design-system/components/ui/button';
import {
  Card,
  CardContent,
} from '@workspace/imperador-design-system/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@workspace/imperador-design-system/components/ui/dropdown-menu';
import { Input } from '@workspace/imperador-design-system/components/ui/input';
import {
  Tabs,
  TabsList,
  TabsTrigger,
} from '@workspace/imperador-design-system/components/ui/tabs';
import { Textarea } from '@workspace/imperador-design-system/components/ui/textarea';
import { cn } from '@workspace/imperador-design-system/lib/utils';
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
import { DeletionImpactDialog } from '@/components/deletion-impact-dialog';
import { StudyActivityResult, type StudyResultTarget } from '@/components/study-activity-result';
import { StudyEvaluations } from '@/components/study-evaluations';
import { AdvancedStudiesPanel } from '@/components/advanced-studies-panel';
import { StudyReviewResult } from '@/components/study-review-result';
import { StudyReviewPlan } from '@/components/study-review-plan';
import { StudyBlockPlan } from '@/components/study-block-plan';
import {
  fmtCount,
  fmtDate,
  fmtDateTime,
  fmtMinutes,
  fmtSeconds,
  isoDate,
  itemsOf,
  messageOf,
} from '@/lib/v1-api';
import {
  DarkSelect,
  DatePicker,
  Empty,
  ErrorState,
  Field,
  Modal,
  PageHead,
  Skeleton,
  Stat,
  TimePicker,
  ToneBadge,
  toneBarClasses,
  toneDotClasses,
  tones,
  type Tone,
} from '@/components/kit';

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

const statusBadge: Record<CurriculumActivity['status'], { label: string; tone: Tone }> = {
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
          icon={<ShieldCheck className="h-4 w-4" />}
          title="Estudos vivem no âmbito Pessoal"
          action={
            <Button type="button" onClick={() => setScope('pessoal')} data-testid="button-switch-pessoal">
              Alternar para Pessoal
            </Button>
          }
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
  const [showArchivedSubjects, setShowArchivedSubjects] = useState(false);
  const [showArchivedCurricula, setShowArchivedCurricula] = useState(false);
  const [showArchivedReviews, setShowArchivedReviews] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{
    entity: 'subject' | 'curriculum' | 'studyActivity';
    id: string;
  } | null>(null);
  const [formErrors, setFormErrors] = useState<Partial<Record<StudyForm, string>>>({});
  const clearFormError = (key: StudyForm) => setFormErrors((errors) => ({ ...errors, [key]: '' }));
  const formErrorHandler = (key: StudyForm) => (error: unknown) => setFormErrors((errors) => ({ ...errors, [key]: messageOf(error) }));

  // Read every page before displaying totals or resolving relationships.
  const ov = useV1Query<StudyOverview>(`/api/v1/study/overview?scope=${scope}`);
  const subjects = useStudyCollection<StudySubject>(`/api/v1/study-subjects?scope=${scope}`);
  const curricula = useStudyCollection<StudyCurriculum>(`/api/v1/study/curricula?scope=${scope}&archived=all`);
  const activitiesQ = useStudyCollection<CurriculumActivity>(`/api/v1/study/activities?scope=${scope}`);
  const blocksQ = useStudyCollection<StudyBlock>(`/api/v1/study/blocks?scope=${scope}`);
  const sessions = useStudyCollection<StudySession>(`/api/v1/study/sessions?scope=${scope}`);
  const reviews = useStudyCollection<StudyReview>(`/api/v1/study/reviews?scope=${scope}&archived=all`);
  const today = ov.data?.today ?? isoDate();

  const allSubjects = itemsOf<StudySubject>(subjects.data);
  const subjectList = allSubjects.filter((s) => !s.archivedAt);
  const archivedSubjects = allSubjects.filter((s) => Boolean(s.archivedAt));
  const allCurricula = itemsOf<StudyCurriculum>(curricula.data);
  const curriculaList = allCurricula.filter((c) => !c.archivedAt);
  const archivedCurricula = allCurricula.filter((c) => Boolean(c.archivedAt));
  const allReviews = itemsOf<StudyReview>(reviews.data);
  const activeReviews = allReviews.filter((r) => !r.archivedAt);
  const archivedReviews = allReviews.filter((r) => Boolean(r.archivedAt));
  const visibleReviews = showArchivedReviews ? archivedReviews : activeReviews;
  const allActivities = itemsOf<CurriculumActivity>(activitiesQ.data).filter((a) => !a.archivedAt);
  const historicalBlocks = itemsOf<StudyBlock>(blocksQ.data).filter((b) => !b.archivedAt);
  const allBlocks = historicalBlocks.filter((b) => b.status !== 'cancelled');

  const subjectName = (id: string | null) => allSubjects.find((s) => s.id === id)?.name ?? 'Tema livre';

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
  const [reviewArchiveTarget, setReviewArchiveTarget] = useState<StudyReview | null>(null);
  const [blockPlanTarget, setBlockPlanTarget] = useState<{ block: StudyBlock; curriculum: StudyCurriculum } | null>(null);

  const [reviewModal, setReviewModal] = useState(false);
  const emptyReview = { subjectId: '', title: '', prompt: '', answer: '', date: today, evaluationId: null as string | null, activityId: null as string | null };
  const [revForm, setRevForm] = useState(emptyReview);
  const createEvaluationReview = (evaluation: StudyEvaluation) => {
    setRevForm({ ...emptyReview, subjectId: evaluation.subjectId, title: evaluation.title, prompt: evaluation.reviewTopics, evaluationId: evaluation.id });
    setReviewModal(true);
  };

  const displayedCurriculaSource = showArchivedCurricula ? archivedCurricula : curriculaList;
  const filteredCurricula = displayedCurriculaSource.filter((c) =>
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
    <div className="grid gap-5">
      <PageHead
        kicker="Ambiente · Estudos · Pessoal"
        title="Estudos"
        sub="Planeje atividades, registre o que realizou, avalie resultados e revise. Concluir uma atividade não comprova domínio."
      >
        <Button type="button" variant="outline" onClick={() => setSubjectModal(true)} data-testid="button-new-subject">
          <GraduationCap className="h-4 w-4" /> Nova matéria
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={subjectList.length === 0}
          onClick={() => {
            setCurrForm((prev) => ({ ...prev, subjectId: prev.subjectId || subjectList[0]?.id || '' }));
            setCurriculumModal(true);
          }}
          data-testid="button-new-curriculum"
        >
          <Layers className="h-4 w-4" /> Novo cronograma (lote)
        </Button>
        <Button
          type="button"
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
          <CalendarPlus className="h-4 w-4" /> Agendar aula + tarefa
        </Button>
      </PageHead>

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat tone="mint" icon={<CheckCircle2 className="h-3.5 w-3.5" />} label="Atividades realizadas" value={globalPct === null ? '—' : `${globalPct}%`} detail={collectionReady ? `${totalDoneCount} de ${totalActivitiesCount} ${totalActivitiesCount === 1 ? 'atividade concluída' : 'atividades concluídas'}` : 'Aguardando dados completos'} testid="stat-study-progress" />
        <Stat tone="sky" icon={<GraduationCap className="h-3.5 w-3.5" />} label="Matérias ativas" value={subjects.isSuccess ? subjectList.length : '—'} detail={curricula.isSuccess ? fmtCount(curriculaList.length, 'cronograma', 'cronogramas') : 'Cronogramas indisponíveis'} testid="stat-subjects" />
        <Stat tone="violet" icon={<Clock3 className="h-3.5 w-3.5" />} label="Tempo estudado" value={ov.isSuccess ? fmtSeconds(ov.data.measuredSeconds + ov.data.confirmedSeconds) : '—'} detail={ov.isSuccess ? `${fmtCount(ov.data.completedSessions, 'sessão de estudo concluída', 'sessões de estudo concluídas')} · tempo medido e relatado` : 'Resumo indisponível'} testid="stat-study-time" />
        <Stat tone="gold" icon={<Brain className="h-3.5 w-3.5" />} label="Revisões vencidas" value={ov.isSuccess ? ov.data.dueReviews : '—'} detail={ov.isSuccess ? (ov.data.nextReviewAt ? `Próximo vencimento: ${fmtDateTime(ov.data.nextReviewAt)}` : 'Sem próximo vencimento informado') : 'Resumo indisponível'} testid="stat-due-reviews" />
      </section>
      {ov.isError && <ErrorState error={ov.error} onRetry={() => ov.refetch()} />}

      <Tabs value={tab} onValueChange={(value) => setTab(value as Tab)}>
        <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1 rounded-xl border border-border bg-muted/40 p-1">
          <TabsTrigger value="advanced" data-testid="tab-advanced" className="gap-1.5 text-xs">
            Preparação e evidências
          </TabsTrigger>
          <TabsTrigger value="schedules" data-testid="tab-schedules" className="gap-1.5 text-xs">
            <BookOpen className="h-3.5 w-3.5" />
            Cronogramas de aulas ({curriculaList.length})
          </TabsTrigger>
          <TabsTrigger value="subjects" data-testid="tab-subjects" className="gap-1.5 text-xs">
            <GraduationCap className="h-3.5 w-3.5" />
            Matérias e Progresso ({subjectList.length})
          </TabsTrigger>
          <TabsTrigger value="sessions" data-testid="tab-sessions" className="gap-1.5 text-xs">
            <Clock3 className="h-3.5 w-3.5" />
            Sessões registradas
          </TabsTrigger>
          <TabsTrigger value="evaluations" data-testid="tab-evaluations" className="gap-1.5 text-xs">
            <ClipboardCheck className="h-3.5 w-3.5" />
            Avaliações
          </TabsTrigger>
          <TabsTrigger value="reviews" data-testid="tab-reviews" className="gap-1.5 text-xs">
            <Brain className="h-3.5 w-3.5" />
            Revisões
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {tab === 'schedules' && (
        <div className="grid gap-4">
          {subjects.isLoading ? (
            <Skeleton rows={3} />
          ) : subjects.isError ? (
            <ErrorState error={subjects.error} onRetry={() => subjects.refetch()} />
          ) : subjectList.length === 0 ? (
            <Empty
              icon={<GraduationCap className="h-4 w-4" />}
              title="Comece cadastrando sua primeira matéria"
              action={
                <Button type="button" onClick={() => setSubjectModal(true)}>
                  <Plus className="h-4 w-4" /> Cadastrar matéria
                </Button>
              }
            >
              Cada matéria agrupa cronogramas de aulas e assuntos, barras de progresso e tarefas geradas automaticamente.
            </Empty>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border bg-muted/40 p-1">
                  <button
                    type="button"
                    data-active={!selectedSubjectFilter}
                    onClick={() => setSelectedSubjectFilter('')}
                    className={cn(
                      'rounded-lg px-3 py-1.5 text-xs font-medium transition-colors',
                      !selectedSubjectFilter
                        ? 'bg-card text-foreground shadow-sm'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    Todas matérias
                  </button>
                  {subjectList.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      data-active={selectedSubjectFilter === s.id}
                      onClick={() => setSelectedSubjectFilter(s.id)}
                      className={cn(
                        'rounded-lg px-3 py-1.5 text-xs font-medium transition-colors',
                        selectedSubjectFilter === s.id
                          ? 'bg-card text-foreground shadow-sm'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {s.name}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1 rounded-xl border border-border bg-muted/40 p-1">
                  <button
                    type="button"
                    onClick={() => setShowArchivedCurricula(false)}
                    data-testid="filter-curricula-active"
                    className={cn(
                      'rounded-lg px-2.5 py-1 text-xs font-medium transition-colors',
                      !showArchivedCurricula
                        ? 'bg-card text-foreground shadow-sm'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    Ativos ({curriculaList.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowArchivedCurricula(true)}
                    data-testid="filter-curricula-archived"
                    className={cn(
                      'rounded-lg px-2.5 py-1 text-xs font-medium transition-colors',
                      showArchivedCurricula
                        ? 'bg-card text-foreground shadow-sm'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    Arquivados ({archivedCurricula.length})
                  </button>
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
                  icon={<CalendarDays className="h-4 w-4" />}
                  title="Nenhum cronograma de aulas ainda"
                  action={
                    <div className="flex flex-wrap justify-center gap-2">
                      <Button
                        type="button"
                        onClick={() => {
                          setLessonForm((p) => ({ ...p, subjectId: selectedSubjectFilter || subjectList[0]?.id || '' }));
                          setScheduleLessonModal(true);
                        }}
                      >
                        <CalendarPlus className="h-4 w-4" /> Agendar primeira aula + tarefa
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => {
                          setCurrForm((p) => ({ ...p, subjectId: selectedSubjectFilter || subjectList[0]?.id || '' }));
                          setCurriculumModal(true);
                        }}
                      >
                        <Layers className="h-4 w-4" /> Criar cronograma em lote
                      </Button>
                    </div>
                  }
                >
                  Agende aulas e assuntos vinculados a uma matéria para gerar automaticamente tarefas no módulo de Tarefas e acompanhá-los no Pomodoro.
                </Empty>
              ) : (
                <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(250px,310px)_minmax(0,1fr)]">
                  {/* Left: Curricula list with progress bars */}
                  <aside className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-1">
                    {filteredCurricula.map((c, idx) => {
                      const pct = c.activityCount ? Math.round((c.doneCount / c.activityCount) * 100) : 0;
                      const tone = tones[idx % tones.length];
                      const active = activeCurriculum?.id === c.id;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          data-active={active}
                          onClick={() => setSelectedCurriculumId(c.id)}
                          data-testid={`card-curriculum-${c.id}`}
                          className={cn(
                            'grid w-full gap-2 rounded-xl border p-3.5 text-left transition-colors',
                            active
                              ? 'border-primary/50 bg-primary/8'
                              : 'border-border bg-card hover:border-border/80 hover:bg-muted/30',
                          )}
                        >
                          <div className="flex items-center gap-2">
                            <span className={cn('h-2 w-2 shrink-0 rounded-full', toneDotClasses[tone])} />
                            <span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">
                              {c.title}
                            </span>
                          </div>
                          <div className="truncate text-xs text-muted-foreground">
                            {subjectName(c.subjectId)}
                          </div>
                          <div className="flex items-baseline justify-between gap-2 pt-1">
                            <span className="font-mono text-base font-semibold text-foreground tabular-nums">
                              {pct}%
                            </span>
                            <span className="font-mono text-xs text-muted-foreground tabular-nums">
                              {c.doneCount}/{c.activityCount} {c.activityCount === 1 ? 'aula' : 'aulas'}
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                            <div
                              className={cn('h-full rounded-full transition-all', toneBarClasses[tone])}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </button>
                      );
                    })}
                  </aside>

                  {/* Right: Selected Curriculum Lessons & Topics */}
                  {activeCurriculum && (
                    <Card data-testid="panel-curriculum-detail">
                      <CardContent className="grid gap-4 p-5">
                        {(() => {
                          const pct = activeCurriculum.activityCount
                            ? Math.round((activeCurriculum.doneCount / activeCurriculum.activityCount) * 100)
                            : 0;
                          return (
                            <div className="grid gap-3 border-b border-border pb-4">
                              <div className="flex flex-wrap items-start justify-between gap-3">
                                <div className="min-w-0 flex-1">
                                  <div className="font-mono text-label font-medium uppercase tracking-section text-muted-foreground">
                                    {subjectName(activeCurriculum.subjectId)} · CRONOGRAMA
                                  </div>
                                  <h2 className="mt-1 break-words text-heading font-semibold tracking-tight text-foreground">
                                    {activeCurriculum.title}
                                  </h2>
                                  <div className="mt-0.5 font-mono text-xs text-muted-foreground tabular-nums">
                                    {fmtCount(activeCurriculum.doneCount, 'aula concluída', 'aulas concluídas')} · {fmtCount(activeCurriculum.partialCount, 'aula parcial', 'aulas parciais')} · {fmtCount(Math.max(0, activeCurriculum.activityCount - activeCurriculum.doneCount - activeCurriculum.partialCount), 'aula pendente', 'aulas pendentes')}
                                  </div>
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {!activeCurriculum.archivedAt ? (
                                    <>
                                      <Button
                                        type="button"
                                        size="sm"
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
                                        <CalendarPlus className="h-3.5 w-3.5" /> Agendar outra aula da matéria
                                      </Button>
                                      <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        disabled={pending}
                                        onClick={() =>
                                          void run(
                                            {
                                              type: 'studyCurriculum.archive',
                                              scope,
                                              id: activeCurriculum.id,
                                              expectedVersion: activeCurriculum.version,
                                            },
                                            'Cronograma arquivado.',
                                          )
                                        }
                                        data-testid={`button-archive-curriculum-${activeCurriculum.id}`}
                                      >
                                        <Archive className="h-3.5 w-3.5" /> Arquivar
                                      </Button>
                                    </>
                                  ) : (
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      disabled={pending}
                                      onClick={() =>
                                        void run(
                                          {
                                            type: 'studyCurriculum.restore',
                                            scope,
                                            id: activeCurriculum.id,
                                            expectedVersion: activeCurriculum.version,
                                          },
                                          'Cronograma restaurado.',
                                        )
                                      }
                                      data-testid={`button-restore-curriculum-${activeCurriculum.id}`}
                                    >
                                      <ArchiveRestore className="h-3.5 w-3.5" /> Restaurar cronograma
                                    </Button>
                                  )}
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                    disabled={pending}
                                    onClick={() =>
                                      setDeleteTarget({ entity: 'curriculum', id: activeCurriculum.id })
                                    }
                                    data-testid={`button-delete-curriculum-${activeCurriculum.id}`}
                                  >
                                    <Trash2 className="h-3.5 w-3.5" /> Excluir
                                  </Button>
                                </div>
                              </div>
                              <div className="flex items-center gap-3">
                                <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                                  <div
                                    className="h-full rounded-full bg-chart-2 transition-all"
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                                <span className="font-mono text-sm font-semibold text-chart-2 tabular-nums">
                                  {pct}%
                                </span>
                              </div>
                            </div>
                          );
                        })()}

                        {activeActivities.length === 0 ? (
                          <Empty icon={<BookOpen className="h-4 w-4" />} title="Nenhuma aula cadastrada neste cronograma">
                            Este cronograma ainda não contém atividades. O agendamento de novas aulas fica no cronograma da matéria.
                          </Empty>
                        ) : (
                          <div className="grid gap-2.5">
                            {activeActivities.map((act) => {
                              const blk = blockByActivity.get(act.id);
                              const activityTasks = linkedTasks(act);
                              const linkedTask = activityTasks.find((task) => task.id === blk?.taskId) ?? activityTasks[0];
                              const done = act.status === 'done';
                              const badge = statusBadge[act.status];
                              return (
                                <div
                                  className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-3 py-3 transition-colors hover:bg-accent/30 last:border-b-0"
                                  key={act.id}
                                  data-testid={`row-activity-${act.id}`}
                                >
                                  <div className="flex min-w-0 flex-1 basis-[240px] items-start gap-3">
                                    <button
                                      type="button"
                                      data-done={done}
                                      disabled={pending}
                                      onClick={() => void markActivityStatus(activeCurriculum, act, done ? 'not_done' : 'done')}
                                      aria-label={done ? 'Reabrir aula' : 'Concluir aula'}
                                      title={done ? 'Reabrir assunto' : 'Marcar assunto como concluído'}
                                      className={cn(
                                        'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors',
                                        done
                                          ? 'border-chart-2 bg-chart-2 text-background'
                                          : 'border-muted-foreground/50 text-transparent hover:border-chart-2 hover:text-chart-2',
                                      )}
                                    >
                                      <Check className="h-3 w-3" />
                                    </button>
                                    <div className="min-w-0 flex-1 grid gap-1.5">
                                      <div
                                        className={cn(
                                          'break-words text-sm font-semibold text-foreground',
                                          done && 'line-through opacity-60',
                                        )}
                                      >
                                        {act.title}
                                      </div>
                                      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                                        <ToneBadge tone="neutral">{kindLabel[act.kind]}</ToneBadge>
                                        <ToneBadge tone={badge.tone}>{badge.label}</ToneBadge>
                                        {act.estimateMinutes && (
                                          <span className="font-mono tabular-nums">{fmtMinutes(act.estimateMinutes)}</span>
                                        )}
                                        {blk && (
                                          <span className="font-mono tabular-nums">
                                            Planejada: {fmtDate(blk.date)} {blk.time ? `às ${blk.time}` : ''}
                                          </span>
                                        )}
                                        {act.originalDate && (
                                          <span className="font-mono tabular-nums">
                                            Data original: {fmtDate(act.originalDate)}
                                          </span>
                                        )}
                                        {act.performedOn && (
                                          <span className="font-mono tabular-nums">
                                            {act.status === 'not_done' ? 'Resultado informado' : 'Realizada'}: {fmtDate(act.performedOn)}
                                          </span>
                                        )}
                                        {linkedTask && (
                                          <Link href={`/tarefas?id=${linkedTask.id}`} className="inline-flex">
                                            <ToneBadge tone="mint" className="gap-1 hover:bg-chart-2/20">
                                              <ListChecks className="h-3 w-3" />
                                              Tarefa {linkedTask.status === 'completed' ? 'concluída' : 'vinculada'}
                                            </ToneBadge>
                                          </Link>
                                        )}
                                      </div>
                                    </div>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {blk && !done && (
                                      <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        disabled={pending}
                                        onClick={() => setBlockPlanTarget({ block: blk, curriculum: activeCurriculum })}
                                        data-testid={`button-replan-activity-${act.id}`}
                                      >
                                        <CalendarDays className="h-3.5 w-3.5" /> Reagendar bloco
                                      </Button>
                                    )}
                                    {!blk && !done && (
                                      <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        onClick={() => openScheduleExisting(activeCurriculum, act)}
                                        title="Agendar no calendário e criar tarefa automática em Tarefas"
                                      >
                                        <CalendarPlus className="h-3.5 w-3.5" /> Agendar + Tarefa
                                      </Button>
                                    )}
                                    {!done && (
                                      <Button
                                        type="button"
                                        size="sm"
                                        onClick={() => navigate(`/foco?curriculo=${activeCurriculum.id}&atividade=${act.id}`)}
                                        data-testid={`button-pomodoro-activity-${act.id}`}
                                      >
                                        <Timer className="h-3.5 w-3.5" /> Estudar no Pomodoro
                                      </Button>
                                    )}
                                    {act.status !== 'partial' && !done && (
                                      <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        disabled={pending}
                                        onClick={() => void markActivityStatus(activeCurriculum, act, 'partial')}
                                      >
                                        Parcial
                                      </Button>
                                    )}
                                    {(done || act.status === 'partial') && (
                                      <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        disabled={pending}
                                        onClick={() => void markActivityStatus(activeCurriculum, act, 'not_done')}
                                      >
                                        <RotateCcw className="h-3.5 w-3.5" /> Reabrir
                                      </Button>
                                    )}
                                    {(done || act.status === 'partial') && (
                                      <Button
                                        type="button"
                                        variant="secondary"
                                        size="sm"
                                        onClick={() => {
                                          setRevForm({ ...emptyReview, subjectId: activeCurriculum.subjectId, title: act.title, activityId: act.id });
                                          setReviewModal(true);
                                        }}
                                      >
                                        <Brain className="h-3.5 w-3.5" /> Criar revisão
                                      </Button>
                                    )}
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon"
                                      className="h-8 w-8 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                      title="Excluir aula"
                                      aria-label={`Excluir aula ${act.title}`}
                                      disabled={pending}
                                      onClick={() => setDeleteTarget({ entity: 'studyActivity', id: act.id })}
                                      data-testid={`button-delete-activity-${act.id}`}
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </Button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  )}
                </div>
              )}
            </>
          )}
        </div>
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
        ) : (
          <div className="grid gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 rounded-xl border border-border bg-muted/40 p-1">
                <button
                  type="button"
                  onClick={() => setShowArchivedSubjects(false)}
                  data-testid="filter-subjects-active"
                  className={cn(
                    'rounded-lg px-2.5 py-1 text-xs font-medium transition-colors',
                    !showArchivedSubjects
                      ? 'bg-card text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  Ativas ({subjectList.length})
                </button>
                <button
                  type="button"
                  onClick={() => setShowArchivedSubjects(true)}
                  data-testid="filter-subjects-archived"
                  className={cn(
                    'rounded-lg px-2.5 py-1 text-xs font-medium transition-colors',
                    showArchivedSubjects
                      ? 'bg-card text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  Arquivadas ({archivedSubjects.length})
                </button>
              </div>
            </div>
            {(showArchivedSubjects ? archivedSubjects : subjectList).length === 0 ? (
              <Empty
                icon={<GraduationCap className="h-4 w-4" />}
                title={showArchivedSubjects ? 'Nenhuma matéria arquivada' : 'Nenhuma matéria cadastrada'}
                action={
                  !showArchivedSubjects ? (
                    <Button type="button" onClick={() => setSubjectModal(true)}>
                      <Plus className="h-4 w-4" /> Nova matéria
                    </Button>
                  ) : undefined
                }
              >
                {showArchivedSubjects
                  ? 'Matérias arquivadas aparecem aqui para que você possa restaurá-las quando precisar.'
                  : 'Cadastre suas matérias para organizar cronogramas de aulas, progresso e sessões Pomodoro.'}
              </Empty>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {(showArchivedSubjects ? archivedSubjects : subjectList).map((s, idx) => {
                  const st = subjectStats.get(s.id) ?? { total: 0, done: 0, partial: 0, minutesLeft: 0, missingEstimates: 0, curricula: 0 };
                  const pct = st.total ? Math.round((st.done / st.total) * 100) : 0;
                  const tone = tones[idx % tones.length];
                  return (
                    <Card key={s.id} data-testid={`row-subject-${s.id}`} className="flex flex-col">
                      <CardContent className="flex flex-1 flex-col gap-3 p-5">
                        <div className="flex items-center gap-2">
                          <span className={cn('h-2.5 w-2.5 shrink-0 rounded-full', toneDotClasses[tone])} />
                          <strong className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">
                            {s.name}
                          </strong>
                          {!s.archivedAt ? (
                            <>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-muted-foreground hover:text-foreground"
                                title="Editar nome e objetivo"
                                aria-label={`Editar matéria ${s.name}`}
                                onClick={() => { setEditingSubject(s); setSubForm({ name: s.name, objective: s.objective, tags: s.tags.join(', ') }); setSubjectModal(true); }}
                                data-testid={`button-edit-subject-${s.id}`}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-muted-foreground hover:text-foreground"
                                title="Arquivar matéria"
                                aria-label={`Arquivar matéria ${s.name}`}
                                onClick={() => void run({ type: 'subject.archive', scope, subjectId: s.id, expectedVersion: s.version }, 'Matéria arquivada.')}
                                data-testid={`button-archive-subject-${s.id}`}
                              >
                                <Archive className="h-3.5 w-3.5" />
                              </Button>
                            </>
                          ) : (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={pending}
                              onClick={() => void run({ type: 'subject.restore', scope, subjectId: s.id, expectedVersion: s.version }, 'Matéria restaurada.')}
                              data-testid={`button-restore-subject-${s.id}`}
                            >
                              <ArchiveRestore className="h-3.5 w-3.5" /> Restaurar
                            </Button>
                          )}
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                            title="Excluir matéria"
                            aria-label={`Excluir matéria ${s.name}`}
                            disabled={pending}
                            onClick={() => setDeleteTarget({ entity: 'subject', id: s.id })}
                            data-testid={`button-delete-subject-${s.id}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                        <p className="min-h-[32px] break-words text-xs leading-relaxed text-muted-foreground">
                          {s.objective || 'Sem objetivo declarado.'}
                        </p>
                        {s.tags.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {s.tags.map((t) => (
                              <ToneBadge key={t} tone="neutral">{t}</ToneBadge>
                            ))}
                          </div>
                        )}
                        <div className="mt-auto grid gap-2 pt-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="font-mono text-lg font-semibold text-foreground tabular-nums">
                              {st.total ? `${pct}%` : '—'}
                            </span>
                            <span className="text-right font-mono text-label text-muted-foreground tabular-nums">
                              {st.done}/{st.total} {st.total === 1 ? 'aula' : 'aulas'} ·{' '}
                              {fmtCount(st.curricula, 'cronograma', 'cronogramas')}
                              {st.minutesLeft > 0 ? ` · ${fmtMinutes(st.minutesLeft)} restantes` : ''}
                              {st.missingEstimates > 0 ? ` · ${st.missingEstimates} sem estimativa` : ''}
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                            <div
                              className={cn('h-full rounded-full transition-all', toneBarClasses[tone])}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          {!s.archivedAt && (
                            <div className="flex flex-wrap gap-2 pt-2">
                              <Button
                                type="button"
                                size="sm"
                                className="flex-1"
                                onClick={() => {
                                  setLessonForm({ subjectId: s.id, activityId: '', title: '', kind: 'lesson', date: isoDate(), time: '', minutes: '50', notes: '' });
                                  setScheduleLessonModal(true);
                                }}
                              >
                                <CalendarPlus className="h-3.5 w-3.5" /> Agendar aula
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => { setSelectedSubjectFilter(s.id); setTab('schedules'); }}
                              >
                                Ver cronogramas
                              </Button>
                            </div>
                          )}
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            )}
          </div>
        )
      )}

      {tab === 'sessions' && (
        <div className="grid gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="font-mono text-xs text-muted-foreground tabular-nums">
              {fmtCount(itemsOf<StudySession>(sessions.data).length, 'sessão registrada', 'sessões registradas')}
            </span>
            <Button type="button" size="sm" onClick={() => setSessionModal(true)}>
              <Plus className="h-3.5 w-3.5" /> Registrar sessão manual
            </Button>
          </div>
          {sessions.isLoading ? (
            <Skeleton rows={4} />
          ) : sessions.isError ? (
            <ErrorState error={sessions.error} onRetry={() => sessions.refetch()} />
          ) : itemsOf<StudySession>(sessions.data).length === 0 ? (
            <Empty
              icon={<Clock3 className="h-4 w-4" />}
              title="Nenhuma sessão registrada"
              action={
                <Button type="button" onClick={() => navigate('/foco')}>
                  <Play className="h-4 w-4" /> Ir para Pomodoro
                </Button>
              }
            >
              Estude um assunto pelo Pomodoro ou registre sessões manuais para contabilizar seu tempo.
            </Empty>
          ) : (
            <div className="grid gap-2">
              {itemsOf<StudySession>(sessions.data).map((s) => (
                <div
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3"
                  key={s.id}
                  data-testid={`row-session-${s.id}`}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-chart-2/25 bg-chart-2/12 text-chart-2">
                      <Clock3 className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="break-words text-sm font-semibold text-foreground">
                        {s.topic || subjectName(s.subjectId)}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        <span className="font-mono tabular-nums">{fmtDate(s.date)}</span> · {subjectName(s.subjectId)} · {s.measurementMode === 'measured' ? 'medida' : 'relatada'}
                        {s.note ? ` · ${s.note}` : ''}
                      </div>
                    </div>
                  </div>
                  <ToneBadge tone={s.status === 'completed' ? 'mint' : 'gold'}>
                    {fmtSeconds(s.effectiveSeconds)}
                  </ToneBadge>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'evaluations' && <StudyEvaluations autoOpen={evalAutoOpen} onAutoOpened={() => setEvalAutoOpen(false)} subjects={subjectList} curricula={curriculaList} today={today} onCreateReview={createEvaluationReview} />}
      {tab === 'advanced' && <AdvancedStudiesPanel subjects={subjectList} curricula={curriculaList} onOpenEvaluations={() => { setEvalAutoOpen(true); setTab('evaluations'); }} />}

      {tab === 'reviews' && (
        <div className="grid gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-1 rounded-xl border border-border bg-muted/40 p-1">
                <button
                  type="button"
                  onClick={() => setShowArchivedReviews(false)}
                  data-testid="filter-reviews-active"
                  className={cn(
                    'rounded-lg px-2.5 py-1 text-xs font-medium transition-colors',
                    !showArchivedReviews
                      ? 'bg-card text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  Ativos ({activeReviews.length})
                </button>
                <button
                  type="button"
                  onClick={() => setShowArchivedReviews(true)}
                  data-testid="filter-reviews-archived"
                  className={cn(
                    'rounded-lg px-2.5 py-1 text-xs font-medium transition-colors',
                    showArchivedReviews
                      ? 'bg-card text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  Arquivados ({archivedReviews.length})
                </button>
              </div>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                {reviews.isSuccess ? `${visibleReviews.length} cartões` : 'Carregando cartões'} · limites aplicados por matéria e configuração
              </span>
            </div>
            <Button type="button" size="sm" onClick={() => { setRevForm(emptyReview); setReviewModal(true); }}>
              <Plus className="h-3.5 w-3.5" /> Novo cartão de revisão
            </Button>
          </div>
          {reviews.isLoading ? (
            <Skeleton rows={4} />
          ) : reviews.isError ? (
            <ErrorState error={reviews.error} onRetry={() => reviews.refetch()} />
          ) : visibleReviews.length === 0 ? (
            <Empty icon={<Brain className="h-4 w-4" />} title={showArchivedReviews ? 'Nenhum cartão arquivado' : 'Nenhum cartão de revisão'}>
              {showArchivedReviews
                ? 'Cartões de revisão arquivados aparecem aqui para você restaurá-los quando quiser retomar.'
                : 'Crie cartões para revisar assuntos com algoritmo de repetição espaçada FSRS.'}
            </Empty>
          ) : (
            <div className="grid gap-2.5">
              {visibleReviews.map((r) => {
                const due = !r.archivedAt && r.eligibility?.canReview === true;
                return (
                  <div
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4"
                    key={r.id}
                    data-testid={`row-review-${r.id}`}
                  >
                    <div className="flex min-w-0 flex-1 basis-[240px] items-start gap-3">
                      <span
                        className={cn(
                          'mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border',
                          due
                            ? 'border-chart-3/30 bg-chart-3/12 text-chart-3'
                            : 'border-primary/25 bg-primary/12 text-primary',
                        )}
                      >
                        <Brain className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1 grid gap-1">
                        <div className="break-words text-sm font-semibold text-foreground">
                          {r.title}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {subjectName(r.subjectId)} · {r.mode === 'fsrs' ? 'FSRS' : 'Manual'} · intervalo até{' '}
                          <span className="font-mono tabular-nums">{fmtDateTime(r.dueAt)}</span> · planejada{' '}
                          <span className="font-mono tabular-nums">{fmtDate(r.plannedDate)}</span> ·{' '}
                          <span className="font-mono tabular-nums">{r.repetitions}</span> revisões realizadas
                        </div>
                        {!due && (
                          <div className="text-xs text-muted-foreground">
                            {r.eligibility?.message ?? 'Disponibilidade ainda não confirmada. Atualize os dados antes de revisar.'}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {r.archivedAt ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={pending}
                          onClick={() =>
                            void run(
                              {
                                type: 'studyReview.restore',
                                scope,
                                id: r.id,
                                expectedVersion: r.version,
                              },
                              'Cartão de revisão restaurado.',
                            )
                          }
                          data-testid={`button-restore-review-${r.id}`}
                        >
                          <ArchiveRestore className="h-3.5 w-3.5" /> Restaurar cartão
                        </Button>
                      ) : due ? (
                        <Button
                          type="button"
                          size="sm"
                          disabled={pending}
                          onClick={() => setReviewTarget(r)}
                          data-testid={`button-review-${r.id}`}
                        >
                          Revisar agora
                        </Button>
                      ) : (
                        <ToneBadge tone={r.status === 'active' ? 'sky' : 'neutral'}>
                          {r.status === 'active' ? 'Agendada' : r.status === 'suspended' ? 'Suspensa' : 'Encerrada'}
                        </ToneBadge>
                      )}
                      {!r.archivedAt && r.status === 'active' && (
                        <Button type="button" variant="outline" size="sm" onClick={() => setReviewPlanTarget(r)}>
                          Replanejar
                        </Button>
                      )}
                      {!r.archivedAt && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            className="h-8 w-8"
                            aria-label={`Ações do cartão ${r.title}`}
                            data-testid={`menu-review-${r.id}`}
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {r.status !== 'closed' && (
                            <DropdownMenuItem
                              disabled={pending}
                              data-testid={`button-review-state-${r.id}`}
                              onClick={() =>
                                void run(
                                  {
                                    type: 'studyReview.state',
                                    scope,
                                    id: r.id,
                                    expectedVersion: r.version,
                                    status: r.status === 'active' ? 'suspended' : 'active',
                                  },
                                  r.status === 'active'
                                    ? 'Cartão suspenso. O histórico foi preservado.'
                                    : 'Cartão reativado.',
                                )
                              }
                            >
                              {r.status === 'active' ? 'Suspender' : 'Reativar'}
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            className="text-destructive focus:text-destructive"
                            data-testid={`button-review-archive-${r.id}`}
                            onClick={() => setReviewArchiveTarget(r)}
                          >
                            Arquivar
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {reportTarget && <StudyActivityResult target={reportTarget} today={today} onRefresh={refreshReportTarget} onClose={() => setReportTarget(null)} />}
      {reviewTarget && <StudyReviewResult review={reviewTarget} receivedAt={reviews.dataUpdatedAt} onClose={() => setReviewTarget(null)} />}
      {reviewPlanTarget && <StudyReviewPlan review={reviewPlanTarget} today={today} onClose={() => setReviewPlanTarget(null)} />}
      {blockPlanTarget && <StudyBlockPlan {...blockPlanTarget} activities={allActivities} today={today} onClose={() => setBlockPlanTarget(null)} />}

      {/* Modal: Confirmar arquivamento de revisão */}
      <Modal
        open={!!reviewArchiveTarget}
        onClose={() => !pending && setReviewArchiveTarget(null)}
        kicker="Estudos · Revisão"
        title="Arquivar cartão de revisão"
        footer={
          <div className="flex w-full flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" disabled={pending} onClick={() => setReviewArchiveTarget(null)}>
              Voltar
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={pending || !reviewArchiveTarget}
              data-testid={reviewArchiveTarget ? `button-review-archive-confirm-${reviewArchiveTarget.id}` : undefined}
              onClick={async () => {
                if (!reviewArchiveTarget) return;
                const ok = await run(
                  { type: 'studyReview.archive', scope, id: reviewArchiveTarget.id, expectedVersion: reviewArchiveTarget.version },
                  'Cartão arquivado.',
                );
                if (ok) setReviewArchiveTarget(null);
              }}
            >
              Confirmar arquivamento
            </Button>
          </div>
        }
      >
        <p className="text-sm text-foreground">
          Arquivar <strong>{reviewArchiveTarget?.title}</strong>?
        </p>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Arquivar tira o cartão da fila; o histórico de revisões permanece. Dá para restaurar depois.
        </p>
      </Modal>

      {/* Modal: Nova Matéria */}
      <Modal
        open={subjectModal}
        onClose={() => { setSubjectModal(false); setEditingSubject(null); setSubForm({ name: '', objective: '', tags: '' }); }}
        kicker="Estudos · Matéria"
        title={editingSubject ? 'Editar matéria' : 'Cadastrar nova matéria'}
        footer={
          <div className="flex w-full flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => { setSubjectModal(false); setEditingSubject(null); setSubForm({ name: '', objective: '', tags: '' }); }}>
              Cancelar
            </Button>
            <Button type="button" disabled={!subForm.name.trim() || pending} onClick={createSubject} data-testid="button-submit-subject">
              Salvar matéria
            </Button>
          </div>
        }
      >
        <Field label="Nome da matéria *">
          <Input autoFocus value={subForm.name} onChange={(e) => setSubForm({ ...subForm, name: e.target.value })} placeholder="Ex.: Direito Constitucional, Cálculo II, Inglês B2" data-testid="input-subject-name" />
        </Field>
        <Field label="Objetivo de estudo">
          <Textarea className="min-h-[84px]" value={subForm.objective} onChange={(e) => setSubForm({ ...subForm, objective: e.target.value })} placeholder="O que você quer dominar ou qual prova está preparando?" data-testid="input-subject-objective" />
        </Field>
        <Field label="Tags (separadas por vírgula)">
          <Input value={subForm.tags} onChange={(e) => setSubForm({ ...subForm, tags: e.target.value })} placeholder="Ex.: concurso, base, prioridade" />
        </Field>
        {formErrors.subject && (
          <Alert variant="destructive" role="alert" className="border-destructive/40 bg-destructive/10 py-2.5">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <AlertDescription className="text-xs text-foreground">{formErrors.subject}</AlertDescription>
          </Alert>
        )}
      </Modal>

      {/* Modal: Agendar Aula + Criar Tarefa Automática */}
      <Modal
        open={scheduleLessonModal}
        onClose={() => setScheduleLessonModal(false)}
        kicker="Cronograma real · Tarefa automática"
        title={lessonForm.activityId ? 'Agendar assunto e criar tarefa' : 'Agendar aula / assunto no cronograma'}
        footer={
          <div className="flex w-full flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setScheduleLessonModal(false)}>
              Cancelar
            </Button>
            <Button type="button" disabled={!lessonForm.subjectId || !lessonForm.title.trim() || !lessonForm.date || pending} onClick={submitLessonSchedule} data-testid="button-submit-lesson">
              Agendar e criar tarefa
            </Button>
          </div>
        }
      >
        <Alert className="border-chart-2/30 bg-chart-2/10 text-foreground">
          <AlertDescription className="text-xs leading-relaxed">
            Ao confirmar, esta aula entra no cronograma da matéria e uma <strong className="font-semibold">tarefa vinculada é criada automaticamente</strong> no módulo de Tarefas e no Calendário.
          </AlertDescription>
        </Alert>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
          <Input autoFocus disabled={!!lessonForm.activityId} value={lessonForm.title} onChange={(e) => setLessonForm({ ...lessonForm, title: e.target.value })} placeholder="Ex.: Aula 04 — Derivadas parciais e regra da cadeia" data-testid="input-lesson-title" />
        </Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="Data *">
            <DatePicker value={lessonForm.date} onChange={(v) => setLessonForm({ ...lessonForm, date: v })} clearable={false} testId="input-lesson-date" />
          </Field>
          <Field label="Horário (opcional)">
            <TimePicker value={lessonForm.time} onChange={(v) => setLessonForm({ ...lessonForm, time: v })} />
          </Field>
          <Field label="Duração (min)">
            <Input type="number" min={5} className="font-mono tabular-nums" value={lessonForm.minutes} onChange={(e) => setLessonForm({ ...lessonForm, minutes: e.target.value })} data-testid="input-lesson-minutes" />
          </Field>
        </div>
        <Field label="Observações / páginas / link">
          <Textarea className="min-h-[80px]" value={lessonForm.notes} onChange={(e) => setLessonForm({ ...lessonForm, notes: e.target.value })} placeholder="Capítulo, lista de exercícios ou resumo..." />
        </Field>
        {formErrors.lesson && (
          <Alert variant="destructive" role="alert" className="border-destructive/40 bg-destructive/10 py-2.5">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <AlertDescription className="text-xs text-foreground">{formErrors.lesson}</AlertDescription>
          </Alert>
        )}
      </Modal>

      {/* Modal: Criar Cronograma em Lote */}
      <Modal
        open={curriculumModal}
        onClose={() => setCurriculumModal(false)}
        kicker="Estudos · Cronograma em lote"
        title="Novo cronograma de aulas e assuntos"
        footer={
          <div className="flex w-full flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setCurriculumModal(false)}>
              Cancelar
            </Button>
            <Button type="button" disabled={!currForm.subjectId || !currForm.title.trim() || !currForm.lines.trim() || pending} onClick={submitCurriculum} data-testid="button-submit-curriculum">
              Criar cronograma
            </Button>
          </div>
        }
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Matéria *">
            <DarkSelect
              value={currForm.subjectId}
              onChange={(v) => setCurrForm({ ...currForm, subjectId: v })}
              options={[{ value: '', label: 'Escolha a matéria' }, ...subjectList.map((s) => ({ value: s.id, label: s.name }))]}
            />
          </Field>
          <Field label="Título do cronograma *">
            <Input value={currForm.title} onChange={(e) => setCurrForm({ ...currForm, title: e.target.value })} placeholder="Ex.: Módulo 1 — Fundamentos" />
          </Field>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="Tipo padrão">
            <DarkSelect
              value={currForm.defaultKind}
              onChange={(v) => setCurrForm({ ...currForm, defaultKind: v as StudyActivityKind })}
              options={(Object.keys(kindLabel) as StudyActivityKind[]).map((k) => ({ value: k, label: kindLabel[k] }))}
            />
          </Field>
          <Field label="Estimativa por aula (min)">
            <Input type="number" min={5} className="font-mono tabular-nums" value={currForm.defaultMinutes} onChange={(e) => setCurrForm({ ...currForm, defaultMinutes: e.target.value })} />
          </Field>
          <Field label="Data-base (opcional)">
            <DatePicker value={currForm.autoScheduleStart} onChange={(v) => setCurrForm({ ...currForm, autoScheduleStart: v })} />
          </Field>
        </div>
        <Field label="Aulas e assuntos (um por linha)">
          <Textarea className="min-h-[130px]" value={currForm.lines} onChange={(e) => setCurrForm({ ...currForm, lines: e.target.value })} placeholder={'Aula 01 — Introdução ao tema\nAula 02 — Conceitos essenciais\nAula 03 — Exercícios guiados'} />
        </Field>
        {formErrors.curriculum && (
          <Alert variant="destructive" role="alert" className="border-destructive/40 bg-destructive/10 py-2.5">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <AlertDescription className="text-xs text-foreground">{formErrors.curriculum}</AlertDescription>
          </Alert>
        )}
      </Modal>

      {/* Modal: Sessão manual */}
      <Modal
        open={sessionModal}
        onClose={() => setSessionModal(false)}
        kicker="Estudos · Tempo"
        title="Registrar sessão manual"
        footer={
          <div className="flex w-full flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setSessionModal(false)}>
              Cancelar
            </Button>
            <Button
              type="button"
              disabled={!(Number(sessForm.minutes) > 0) || pending}
              onClick={async () => {
                clearFormError('session');
                const r = await run({ type: 'studySession.record', scope, subjectId: sessForm.subjectId || null, taskId: null, blockId: null, referenceId: null, topic: sessForm.topic.trim(), date: sessForm.date, seconds: Math.round(Number(sessForm.minutes) * 60), note: sessForm.note.trim() }, 'Sessão registrada.', { onError: formErrorHandler('session') });
                if (r) { setSessionModal(false); setSessForm({ ...sessForm, topic: '', note: '' }); }
              }}
            >
              Salvar
            </Button>
          </div>
        }
      >
        <Field label="Matéria (opcional)">
          <DarkSelect
            value={sessForm.subjectId}
            onChange={(v) => setSessForm({ ...sessForm, subjectId: v })}
            options={[{ value: '', label: 'Tema livre' }, ...subjectList.map((s) => ({ value: s.id, label: s.name }))]}
          />
        </Field>
        <Field label="Tópico estudado">
          <Input value={sessForm.topic} onChange={(e) => setSessForm({ ...sessForm, topic: e.target.value })} />
        </Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Data">
            <DatePicker value={sessForm.date} onChange={(v) => setSessForm({ ...sessForm, date: v })} clearable={false} />
          </Field>
          <Field label="Minutos">
            <Input type="number" min={1} className="font-mono tabular-nums" value={sessForm.minutes} onChange={(e) => setSessForm({ ...sessForm, minutes: e.target.value })} />
          </Field>
        </div>
        <Field label="Nota">
          <Input value={sessForm.note} onChange={(e) => setSessForm({ ...sessForm, note: e.target.value })} />
        </Field>
        {formErrors.session && (
          <Alert variant="destructive" role="alert" className="border-destructive/40 bg-destructive/10 py-2.5">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <AlertDescription className="text-xs text-foreground">{formErrors.session}</AlertDescription>
          </Alert>
        )}
      </Modal>

      {/* Modal: Novo Cartão FSRS */}
      <Modal
        open={reviewModal}
        onClose={() => setReviewModal(false)}
        kicker="Estudos · FSRS"
        title="Novo cartão de revisão espaçada"
        footer={
          <div className="flex w-full flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setReviewModal(false)}>
              Cancelar
            </Button>
            <Button
              type="button"
              disabled={!revForm.title.trim() || !revForm.prompt.trim() || pending}
              onClick={async () => {
                clearFormError('review');
                const r = await run({ type: 'studyReview.create', scope, subjectId: revForm.subjectId || null, referenceId: null, sessionId: null, evaluationId: revForm.evaluationId, activityId: revForm.activityId, mode: 'fsrs', title: revForm.title.trim(), prompt: revForm.prompt.trim(), answer: revForm.answer.trim(), plannedDate: revForm.date }, 'Cartão FSRS criado.', { onError: formErrorHandler('review') });
                if (r) { setReviewModal(false); setRevForm(emptyReview); }
              }}
            >
              Criar cartão
            </Button>
          </div>
        }
      >
        {(revForm.evaluationId || revForm.activityId) && (
          <p className="text-xs text-muted-foreground">
            Esta revisão manterá o vínculo com {revForm.evaluationId ? 'a avaliação realizada' : 'a atividade selecionada'}. Confirme a pergunta e a resposta antes de criar.
          </p>
        )}
        <Field label="Matéria (opcional)">
          <DarkSelect
            value={revForm.subjectId}
            disabled={!!revForm.evaluationId || !!revForm.activityId}
            onChange={(v) => setRevForm({ ...revForm, subjectId: v })}
            options={[{ value: '', label: 'Tema livre' }, ...subjectList.map((s) => ({ value: s.id, label: s.name }))]}
          />
        </Field>
        <Field label="Título">
          <Input value={revForm.title} onChange={(e) => setRevForm({ ...revForm, title: e.target.value })} />
        </Field>
        <Field label="Pergunta">
          <Textarea className="min-h-[80px]" value={revForm.prompt} onChange={(e) => setRevForm({ ...revForm, prompt: e.target.value })} />
        </Field>
        <Field label="Resposta">
          <Textarea className="min-h-[80px]" value={revForm.answer} onChange={(e) => setRevForm({ ...revForm, answer: e.target.value })} />
        </Field>
        <Field label="Primeira revisão">
          <DatePicker value={revForm.date} onChange={(v) => setRevForm({ ...revForm, date: v })} clearable={false} />
        </Field>
        {formErrors.review && (
          <Alert variant="destructive" role="alert" className="border-destructive/40 bg-destructive/10 py-2.5">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <AlertDescription className="text-xs text-foreground">{formErrors.review}</AlertDescription>
          </Alert>
        )}
      </Modal>
      <DeletionImpactDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        scope={scope}
        entity={deleteTarget?.entity ?? 'subject'}
        entityId={deleteTarget?.id ?? null}
        busy={pending}
        onArchive={
          deleteTarget?.entity === 'subject'
            ? async (preview) => {
                if (
                  await run(
                    { type: 'subject.archive', scope, subjectId: preview.id, expectedVersion: preview.version },
                    'Matéria arquivada.',
                  )
                )
                  setDeleteTarget(null);
              }
            : deleteTarget?.entity === 'curriculum'
              ? async (preview) => {
                  if (
                    await run(
                      { type: 'studyCurriculum.archive', scope, id: preview.id, expectedVersion: preview.version },
                      'Cronograma arquivado.',
                    )
                  )
                    setDeleteTarget(null);
                }
              : undefined
        }
        onConfirmDelete={async (preview) => {
          if (!deleteTarget) return;
          if (deleteTarget.entity === 'subject') {
            if (
              await run(
                {
                  type: 'subject.delete',
                  scope,
                  subjectId: preview.id,
                  expectedVersion: preview.version,
                  ...(preview.requiresCascade ? { cascade: true } : {}),
                },
                'Matéria enviada para a Lixeira.',
              )
            )
              setDeleteTarget(null);
          } else if (deleteTarget.entity === 'curriculum') {
            if (
              await run(
                {
                  type: 'studyCurriculum.delete',
                  scope,
                  id: preview.id,
                  expectedVersion: preview.version,
                  ...(preview.requiresCascade ? { cascade: true } : {}),
                },
                'Cronograma enviado para a Lixeira.',
              )
            )
              setDeleteTarget(null);
          } else if (deleteTarget.entity === 'studyActivity') {
            if (
              await run(
                {
                  type: 'studyActivity.delete',
                  scope,
                  id: preview.id,
                  expectedVersion: preview.version,
                  ...(preview.requiresCascade ? { cascade: true } : {}),
                },
                'Aula enviada para a Lixeira.',
              )
            )
              setDeleteTarget(null);
          }
        }}
      />
    </div>
  );
}
