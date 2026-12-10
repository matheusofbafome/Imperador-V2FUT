import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import type {
  StudyCurriculum,
  StudyEvaluation,
  StudyPreview,
  StudyEvaluationInput,
  StudyReview,
  StudyReviewInput,
  StudyReviewLog,
} from '@imperador/contracts';
import {
  Button,
  Disclosure,
  SelectField,
  TextAreaField,
  TextField,
} from '@imperador/interface-engine/controls';
import { RecordList } from '@imperador/interface-engine/RecordList';
import { Surface } from '@imperador/interface-engine/primitives';
import { useApp } from '../state';
import { dateTime, PageTitle, useDraftGuard } from '../ui';
import { messageOf, request } from '../api';
import { EnvironmentBoundary, useEnvironmentRead } from '../environment-ui';
import { EnvironmentEditor } from '../EnvironmentEditor';
import { QuickStudyStart } from './StudySession';
import {
  CivilField,
  MutationButton,
  ReferenceField,
  SourceLink,
  StudyCollection,
  studyPath,
  SubjectField,
  today,
} from './shared';

export function Evaluations() {
  return (
    <>
      <PageTitle
        eyebrow="Estudos / Histórico"
        title="Avaliações"
        description="Resultados declarados e evidências; ausência de nota não significa zero."
      />
      <StudyCollection<StudyEvaluation>
        collection="evaluations"
        title="Avaliações"
        actions={
          <Button asChild variant="primary">
            <Link to="/estudos/avaliacoes/nova">Registrar avaliação</Link>
          </Button>
        }
      >
        {(items) => (
          <RecordList
            rows={items}
            rowKey={(item) => item.id}
            title={(item) => <Link to={`/estudos/avaliacoes/${item.id}`}>{item.title}</Link>}
            description={(item) => item.result}
            context={(item) => (
              <>
                {item.performedOn}
                <br />
                {item.score === null ? 'Sem nota' : `${item.score} / ${item.maxScore}`}
              </>
            )}
          />
        )}
      </StudyCollection>
    </>
  );
}
function evaluationInput(item?: StudyEvaluationInput): StudyEvaluationInput {
  return {
    subjectId: item?.subjectId ?? '',
    curriculumId: item?.curriculumId ?? null,
    referenceId: item?.referenceId ?? null,
    title: item?.title ?? '',
    performedOn: item?.performedOn ?? today(),
    result: item?.result ?? '',
    evidence: item?.evidence ?? '',
    score: item?.score ?? null,
    maxScore: item?.maxScore ?? null,
    reviewTopics: item?.reviewTopics ?? '',
    phase: item?.phase ?? 'done',
    kind: item?.kind ?? 'exam',
    topicWeights: item?.topicWeights ?? [],
    targetScore: item?.targetScore ?? null,
    questions: item?.questions ?? null,
    correct: item?.correct ?? null,
    difficulties: item?.difficulties ?? '',
  };
}
export function EvaluationEditor() {
  const { id } = useParams(),
    { scope, pending } = useApp();
  const read = useEnvironmentRead<StudyEvaluation>(
      id ? studyPath(`evaluations/${id}`, scope) : null,
    ),
    item = read.data,
    initial = evaluationInput(item);
  const command = pending?.request.command,
    recovery =
      (command?.type === 'studyEvaluation.create' && !id) ||
      (command?.type === 'studyEvaluation.update' && command.id === id)
        ? command
        : null;
  return (
    <>
      <PageTitle
        eyebrow="Estudos / Avaliação"
        title={id ? 'Editar avaliação' : 'Registrar avaliação realizada'}
      />
      <EnvironmentBoundary data={!id || item} error={read.error} refresh={read.refresh}>
        {(!id || item) && (
          <EnvironmentEditor
            key={id ?? 'new'}
            initial={initial}
            current={initial}
            version={item?.version ?? 0}
            recovery={recovery ? evaluationInput(recovery) : undefined}
            recoveryVersion={
              recovery?.type === 'studyEvaluation.update' ? recovery.expectedVersion : undefined
            }
            locked={Boolean(item?.archivedAt)}
            destination={(result) => `/estudos/avaliacoes/${result}`}
            command={(draft, expectedVersion) =>
              id
                ? { type: 'studyEvaluation.update', scope, id, expectedVersion, ...draft }
                : { type: 'studyEvaluation.create', scope, ...draft }
            }
            preview={(draft) => (
              <>
                <p>
                  {draft.title} · {draft.performedOn}
                </p>
                <p className="prose">{draft.result}</p>
              </>
            )}
          >
            {(draft, setDraft) => (
              <>
                <SubjectField
                  disabled={Boolean(id)}
                  value={draft.subjectId}
                  onChange={(subjectId) => setDraft({ ...draft, subjectId })}
                />
                <label>
                  Título da avaliação
                  <TextField
                    required
                    maxLength={200}
                    value={draft.title}
                    onChange={(event) => setDraft({ ...draft, title: event.target.value })}
                  />
                </label>
                {(!id || item?.phase === 'planned') && (
                  <label>
                    Situação
                    <SelectField
                      aria-label="Situação da avaliação"
                      value={draft.phase ?? 'done'}
                      onValueChange={(phase) =>
                        setDraft({ ...draft, phase: phase as 'planned' | 'done' })
                      }
                      options={[
                        { value: 'done', label: 'Já realizada' },
                        { value: 'planned', label: 'Prova futura (planejada)' },
                      ]}
                    />
                  </label>
                )}
                <label>
                  Tipo
                  <SelectField
                    aria-label="Tipo de avaliação"
                    value={draft.kind ?? 'exam'}
                    onValueChange={(kind) =>
                      setDraft({ ...draft, kind: kind as 'exam' | 'mock' | 'quiz' })
                    }
                    options={[
                      { value: 'exam', label: 'Prova' },
                      { value: 'mock', label: 'Simulado' },
                      { value: 'quiz', label: 'Questionário' },
                    ]}
                  />
                </label>
                <CivilField
                  label={draft.phase === 'planned' ? 'Data prevista' : 'Data realizada'}
                  value={draft.performedOn}
                  onChange={(performedOn) => setDraft({ ...draft, performedOn })}
                />
                {draft.phase === 'planned' ? (
                  <>
                    <label>
                      Tópicos e pesos (uma linha por tópico, ex.: Álgebra: 3)
                      <TextAreaField
                        rows={4}
                        value={(draft.topicWeights ?? [])
                          .map((t) => `${t.topic}: ${t.weight}`)
                          .join('\n')}
                        onChange={(event) =>
                          setDraft({
                            ...draft,
                            topicWeights: event.target.value
                              .split('\n')
                              .map((line) =>
                                /^(.+?)\s*[:=]\s*(\d+(?:[.,]\d+)?)\s*$/.exec(line.trim()),
                              )
                              .filter((m): m is RegExpExecArray => Boolean(m))
                              .map((m) => ({
                                topic: m[1].trim(),
                                weight: Number(m[2].replace(',', '.')),
                              }))
                              .filter((t) => t.weight > 0),
                          })
                        }
                      />
                    </label>
                    <label>
                      Meta de desempenho (nota)
                      <TextField
                        type="number"
                        min={0}
                        step="any"
                        value={draft.targetScore ?? ''}
                        onChange={(event) =>
                          setDraft({
                            ...draft,
                            targetScore:
                              event.target.value === '' ? null : Number(event.target.value),
                          })
                        }
                      />
                    </label>
                    <p className="field-help">
                      Esta prova ainda não aconteceu: não há nota nem resultado. Não há estimativa
                      de capacidade; confira o tempo restante antes de assumir preparação completa.
                    </p>
                  </>
                ) : (
                  <>
                    <label>
                      Resultado observado
                      <TextAreaField
                        required
                        rows={4}
                        maxLength={4000}
                        value={draft.result}
                        onChange={(event) => setDraft({ ...draft, result: event.target.value })}
                      />
                    </label>
                    <div className="study-inline-fields">
                      <label>
                        Questões resolvidas
                        <TextField
                          type="number"
                          min={0}
                          value={draft.questions ?? ''}
                          onChange={(event) =>
                            setDraft({
                              ...draft,
                              questions:
                                event.target.value === '' ? null : Number(event.target.value),
                            })
                          }
                        />
                      </label>
                      <label>
                        Acertos
                        <TextField
                          type="number"
                          min={0}
                          value={draft.correct ?? ''}
                          onChange={(event) =>
                            setDraft({
                              ...draft,
                              correct:
                                event.target.value === '' ? null : Number(event.target.value),
                            })
                          }
                        />
                      </label>
                    </div>
                    <label>
                      Dificuldades identificadas
                      <TextAreaField
                        rows={2}
                        maxLength={2000}
                        value={draft.difficulties ?? ''}
                        onChange={(event) =>
                          setDraft({ ...draft, difficulties: event.target.value })
                        }
                      />
                    </label>
                  </>
                )}
                {draft.phase !== 'planned' && (
                  <Disclosure label="Nota, evidências e revisão">
                    <div className="study-fields">
                      <div className="study-inline-fields">
                        <label>
                          Nota
                          <TextField
                            type="number"
                            min={0}
                            step="any"
                            value={draft.score ?? ''}
                            onChange={(event) =>
                              setDraft({
                                ...draft,
                                score:
                                  event.target.value === '' ? null : Number(event.target.value),
                              })
                            }
                          />
                        </label>
                        <label>
                          Nota máxima
                          <TextField
                            type="number"
                            min={0}
                            step="any"
                            value={draft.maxScore ?? ''}
                            onChange={(event) =>
                              setDraft({
                                ...draft,
                                maxScore:
                                  event.target.value === '' ? null : Number(event.target.value),
                              })
                            }
                          />
                        </label>
                      </div>
                      <ReferenceField
                        value={draft.referenceId}
                        onChange={(referenceId) => setDraft({ ...draft, referenceId })}
                      />
                      <label>
                        Evidência
                        <TextAreaField
                          rows={3}
                          maxLength={2000}
                          value={draft.evidence}
                          onChange={(event) => setDraft({ ...draft, evidence: event.target.value })}
                        />
                      </label>
                      <label>
                        O que revisar
                        <TextAreaField
                          rows={3}
                          maxLength={2000}
                          value={draft.reviewTopics}
                          onChange={(event) =>
                            setDraft({ ...draft, reviewTopics: event.target.value })
                          }
                        />
                      </label>
                    </div>
                  </Disclosure>
                )}
              </>
            )}
          </EnvironmentEditor>
        )}
      </EnvironmentBoundary>
    </>
  );
}
export function EvaluationDetail() {
  const { id } = useParams(),
    { scope, session, save } = useApp(),
    [reinforceMessage, setReinforceMessage] = useState(''),
    read = useEnvironmentRead<StudyEvaluation>(studyPath(`evaluations/${id}`, scope)),
    item = read.data,
    topics = (item?.reviewTopics ?? '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(0, 12);
  /** EST-25: transforma um tópico errado em atividade de reforço no currículo da avaliação (prévia + confirmação do servidor). */
  async function reinforce(topic: string) {
    setReinforceMessage('');
    if (!item?.curriculumId || !session) return;
    try {
      const curriculum = await request<StudyCurriculum>(studyPath(`curricula/${item.curriculumId}`, scope));
      const body = {
        expectedVersion: curriculum.version,
        sourceHash: null as string | null,
        activities: [
          { title: `Reforço: ${topic}`.slice(0, 200), kind: 'exercise' as const, pages: [], referenceIds: [], originalDate: null, level: 0, estimateMinutes: 30 },
        ],
        removeIds: [],
      };
      const preview = await request<StudyPreview>(studyPath(`curricula/${curriculum.id}/content-preview`, scope), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrfToken },
        body: JSON.stringify(body),
      });
      const result = await save({
        type: 'studyCurriculum.content' as const,
        scope,
        curriculumId: curriculum.id,
        ...body,
        sourceHash: null as string | null,
        fingerprint: preview.fingerprint,
        expectedRevision: preview.revision,
      });
      if (result) setReinforceMessage(`Atividade de reforço criada no currículo: ${topic}.`);
    } catch (reason) {
      setReinforceMessage(messageOf(reason));
    }
  }
  return (
    <EnvironmentBoundary data={read.data} error={read.error} refresh={read.refresh}>
      {item && (
        <>
          <PageTitle
            eyebrow="Estudos / Avaliação"
            title={item.title}
            description={item.performedOn}
            actions={
              <Button asChild>
                <Link to={`/estudos/avaliacoes/${id}/editar`}>Editar avaliação</Link>
              </Button>
            }
          />
          <Surface>
            <p className="prose">{item.result}</p>
            <p className="mono">
              {item.score === null ? 'Nota não informada' : `${item.score} / ${item.maxScore}`}
            </p>
            <p className="prose">{item.evidence}</p>
            <SourceLink id={item.referenceId} />
            {item.phase !== 'planned' && topics.length > 0 && (
                <div>
                  <h2>Erros viram ação</h2>
                  <p className="field-help">
                    Cada tópico a revisar pode virar um cartão, uma sessão de reforço ou ajuste no
                    plano. Nada é criado sem a sua confirmação.
                  </p>
                  {reinforceMessage && <p role="status">{reinforceMessage}</p>}
                  {topics.map((topic) => (
                      <div className="actions" key={topic}>
                        <strong>{topic}</strong>
                        <Button asChild size="compact" variant="text">
                          <Link
                            to={`/estudos/revisoes/nova?evaluationId=${item.id}&subjectId=${item.subjectId}&title=${encodeURIComponent(topic.slice(0, 200))}`}
                          >
                            Criar cartão
                          </Link>
                        </Button>
                        <QuickStudyStart
                          variant="secondary"
                          label="Reforçar agora"
                          context={{ subjectId: item.subjectId, topic }}
                        />
                        {item.curriculumId && (
                          <Button size="compact" variant="text" onClick={() => void reinforce(topic)}>
                            Criar atividade de reforço
                          </Button>
                        )}
                        <Button asChild size="compact" variant="text">
                          <Link to="/estudos/cronograma">Ajustar plano</Link>
                        </Button>
                      </div>
                    ))}
                </div>
              )}
            <Disclosure label="Tópicos de revisão">
              <p className="prose">{item.reviewTopics || 'Nenhum tópico informado.'}</p>
              <Button asChild>
                <Link
                  to={`/estudos/revisoes/nova?evaluationId=${item.id}&subjectId=${item.subjectId}`}
                >
                  Preparar revisão desta avaliação
                </Link>
              </Button>
            </Disclosure>
            <MutationButton
              label={item.archivedAt ? 'Restaurar avaliação' : 'Arquivar avaliação'}
              description="Resultado, evidência e histórico serão preservados."
              command={{
                type: item.archivedAt ? 'studyEvaluation.restore' : 'studyEvaluation.archive',
                scope,
                id: item.id,
                expectedVersion: item.version,
              }}
            />
          </Surface>
        </>
      )}
    </EnvironmentBoundary>
  );
}

export function Reviews() {
  return (
    <>
      <PageTitle
        eyebrow="Estudos / Revisão"
        title="Revisões"
        description="Escolha a prática e registre sua resposta. O calendário se ajusta após a confirmação."
      />
      <StudyCollection<StudyReview>
        collection="reviews"
        title="Revisões"
        actions={
          <>
            <Button asChild variant="primary">
              <Link to="/estudos/revisoes/hoje">Revisar hoje</Link>
            </Button>
            <Button asChild>
              <Link to="/estudos/revisoes/gerar">Gerar do estudado</Link>
            </Button>
            <Button asChild variant="text">
              <Link to="/estudos/revisoes/nova">Nova revisão</Link>
            </Button>
            <Button asChild variant="text">
              <Link to="/estudos/revisoes/intercambio">Importar e exportar</Link>
            </Button>
          </>
        }
      >
        {(items) => (
          <RecordList
            rows={items}
            rowKey={(item) => item.id}
            title={(item) => <Link to={`/estudos/revisoes/${item.id}`}>{item.title}</Link>}
            description={(item) =>
              `${item.mode === 'fsrs' ? 'Repetição espaçada' : 'Planejamento manual'} · ${item.status === 'active' ? 'Ativa' : item.status === 'closed' ? 'Encerrada' : 'Suspensa'}`
            }
            context={(item) => (
              <>
                {item.plannedDate}
                <br />
                {item.repetitions} resposta(s)
              </>
            )}
          />
        )}
      </StudyCollection>
    </>
  );
}
function reviewInput(item?: StudyReviewInput): StudyReviewInput {
  return {
    subjectId: item?.subjectId ?? '',
    referenceId: item?.referenceId ?? null,
    sessionId: item?.sessionId ?? null,
    evaluationId: item?.evaluationId ?? null,
    mode: item?.mode ?? 'manual',
    title: item?.title ?? '',
    prompt: item?.prompt ?? '',
    answer: item?.answer ?? '',
    plannedDate: item?.plannedDate ?? today(),
    cardType: item?.cardType ?? 'qa',
    activityId: item?.activityId ?? null,
    tags: item?.tags ?? [],
  };
}
export function ReviewEditor() {
  const { id } = useParams(),
    { scope, pending } = useApp(),
    read = useEnvironmentRead<StudyReview>(id ? studyPath(`reviews/${id}`, scope) : null),
    item = read.data;
  const params = new URLSearchParams(location.search),
    initial = item
      ? reviewInput(item)
      : {
          ...reviewInput(),
          subjectId: params.get('subjectId') ?? '',
          evaluationId: params.get('evaluationId'),
          sessionId: params.get('sessionId'),
          title: params.get('title') ?? '',
        };
  const command = pending?.request.command,
    recovery =
      (command?.type === 'studyReview.create' && !id) ||
      (command?.type === 'studyReview.update' && command.id === id)
        ? command
        : null;
  return (
    <>
      <PageTitle eyebrow="Estudos / Revisão" title={id ? 'Editar revisão' : 'Preparar revisão'} />
      <EnvironmentBoundary data={!id || item} error={read.error} refresh={read.refresh}>
        {(!id || item) && (
          <EnvironmentEditor
            key={id ?? 'new'}
            initial={initial}
            current={initial}
            version={item?.version ?? 0}
            recovery={
              recovery
                ? {
                    ...initial,
                    ...('subjectId' in recovery
                      ? reviewInput(recovery)
                      : {
                          title: recovery.title,
                          prompt: recovery.prompt,
                          answer: recovery.answer,
                          plannedDate: recovery.plannedDate,
                        }),
                  }
                : undefined
            }
            recoveryVersion={
              recovery?.type === 'studyReview.update' ? recovery.expectedVersion : undefined
            }
            locked={Boolean(item?.archivedAt)}
            destination={(result) => `/estudos/revisoes/${result}`}
            command={(draft, expectedVersion) =>
              id
                ? {
                    type: 'studyReview.update',
                    scope,
                    id,
                    expectedVersion,
                    title: draft.title,
                    prompt: draft.prompt,
                    answer: draft.answer,
                    plannedDate: draft.plannedDate,
                  }
                : {
                    type: 'studyReview.create',
                    scope,
                    ...draft,
                    subjectId: draft.subjectId || null,
                    title: draft.title.trim() || draft.prompt.trim().slice(0, 80) || 'Cartão avulso',
                  }
            }
            preview={(draft) => (
              <>
                <p>
                  {draft.title} · {draft.plannedDate}
                </p>
                <p className="prose">{draft.prompt}</p>
              </>
            )}
          >
            {(draft, setDraft) => (
              <>
                <SubjectField
                  allowCreate={!id}
                  allowNone
                  noneLabel="Nenhuma matéria"
                  disabled={Boolean(id)}
                  value={draft.subjectId ?? ''}
                  onChange={(subjectId) => setDraft({ ...draft, subjectId })}
                />
                <label>
                  Título da revisão
                  <TextField
                    required={Boolean(id)}
                    placeholder={id ? undefined : 'Opcional: usa a pergunta se ficar vazio'}
                    maxLength={200}
                    value={draft.title}
                    onChange={(event) => setDraft({ ...draft, title: event.target.value })}
                  />
                </label>
                <label>
                  Agendamento
                  <SelectField
                    aria-label="Agendamento da revisão"
                    disabled={Boolean(id)}
                    value={draft.mode}
                    onValueChange={(mode) =>
                      setDraft({ ...draft, mode: mode as 'manual' | 'fsrs' })
                    }
                    options={[
                      { value: 'manual', label: 'Manual · escolho a próxima data' },
                      { value: 'fsrs', label: 'Repetição espaçada · FSRS' },
                    ]}
                  />
                </label>
                <label>
                  Tipo de cartão
                  <SelectField
                    aria-label="Tipo de cartão"
                    disabled={Boolean(id)}
                    value={draft.cardType ?? 'qa'}
                    onValueChange={(cardType) =>
                      setDraft({
                        ...draft,
                        cardType: cardType as NonNullable<typeof draft.cardType>,
                      })
                    }
                    options={[
                      { value: 'qa', label: 'Pergunta e resposta' },
                      { value: 'definition', label: 'Definição' },
                      { value: 'cloze', label: 'Lacunas · use {{c1::texto}} na pergunta' },
                      { value: 'concept', label: 'Conceito e explicação' },
                    ]}
                  />
                </label>
                <label>
                  Etiquetas (separadas por vírgula)
                  <TextField
                    maxLength={400}
                    disabled={Boolean(id)}
                    value={(draft.tags ?? []).join(', ')}
                    onChange={(event) =>
                      setDraft({
                        ...draft,
                        tags: event.target.value
                          .split(',')
                          .map((tag) => tag.trim())
                          .filter(Boolean)
                          .slice(0, 20),
                      })
                    }
                  />
                </label>
                <CivilField
                  label="Data prevista"
                  value={draft.plannedDate}
                  onChange={(plannedDate) => setDraft({ ...draft, plannedDate })}
                />
                <label>
                  Pergunta ou conteúdo a recuperar
                  <TextAreaField
                    rows={4}
                    maxLength={4000}
                    disabled={Boolean(item?.mode === 'fsrs' && item.repetitions > 0)}
                    value={draft.prompt}
                    onChange={(event) => setDraft({ ...draft, prompt: event.target.value })}
                  />
                </label>
                <label>
                  Resposta de referência
                  <TextAreaField
                    rows={4}
                    maxLength={8000}
                    disabled={Boolean(item?.mode === 'fsrs' && item.repetitions > 0)}
                    value={draft.answer}
                    onChange={(event) => setDraft({ ...draft, answer: event.target.value })}
                  />
                </label>
                {!id && (
                  <ReferenceField
                    value={draft.referenceId}
                    onChange={(referenceId) => setDraft({ ...draft, referenceId })}
                  />
                )}
              </>
            )}
          </EnvironmentEditor>
        )}
      </EnvironmentBoundary>
    </>
  );
}
export function ReviewDetail() {
  const { id } = useParams(),
    { scope } = useApp(),
    read = useEnvironmentRead<StudyReview>(studyPath(`reviews/${id}`, scope));
  return (
    <EnvironmentBoundary data={read.data} error={read.error} refresh={read.refresh}>
      {read.data && <ReviewPractice key={read.data.id} item={read.data} />}
    </EnvironmentBoundary>
  );
}
function ReviewPractice({ item }: { item: StudyReview }) {
  const { scope, save, busy, pending, blocked } = useApp();
  const recovery =
    pending?.request.command.type === 'studyReview.record' && pending.request.command.id === item.id
      ? pending.request.command
      : null;
  const [shown, setShown] = useState(Boolean(recovery)),
    [response, setResponse] = useState(recovery?.response ?? ''),
    [nextDate, setNextDate] = useState(recovery?.nextDate ?? ''),
    [rating, setRating] = useState(recovery?.rating ? String(recovery.rating) : ''),
    [error, setError] = useState(''),
    [baseVersion, setBaseVersion] = useState(recovery?.expectedVersion ?? item.version);
  const dirty = Boolean(response || rating || nextDate),
    { confirmLeave } = useDraftGuard(dirty);
  const stale = baseVersion !== item.version;
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    try {
      const result = await save({
        type: 'studyReview.record',
        scope,
        id: item.id,
        expectedVersion: baseVersion,
        response,
        rating: item.mode === 'fsrs' ? (Number(rating) as 1 | 2 | 3 | 4) : null,
        reviewedAt: recovery?.reviewedAt ?? new Date().toISOString(),
        nextDate: item.mode === 'manual' ? nextDate || null : null,
      });
      if (result) {
        setResponse('');
        setRating('');
        setNextDate('');
        setShown(false);
        setBaseVersion(item.version + 1);
      }
    } catch (reason) {
      setError(messageOf(reason));
    }
  }
  return (
    <>
      {confirmLeave}
      <PageTitle
        eyebrow="Estudos / Revisão"
        title={item.title}
        description={`${item.mode === 'fsrs' ? 'Repetição espaçada' : 'Revisão manual'} · prevista ${item.plannedDate}`}
        actions={
          <Button asChild>
            <Link to={`/estudos/revisoes/${item.id}/editar`}>Editar revisão</Link>
          </Button>
        }
      />
      <Surface>
        <p className="prose">{item.prompt || 'Recupere o conteúdo da fonte vinculada.'}</p>
        <SourceLink id={item.referenceId} />
        {item.status === 'active' && !item.archivedAt ? (
          <form className="record-form" data-dirty={dirty} onSubmit={submit}>
            <fieldset disabled={blocked({ type: 'studyReview.record', scope, id: item.id })}>
              <legend className="engine-sr-only">Resposta de revisão</legend>
              <label>
                Sua resposta
                <TextAreaField
                  value={response}
                  rows={4}
                  maxLength={4000}
                  onChange={(event) => setResponse(event.target.value)}
                />
              </label>
              {!shown ? (
                <Button onClick={() => setShown(true)}>Conferir resposta</Button>
              ) : (
                <>
                  <p className="prose">
                    {item.answer || 'Nenhuma resposta de referência foi cadastrada.'}
                  </p>
                  {item.mode === 'fsrs' ? (
                    <label>
                      Como foi recuperar?
                      <SelectField
                        aria-label="Como foi recuperar?"
                        required
                        value={rating}
                        placeholder="Escolha após conferir"
                        onValueChange={setRating}
                        options={[
                          { value: '1', label: 'Não lembrei' },
                          { value: '2', label: 'Difícil' },
                          { value: '3', label: 'Bom' },
                          { value: '4', label: 'Fácil' },
                        ]}
                      />
                    </label>
                  ) : (
                    <CivilField
                      required={false}
                      label="Próxima revisão (opcional)"
                      value={nextDate}
                      onChange={setNextDate}
                    />
                  )}
                  <p className="field-help">
                    {item.mode === 'manual'
                      ? 'Sem próxima data, esta revisão é encerrada.'
                      : 'A próxima data será calculada a partir da resposta confirmada.'}
                  </p>
                  {stale && (
                    <div role="alert">
                      <p>
                        Esta revisão mudou. Confira o conteúdo atual antes de registrar sua
                        resposta.
                      </p>
                      <Button onClick={() => setBaseVersion(item.version)}>
                        Conferi a versão atual
                      </Button>
                    </div>
                  )}
                  <div className="actions">
                    <Button type="submit" variant="primary" disabled={stale}>
                      Registrar revisão
                    </Button>
                  </div>
                </>
              )}
              {error && (
                <p role="alert" className="error">
                  {error}
                </p>
              )}
            </fieldset>
          </form>
        ) : (
          <p className="field-help">
            Esta revisão está{' '}
            {item.archivedAt ? 'arquivada' : item.status === 'closed' ? 'encerrada' : 'suspensa'}.
          </p>
        )}
        <Disclosure label="Situação e histórico">
          <div className="actions">
            {!item.archivedAt && (
              <MutationButton
                label={item.status === 'active' ? 'Suspender revisão' : 'Retomar revisão'}
                command={{
                  type: 'studyReview.state',
                  scope,
                  id: item.id,
                  expectedVersion: item.version,
                  status: item.status === 'active' ? 'suspended' : 'active',
                }}
              />
            )}
            <MutationButton
              label={item.archivedAt ? 'Restaurar revisão' : 'Arquivar revisão'}
              description="As respostas anteriores e o agendamento serão preservados."
              command={{
                type: item.archivedAt ? 'studyReview.restore' : 'studyReview.archive',
                scope,
                id: item.id,
                expectedVersion: item.version,
              }}
            />
          </div>
          <StudyCollection<StudyReviewLog>
            collection="review-logs"
            title="Respostas registradas"
            filters={{ reviewId: item.id }}
            search={false}
          >
            {(items) => (
              <ol className="study-history">
                {items.map((log) => (
                  <li key={log.id}>
                    <time className="mono">{dateTime(log.reviewedAt)}</time>
                    <p className="prose">{log.response || 'Sem relato textual'}</p>
                    <p className="field-help">
                      {log.rating
                        ? ['', 'Não lembrei', 'Difícil', 'Bom', 'Fácil'][log.rating]
                        : 'Registro manual'}{' '}
                      · próxima {log.after.plannedDate}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </StudyCollection>
        </Disclosure>
      </Surface>
    </>
  );
}
