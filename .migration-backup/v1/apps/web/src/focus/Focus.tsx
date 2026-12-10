// Item 4 — Pomodoro / Lazer: uma execução por vez, segmentos separados e recuperação segura.
// O relógio é o do servidor; o cronômetro local só exibe. Uma verdade: /api/v1/focus.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import type {
  Command,
  FocusActive,
  FocusActivity,
  FocusExecution,
  FocusReport,
  FocusSegmentKind,
  FocusTotals,
} from '@imperador/contracts';
import {
  Button,
  CheckboxField,
  DialogModal,
  Disclosure,
  SelectField,
  TextField,
} from '@imperador/interface-engine/controls';
import {
  DataGrid,
  EngineGrid,
  SectionHeader,
  StatBlock,
  Surface,
} from '@imperador/interface-engine/primitives';
import { EnvironmentBoundary, EnvironmentNav, useEnvironmentRead } from '../environment-ui';
import { PageTitle } from '../ui';
import { messageOf } from '../api';
import { useApp } from '../state';
import './focus.css';

const nav = [
  { label: 'Agora', path: '/foco/agora' },
  { label: 'Relatório', path: '/foco/relatorio' },
];
export const segmentLabels: Record<FocusSegmentKind, string> = {
  focus: 'Foco',
  short_break: 'Pausa curta',
  long_break: 'Pausa longa',
  interruption: 'Interrupção',
  leisure: 'Lazer',
  unmeasured: 'Fora da medição',
};
const activityLabels: Record<FocusActivity, string> = {
  task: 'Foco em tarefa',
  free: 'Foco livre',
  leisure: 'Lazer intencional',
};
const activityHelp: Record<FocusActivity, string> = {
  task: 'Mede o foco numa tarefa aberta deste âmbito.',
  free: 'Foco sem tarefa vinculada: descreva o que vai fazer.',
  leisure: 'Tempo de lazer escolhido por você; nunca soma no foco.',
};
const clock = (seconds: number) => {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600),
    m = Math.floor((s % 3600) / 60),
    r = s % 60;
  return `${h ? `${h}:` : ''}${String(m).padStart(h ? 2 : 1, '0')}:${String(r).padStart(2, '0')}`;
};
const minutes = (seconds: number) => `${Math.round(seconds / 60)} min`;
const civilLabel = (value: string) => value.split('-').reverse().join('/');

/** ARQ-01: trava só a execução tocada (ou o mesmo tipo de criação), não a tela inteira. */
function useFocusSave(executionId?: string, creation: 'focus.start' | 'focus.record' = 'focus.start') {
  const { save, blocked, scope } = useApp();
  const busy = executionId ? blocked({ type: 'focus.transition', scope, executionId }) : blocked({ type: creation, scope });
  const [error, setError] = useState('');
  async function run(command: Command) {
    setError('');
    try {
      // Pulso do cronômetro: silencioso (sem aviso, sem recarregar, sem bloquear botões).
      return await save(command, undefined, { quiet: command.type === 'focus.heartbeat' });
    } catch (cause) {
      setError(messageOf(cause));
      return null;
    }
  }
  return { run, busy, error };
}

export function FocusRoutes() {
  const { pathname } = useLocation();
  const { scope } = useApp();
  return (
    <>
      <PageTitle
        eyebrow={`Imperador / Pomodoro e Lazer · ${scope === 'pessoal' ? 'Pessoal' : 'Profissional'}`}
        title="Pomodoro e Lazer"
        description="Uma execução por vez. Foco, pausas, interrupções e lazer intencional ficam separados; tempo sem sinal só conta se você confirmar."
      />
      <EnvironmentNav label="Módulos do Pomodoro" items={nav} path={pathname} />
      <Routes>
        <Route index element={<Navigate to="agora" replace />} />
        <Route path="agora" element={<Now />} />
        <Route path="relatorio" element={<Report />} />
        <Route path="*" element={<Navigate to="agora" replace />} />
      </Routes>
    </>
  );
}

function Now() {
  const read = useEnvironmentRead<FocusActive>(`/api/v1/focus/active?scope=${useApp().scope}`);
  const data = read.data;
  return (
    <EnvironmentBoundary data={data} error={read.error} refresh={read.refresh}>
      {data &&
        (data.execution ? (
          <Running key={data.execution.id} execution={data.execution} serverNow={data.serverNow} />
        ) : data.otherScope ? (
          <Surface label="Execução em outro âmbito">
            <SectionHeader
              title="Há uma execução ativa em outro âmbito"
              description="Troque de âmbito para continuar, finalizar ou descartar. Nada dela aparece aqui."
            />
          </Surface>
        ) : data.studySession ? (
          <>
            <Surface label="Sessão de estudo em andamento">
              <SectionHeader
                title="Há uma sessão de estudo em andamento"
                description="Só um cronômetro roda por vez. Ao iniciar abaixo, o estudo é finalizado e o tempo estudado fica registrado em Estudos."
                actions={
                  <Button asChild size="compact" variant="secondary">
                    <Link to="/estudos">Abrir Estudos</Link>
                  </Button>
                }
              />
            </Surface>
            <StartForm study={data.study ?? null} />
          </>
        ) : (
          <StartForm />
        ))}
    </EnvironmentBoundary>
  );
}

function StartForm({ study = null }: { study?: { id: string; version: number } | null }) {
  const { scope, state } = useApp();
  const { run, busy, error } = useFocusSave();
  const [activity, setActivity] = useState<FocusActivity>('task');
  const [taskId, setTaskId] = useState('');
  const [label, setLabel] = useState('');
  const [focusMin, setFocusMin] = useState('25');
  const [breakMin, setBreakMin] = useState('5');
  // FOC-02: configuração opcional; o modelo 25/5 com pausa longa a cada 4 ciclos é só o ponto de partida.
  const [useCycles, setUseCycles] = useState(false);
  const [longMin, setLongMin] = useState('15');
  const [every, setEvery] = useState('4');
  const [goal, setGoal] = useState('');
  const [auto, setAuto] = useState(false);
  const [sound, setSound] = useState(false);
  const [notify, setNotify] = useState(false);
  const tasks = (state?.tasks ?? []).filter(
    (t) =>
      t.scope === scope && !t.archivedAt && t.status !== 'completed' && t.status !== 'cancelled',
  );
  async function submit(event: FormEvent) {
    event.preventDefault();
    await run({
      type: 'focus.start',
      scope,
      activity,
      taskId: activity === 'task' ? taskId : null,
      label: activity === 'task' ? '' : label.trim() || (activity === 'leisure' ? 'Lazer' : 'Foco livre'),
      focusMinutes: Number(focusMin),
      breakMinutes: Number(breakMin),
      ...(study ? { endStudy: { sessionId: study.id, expectedVersion: study.version, note: '' } } : {}),
      ...(useCycles && activity !== 'leisure'
        ? { pomodoro: { longBreakMinutes: Number(longMin), cyclesBeforeLong: Number(every), targetCycles: goal ? Number(goal) : null, autoTransition: auto, sound, notify } }
        : {}),
    } as Command);
  }
  const focusPreview = /^\d+$/.test(focusMin) ? clock(Number(focusMin) * 60) : '—';
  // The reason sits next to the disabled action instead of a silent grey button.
  const blocked =
    activity === 'task' && !taskId
      ? tasks.length
        ? 'Escolha uma tarefa para iniciar.'
        : 'Não há tarefa aberta neste âmbito. Use Foco livre ou crie uma tarefa.'
      : '';
  return (
    <Surface label="Começar">
      <SectionHeader
        title="Começar"
        description="Escolha o que vai ocupar este tempo. Estudos têm sessão própria, em Estudos."
      />
      <form className="record-form focus-start" onSubmit={(event) => void submit(event)}>
        <div className="focus-modes" role="group" aria-label="Modo">
          {(Object.keys(activityLabels) as FocusActivity[]).map((value) => (
            <Button
              key={value}
              aria-pressed={activity === value}
              onClick={() => setActivity(value)}
            >
              {activityLabels[value]}
            </Button>
          ))}
        </div>
        <p className="field-help focus-mode-help">{activityHelp[activity]}</p>
        <div className="focus-dial">
          <span className="focus-segment" data-kind={activity === 'leisure' ? 'leisure' : 'focus'}>
            {activity === 'leisure' ? 'Lazer' : 'Foco'}
          </span>
          <span className="focus-time">{activity === 'leisure' ? '0:00' : focusPreview}</span>
          <span className="field-help">
            {activity === 'leisure'
              ? 'Cronômetro livre, sem meta. Só começa quando você iniciar.'
              : `Meta de foco · pausa de ${/^\d+$/.test(breakMin) ? breakMin : '—'} min · só começa quando você iniciar.`}
          </span>
        </div>
        <div className="engine-form-row focus-start-fields">
          {activity === 'task' ? (
            <label>
              Tarefa
              <SelectField
                aria-label="Tarefa"
                value={taskId}
                placeholder={tasks.length ? 'Escolha' : 'Nenhuma tarefa aberta'}
                options={tasks.map((t) => ({ value: t.id, label: t.title }))}
                onValueChange={setTaskId}
              />
            </label>
          ) : (
            <label>
              Descrição
              <TextField
                value={label}
                maxLength={80}
                placeholder={activity === 'leisure' ? 'Opcional. Ex.: caminhada, música' : 'Opcional. Ex.: escrita'}
                onChange={(event) => setLabel(event.target.value)}
              />
            </label>
          )}
          {activity !== 'leisure' && (
            <>
              <label>
                Foco (min, 5 a 120)
                <TextField
                  value={focusMin}
                  inputMode="numeric"
                  maxLength={3}
                  onChange={(event) => setFocusMin(event.target.value.replace(/\D/g, ''))}
                />
              </label>
              <label>
                Pausa (min, 1 a 30)
                <TextField
                  value={breakMin}
                  inputMode="numeric"
                  maxLength={2}
                  onChange={(event) => setBreakMin(event.target.value.replace(/\D/g, ''))}
                />
              </label>
            </>
          )}
        </div>
        {activity !== 'leisure' && (
          <p className="field-help">Padrão 25/5: 25 minutos de foco e 5 de pausa.</p>
        )}
        {activity !== 'leisure' && (
          <Disclosure label="Ciclos do Pomodoro (opcional)">
            <CheckboxField label="Usar ciclos com pausa longa" checked={useCycles} onCheckedChange={(checked) => setUseCycles(checked === true)} />
            {useCycles && (
              <>
                <div className="engine-form-row">
                  <label>
                    Pausa longa (min)
                    <TextField value={longMin} inputMode="numeric" maxLength={2} onChange={(event) => setLongMin(event.target.value.replace(/\D/g, ''))} />
                  </label>
                  <label>
                    Pausa longa a cada (ciclos)
                    <TextField value={every} inputMode="numeric" maxLength={2} onChange={(event) => setEvery(event.target.value.replace(/\D/g, ''))} />
                  </label>
                  <label>
                    Meta de ciclos (opcional)
                    <TextField value={goal} inputMode="numeric" maxLength={2} onChange={(event) => setGoal(event.target.value.replace(/\D/g, ''))} />
                  </label>
                </div>
                <CheckboxField label="Trocar foco e pausa automaticamente" checked={auto} onCheckedChange={(checked) => setAuto(checked === true)} />
                <CheckboxField label="Tocar um som no fim de cada etapa" checked={sound} onCheckedChange={(checked) => setSound(checked === true)} />
                <CheckboxField
                  label="Avisar com notificação do navegador"
                  checked={notify}
                  onCheckedChange={(checked) => {
                    setNotify(checked === true);
                    if (checked === true && typeof Notification !== 'undefined' && Notification.permission === 'default') void Notification.requestPermission();
                  }}
                />
                <p className="field-help">Avisos e trocas automáticas só funcionam com o Imperador aberto; navegadores e sistemas podem limitar abas em segundo plano ou negar notificações.</p>
              </>
            )}
          </Disclosure>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="form-actions focus-start-actions">
          <Button
            type="submit"
            variant="primary"
            disabled={busy || (activity === 'task' && !taskId)}
            aria-describedby={blocked ? 'focus-start-blocked' : undefined}
          >
            {study ? 'Finalizar estudo e iniciar' : activity === 'leisure' ? 'Iniciar lazer' : 'Iniciar foco'}
          </Button>
          {blocked && (
            <p id="focus-start-blocked" className="field-help">
              {blocked}
            </p>
          )}
        </div>
      </form>
    </Surface>
  );
}

function Running({ execution: e, serverNow }: { execution: FocusExecution; serverNow: string }) {
  const { scope, state } = useApp();
  const { run, busy, error } = useFocusSave(e.id);
  const [finishing, setFinishing] = useState(false);
  const [completionNote, setCompletionNote] = useState('');
  const linkedTask = e.taskId ? state?.tasks.find((task) => task.id === e.taskId) : undefined;
  const canComplete = Boolean(
    linkedTask && !linkedTask.archivedAt && !['completed', 'cancelled'].includes(linkedTask.status),
  );
  // Offset between server and local clocks; the display never decides what counts.
  const offset = useRef(Date.parse(serverNow) - Date.now());
  const [tick, setTick] = useState(Date.now());
  const [discarding, setDiscarding] = useState(false);
  const [counted, setCounted] = useState('0');
  const [note, setNote] = useState('');
  const versionRef = useRef(e.version);
  versionRef.current = e.version;
  const gap = e.gapSeconds > 0;
  useEffect(() => {
    const timer = window.setInterval(() => setTick(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  // FOC-01: o pulso vive no cronômetro global (GlobalTimer.tsx), então continua em qualquer rota.
  const now = tick + offset.current;
  const elapsed = gap || !e.currentStartedAt ? 0 : (now - Date.parse(e.currentStartedAt)) / 1000;
  const target =
    e.current === 'focus'
      ? e.focusMinutes * 60
      : e.current === 'short_break'
        ? e.breakMinutes * 60
        : e.current === 'long_break'
          ? (e.pomodoro?.longBreakMinutes ?? e.breakMinutes * 3) * 60
          : null;
  const act = (command: Record<string, unknown>) =>
    run({ scope, executionId: e.id, expectedVersion: e.version, ...command } as Command);
  const options: FocusSegmentKind[] =
    e.activity === 'leisure'
      ? ['leisure', 'interruption']
      : ['focus', 'short_break', 'long_break', 'interruption'];
  const gapMinutes = Math.floor(e.gapSeconds / 60);
  return (
    <div className="focus-stack">
      <Surface label="Execução ativa">
        <SectionHeader
          eyebrow={activityLabels[e.activity]}
          title={e.label}
          description={`Iniciada às ${new Date(e.startedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}. O cronômetro segue em qualquer tela do Imperador; navegador ou sistema podem pausar abas em segundo plano, e o intervalo sem sinal será pedido para confirmar.${e.pomodoro ? ` Ciclos: ${e.cyclesCompleted}${e.pomodoro.targetCycles ? ` de ${e.pomodoro.targetCycles}` : ''}.` : ''}`}
          actions={
            e.taskId ? (
              <Button asChild size="compact" variant="text">
                <Link to={`/tarefas/${e.taskId}`}>Abrir tarefa</Link>
              </Button>
            ) : undefined
          }
        />
        {gap ? (
          <form
            className="record-form focus-gap"
            onSubmit={(event) => {
              event.preventDefault();
              void act({ type: 'focus.confirmGap', countedMinutes: Number(counted || 0), note });
            }}
          >
            <p role="status">
              Ficaram <strong>{gapMinutes} min</strong> sem sinal durante{' '}
              {segmentLabels[e.current ?? 'focus'].toLowerCase()}. Quanto desse tempo conta? O
              restante fica como “fora da medição”.
            </p>
            <div className="task-plan-row">
              <label>
                Minutos que contam (0 a {gapMinutes})
                <TextField
                  value={counted}
                  inputMode="numeric"
                  maxLength={4}
                  onChange={(event) => setCounted(event.target.value.replace(/\D/g, ''))}
                />
              </label>
              <label>
                Nota (opcional)
                <TextField
                  value={note}
                  maxLength={200}
                  onChange={(event) => setNote(event.target.value)}
                />
              </label>
            </div>
            <div className="form-actions">
              <Button type="submit" variant="primary" disabled={busy}>
                Confirmar intervalo
              </Button>
              <Button
                disabled={busy || Number(counted || 0) === 0}
                onClick={() => void act({ type: 'focus.confirmGap', countedMinutes: Number(counted || 0), note, classify: 'break' })}
              >
                Contar como pausa
              </Button>
              <Button variant="text" disabled={busy} onClick={() => setDiscarding(true)}>
                Descartar execução
              </Button>
            </div>
          </form>
        ) : (
          <>
            <div className="focus-clock" aria-live="off">
              <span className="focus-segment" data-kind={e.current}>
                {segmentLabels[e.current ?? 'focus']}
              </span>
              <span className="focus-time">{clock(elapsed)}</span>
              {target !== null && (
                <span className="field-help">
                  meta {minutes(target)}
                  {elapsed > target ? ' · além da meta' : ''}
                </span>
              )}
            </div>
            <div className="actions focus-actions">
              {options
                .filter((k) => k !== e.current)
                .map((k) => (
                  <Button
                    key={k}
                    size="compact"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void act({ type: 'focus.transition', to: k, note: '' })}
                  >
                    {k === 'focus'
                      ? 'Voltar ao foco'
                      : k === 'leisure'
                        ? 'Voltar ao lazer'
                        : segmentLabels[k]}
                  </Button>
                ))}
              {e.current && e.current !== 'interruption' && (
                <>
                  <Button size="compact" variant="text" disabled={busy} onClick={() => void act({ type: 'focus.transition', to: e.current, note: '', restart: { keepElapsed: true } })}>
                    Reiniciar contando o tempo
                  </Button>
                  <Button size="compact" variant="text" disabled={busy} onClick={() => void act({ type: 'focus.transition', to: e.current, note: '', restart: { keepElapsed: false } })}>
                    Reiniciar sem contar
                  </Button>
                </>
              )}
              <Button
                size="compact"
                variant="primary"
                disabled={busy}
                onClick={() =>
                  canComplete ? setFinishing(true) : void act({ type: 'focus.finish' })
                }
              >
                Finalizar
              </Button>
              <Button
                size="compact"
                variant="text"
                disabled={busy}
                onClick={() => setDiscarding(true)}
              >
                Descartar
              </Button>
            </div>
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </Surface>
      <Surface label="Segmentos">
        <SectionHeader title="Segmentos" description="Medidos pelo relógio do servidor." />
        <Totals totals={e.totals} />
        <DataGrid
          caption="Segmentos desta execução"
          rows={e.segments.map((s, i) => ({ ...s, i }))}
          rowKey={(row) => String(row.i)}
          columns={[
            { key: 'kind', label: 'Segmento', render: (row) => segmentLabels[row.kind] },
            {
              key: 'start',
              label: 'Início',
              mono: true,
              render: (row) =>
                new Date(row.startedAt).toLocaleTimeString('pt-BR', {
                  hour: '2-digit',
                  minute: '2-digit',
                }),
            },
            {
              key: 'dur',
              label: 'Duração',
              align: 'end',
              mono: true,
              render: (row) => (row.endedAt ? clock(row.seconds) : 'em andamento'),
            },
            { key: 'note', label: 'Nota', size: 'flex', render: (row) => row.note || '—' },
          ]}
        />
      </Surface>
      <DialogModal
        open={finishing}
        onOpenChange={setFinishing}
        title="Finalizar sessão"
        description="O tempo trabalhado entra no relatório sempre, mesmo que a tarefa tenha checklist ou dependência pendente. Se concluir ou registrar avanço falhar, o tempo continua salvo."
      >
        <form
          className="record-form"
          onSubmit={async (event) => {
            event.preventDefault();
            if (!linkedTask) return;
            const result = await act({
              type: 'focus.finish',
              completeTask: { expectedVersion: linkedTask.version, note: completionNote },
            });
            if (result) {
              setFinishing(false);
              setCompletionNote('');
            }
          }}
        >
          <p className="field-help">Tarefa: {linkedTask?.title ?? e.label}</p>
          <label className="focus-completion-field">
            Nota de conclusão (opcional)
            <TextField
              value={completionNote}
              maxLength={2000}
              onChange={(event) => setCompletionNote(event.target.value)}
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <div className="form-actions">
            <Button type="submit" variant="primary" disabled={busy || !canComplete}>
              Finalizar e concluir a tarefa
            </Button>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={async () => {
                const result = await act({ type: 'focus.finish' });
                if (result) setFinishing(false);
              }}
            >
              Só finalizar a sessão
            </Button>
            <Button
              variant="secondary"
              disabled={busy || !canComplete}
              onClick={async () => {
                if (!linkedTask) return;
                const result = await act({ type: 'focus.finish', recordProgress: { expectedVersion: linkedTask.version, note: completionNote } });
                if (result) setFinishing(false);
              }}
            >
              Finalizar e registrar avanço
            </Button>
          </div>
        </form>
      </DialogModal>
      <DialogModal
        open={discarding}
        onOpenChange={setDiscarding}
        title="Descartar execução"
        description="Ela não entra em nenhum relatório. O histórico é preservado."
      >
        <div className="form-actions">
          <Button
            variant="primary"
            disabled={busy}
            onClick={async () => {
              const result = await act({ type: 'focus.discard' });
              if (result) setDiscarding(false);
            }}
          >
            Descartar
          </Button>
        </div>
      </DialogModal>
    </div>
  );
}

function Totals({ totals }: { totals: FocusTotals }) {
  return (
    <div className="focus-totals">
      <EngineGrid variant="stats">
        <StatBlock label="Foco" value={minutes(totals.focusSeconds)} />
        <StatBlock label="Pausas" value={minutes(totals.breakSeconds)} />
        <StatBlock label="Interrupções" value={minutes(totals.interruptionSeconds)} />
        <StatBlock label="Lazer" value={minutes(totals.leisureSeconds)} />
        <StatBlock label="Fora da medição" value={minutes(totals.unmeasuredSeconds)} />
      </EngineGrid>
    </div>
  );
}

function ManualTime({ onSaved }: { onSaved(): void }) {
  const { scope, state } = useApp();
  const { run, busy, error } = useFocusSave(undefined, 'focus.record');
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState('');
  const [mins, setMins] = useState('');
  const [label, setLabel] = useState('');
  const [taskId, setTaskId] = useState('');
  const tasks = (state?.tasks ?? []).filter((t) => t.scope === scope && !t.archivedAt);
  return (
    <>
      <div className="form-actions">
        <Button size="compact" variant="secondary" onClick={() => setOpen(true)}>
          Registrar tempo manualmente
        </Button>
      </div>
      <DialogModal open={open} onOpenChange={setOpen} title="Registrar tempo manualmente" description="Para tempo que você já dedicou sem o cronômetro. Só dias já realizados; entra no relatório do dia informado.">
        <form
          className="record-form"
          onSubmit={async (event) => {
            event.preventDefault();
            const iso = /^\d{2}\/\d{2}\/\d{4}$/.test(date.trim()) ? date.trim().split('/').reverse().join('-') : date.trim();
            const result = await run({
              type: 'focus.record',
              scope,
              activity: taskId ? 'task' : 'free',
              taskId: taskId || null,
              label: taskId ? '' : label.trim() || 'Foco livre',
              date: iso,
              minutes: Number(mins),
              note: '',
            } as Command);
            if (result) {
              setOpen(false);
              onSaved();
            }
          }}
        >
          <label>
            Dia (dd/mm/aaaa)
            <TextField value={date} maxLength={10} required onChange={(event) => setDate(event.target.value)} />
          </label>
          <label>
            Minutos
            <TextField value={mins} inputMode="numeric" maxLength={3} required onChange={(event) => setMins(event.target.value.replace(/\D/g, ''))} />
          </label>
          <label>
            Tarefa (opcional)
            <SelectField aria-label="Tarefa" value={taskId} placeholder="Sem tarefa" options={tasks.map((t) => ({ value: t.id, label: t.title }))} onValueChange={setTaskId} />
          </label>
          {!taskId && (
            <label>
              Descrição
              <TextField value={label} maxLength={80} placeholder="Opcional" onChange={(event) => setLabel(event.target.value)} />
            </label>
          )}
          {error && <p role="alert">{error}</p>}
          <div className="form-actions">
            <Button type="submit" variant="primary" disabled={busy}>
              Registrar
            </Button>
          </div>
        </form>
      </DialogModal>
    </>
  );
}
function Report() {
  const { scope } = useApp();
  const read = useEnvironmentRead<FocusReport>(`/api/v1/focus/report?scope=${scope}`);
  const data = read.data;
  return (
    <Surface label="Relatório">
      <SectionHeader
        title="Últimos 7 dias"
        description="Por dia civil de início. Só execuções finalizadas; descartadas não contam. Lazer nunca soma no foco."
      />
      <EnvironmentBoundary data={data} error={read.error} refresh={read.refresh}>
        {data && (
          <div className="focus-stack">
            <Totals totals={data.totals} />
            {data.byTask.length > 0 && (
              <DataGrid
                caption="Tempo de foco por tarefa"
                rows={data.byTask}
                rowKey={(row) => row.taskId}
                columns={[
                  { key: 'title', label: 'Tarefa', size: 'flex', render: (row) => <Link to={`/tarefas/${row.taskId}`}>{row.title}</Link> },
                  { key: 'time', label: 'Foco', align: 'end', mono: true, render: (row) => minutes(row.focusSeconds) },
                  { key: 'est', label: 'Estimativa', align: 'end', mono: true, render: (row) => (row.estimateMinutes ? `${row.estimateMinutes} min` : '—') },
                ]}
              />
            )}
            <ManualTime onSaved={read.refresh} />
            <DataGrid
              caption="Tempo por dia"
              rows={[...data.days].reverse()}
              rowKey={(row) => row.date}
              columns={[
                { key: 'date', label: 'Dia', mono: true, render: (row) => civilLabel(row.date) },
                {
                  key: 'n',
                  label: 'Execuções',
                  align: 'end',
                  mono: true,
                  render: (row) => String(row.executions),
                },
                {
                  key: 'focus',
                  label: 'Foco',
                  align: 'end',
                  mono: true,
                  render: (row) => minutes(row.focusSeconds),
                },
                {
                  key: 'break',
                  label: 'Pausas',
                  align: 'end',
                  mono: true,
                  render: (row) => minutes(row.breakSeconds),
                },
                {
                  key: 'int',
                  label: 'Interrupções',
                  align: 'end',
                  mono: true,
                  render: (row) => minutes(row.interruptionSeconds),
                },
                {
                  key: 'leisure',
                  label: 'Lazer',
                  align: 'end',
                  mono: true,
                  render: (row) => minutes(row.leisureSeconds),
                },
                {
                  key: 'out',
                  label: 'Fora da medição',
                  align: 'end',
                  mono: true,
                  render: (row) => minutes(row.unmeasuredSeconds),
                },
              ]}
            />
          </div>
        )}
      </EnvironmentBoundary>
    </Surface>
  );
}
