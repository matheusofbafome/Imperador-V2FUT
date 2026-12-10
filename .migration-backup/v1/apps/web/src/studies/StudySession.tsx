import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { StudyCurriculum, StudyPage, StudySession, StudySessionCorrection } from '@imperador/contracts';
import {
  Button,
  DialogModal,
  Disclosure,
  SelectField,
  TextAreaField,
  TextField,
} from '@imperador/interface-engine/controls';
import { RecordList } from '@imperador/interface-engine/RecordList';
import { Surface } from '@imperador/interface-engine/primitives';
import { useApp } from '../state';
import { PageTitle, dateTime, useDraftGuard } from '../ui';
import { messageOf } from '../api';
import { EnvironmentEditor } from '../EnvironmentEditor';
import { EnvironmentBoundary, useEnvironmentRead } from '../environment-ui';
import { useActiveStudy } from '../ActiveStudySession';
import {
  CivilField,
  ReferenceField,
  SourceLink,
  StudyCollection,
  studyPath,
  SubjectField,
  today,
  secondsLabel,
  durationSeconds,
  DurationChips,
  minutesInput,
} from './shared';
const zeroOrDuration = (value: string) =>
  /^0*(?::0+)?$/.test(value.trim()) ? 0 : durationSeconds(value);
const durationHelp = 'Em minutos (45) ou horas e minutos (1:30 ou 1h30).';
const statuses = {
  active: 'Em foco',
  paused: 'Pausada',
  recovery_required: 'Intervalo a conferir',
  completed: 'Encerrada',
  discarded: 'Descartada',
};
/**
 * EST-02: começa a medir agora, sem matéria, tópico, programa, currículo ou tarefa. A sessão nasce
 * não classificada; matéria e tópico podem ser informados depois, na própria sessão.
 */
export interface StartContext {
  subjectId?: string | null;
  taskId?: string | null;
  blockId?: string | null;
  referenceId?: string | null;
  topic?: string;
}
export function QuickStudyStart({
  variant = 'primary',
  label = 'Estudar agora',
  size,
  context = {},
}: {
  variant?: 'primary' | 'secondary';
  label?: string;
  size?: 'compact';
  /** EST-03: contexto herdado da matéria, tarefa, bloco ou fonte de origem. */
  context?: StartContext;
}) {
  const { scope, save, busy, pending, blocked } = useApp(),
    { active } = useActiveStudy(),
    navigate = useNavigate(),
    [error, setError] = useState('');
  if (active)
    return (
      <Button asChild variant={variant} size={size}>
        <Link to={`/estudos/sessoes/${active.id}`}>Retomar sessão em andamento</Link>
      </Button>
    );
  return (
    <>
      <Button
        variant={variant}
        size={size}
        disabled={blocked({
          type: 'studySession.start',
          scope,
          subjectId: context.subjectId ?? null,
          taskId: context.subjectId ? (context.taskId ?? null) : null,
        })}
        onClick={() => {
          setError('');
          void save({
            type: 'studySession.start',
            scope,
            subjectId: context.subjectId ?? null,
            taskId: context.subjectId ? (context.taskId ?? null) : null,
            blockId: context.subjectId ? (context.blockId ?? null) : null,
            referenceId: context.referenceId ?? null,
            topic: context.topic?.trim().slice(0, 200) || FREE_TOPIC,
          })
            .then((result) => {
              if (result) navigate(`/estudos/sessoes/${result.receipt.entityId}`);
            })
            .catch((reason) => setError(messageOf(reason)));
        }}
      >
        {label}
      </Button>
      {error && (
        <span role="alert" className="error">
          {error}
        </span>
      )}
    </>
  );
}
export const FREE_TOPIC = 'Estudo livre';
export function Sessions() {
  return (
    <>
      <PageTitle
        eyebrow="Estudos / Histórico"
        title="Sessões de estudo"
        description="Medição, confirmação e correções permanecem distinguíveis."
      />
      <StudyCollection<StudySession>
        collection="sessions"
        title="Sessões"
        actions={
          <>
            <Button asChild variant="primary">
              <Link to="/estudos/sessoes/iniciar">Iniciar sessão</Link>
            </Button>
            <Button asChild>
              <Link to="/estudos/sessoes/registrar">Registrar estudo realizado</Link>
            </Button>
          </>
        }
      >
        {(items) => (
          <RecordList
            rows={items}
            rowKey={(item) => item.id}
            title={(item) => <Link to={`/estudos/sessoes/${item.id}`}>{item.topic}</Link>}
            description={(item) =>
              `${item.date} · ${statuses[item.status]} · ${item.measurementMode === 'measured' ? 'Medição' : 'Relato'}`
            }
            context={(item) => secondsLabel(item.effectiveSeconds)}
          />
        )}
      </StudyCollection>
    </>
  );
}
export function SessionEditor({ reported = false }: { reported?: boolean }) {
  const { scope, state, pending } = useApp(),
    { active } = useActiveStudy();
  const command = pending?.request.command,
    recovery =
      (command?.type === 'studySession.start' && !reported) ||
      (command?.type === 'studySession.record' && reported)
        ? command
        : null;
  const params = new URLSearchParams(location.search),
    initial = {
      subjectId: params.get('subjectId') ?? '',
      taskId: params.get('taskId'),
      blockId: params.get('blockId'),
      referenceId: null as string | null,
      topic: params.get('topic') ?? '',
      date: today(),
      seconds: '',
      note: '',
    };
  return (
    <>
      <PageTitle
        eyebrow="Estudos / Sessão"
        title={reported ? 'Registrar estudo realizado' : 'Iniciar sessão de estudo'}
        description={
          reported
            ? 'Informe somente tempo já realizado.'
            : 'A sessão permanece disponível ao navegar. Pausas e intervalos incertos ficam separados.'
        }
      />
      {!reported && active ? (
        <Surface>
          <p>Há uma sessão em andamento: {active.topic}.</p>
          <Button asChild>
            <Link to={`/estudos/sessoes/${active.id}`}>Retomar sessão existente</Link>
          </Button>
        </Surface>
      ) : (
        <EnvironmentEditor
          key={reported ? 'record' : 'start'}
          initial={initial}
          current={initial}
          version={0}
          recovery={
            recovery
              ? {
                  ...initial,
                  subjectId: recovery.subjectId ?? '',
                  taskId: recovery.taskId,
                  blockId: recovery.blockId,
                  referenceId: recovery.referenceId,
                  topic: recovery.topic,
                  ...(recovery.type === 'studySession.record'
                    ? {
                        date: recovery.date,
                        seconds: minutesInput(recovery.seconds),
                        note: recovery.note,
                      }
                    : {}),
                }
              : undefined
          }
          label={reported ? 'Registrar sessão' : 'Iniciar sessão'}
          destination={(id) => `/estudos/sessoes/${id}`}
          command={(draft) =>
            reported
              ? {
                  type: 'studySession.record',
                  scope,
                  subjectId: draft.subjectId || null,
                  taskId: draft.taskId,
                  blockId: draft.blockId,
                  referenceId: draft.referenceId,
                  topic: draft.topic,
                  date: draft.date,
                  seconds: durationSeconds(draft.seconds) ?? 0,
                  note: draft.note,
                }
              : {
                  type: 'studySession.start',
                  scope,
                  subjectId: draft.subjectId || null,
                  taskId: draft.taskId,
                  blockId: draft.blockId,
                  referenceId: draft.referenceId,
                  topic: draft.topic,
                }
          }
          preview={(draft) => <p>{draft.topic}</p>}
        >
          {(draft, setDraft) => (
            <>
              <SubjectField
                allowNone
                value={draft.subjectId}
                onChange={(subjectId) =>
                  setDraft({ ...draft, subjectId, taskId: null, blockId: null })
                }
              />
              <p className="field-help">
                Escolha a matéria ou deixe em “Tema livre”. Programa e currículo não são
                obrigatórios para estudar.
              </p>
              <label>
                Tópico de estudo
                <TextField
                  required
                  maxLength={200}
                  value={draft.topic}
                  onChange={(event) => setDraft({ ...draft, topic: event.target.value })}
                />
              </label>
              {reported && (
                <>
                  <CivilField
                    label="Data realizada"
                    value={draft.date}
                    onChange={(date) => setDraft({ ...draft, date })}
                  />
                  <label>
                    Tempo realizado
                    <TextField
                      required
                      inputMode="numeric"
                      placeholder="45 ou 1:30"
                      maxLength={8}
                      value={draft.seconds}
                      onChange={(event) => setDraft({ ...draft, seconds: event.target.value })}
                    />
                  </label>
                  <DurationChips
                    value={draft.seconds}
                    onChange={(seconds) => setDraft({ ...draft, seconds })}
                  />
                  <p className="field-help">
                    {draft.seconds
                      ? durationSeconds(draft.seconds) !== null
                        ? secondsLabel(durationSeconds(draft.seconds)!)
                        : durationHelp
                      : `Informe a duração real. ${durationHelp}`}
                  </p>
                  <label>
                    Relato
                    <TextAreaField
                      value={draft.note}
                      rows={3}
                      maxLength={2000}
                      onChange={(event) => setDraft({ ...draft, note: event.target.value })}
                    />
                  </label>
                </>
              )}
              <Disclosure label="Tarefa e fonte">
                <div className="study-fields">
                  {draft.subjectId ? (
                    <label>
                      Tarefa vinculada
                      <SelectField
                        aria-label="Tarefa da sessão"
                        value={draft.taskId ?? 'none'}
                        onValueChange={(value) =>
                          setDraft({ ...draft, taskId: value === 'none' ? null : value })
                        }
                        options={[
                          { value: 'none', label: 'Sem tarefa' },
                          ...(state?.tasks ?? [])
                            .filter(
                              (item) =>
                                !item.archivedAt &&
                                (!item.studySubjectId || item.studySubjectId === draft.subjectId) &&
                                (reported ||
                                  (item.status !== 'completed' && item.status !== 'cancelled')),
                            )
                            .map((item) => ({ value: item.id, label: item.title })),
                        ]}
                      />
                    </label>
                  ) : (
                    <p className="field-help">
                      Para vincular uma tarefa ou bloco, escolha uma matéria primeiro.
                    </p>
                  )}
                  <ReferenceField
                    value={draft.referenceId}
                    onChange={(referenceId) => setDraft({ ...draft, referenceId })}
                  />
                </div>
              </Disclosure>
            </>
          )}
        </EnvironmentEditor>
      )}
    </>
  );
}
export function SessionDetail() {
  const { id } = useParams(),
    { scope } = useApp(),
    read = useEnvironmentRead<StudySession>(studyPath(`sessions/${id}`, scope)),
    controller = useActiveStudy();
  const item = controller.active?.id === id ? controller.active : read.data;
  return (
    <EnvironmentBoundary data={item} error={read.error} refresh={read.refresh}>
      {item && (
        <>
          <PageTitle
            eyebrow="Estudos / Sessão"
            title={item.topic}
            description={`${item.date} · ${statuses[item.status]}`}
          />
          <Surface>
            <p className="study-timer">{secondsLabel(item.effectiveSeconds)}</p>
            <p className="field-help">
              Medido: {secondsLabel(item.measuredSeconds)} · Confirmado:{' '}
              {secondsLabel(item.confirmedSeconds)}
            </p>
            <SourceLink id={item.referenceId} />
            {item.taskId && (
              <p>
                <Link to={`/tarefas/${item.taskId}`}>Abrir tarefa vinculada</Link>
              </p>
            )}
            {['active', 'paused', 'recovery_required'].includes(item.status) ? (
              <SessionActions key={item.id} item={item} after={read.refresh} />
            ) : (
              <>
                <p className="prose">{item.note}</p>
                {item.status === 'completed' && (
                  <Disclosure label="Retificar duração">
                    <SessionCorrection key={item.id} item={item} />
                  </Disclosure>
                )}
                {item.subjectId ? (
                  <Button asChild variant="text">
                    <Link
                      to={`/estudos/revisoes/nova?sessionId=${item.id}&subjectId=${item.subjectId}`}
                    >
                      Preparar revisão desta sessão
                    </Link>
                  </Button>
                ) : (
                  <p className="field-help">
                    Sessão de tema livre: gere os cartões agora, sem matéria, ou classifique a sessão em
                    “Classificar esta sessão” (logo abaixo) para vinculá-los a uma matéria.
                  </p>
                )}
                {item.status === 'completed' && (
                  <Button asChild variant="text">
                    <Link to={`/estudos/revisoes/gerar?sessionId=${item.id}`}>
                      Gerar revisões do estudado nesta sessão
                    </Link>
                  </Button>
                )}
              </>
            )}
            {item.status === 'completed' && item.curriculumId && item.activityIds.length > 0 && (
              <Disclosure label="Fechar a sessão: o que foi realizado" defaultOpen>
                <SessionClosure key={item.id} item={item} />
              </Disclosure>
            )}
            {item.status !== 'active' && item.status !== 'discarded' && (
              <Disclosure
                label={item.subjectId ? 'Matéria, tópico e fonte' : 'Classificar esta sessão'}
                defaultOpen={!item.subjectId && item.status === 'completed'}
              >
                <SessionClassify key={`${item.id}-${item.version}`} item={item} />
              </Disclosure>
            )}
            <Disclosure label="Segmentos e correções">
              <ol className="study-history">
                {item.segments.map((segment) => (
                  <li key={segment.id}>
                    <span className="mono">
                      {dateTime(segment.startedAt)} — {dateTime(segment.endedAt)}
                    </span>
                    <p>
                      {secondsLabel(segment.seconds)} ·{' '}
                      {segment.measurement === 'measured' ? 'Medido' : 'Confirmado'}
                    </p>
                    <p className="prose">{segment.note}</p>
                  </li>
                ))}
              </ol>
              <StudyCollection<StudySessionCorrection>
                collection="session-corrections"
                title="Correções"
                filters={{ sessionId: item.id }}
                search={false}
              >
                {(items) => (
                  <ol className="study-history">
                    {items.map((correction) => (
                      <li key={correction.id}>
                        <span className="mono">
                          {secondsLabel(correction.previousSeconds)} →{' '}
                          {secondsLabel(correction.seconds)}
                        </span>
                        <p className="prose">{correction.reason}</p>
                        <time className="mono">{dateTime(correction.createdAt)}</time>
                      </li>
                    ))}
                  </ol>
                )}
              </StudyCollection>
            </Disclosure>
          </Surface>
        </>
      )}
    </EnvironmentBoundary>
  );
}
function SessionActions({ item, after }: { item: StudySession; after(): void }) {
  const { run, working, error } = useActiveStudy(),
    { busy, pending, blocked } = useApp();
  const [seconds, setSeconds] = useState('0'),
    [note, setNote] = useState(''),
    [discard, setDiscard] = useState(false);
  const blockedOnSession = blocked({ type: 'studySession.finish', scope: 'pessoal', id: item.id });
  const { confirmLeave, release } = useDraftGuard(Boolean(note || seconds !== '0'));
  async function finish(action: 'finish' | 'confirmRecovery') {
    if (
      await run(
        action,
        action === 'finish' ? { note } : { seconds: zeroOrDuration(seconds) ?? -1, note },
      )
    ) {
      if (action === 'finish') release();
      setNote('');
      setSeconds('0');
      after();
    }
  }
  return (
    <>
      {confirmLeave}
      <div className="study-fields" data-dirty={Boolean(note || seconds !== '0')}>
        {item.status === 'recovery_required' ? (
          <>
            <p role="status">
              Confira o intervalo {dateTime(item.recoveryFrom!)} — {dateTime(item.recoveryTo!)}. Ele
              não foi contado.
            </p>
            <label>
              Tempo realmente estudado nesse intervalo
              <TextField
                inputMode="numeric"
                placeholder="0, 45 ou 1:30"
                maxLength={8}
                value={seconds}
                onChange={(event) => setSeconds(event.target.value)}
              />
            </label>
            <DurationChips value={seconds} onChange={setSeconds} />
            <label>
              Explicação
              <TextAreaField
                required={(zeroOrDuration(seconds) ?? 1) > 0}
                value={note}
                rows={3}
                maxLength={2000}
                onChange={(event) => setNote(event.target.value)}
              />
            </label>
            <div className="actions">
              <Button
                variant="primary"
                disabled={working || blockedOnSession}
                onClick={() => void finish('confirmRecovery')}
              >
                Confirmar intervalo
              </Button>
            </div>
            <p className="field-help">
              Confirme zero para descartar o tempo incerto. A sessão ficará pausada.
            </p>
          </>
        ) : (
          <>
            <label>
              Nota da sessão
              <TextAreaField
                value={note}
                rows={3}
                maxLength={2000}
                onChange={(event) => setNote(event.target.value)}
              />
            </label>
            <div className="actions">
              <Button
                disabled={working || blockedOnSession}
                onClick={() => void run(item.status === 'active' ? 'pause' : 'resume')}
              >
                {item.status === 'active' ? 'Pausar sessão' : 'Retomar sessão'}
              </Button>
              <Button
                variant="primary"
                disabled={working || blockedOnSession}
                onClick={() => void finish('finish')}
              >
                Encerrar sessão
              </Button>
            </div>
            <p className="field-help">
              Encerrar registra o tempo; a conclusão da tarefa permanece uma decisão sua.
            </p>
          </>
        )}
        <div className="actions">
          <Button
            variant="text"
            disabled={working || blockedOnSession}
            onClick={() => setDiscard(true)}
          >
            Descartar sessão
          </Button>
        </div>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </div>
      <DialogModal
        open={discard}
        onOpenChange={setDiscard}
        title="Descartar esta sessão?"
        description="Ela permanece no histórico como descartada e deixa de contar no tempo realizado."
      >
        <div className="actions">
          <Button onClick={() => setDiscard(false)}>Manter sessão</Button>
          <Button
            disabled={working || blockedOnSession}
            onClick={() =>
              void run('discard').then((ok) => {
                if (ok) {
                  release();
                  setDiscard(false);
                  after();
                }
              })
            }
          >
            Descartar
          </Button>
        </div>
      </DialogModal>
    </>
  );
}
/**
 * EST-16: depois de encerrar, informa o que aconteceu com as atividades do bloco. O tempo já está salvo;
 * uma falha aqui não desfaz a sessão e nada é marcado como dominado por haver tempo registrado.
 */
function SessionClosure({ item }: { item: StudySession }) {
  const { scope, save, busy, pending, blocked } = useApp(),
    read = useEnvironmentRead<StudyCurriculum>(studyPath(`curricula/${item.curriculumId}`, scope));
  const [status, setStatus] = useState<'pending' | 'partial' | 'done'>('pending'),
    [completedPart, setCompleted] = useState(''),
    [pendingPart, setPending] = useState(''),
    [note, setNote] = useState(''),
    [pagesText, setPagesText] = useState(''),
    [rescheduleOn, setRescheduleOn] = useState(''),
    [message, setMessage] = useState(''),
    [saved, setSaved] = useState(false);
  async function report() {
    setMessage('');
    if (!read.data || status === 'pending') return;
    try {
      const result = await save({
        type: 'studyActivity.report',
        scope,
        curriculumId: read.data.id,
        expectedVersion: read.data.version,
        activityIds: item.activityIds,
        status,
        performedOn: item.date,
        completedPart: status === 'partial' ? completedPart : '',
        pendingPart: status === 'partial' ? pendingPart : '',
        note,
        correctsReportId: null,
        ...(pagesText.trim()
          ? { pagesStudied: [...new Set(pagesText.split(/[\s,;]+/).filter(Boolean).map(Number))] }
          : {}),
        ...(status === 'partial' && rescheduleOn.trim() ? { rescheduleOn: rescheduleOn.trim() } : {}),
      });
      if (result) setSaved(true);
    } catch (reason) {
      setMessage(
        `${messageOf(reason)} O tempo da sessão continua registrado; tente novamente ou use Registrar o que foi realizado no currículo.`,
      );
    }
  }
  if (saved)
    return <p role="status">Relato registrado. A sessão e o tempo permanecem como estavam.</p>;
  return (
    <div className="study-fields">
      <p className="field-help">
        {item.activityIds.length} atividade(s) do bloco. Manter pendente não registra nada.
      </p>
      <label>
        Situação das atividades
        <SelectField
          aria-label="Situação das atividades"
          value={status}
          onValueChange={(value) => setStatus(value as typeof status)}
          options={[
            { value: 'pending', label: 'Manter pendentes' },
            { value: 'partial', label: 'Parcialmente realizadas' },
            { value: 'done', label: 'Concluídas' },
          ]}
        />
      </label>
      {status === 'partial' && (
        <>
          <label>
            O que foi realizado
            <TextAreaField
              rows={2}
              maxLength={4000}
              value={completedPart}
              onChange={(e) => setCompleted(e.target.value)}
            />
          </label>
          <label>
            O que ficou pendente
            <TextAreaField
              rows={2}
              maxLength={4000}
              value={pendingPart}
              onChange={(e) => setPending(e.target.value)}
            />
          </label>
        </>
      )}
      {status !== 'pending' && (
        <label>
          Páginas estudadas (opcional, separadas por espaço)
          <TextField aria-label="Páginas estudadas" value={pagesText} onChange={(e) => setPagesText(e.target.value)} />
        </label>
      )}
      {status === 'partial' && (
        <label>
          Reagendar o restante para (aaaa-mm-dd, opcional)
          <TextField aria-label="Reagendar o restante para" placeholder="aaaa-mm-dd" maxLength={10} value={rescheduleOn} onChange={(e) => setRescheduleOn(e.target.value)} />
        </label>
      )}
      <label>
        Dificuldades e próximos passos
        <TextAreaField
          rows={2}
          maxLength={2000}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      <div className="actions">
        <Button
          variant="primary"
          disabled={
            blocked({ type: 'studyActivity.report', scope, curriculumId: read.data?.id ?? '' }) ||
            !read.data ||
            status === 'pending' ||
            (status === 'partial' && !(completedPart.trim() && pendingPart.trim()))
          }
          onClick={() => void report()}
        >
          Registrar realização
        </Button>
        <Button asChild variant="text">
          <Link to={`/estudos/revisoes/gerar?sessionId=${item.id}`}>Criar cartões de revisão</Link>
        </Button>
      </div>
      {message && (
        <p role="alert" className="error">
          {message}
        </p>
      )}
    </div>
  );
}
/** EST-02: matéria, tópico e fonte podem ser informados depois; o tempo registrado não muda. */
function SessionClassify({ item }: { item: StudySession }) {
  const { scope, pending } = useApp(),
    command = pending?.request.command,
    recovery = command?.type === 'studySession.classify' && command.id === item.id ? command : null;
  const { state } = useApp();
  const curricula = useEnvironmentRead<StudyPage<StudyCurriculum>>(
    studyPath('curricula', scope, { pageSize: 100 }),
  );
  const initial = {
    subjectId: item.subjectId ?? '',
    topic: item.topic,
    taskId: item.taskId,
    referenceId: item.referenceId,
    curriculumId: item.curriculumId ?? '',
    projectId: item.projectId ?? '',
  };
  return (
    <EnvironmentEditor
      initial={initial}
      current={initial}
      version={item.version}
      recovery={
        recovery
          ? {
              subjectId: recovery.subjectId ?? '',
              topic: recovery.topic,
              taskId: recovery.taskId,
              referenceId: recovery.referenceId,
              curriculumId: recovery.curriculumId ?? '',
              projectId: recovery.projectId ?? '',
            }
          : undefined
      }
      recoveryVersion={recovery?.expectedVersion}
      label="Salvar classificação"
      destination={() => `/estudos/sessoes/${item.id}`}
      command={(draft, expectedVersion) => ({
        type: 'studySession.classify',
        scope,
        id: item.id,
        expectedVersion,
        subjectId: draft.subjectId || null,
        topic: draft.topic,
        taskId: draft.subjectId ? draft.taskId : null,
        referenceId: draft.referenceId,
        ...(item.blockId
          ? {}
          : {
              curriculumId: draft.subjectId ? draft.curriculumId || null : null,
              projectId: draft.subjectId ? draft.projectId || null : null,
            }),
      })}
      preview={(draft) => <p>{draft.topic}</p>}
    >
      {(draft, setDraft) => (
        <>
          <SubjectField
            allowNone
            allowCreate
            disabled={Boolean(item.blockId)}
            value={draft.subjectId}
            onChange={(subjectId) =>
              setDraft({ ...draft, subjectId, taskId: null, curriculumId: '' })
            }
          />
          {draft.subjectId && !item.blockId && (
            <>
              <label>
                Currículo (opcional)
                <SelectField
                  aria-label="Currículo"
                  value={draft.curriculumId || 'none'}
                  onValueChange={(next) =>
                    setDraft({ ...draft, curriculumId: next === 'none' ? '' : next })
                  }
                  options={[
                    { value: 'none', label: 'Sem currículo' },
                    ...(curricula.data?.items ?? [])
                      .filter((c) => c.subjectId === draft.subjectId && !c.archivedAt)
                      .map((c) => ({ value: c.id, label: c.title })),
                  ]}
                />
              </label>
              <label>
                Projeto (opcional)
                <SelectField
                  aria-label="Projeto"
                  value={draft.projectId || 'none'}
                  onValueChange={(next) => setDraft({ ...draft, projectId: next === 'none' ? '' : next })}
                  options={[
                    { value: 'none', label: 'Sem projeto' },
                    ...(state?.projects ?? [])
                      .filter((p) => !p.archivedAt)
                      .map((p) => ({ value: p.id, label: p.name })),
                  ]}
                />
              </label>
            </>
          )}
          <label>
            Tópico
            <TextField
              required
              maxLength={200}
              value={draft.topic}
              onChange={(event) => setDraft({ ...draft, topic: event.target.value })}
            />
          </label>
          <ReferenceField
            value={draft.referenceId}
            onChange={(referenceId) => setDraft({ ...draft, referenceId })}
          />
          <p className="field-help">
            Sem matéria, a sessão continua válida como estudo livre. O tempo registrado não muda.
          </p>
        </>
      )}
    </EnvironmentEditor>
  );
}
function SessionCorrection({ item }: { item: StudySession }) {
  const { scope, pending } = useApp(),
    command = pending?.request.command,
    recovery = command?.type === 'studySession.correct' && command.id === item.id ? command : null;
  const initial = { seconds: minutesInput(item.effectiveSeconds), reason: '' };
  return (
    <EnvironmentEditor
      initial={initial}
      current={initial}
      version={item.version}
      recovery={
        recovery ? { seconds: minutesInput(recovery.seconds), reason: recovery.reason } : undefined
      }
      recoveryVersion={recovery?.expectedVersion}
      label="Registrar correção"
      destination={() => `/estudos/sessoes/${item.id}`}
      command={(draft, expectedVersion) => ({
        type: 'studySession.correct',
        scope,
        id: item.id,
        expectedVersion,
        seconds: zeroOrDuration(draft.seconds) ?? -1,
        reason: draft.reason,
        previousCorrectionId: item.lastCorrectionId,
      })}
      preview={(draft) => <p>{secondsLabel(zeroOrDuration(draft.seconds) ?? 0)}</p>}
    >
      {(draft, setDraft) => (
        <>
          <label>
            Duração correta
            <TextField
              required
              inputMode="numeric"
              placeholder="45 ou 1:30"
              maxLength={8}
              value={draft.seconds}
              onChange={(event) => setDraft({ ...draft, seconds: event.target.value })}
            />
          </label>
          <DurationChips
            value={draft.seconds}
            onChange={(seconds) => setDraft({ ...draft, seconds })}
          />
          <label>
            Motivo da correção
            <TextAreaField
              required
              rows={3}
              maxLength={2000}
              value={draft.reason}
              onChange={(event) => setDraft({ ...draft, reason: event.target.value })}
            />
          </label>
        </>
      )}
    </EnvironmentEditor>
  );
}
