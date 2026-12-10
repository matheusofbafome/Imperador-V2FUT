import { useEffect, useMemo, useState } from 'react';
import { useSearch } from 'wouter';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Coffee,
  GraduationCap,
  History,
  Pause,
  PenLine,
  Play,
  Square,
  Timer,
  Trash2,
  Zap,
} from 'lucide-react';
import type {
  CurriculumActivity,
  FocusActivity,
  FocusReport,
  FocusSegmentKind,
  StudyBlock,
  StudyCurriculum,
  StudySubject,
} from '@imperador/contracts';
import { useV1, useV1Query } from '@/lib/v1-context';
import { useFocusControls } from '@/components/shell';
import { segmentLabel } from '@/lib/use-focus';
import { fmtClock, fmtDate, fmtSeconds, isoDate, itemsOf } from '@/lib/v1-api';
import { isOpen } from '@/lib/tasks';
import { DarkSelect, DatePicker, Empty, ErrorState, Field, Modal, PageHead, Skeleton, Stat } from '@/components/kit';

type FocusMode = FocusActivity | 'study';

interface ActiveStudyLink {
  curriculumId: string;
  curriculumTitle: string;
  activityId: string;
  activityTitle: string;
  subjectId: string;
  subjectName: string;
  taskId: string | null;
}

const STUDY_LINK_KEY = 'imperador.cockpit.focusStudyLink';
const activityLabel: Record<FocusActivity, string> = { task: 'Tarefa', free: 'Foco livre', leisure: 'Lazer' };
const modeLabel: Record<FocusMode, string> = {
  study: 'Estudo (Cronograma)',
  task: 'Tarefa',
  free: 'Foco livre',
  leisure: 'Lazer',
};

function readStudyLink(): ActiveStudyLink | null {
  try {
    const raw = localStorage.getItem(STUDY_LINK_KEY);
    return raw ? (JSON.parse(raw) as ActiveStudyLink) : null;
  } catch {
    return null;
  }
}

export default function Focus() {
  const { scope, setScope, state, run, pending } = useV1();
  const focus = useFocusControls();
  const search = useSearch();
  const report = useV1Query<FocusReport>(`/api/v1/focus/report?scope=${scope}`);

  // Studies data (API pageSize max = 100)
  const subjectsQ = useV1Query<unknown>(scope === 'pessoal' ? '/api/v1/study-subjects?scope=pessoal' : null);
  const curriculaQ = useV1Query<unknown>(scope === 'pessoal' ? '/api/v1/study/curricula?scope=pessoal&pageSize=100' : null);
  const activitiesQ = useV1Query<unknown>(scope === 'pessoal' ? '/api/v1/study/activities?scope=pessoal&pageSize=100' : null);
  const blocksQ = useV1Query<unknown>(scope === 'pessoal' ? '/api/v1/study/blocks?scope=pessoal&pageSize=100' : null);

  const subjectList = itemsOf<StudySubject>(subjectsQ.data).filter((s) => !s.archivedAt);
  const curriculaList = itemsOf<StudyCurriculum>(curriculaQ.data).filter((c) => !c.archivedAt);
  const studyActivities = itemsOf<CurriculumActivity>(activitiesQ.data).filter((a) => !a.archivedAt);
  const studyBlocks = itemsOf<StudyBlock>(blocksQ.data).filter((b) => !b.archivedAt && b.status !== 'cancelled');

  const blockByActivity = useMemo(() => {
    const map = new Map<string, StudyBlock>();
    for (const b of studyBlocks) {
      for (const aid of b.activityIds) {
        if (!map.has(aid)) map.set(aid, b);
      }
    }
    return map;
  }, [studyBlocks]);

  const ex = focus.execution;
  const [mode, setMode] = useState<FocusMode>('free');
  const [cfg, setCfg] = useState({ taskId: '', label: '', focus: '25', brk: '5' });
  const [studySubjectId, setStudySubjectId] = useState('');
  const [studyActivityId, setStudyActivityId] = useState('');
  const [activeStudyLink, setActiveStudyLink] = useState<ActiveStudyLink | null>(readStudyLink);

  const [manual, setManual] = useState(false);
  const [m, setM] = useState({ activity: 'free' as FocusActivity, taskId: '', label: '', date: isoDate(), minutes: '25', note: '' });
  const tasks = (state?.tasks ?? []).filter(isOpen);

  // Pre-select topic if navigated from Estudos (/foco?curriculo=...&atividade=...)
  useEffect(() => {
    const p = new URLSearchParams(search);
    const actId = p.get('atividade');
    const currId = p.get('curriculo');
    if (actId) {
      if (scope !== 'pessoal') setScope('pessoal');
      setMode('study');
      setStudyActivityId(actId);
      if (currId) {
        const c = curriculaList.find((x) => x.id === currId);
        if (c) setStudySubjectId(c.subjectId);
      }
      const act = studyActivities.find((a) => a.id === actId);
      if (act?.estimateMinutes) {
        setCfg((prev) => ({ ...prev, focus: String(act.estimateMinutes) }));
      }
    }
  }, [search, scope, setScope, curriculaList, studyActivities]);

  // Clear stored study link once no execution is running
  useEffect(() => {
    if (!focus.query.isLoading && !ex && activeStudyLink) {
      localStorage.removeItem(STUDY_LINK_KEY);
      setActiveStudyLink(null);
    }
  }, [focus.query.isLoading, ex, activeStudyLink]);

  const pendingStudyActivities = useMemo(() => {
    const currById = new Map(curriculaList.map((c) => [c.id, c]));
    return studyActivities
      .filter((a) => a.status !== 'done')
      .filter((a) => {
        if (!studySubjectId) return true;
        return currById.get(a.curriculumId)?.subjectId === studySubjectId;
      })
      .map((a) => {
        const curr = currById.get(a.curriculumId);
        const subj = subjectList.find((s) => s.id === curr?.subjectId);
        const blk = blockByActivity.get(a.id);
        return {
          activity: a,
          curriculum: curr,
          subject: subj,
          taskId: blk?.taskId ?? null,
        };
      });
  }, [studyActivities, curriculaList, subjectList, studySubjectId, blockByActivity]);

  const selectedStudyEntry = pendingStudyActivities.find((x) => x.activity.id === studyActivityId) ?? null;

  const start = async () => {
    if (mode === 'study') {
      if (!selectedStudyEntry || !selectedStudyEntry.curriculum) return;
      const subjName = selectedStudyEntry.subject?.name ?? 'Estudo';
      const link: ActiveStudyLink = {
        curriculumId: selectedStudyEntry.curriculum.id,
        curriculumTitle: selectedStudyEntry.curriculum.title,
        activityId: selectedStudyEntry.activity.id,
        activityTitle: selectedStudyEntry.activity.title,
        subjectId: selectedStudyEntry.curriculum.subjectId,
        subjectName: subjName,
        taskId: selectedStudyEntry.taskId,
      };
      const hasValidTask = link.taskId && tasks.some((t) => t.id === link.taskId);
      const r = await run(
        {
          type: 'focus.start',
          scope: 'pessoal',
          activity: hasValidTask ? 'task' : 'free',
          taskId: hasValidTask ? link.taskId : null,
          label: cfg.label.trim() || `${subjName} · ${link.activityTitle}`,
          focusMinutes: Number(cfg.focus) || selectedStudyEntry.activity.estimateMinutes || 25,
          breakMinutes: Number(cfg.brk) || 5,
        },
        `Foco de estudo iniciado: ${link.activityTitle}.`,
      );
      if (r) {
        localStorage.setItem(STUDY_LINK_KEY, JSON.stringify(link));
        setActiveStudyLink(link);
      }
      return;
    }

    const task = tasks.find((t) => t.id === cfg.taskId);
    await run(
      {
        type: 'focus.start',
        scope,
        activity: mode,
        taskId: mode === 'task' ? cfg.taskId || null : null,
        label: cfg.label.trim() || task?.title || activityLabel[mode],
        focusMinutes: Number(cfg.focus) || 25,
        breakMinutes: Number(cfg.brk) || 5,
      },
      mode === 'leisure' ? 'Lazer iniciado.' : 'Foco iniciado.',
    );
  };

  const finishAndCompleteStudyTopic = async () => {
    if (!ex || !activeStudyLink) return;
    const linkedTask = activeStudyLink.taskId ? state?.tasks.find((t) => t.id === activeStudyLink.taskId) : undefined;
    const finishRes = await run(
      {
        type: 'focus.finish',
        scope,
        executionId: ex.id,
        expectedVersion: ex.version,
        ...(linkedTask && linkedTask.status !== 'completed'
          ? { completeTask: { expectedVersion: linkedTask.version, note: 'Concluída ao finalizar bloco Pomodoro de Estudo.' } }
          : {}),
      },
      'Bloco encerrado.',
    );
    if (!finishRes) return;

    const curr = curriculaList.find((c) => c.id === activeStudyLink.curriculumId);
    if (curr) {
      await run(
        {
          type: 'studyActivity.report',
          scope: 'pessoal',
          curriculumId: curr.id,
          expectedVersion: curr.version,
          activityIds: [activeStudyLink.activityId],
          status: 'done',
          performedOn: isoDate(),
          completedPart: 'Concluído em sessão Pomodoro',
          pendingPart: '',
          note: `Estudado via Pomodoro (${fmtSeconds(Math.max(60, ex.totals.focusSeconds + focus.elapsed))}).`,
          correctsReportId: null,
        },
        `Assunto "${activeStudyLink.activityTitle}" marcado como concluído!`,
      );
    }

    const studiedSec = Math.max(ex.totals.focusSeconds, focus.elapsed);
    if (studiedSec >= 60) {
      await run({
        type: 'studySession.record',
        scope: 'pessoal',
        subjectId: activeStudyLink.subjectId,
        taskId: activeStudyLink.taskId,
        blockId: null,
        referenceId: null,
        topic: activeStudyLink.activityTitle,
        date: isoDate(),
        seconds: studiedSec,
        note: 'Registrada automaticamente pelo Pomodoro.',
      });
    }

    localStorage.removeItem(STUDY_LINK_KEY);
    setActiveStudyLink(null);
    setStudyActivityId('');
  };

  const transition = (to: Exclude<FocusSegmentKind, 'unmeasured'>) =>
    ex && void run({ type: 'focus.transition', scope, executionId: ex.id, expectedVersion: ex.version, to, note: '' }, `${segmentLabel[to]} iniciada.`);

  const target = ex
    ? ex.current === 'focus'
      ? ex.focusMinutes * 60
      : ex.current === 'short_break'
        ? ex.breakMinutes * 60
        : ex.current === 'long_break'
          ? (ex.pomodoro?.longBreakMinutes ?? ex.breakMinutes * 3) * 60
          : 0
    : 1500;
  const progress = target ? Math.min(1, focus.elapsed / target) : 0;
  const R = 112;
  const C = 2 * Math.PI * R;
  const maxDay = Math.max(1, ...(report.data?.days.map((d) => d.focusSeconds) ?? [1]));

  return (
    <>
      <PageHead kicker="Ambiente · Pomodoro e Lazer" title="Foco e Lazer" sub="Escolha uma tarefa ou um assunto específico do cronograma de Estudos e marque como concluído ao encerrar.">
        <button className="c-secondary" onClick={() => setManual(true)} data-testid="button-manual-record"><PenLine size={13} /> Lançar tempo</button>
      </PageHead>

      <div className="c-split">
        <section className="c-card c-pad" style={{ paddingBlock: 22 }}>
          {focus.query.isLoading ? (
            <Skeleton rows={1} h={250} />
          ) : focus.query.isError ? (
            <ErrorState error={focus.query.error} onRetry={() => focus.query.refetch()} />
          ) : focus.active?.otherScope ? (
            <Empty icon={<AlertTriangle size={18} />} title="Execução ativa no outro âmbito">
              Há uma execução cronometrada em andamento no outro âmbito. Alterne o âmbito no topo para controlá-la.
            </Empty>
          ) : focus.active?.studySession && !ex ? (
            <Empty icon={<AlertTriangle size={18} />} title="Sessão de estudo em andamento">
              Estudos detém este tempo agora. Encerre a sessão antes de iniciar um foco.
            </Empty>
          ) : (
            <>
              <div className="c-timer-ring">
                <svg width="250" height="250" viewBox="0 0 250 250" aria-hidden>
                  <circle cx="125" cy="125" r={R} fill="none" stroke="#1d2a35" strokeWidth="6" />
                  <circle
                    cx="125"
                    cy="125"
                    r={R}
                    fill="none"
                    stroke={focus.kind === 'break' ? 'var(--sky)' : focus.kind === 'interruption' ? 'var(--gold)' : 'var(--mint)'}
                    strokeWidth="6"
                    strokeLinecap="round"
                    strokeDasharray={C}
                    strokeDashoffset={C * (1 - progress)}
                    style={{ transition: 'stroke-dashoffset 1s linear' }}
                  />
                </svg>
                <div>
                  <div className="c-timer-kind" data-testid="text-focus-kind">{ex?.current ? segmentLabel[ex.current] : 'Pronto para começar'}</div>
                  <div className="c-timer-value" data-testid="text-focus-clock">{focus.overdue ? '+' : ''}{fmtClock(focus.overdue ? -(focus.remaining ?? 0) : focus.display)}</div>
                  <div className="c-panel-sub" style={{ textAlign: 'center' }}>{ex ? `${ex.cyclesCompleted} ciclos · ${activityLabel[ex.activity]}` : `${cfg.focus} / ${cfg.brk} min`}</div>
                </div>
              </div>

              {ex && <div style={{ textAlign: 'center', fontWeight: 700, fontSize: 15, marginBottom: 12 }} data-testid="text-focus-label">{ex.label}</div>}

              {ex && activeStudyLink && (
                <div className="c-card c-pad" style={{ maxWidth: 500, margin: '0 auto 14px', borderColor: '#2e6b50', background: '#102119' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <GraduationCap size={15} color="var(--mint)" />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="c-panel-sub" style={{ color: '#9ed7b7' }}>{activeStudyLink.subjectName} · {activeStudyLink.curriculumTitle}</div>
                      <div style={{ fontWeight: 700, fontSize: 13.5 }}>{activeStudyLink.activityTitle}</div>
                    </div>
                    <span className="c-tag" data-tone="mint">Cronograma</span>
                  </div>
                </div>
              )}

              {ex && ex.gapSeconds > 0 && (
                <div className="c-error" style={{ marginBottom: 12, borderColor: '#664d33', background: '#2b2117', color: '#e5bf8a' }}>
                  <AlertTriangle size={16} />
                  <span style={{ flex: 1 }}>{fmtSeconds(ex.gapSeconds)} sem sinal. Confirme como contar esse trecho.</span>
                  <button className="c-primary c-sm" onClick={() => void run({ type: 'focus.confirmGap', scope, executionId: ex.id, expectedVersion: ex.version, countedMinutes: Math.round(ex.gapSeconds / 60), note: '' }, 'Lacuna contada.')} data-testid="button-gap-count">Contar</button>
                  <button className="c-secondary c-sm" onClick={() => void run({ type: 'focus.confirmGap', scope, executionId: ex.id, expectedVersion: ex.version, countedMinutes: 0, note: '' }, 'Lacuna descartada.')} data-testid="button-gap-ignore">Não contar</button>
                </div>
              )}

              {ex ? (
                <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
                  {ex.current !== 'focus' && <button className="c-primary" onClick={() => transition('focus')} disabled={pending} data-testid="button-to-focus"><Play size={13} /> Foco</button>}
                  {ex.current !== 'short_break' && ex.activity !== 'leisure' && <button className="c-secondary" onClick={() => transition('short_break')} disabled={pending} data-testid="button-to-short"><Coffee size={13} /> Pausa curta</button>}
                  {ex.current !== 'long_break' && ex.activity !== 'leisure' && <button className="c-secondary" onClick={() => transition('long_break')} disabled={pending} data-testid="button-to-long"><Coffee size={13} /> Pausa longa</button>}
                  {ex.current !== 'interruption' && <button className="c-secondary" onClick={() => transition('interruption')} disabled={pending} data-testid="button-to-interruption"><Pause size={13} /> Interrupção</button>}
                  {activeStudyLink && (
                    <button className="c-primary" onClick={() => void finishAndCompleteStudyTopic()} disabled={pending} data-testid="button-finish-complete-study">
                      <CheckCircle2 size={13} /> Encerrar e concluir assunto
                    </button>
                  )}
                  <button className="c-secondary" onClick={() => void focus.finish()} disabled={pending} data-testid="button-finish-focus"><Square size={12} /> Encerrar</button>
                  {ex.taskId && !activeStudyLink && (
                    <button
                      className="c-secondary"
                      disabled={pending}
                      onClick={() => {
                        const t = state?.tasks.find((x) => x.id === ex.taskId);
                        if (t) void run({ type: 'focus.finish', scope, executionId: ex.id, expectedVersion: ex.version, completeTask: { expectedVersion: t.version, note: '' } }, 'Foco encerrado e tarefa concluída.');
                      }}
                      data-testid="button-finish-complete"
                    >
                      <Zap size={12} /> Encerrar e concluir tarefa
                    </button>
                  )}
                  <button className="c-secondary c-danger" onClick={() => void run({ type: 'focus.discard', scope, executionId: ex.id, expectedVersion: ex.version }, 'Execução descartada.')} disabled={pending} data-testid="button-discard-focus"><Trash2 size={12} /> Descartar</button>
                </div>
              ) : (
                <div style={{ display: 'grid', gap: 11, maxWidth: 520, margin: '0 auto' }}>
                  <div className="c-filter" style={{ justifyContent: 'center' }}>
                    {(['study', 'task', 'free', 'leisure'] as FocusMode[]).map((mKey) => (
                      <button key={mKey} data-active={mode === mKey} onClick={() => setMode(mKey)} data-testid={`button-activity-${mKey}`}>
                        {modeLabel[mKey]}
                      </button>
                    ))}
                  </div>

                  {mode === 'study' && (
                    scope !== 'pessoal' ? (
                      <div className="c-card c-pad" style={{ textAlign: 'center', background: '#0e1920' }}>
                        <p style={{ margin: '0 0 10px', fontSize: 12.5, color: 'var(--muted-c)' }}>
                          Os cronogramas de Estudos vivem no âmbito <b>Pessoal</b>.
                        </p>
                        <button className="c-primary c-sm" onClick={() => setScope('pessoal')}>Alternar para Pessoal</button>
                      </div>
                    ) : (
                      <div style={{ display: 'grid', gap: 8 }}>
                        <Field label="Filtrar por matéria">
                          <DarkSelect
                            value={studySubjectId}
                            onChange={(v) => { setStudySubjectId(v); setStudyActivityId(''); }}
                            options={[{ value: '', label: 'Todas as matérias' }, ...subjectList.map((s) => ({ value: s.id, label: s.name }))]}
                            testId="select-focus-subject"
                          />
                        </Field>
                        <Field label="Assunto / Aula do cronograma *">
                          <DarkSelect
                            value={studyActivityId}
                            onChange={(v) => {
                              setStudyActivityId(v);
                              const chosen = pendingStudyActivities.find((x) => x.activity.id === v);
                              if (chosen?.activity.estimateMinutes) {
                                setCfg((prev) => ({ ...prev, focus: String(chosen.activity.estimateMinutes) }));
                              }
                            }}
                            options={[
                              { value: '', label: pendingStudyActivities.length ? 'Selecione o assunto para estudar' : 'Nenhum assunto pendente no cronograma' },
                              ...pendingStudyActivities.map((item) => ({
                                value: item.activity.id,
                                label: `[${item.subject?.name ?? 'Matéria'}] ${item.activity.title}${item.activity.estimateMinutes ? ` (${item.activity.estimateMinutes} min)` : ''}`,
                              })),
                            ]}
                            testId="select-focus-study-topic"
                          />
                        </Field>
                        {selectedStudyEntry && selectedStudyEntry.curriculum && (
                          <div className="c-card c-pad" style={{ background: '#0f1c17', borderColor: '#295440' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <BookOpen size={14} color="var(--mint)" />
                              <div style={{ flex: 1 }}>
                                <div style={{ fontSize: 12.5, fontWeight: 700 }}>{selectedStudyEntry.activity.title}</div>
                                <div className="c-item-sub">
                                  {selectedStudyEntry.subject?.name} · {selectedStudyEntry.curriculum.title}
                                  {selectedStudyEntry.taskId ? ' · Tarefa vinculada será concluída junto' : ''}
                                </div>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    )
                  )}

                  {mode === 'task' && (
                    <DarkSelect
                      value={cfg.taskId}
                      onChange={(v) => setCfg({ ...cfg, taskId: v })}
                      options={[{ value: '', label: 'Escolha uma tarefa' }, ...tasks.map((t) => ({ value: t.id, label: t.title }))]}
                      testId="select-focus-task"
                    />
                  )}

                  <input className="c-input" value={cfg.label} onChange={(e) => setCfg({ ...cfg, label: e.target.value })} placeholder="Rótulo personalizado (opcional)" data-testid="input-focus-label" />

                  <div className="c-row">
                    <Field label="Foco (min)"><input className="c-input" type="number" min={1} value={cfg.focus} onChange={(e) => setCfg({ ...cfg, focus: e.target.value })} data-testid="input-focus-minutes" /></Field>
                    <Field label="Pausa (min)"><input className="c-input" type="number" min={1} value={cfg.brk} onChange={(e) => setCfg({ ...cfg, brk: e.target.value })} data-testid="input-break-minutes" /></Field>
                  </div>

                  <button
                    className="c-primary"
                    onClick={() => void start()}
                    disabled={pending || (mode === 'task' && !cfg.taskId) || (mode === 'study' && (scope !== 'pessoal' || !selectedStudyEntry))}
                    data-testid="button-start-execution"
                  >
                    <Play size={14} fill="currentColor" /> {mode === 'study' ? 'Iniciar foco no assunto selecionado' : `Iniciar ${modeLabel[mode].toLowerCase()}`}
                  </button>
                </div>
              )}
            </>
          )}
        </section>

        <aside style={{ display: 'grid', gap: 12 }}>
          <div className="c-overview" style={{ gridTemplateColumns: '1fr 1fr', margin: 0 }}>
            <Stat tone="mint" icon={<Timer size={13} />} label="Foco 7 dias" value={report.data ? fmtSeconds(report.data.totals.focusSeconds) : '··'} testid="stat-focus-week" />
            <Stat tone="sky" icon={<Coffee size={13} />} label="Pausas" value={report.data ? fmtSeconds(report.data.totals.breakSeconds) : '··'} testid="stat-break-week" />
            <Stat tone="gold" icon={<Pause size={13} />} label="Interrupções" value={report.data ? fmtSeconds(report.data.totals.interruptionSeconds) : '··'} testid="stat-interruptions" />
            <Stat tone="violet" icon={<Zap size={13} />} label="Lazer" value={report.data ? fmtSeconds(report.data.totals.leisureSeconds) : '··'} testid="stat-leisure" />
          </div>
          <article className="c-card c-pad">
            <div className="c-panel-heading"><Timer size={14} color="var(--mint)" /><h3>Foco por dia</h3></div>
            {report.isLoading ? <Skeleton rows={1} h={120} /> : report.isError ? <ErrorState error={report.error} onRetry={() => report.refetch()} /> : (
              <div className="c-bar">
                {report.data!.days.map((d) => (
                  <div key={d.date} title={`${fmtDate(d.date)}: ${fmtSeconds(d.focusSeconds)}`}><i style={{ height: `${(d.focusSeconds / maxDay) * 100}%` }} /><span>{fmtDate(d.date, { weekday: 'short' }).slice(0, 3)}</span></div>
                ))}
              </div>
            )}
          </article>
          <article className="c-card c-pad">
            <div className="c-panel-heading"><History size={14} color="var(--sky)" /><h3>Execuções recentes</h3></div>
            {(report.data?.executions ?? []).length === 0 ? <p style={{ color: 'var(--muted-c)', fontSize: 12.5 }}>Nenhuma execução no período.</p> : report.data!.executions.slice(0, 6).map((e) => (
              <div className="c-kv" key={e.id}><span>{e.label}<br /><small style={{ color: 'var(--quiet)' }}>{fmtDate(e.date)} · {activityLabel[e.activity]}{e.manual ? ' · manual' : ''}</small></span><b className="c-mono">{fmtSeconds(e.totals.focusSeconds + e.totals.leisureSeconds)}</b></div>
            ))}
          </article>
        </aside>
      </div>

      <Modal
        open={manual}
        onClose={() => setManual(false)}
        kicker="Registro manual"
        title="Lançar tempo"
        footer={<><button className="c-secondary" onClick={() => setManual(false)}>Cancelar</button><button className="c-primary" disabled={pending || !(Number(m.minutes) > 0) || (m.activity === 'task' && !m.taskId)} onClick={async () => { const t = tasks.find((x) => x.id === m.taskId); const r = await run({ type: 'focus.record', scope, activity: m.activity, taskId: m.activity === 'task' ? m.taskId : null, label: m.label.trim() || t?.title || activityLabel[m.activity], date: m.date, minutes: Number(m.minutes), note: m.note }, 'Tempo lançado.'); if (r) setManual(false); }} data-testid="button-submit-record">Lançar</button></>}
      >
        <div className="c-filter" style={{ width: 'fit-content' }}>
          {(Object.keys(activityLabel) as FocusActivity[]).map((a) => <button key={a} data-active={m.activity === a} onClick={() => setM({ ...m, activity: a })}>{activityLabel[a]}</button>)}
        </div>
        {m.activity === 'task' && (
          <Field label="Tarefa">
            <DarkSelect
              value={m.taskId}
              onChange={(v) => setM({ ...m, taskId: v })}
              options={[{ value: '', label: 'Escolha' }, ...tasks.map((t) => ({ value: t.id, label: t.title }))]}
              testId="select-record-task"
            />
          </Field>
        )}
        <Field label="Rótulo"><input className="c-input" value={m.label} onChange={(e) => setM({ ...m, label: e.target.value })} data-testid="input-record-label" /></Field>
        <div className="c-row">
          <Field label="Data"><DatePicker value={m.date} onChange={(v) => setM({ ...m, date: v })} clearable={false} testId="input-record-date" /></Field>
          <Field label="Minutos"><input className="c-input" type="number" min={1} value={m.minutes} onChange={(e) => setM({ ...m, minutes: e.target.value })} data-testid="input-record-minutes" /></Field>
        </div>
        <Field label="Nota"><input className="c-input" value={m.note} onChange={(e) => setM({ ...m, note: e.target.value })} data-testid="input-record-note" /></Field>
      </Modal>
    </>
  );
}
