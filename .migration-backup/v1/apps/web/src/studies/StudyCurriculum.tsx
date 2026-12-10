import { useEffect, useRef, useState, type FormEvent } from 'react';
import { QuickStudyStart } from './StudySession';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type {
  CurriculumActivity,
  CurriculumActivityInput,
  StudyCurriculum,
  StudyPreview,
  StudyReplanMove,
  StudyReplanBatch,
  StudyReport,
  StudyActivityKind,
} from '@imperador/contracts';
import {
  Button,
  CheckboxField,
  Disclosure,
  SelectField,
  TextAreaField,
  TextField,
} from '@imperador/interface-engine/controls';
import { EmptyState, SectionHeader, Surface } from '@imperador/interface-engine/primitives';
import { RecordList } from '@imperador/interface-engine/RecordList';
import { parseCurriculumOutline } from '@imperador/domain';
import { useApp } from '../state';
import { dateTime, PageTitle, useDraftGuard } from '../ui';
import { messageOf, request } from '../api';
import { EnvironmentBoundary, useEnvironmentRead } from '../environment-ui';
import { EnvironmentEditor } from '../EnvironmentEditor';
import {
  CivilField,
  MutationButton,
  pagesFrom,
  ProjectField,
  ReferenceField,
  SourceLink,
  StudyCollection,
  studyPath,
  SubjectField,
  today,
} from './shared';

const kinds: Record<StudyActivityKind, string> = {
  lesson: 'Aula',
  reading: 'Leitura',
  exercise: 'Exercícios',
  review: 'Revisão',
  assessment: 'Avaliação',
  other: 'Outra atividade',
};
const activityStatus = {
  unknown: 'Sem relato',
  not_done: 'Não realizado',
  partial: 'Parcial',
  done: 'Concluído',
};
const newActivity = (): CurriculumActivityInput => ({
  title: '',
  kind: 'lesson',
  pages: [],
  referenceIds: [],
  originalDate: null,
});
function ActivityFields({
  value,
  onChange,
  existing = false,
  candidates = [],
}: {
  value: CurriculumActivityInput;
  onChange(value: CurriculumActivityInput): void;
  existing?: boolean;
  /** EST-08: atividades do mesmo currículo que podem ser pré-requisito desta. */
  candidates?: { id: string; title: string }[];
}) {
  const { state } = useApp();
  const [pageText, setPageText] = useState(value.pages.join(', '));
  return (
    <div className="study-activity-fields">
      <label>
        Atividade
        <TextField
          required
          value={value.title}
          maxLength={500}
          onChange={(event) => onChange({ ...value, title: event.target.value })}
        />
      </label>
      <div className="study-inline-fields">
        <label>
          Tipo
          <SelectField
            aria-label={`Tipo de ${value.title || 'atividade'}`}
            value={value.kind}
            onValueChange={(kind) => onChange({ ...value, kind: kind as StudyActivityKind })}
            options={Object.entries(kinds).map(([value, label]) => ({ value, label }))}
          />
        </label>
        <label>
          Páginas
          <TextField
            value={pageText}
            placeholder="Ex.: 12, 13"
            onChange={(event) => {
              setPageText(event.target.value);
              onChange({ ...value, pages: pagesFrom(event.target.value) });
            }}
          />
        </label>
      </div>
      <div className="study-inline-fields">
        <label>
          Estimativa (min)
          <TextField
            inputMode="numeric"
            maxLength={4}
            placeholder="Opcional"
            value={value.estimateMinutes ?? ''}
            onChange={(event) => {
              const n = Number(event.target.value);
              onChange({
                ...value,
                estimateMinutes:
                  event.target.value.trim() === ''
                    ? null
                    : Number.isInteger(n) && n >= 1 && n <= 1440
                      ? n
                      : value.estimateMinutes,
              });
            }}
          />
        </label>
        <label>
          Nível na hierarquia
          <SelectField
            aria-label={`Nível de ${value.title || 'atividade'}`}
            value={String(value.level ?? 0)}
            onValueChange={(level) => onChange({ ...value, level: Number(level) })}
            options={[0, 1, 2, 3, 4, 5].map((n) => ({
              value: String(n),
              label: n === 0 ? 'Raiz' : `Nível ${n}`,
            }))}
          />
        </label>
      </div>
      {candidates.length > 0 && (
        <Disclosure label="Depende de (pré-requisitos)">
          <div className="preparation-check-list">
            {candidates.map((candidate) => (
              <CheckboxField
                key={candidate.id}
                label={candidate.title}
                checked={(value.dependsOn ?? []).includes(candidate.id)}
                onCheckedChange={(checked) =>
                  onChange({
                    ...value,
                    dependsOn: checked
                      ? [...(value.dependsOn ?? []), candidate.id]
                      : (value.dependsOn ?? []).filter((id) => id !== candidate.id),
                  })
                }
              />
            ))}
          </div>
        </Disclosure>
      )}
      <Disclosure label="Fontes e data original">
        <div className="study-fields">
          {existing ? (
            <p className="field-help">Data original: {value.originalDate ?? 'Não informada'}</p>
          ) : (
            <CivilField
              required={false}
              label="Data original da fonte"
              value={value.originalDate}
              onChange={(date) => onChange({ ...value, originalDate: date || null })}
            />
          )}
          <div className="preparation-check-list">
            {(state?.references ?? [])
              .filter((item) => !item.archivedAt || value.referenceIds.includes(item.id))
              .map((source) => (
                <CheckboxField
                  key={source.id}
                  label={source.title}
                  checked={value.referenceIds.includes(source.id)}
                  onCheckedChange={(checked) =>
                    onChange({
                      ...value,
                      referenceIds: checked
                        ? [...value.referenceIds, source.id]
                        : value.referenceIds.filter((id) => id !== source.id),
                    })
                  }
                />
              ))}
          </div>
        </div>
      </Disclosure>
    </div>
  );
}
export function Curricula() {
  return (
    <>
      <PageTitle
        eyebrow="Estudos / Planejamento"
        title="Currículos"
        description="Ordem, fontes e partes realizadas permanecem juntas; a programação pode mudar."
      />
      <StudyCollection<StudyCurriculum>
        collection="curricula"
        title="Currículos"
        actions={
          <Button asChild variant="primary">
            <Link to="/estudos/curriculos/novo">Novo currículo</Link>
          </Button>
        }
      >
        {(items) => (
          <RecordList
            rows={items}
            rowKey={(item) => item.id}
            title={(item) => <Link to={`/estudos/curriculos/${item.id}`}>{item.title}</Link>}
            description={(item) =>
              `${item.partialCount} parciais · ${item.unplannedCount} pendentes sem programação`
            }
            context={(item) => `${item.doneCount} / ${item.activityCount} concluídas`}
          />
        )}
      </StudyCollection>
    </>
  );
}
export function CurriculumEditor() {
  const { id } = useParams(),
    { scope, pending } = useApp(),
    read = useEnvironmentRead<StudyCurriculum>(id ? studyPath(`curricula/${id}`, scope) : null),
    item = read.data;
  const initial = {
    subjectId: item?.subjectId ?? '',
    projectId: item?.projectId ?? null,
    referenceId: item?.referenceId ?? null,
    title: item?.title ?? '',
    sourceHash: item?.sourceHash ?? null,
    activities: [] as CurriculumActivityInput[],
  };
  const command = pending?.request.command,
    recovery =
      (command?.type === 'studyCurriculum.create' && !id) ||
      (command?.type === 'studyCurriculum.update' && command.id === id)
        ? command
        : null;
  return (
    <>
      <PageTitle
        eyebrow="Estudos / Currículo"
        title={id ? 'Editar currículo' : 'Preparar currículo'}
        description="Conteúdo novo fica sem programação até você escolher os blocos de estudo."
      />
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
                    ...('activities' in recovery
                      ? {
                          subjectId: recovery.subjectId,
                          projectId: recovery.projectId,
                          referenceId: recovery.referenceId,
                          title: recovery.title,
                          sourceHash: recovery.sourceHash,
                          activities: recovery.activities,
                        }
                      : { title: recovery.title, projectId: recovery.projectId }),
                  }
                : undefined
            }
            recoveryVersion={
              recovery?.type === 'studyCurriculum.update' ? recovery.expectedVersion : undefined
            }
            locked={Boolean(item?.archivedAt)}
            destination={(result) => `/estudos/curriculos/${result}`}
            command={(draft, expectedVersion) =>
              id
                ? {
                    type: 'studyCurriculum.update',
                    scope,
                    id,
                    expectedVersion,
                    title: draft.title,
                    projectId: draft.projectId,
                  }
                : { type: 'studyCurriculum.create', scope, ...draft }
            }
            preview={(draft) => <p>{draft.title}</p>}
          >
            {(draft, setDraft) => (
              <>
                <label>
                  Título do currículo
                  <TextField
                    required
                    maxLength={200}
                    value={draft.title}
                    onChange={(event) => setDraft({ ...draft, title: event.target.value })}
                  />
                </label>
                <SubjectField
                  value={draft.subjectId}
                  disabled={Boolean(id)}
                  onChange={(subjectId) => setDraft({ ...draft, subjectId })}
                />
                <ProjectField
                  value={draft.projectId}
                  onChange={(projectId) => setDraft({ ...draft, projectId })}
                />
                {!id && (
                  <>
                    <ReferenceField
                      value={draft.referenceId}
                      onChange={(referenceId) => setDraft({ ...draft, referenceId })}
                    />
                    <Disclosure label={`Atividades iniciais (${draft.activities.length})`}>
                      <div className="study-fields">
                        <OutlinePaste
                          onAdd={(added) =>
                            setDraft({ ...draft, activities: [...draft.activities, ...added] })
                          }
                        />
                        {draft.activities.map((activity, index) => (
                          <section className="study-record" key={index}>
                            <h3>Atividade {index + 1}</h3>
                            <ActivityFields
                              value={activity}
                              onChange={(value) =>
                                setDraft({
                                  ...draft,
                                  activities: draft.activities.map((item, at) =>
                                    at === index ? value : item,
                                  ),
                                })
                              }
                            />
                            <div className="actions">
                              <Button
                                variant="text"
                                onClick={() =>
                                  setDraft({
                                    ...draft,
                                    activities: draft.activities.filter((_, at) => at !== index),
                                  })
                                }
                              >
                                Remover atividade {index + 1}
                              </Button>
                            </div>
                          </section>
                        ))}
                        <div className="actions">
                          <Button
                            onClick={() =>
                              setDraft({
                                ...draft,
                                activities: [...draft.activities, newActivity()],
                              })
                            }
                          >
                            Adicionar atividade
                          </Button>
                        </div>
                      </div>
                    </Disclosure>
                  </>
                )}
              </>
            )}
          </EnvironmentEditor>
        )}
      </EnvironmentBoundary>
    </>
  );
}
/** EST-09: cola sumário, lista de aulas, Markdown ou CSV; o resultado entra na lista para correção antes de salvar. */
function OutlinePaste({ onAdd }: { onAdd(items: CurriculumActivityInput[]): void }) {
  const [text, setText] = useState(''),
    [error, setError] = useState(''),
    [done, setDone] = useState(0);
  return (
    <section className="study-record">
      <h3>Colar sumário ou lista de aulas</h3>
      <label>
        Uma atividade por linha (sumário numerado, Markdown ou CSV com cabeçalho
        título;tipo;páginas)
        <TextAreaField
          rows={8}
          maxLength={200000}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setError('');
          }}
        />
      </label>
      <div className="actions">
        <Button
          disabled={!text.trim()}
          onClick={() => {
            try {
              const items = parseCurriculumOutline(text);
              onAdd(
                items.map((item) => ({
                  title: item.title,
                  kind: item.kind ?? 'lesson',
                  pages: item.pages ?? [],
                  referenceIds: [],
                  originalDate: null,
                  ...(item.level ? { level: item.level } : {}),
                })),
              );
              setDone(items.length);
              setText('');
            } catch (reason) {
              setError(
                reason instanceof Error ? reason.message : 'Não consegui ler o texto colado.',
              );
            }
          }}
        >
          Reconhecer estrutura
        </Button>
      </div>
      {done > 0 && (
        <p role="status" className="field-help">
          {done} atividade(s) reconhecida(s). Revise, remova ou ajuste abaixo antes de salvar.
        </p>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </section>
  );
}
export function CurriculumDetail() {
  const { id } = useParams(),
    { scope } = useApp(),
    read = useEnvironmentRead<StudyCurriculum>(studyPath(`curricula/${id}`, scope)),
    item = read.data;
  return (
    <EnvironmentBoundary data={read.data} error={read.error} refresh={read.refresh}>
      {item && (
        <>
          <PageTitle
            eyebrow="Estudos / Currículo"
            title={item.title}
            description={`${item.doneCount} de ${item.activityCount} concluídas · ${item.partialCount} parciais`}
            actions={
              <Button asChild>
                <Link to={`/estudos/curriculos/${id}/editar`}>Editar currículo</Link>
              </Button>
            }
          />
          <Surface>
            <div className="actions">
              <Button asChild disabled={Boolean(item.archivedAt)} variant="primary">
                <Link to={`/estudos/curriculos/${id}/relatar`}>Registrar realização</Link>
              </Button>
              <Button asChild disabled={Boolean(item.archivedAt)}>
                <Link to={`/estudos/curriculos/${id}/planejar`}>Organizar blocos</Link>
              </Button>
              <Button asChild disabled={Boolean(item.archivedAt)}>
                <Link to={`/estudos/curriculos/${id}/conteudo`}>Revisar conteúdo</Link>
              </Button>
              <Button asChild disabled={Boolean(item.archivedAt)}>
                <Link to={`/estudos/curriculos/${id}/nova-versao`}>Atualizar com nova versão</Link>
              </Button>
              <Button asChild disabled={Boolean(item.archivedAt)} variant="text">
                <Link to={`/estudos/revisoes/gerar?curriculumId=${id}`}>
                  Gerar revisões do estudado
                </Link>
              </Button>
            </div>
            <p className="field-help">
              {item.unplannedCount} atividade(s) pendente(s) sem programação. Ausência de relato
              permanece desconhecida.
            </p>
            <SourceLink id={item.referenceId} />
            {item.projectId && (
              <p>
                <Link to={`/projetos/${item.projectId}`}>Projeto vinculado</Link>
              </p>
            )}
          </Surface>
          <StudyCollection<CurriculumActivity>
            collection="activities"
            title="Atividades do currículo"
            filters={{ curriculumId: item.id }}
          >
            {(items) => (
              <RecordList
                rows={items}
                rowKey={(activity) => activity.id}
                title={(activity) =>
                  `${'› '.repeat(activity.level ?? 0)}${activity.position + 1}. ${activity.title}`
                }
                description={(activity) => (
                  <>
                    {kinds[activity.kind]}
                    {activity.pages.length ? ` · p. ${activity.pages.join(', ')}` : ''}
                    {activity.estimateMinutes ? ` · ~${activity.estimateMinutes} min` : ''}
                    {activity.completedPart && <p>Realizado: {activity.completedPart}</p>}
                    {activity.pendingPart && <p>Pendente: {activity.pendingPart}</p>}
                    <div className="actions">
                      {activity.referenceIds.map((referenceId) => (
                        <SourceLink key={referenceId} id={referenceId} />
                      ))}
                      {activity.status !== 'done' && (
                        <QuickStudyStart
                          variant="secondary"
                          label="Estudar este tópico"
                          context={{
                            subjectId: item.subjectId,
                            referenceId: activity.referenceIds[0] ?? item.referenceId ?? null,
                            topic: activity.title,
                          }}
                        />
                      )}
                    </div>
                  </>
                )}
                context={(activity) => (
                  <>
                    {activityStatus[activity.status]}
                    <br />
                    {activity.planned ? 'Programada' : 'Sem programação'}
                  </>
                )}
              />
            )}
          </StudyCollection>
          <Disclosure label="Histórico e manutenção">
            <StudyCollection<StudyReport>
              collection="reports"
              title="Relatos de realização"
              filters={{ curriculumId: item.id }}
              search={false}
            >
              {(items) => (
                <ol className="study-history">
                  {items.map((report) => (
                    <li key={report.id}>
                      <strong>{activityStatus[report.status]}</strong> · {report.performedOn}
                      <p className="prose">
                        {report.completedPart || report.pendingPart || report.note}
                      </p>
                      <Button asChild size="compact" variant="text">
                        <Link to={`/estudos/curriculos/${item.id}/relatar?corrects=${report.id}`}>
                          Retificar relato
                        </Link>
                      </Button>
                    </li>
                  ))}
                </ol>
              )}
            </StudyCollection>
            <StudyCollection<StudyReplanBatch>
              collection="replans"
              title="Replanejamentos"
              filters={{ curriculumId: item.id }}
              search={false}
            >
              {(items) => (
                <ol className="study-history">
                  {items.map((batch) => (
                    <li key={batch.id}>
                      <time className="mono">{dateTime(batch.createdAt)}</time>
                      {batch.undoneAt ? (
                        <p>Desfeito</p>
                      ) : (
                        <MutationButton
                          label="Desfazer este replanejamento"
                          description="A programação anterior será restaurada se nenhum registro afetado tiver mudado desde então."
                          command={{
                            type: 'studyCurriculum.undo',
                            scope,
                            id: batch.id,
                            expectedVersion: batch.version,
                          }}
                        />
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </StudyCollection>
            <MutationButton
              label={item.archivedAt ? 'Restaurar currículo' : 'Arquivar currículo'}
              description="O conteúdo, os relatos e as sessões serão preservados."
              command={{
                type: item.archivedAt ? 'studyCurriculum.restore' : 'studyCurriculum.archive',
                scope,
                id: item.id,
                expectedVersion: item.version,
              }}
            />
          </Disclosure>
        </>
      )}
    </EnvironmentBoundary>
  );
}
export function ActivityReport() {
  const { id } = useParams(),
    { scope } = useApp(),
    read = useEnvironmentRead<StudyCurriculum>(studyPath(`curricula/${id}`, scope));
  const corrects = new URLSearchParams(location.search).get('corrects'),
    report = useEnvironmentRead<StudyReport>(
      corrects ? studyPath(`reports/${corrects}`, scope) : null,
    );
  return (
    <>
      <PageTitle
        eyebrow="Estudos / Realização"
        title={corrects ? 'Retificar relato' : 'Registrar o que foi realizado'}
        description="Este relato informa conteúdo; ele não cria horas de estudo."
      />
      <EnvironmentBoundary
        data={read.data && (!corrects || report.data)}
        error={read.error || report.error}
        refresh={() => {
          read.refresh();
          report.refresh();
        }}
      >
        {read.data && (!corrects || report.data) && (
          <ReportForm key={corrects ?? id} curriculum={read.data} correction={report.data} />
        )}
      </EnvironmentBoundary>
    </>
  );
}
function ReportForm({
  curriculum,
  correction,
}: {
  curriculum: StudyCurriculum;
  correction?: StudyReport;
}) {
  const { scope, pending } = useApp();
  const command = pending?.request.command,
    recovery =
      command?.type === 'studyActivity.report' && command.curriculumId === curriculum.id
        ? command
        : null;
  const initial = {
    activityIds: correction?.activityIds ?? [],
    status: correction?.status ?? ('done' as 'done' | 'partial' | 'not_done'),
    performedOn: correction?.performedOn ?? today(),
    completedPart: correction?.completedPart ?? '',
    pendingPart: correction?.pendingPart ?? '',
    note: correction?.note ?? '',
    correctsReportId: correction?.id ?? null,
  };
  return (
    <EnvironmentEditor
      initial={initial}
      current={initial}
      version={curriculum.version}
      recovery={
        recovery
          ? {
              activityIds: recovery.activityIds,
              status: recovery.status,
              performedOn: recovery.performedOn,
              completedPart: recovery.completedPart,
              pendingPart: recovery.pendingPart,
              note: recovery.note,
              correctsReportId: recovery.correctsReportId,
            }
          : undefined
      }
      recoveryVersion={recovery?.expectedVersion}
      label="Salvar relato"
      destination={() => `/estudos/curriculos/${curriculum.id}`}
      command={(draft, expectedVersion) => ({
        type: 'studyActivity.report',
        scope,
        curriculumId: curriculum.id,
        expectedVersion,
        ...draft,
      })}
      preview={() => <p>O currículo mudou. Confira as atividades antes de manter esta seleção.</p>}
    >
      {(draft, setDraft) => (
        <>
          <StudyCollection<CurriculumActivity>
            collection="activities"
            title="Escolher atividades"
            filters={{ curriculumId: curriculum.id }}
          >
            {(items) => (
              <div className="study-fields">
                {items.map((item) => (
                  <CheckboxField
                    key={item.id}
                    disabled={Boolean(correction)}
                    checked={draft.activityIds.includes(item.id)}
                    label={`${item.position + 1}. ${item.title} · ${activityStatus[item.status]}`}
                    onCheckedChange={(checked) =>
                      setDraft({
                        ...draft,
                        activityIds: checked
                          ? [...draft.activityIds, item.id]
                          : draft.activityIds.filter((id) => id !== item.id),
                      })
                    }
                  />
                ))}
              </div>
            )}
          </StudyCollection>
          <p className="field-help">{draft.activityIds.length} atividade(s) selecionada(s)</p>
          <label>
            Realização
            <SelectField
              aria-label="Realização"
              value={draft.status}
              onValueChange={(status) =>
                setDraft({
                  ...draft,
                  status: status as typeof draft.status,
                  completedPart: status === 'not_done' ? '' : draft.completedPart,
                  pendingPart: status === 'done' ? '' : draft.pendingPart,
                })
              }
              options={[
                { value: 'done', label: 'Concluído' },
                { value: 'partial', label: 'Parcial' },
                { value: 'not_done', label: 'Não realizado' },
              ]}
            />
          </label>
          <CivilField
            label="Data do relato de realização"
            value={draft.performedOn}
            onChange={(performedOn) => setDraft({ ...draft, performedOn })}
          />
          {draft.status !== 'not_done' && (
            <label>
              Parte realizada
              <TextAreaField
                required={draft.status === 'partial'}
                value={draft.completedPart}
                rows={3}
                maxLength={4000}
                onChange={(event) => setDraft({ ...draft, completedPart: event.target.value })}
              />
            </label>
          )}
          {draft.status !== 'done' && (
            <label>
              Parte pendente
              <TextAreaField
                required={draft.status === 'partial'}
                value={draft.pendingPart}
                rows={3}
                maxLength={4000}
                onChange={(event) => setDraft({ ...draft, pendingPart: event.target.value })}
              />
            </label>
          )}
          <label>
            Observação
            <TextAreaField
              value={draft.note}
              rows={3}
              maxLength={2000}
              onChange={(event) => setDraft({ ...draft, note: event.target.value })}
            />
          </label>
        </>
      )}
    </EnvironmentEditor>
  );
}

export function CurriculumChange({ kind }: { kind: 'content' | 'replan' }) {
  const { id } = useParams(),
    { scope } = useApp(),
    read = useEnvironmentRead<StudyCurriculum>(studyPath(`curricula/${id}`, scope));
  return (
    <>
      <PageTitle
        eyebrow="Estudos / Currículo"
        title={kind === 'content' ? 'Conferir mudanças no conteúdo' : 'Organizar blocos de estudo'}
        description={
          kind === 'content'
            ? 'O que não for editado ou removido permanece. Registros com evidência são protegidos.'
            : 'Selecione as partes pendentes e reserve datas úteis. O realizado permanece intacto.'
        }
      />
      <EnvironmentBoundary data={read.data} error={read.error} refresh={read.refresh}>
        {read.data && <ChangeForm key={`${id}:${kind}`} kind={kind} curriculum={read.data} />}
      </EnvironmentBoundary>
    </>
  );
}
function ChangeForm({
  kind,
  curriculum,
}: {
  kind: 'content' | 'replan';
  curriculum: StudyCurriculum;
}) {
  const { scope, session, state, save, busy, pending, blocked } = useApp(),
    navigate = useNavigate();
  const recovery = pending?.request.command;
  const recoverContent =
      recovery?.type === 'studyCurriculum.content' && recovery.curriculumId === curriculum.id
        ? recovery
        : null,
    recoverPlan =
      recovery?.type === 'studyCurriculum.replan' && recovery.curriculumId === curriculum.id
        ? recovery
        : null;
  const [activities, setActivities] = useState<CurriculumActivityInput[]>(
      recoverContent?.activities ?? [],
    ),
    [removeIds, setRemoveIds] = useState<string[]>(recoverContent?.removeIds ?? []),
    [archiveIds, setArchiveIds] = useState<string[]>(recoverContent?.archiveIds ?? []),
    [moves, setMoves] = useState<StudyReplanMove[]>(recoverPlan?.moves ?? []),
    [selected, setSelected] = useState<CurriculumActivity[]>([]),
    [names, setNames] = useState<Record<string, string>>({}),
    [date, setDate] = useState(today()),
    [time, setTime] = useState(''),
    [minutes, setMinutes] = useState(''),
    [category, setCategory] = useState<'fixed' | 'flexible'>('flexible'),
    [expected, setExpected] = useState(
      recoverContent?.expectedVersion ?? recoverPlan?.expectedVersion ?? curriculum.version,
    ),
    [preview, setPreview] = useState<StudyPreview | null>(null),
    [error, setError] = useState(''),
    [comparing, setComparing] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const dirty = Boolean(
      activities.length || removeIds.length || archiveIds.length || moves.length || selected.length,
    ),
    { release, confirmLeave } = useDraftGuard(dirty),
    stale = expected !== curriculum.version;
  const data =
    kind === 'content'
      ? {
          expectedVersion: expected,
          sourceHash: curriculum.sourceHash,
          activities,
          removeIds,
          ...(archiveIds.length ? { archiveIds } : {}),
        }
      : { expectedVersion: expected, moves };
  function changed() {
    setPreview(null);
    setError('');
  }
  async function compare() {
    if (!session) return;
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    setComparing(true);
    setError('');
    try {
      const result = await request<StudyPreview>(
        studyPath(
          `curricula/${curriculum.id}/${kind === 'content' ? 'content' : 'replan'}-preview`,
          scope,
        ),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrfToken },
          body: JSON.stringify(data),
          signal: abort.signal,
        },
      );
      if (!abort.signal.aborted) setPreview(result);
    } catch (reason) {
      if (!abort.signal.aborted) setError(messageOf(reason));
    } finally {
      if (!abort.signal.aborted) setComparing(false);
    }
  }
  async function apply() {
    if (!preview) return;
    setError('');
    try {
      const command =
        kind === 'content'
          ? {
              type: 'studyCurriculum.content' as const,
              scope,
              curriculumId: curriculum.id,
              expectedVersion: expected,
              sourceHash: curriculum.sourceHash,
              activities,
              removeIds,
              ...(archiveIds.length ? { archiveIds } : {}),
              fingerprint: preview.fingerprint,
              expectedRevision: preview.revision,
            }
          : {
              type: 'studyCurriculum.replan' as const,
              scope,
              curriculumId: curriculum.id,
              expectedVersion: expected,
              moves,
              fingerprint: preview.fingerprint,
              expectedRevision: preview.revision,
            };
      if (await save(command, `/estudos/curriculos/${curriculum.id}`)) {
        release();
        navigate(`/estudos/curriculos/${curriculum.id}`);
      }
    } catch (reason) {
      setError(messageOf(reason));
    }
  }
  return (
    <>
      {confirmLeave}
      <div data-dirty={dirty} className="study-fields">
        <StudyCollection<CurriculumActivity>
          collection="activities"
          title="Conteúdo atual"
          filters={{ curriculumId: curriculum.id }}
        >
          {(items) => (
            <div className="study-fields">
              {items.map((item) => (
                <section className="study-record" key={item.id}>
                  <strong>
                    {item.position + 1}. {item.title}
                  </strong>
                  <span className="field-help">
                    {activityStatus[item.status]} ·{' '}
                    {item.pages.length ? `p. ${item.pages.join(', ')}` : 'Páginas não informadas'}
                  </span>
                  {kind === 'replan' ? (
                    <CheckboxField
                      disabled={
                        item.status === 'done' ||
                        moves.some((move) => move.activityIds.includes(item.id)) ||
                        busy ||
                        Boolean(pending)
                      }
                      label={`Planejar ${item.title}`}
                      checked={selected.some((value) => value.id === item.id)}
                      onCheckedChange={(checked) => {
                        setSelected(
                          checked
                            ? [...selected, item]
                            : selected.filter((value) => value.id !== item.id),
                        );
                        setNames({ ...names, [item.id]: item.title });
                        changed();
                      }}
                    />
                  ) : (
                    <div className="actions">
                      <Button
                        size="compact"
                        disabled={
                          Boolean(item.reportId) ||
                          item.status === 'done' ||
                          activities.some((value) => value.id === item.id) ||
                          removeIds.includes(item.id) ||
                          archiveIds.includes(item.id)
                        }
                        onClick={() => {
                          setActivities([
                            ...activities,
                            {
                              id: item.id,
                              title: item.title,
                              kind: item.kind,
                              pages: item.pages,
                              referenceIds: item.referenceIds,
                              originalDate: item.originalDate,
                              level: item.level ?? 0,
                              estimateMinutes: item.estimateMinutes ?? null,
                              dependsOn: item.dependsOn ?? [],
                              notes: item.notes ?? '',
                            },
                          ]);
                          setNames({ ...names, ...Object.fromEntries(items.map((x) => [x.id, x.title])) });
                          changed();
                        }}
                      >
                        Editar atividade
                      </Button>
                      <Button
                        size="compact"
                        disabled={
                          Boolean(item.reportId) ||
                          item.status === 'done' ||
                          activities.some((value) => value.id === item.id) ||
                          removeIds.includes(item.id) ||
                          archiveIds.includes(item.id)
                        }
                        onClick={() => {
                          setRemoveIds([...removeIds, item.id]);
                          setNames({ ...names, ...Object.fromEntries(items.map((x) => [x.id, x.title])) });
                          changed();
                        }}
                      >
                        Incluir remoção na prévia
                      </Button>
                      <Button
                        size="compact"
                        variant="text"
                        disabled={
                          activities.some((value) => value.id === item.id) ||
                          removeIds.includes(item.id) ||
                          archiveIds.includes(item.id)
                        }
                        onClick={() => {
                          setArchiveIds([...archiveIds, item.id]);
                          setNames({ ...names, ...Object.fromEntries(items.map((x) => [x.id, x.title])) });
                          changed();
                        }}
                      >
                        Arquivar (preserva histórico)
                      </Button>
                      <Button
                        size="compact"
                        variant="text"
                        onClick={() => {
                          setActivities([...activities, { ...newActivity(), afterId: item.id }]);
                          setNames({ ...names, ...Object.fromEntries(items.map((x) => [x.id, x.title])) });
                          changed();
                        }}
                      >
                        Inserir atividade após esta
                      </Button>
                    </div>
                  )}
                </section>
              ))}
            </div>
          )}
        </StudyCollection>
        <Surface>
          <div className="study-fields">
            <SectionHeader title={kind === 'content' ? 'Mudanças propostas' : 'Blocos propostos'} />
            {stale && (
              <div role="alert">
                <p>
                  O currículo mudou. Sua proposta permanece; confira o conteúdo atual antes de
                  comparar novamente.
                </p>
                <Button
                  onClick={() => {
                    setExpected(curriculum.version);
                    changed();
                  }}
                >
                  Revisar versão atual
                </Button>
              </div>
            )}
            {kind === 'content' ? (
              <>
                {activities.map((activity, index) => (
                  <section className="study-record" key={activity.id ?? `new:${index}`}>
                    <h3>
                      {activity.id
                        ? 'Editar atividade'
                        : `Nova atividade${activity.afterId ? ` após ${names[activity.afterId] ?? 'a posição selecionada'}` : ''}`}
                    </h3>
                    <ActivityFields
                      value={activity}
                      existing={Boolean(activity.id)}
                      candidates={Object.entries(names)
                        .filter(([id]) => id !== activity.id && !removeIds.includes(id))
                        .map(([id, title]) => ({ id, title }))}
                      onChange={(value) => {
                        setActivities(activities.map((item, at) => (at === index ? value : item)));
                        changed();
                      }}
                    />
                    <div className="actions">
                      <Button
                        variant="text"
                        onClick={() => {
                          setActivities(activities.filter((_, at) => at !== index));
                          changed();
                        }}
                      >
                        Retirar esta mudança
                      </Button>
                    </div>
                  </section>
                ))}
                <ul>
                  {removeIds.map((id) => (
                    <li key={id}>
                      Remover: {names[id] ?? 'atividade selecionada'}{' '}
                      <Button
                        size="compact"
                        variant="text"
                        onClick={() => {
                          setRemoveIds(removeIds.filter((value) => value !== id));
                          changed();
                        }}
                      >
                        Manter atividade
                      </Button>
                    </li>
                  ))}
                </ul>
                <ul>
                  {archiveIds.map((id) => (
                    <li key={id}>
                      Arquivar: {names[id] ?? 'atividade selecionada'}{' '}
                      <Button
                        size="compact"
                        variant="text"
                        onClick={() => {
                          setArchiveIds(archiveIds.filter((value) => value !== id));
                          changed();
                        }}
                      >
                        Manter atividade
                      </Button>
                    </li>
                  ))}
                </ul>
                <div className="actions">
                  <Button
                    onClick={() => {
                      setActivities([...activities, newActivity()]);
                      changed();
                    }}
                  >
                    Adicionar atividade ao fim
                  </Button>
                </div>
              </>
            ) : (
              <>
                <p>{selected.length} atividade(s) selecionada(s)</p>
                <div className="study-inline-fields">
                  <CivilField label="Data do bloco" value={date} onChange={setDate} />
                  <label>
                    Início (opcional)
                    <TextField
                      placeholder="hh:mm"
                      maxLength={8}
                      value={time}
                      onChange={(event) => setTime(event.target.value)}
                    />
                  </label>
                  <label>
                    Duração planejada (minutos)
                    <TextField
                      type="number"
                      min={1}
                      max={1440}
                      value={minutes}
                      onChange={(event) => setMinutes(event.target.value)}
                    />
                  </label>
                </div>
                <label>
                  Tipo do bloco
                  <SelectField
                    aria-label="Tipo do bloco"
                    value={category}
                    onValueChange={(value) => setCategory(value as 'fixed' | 'flexible')}
                    options={[
                      { value: 'flexible', label: 'Flexível (pode ser remanejado)' },
                      { value: 'fixed', label: 'Fixo (compromisso que não é movido)' },
                    ]}
                  />
                </label>
                <div className="actions">
                  <Button
                    disabled={!selected.length}
                    onClick={() => {
                      setMoves([
                        ...moves,
                        {
                          activityIds: selected.map((item) => item.id),
                          date,
                          time: time || null,
                          minutes: minutes ? Number(minutes) : null,
                          ...(category === 'fixed' ? { category } : {}),
                        },
                      ]);
                      setSelected([]);
                      changed();
                    }}
                  >
                    Adicionar bloco à prévia
                  </Button>
                </div>
                <ol className="study-history">
                  {moves.map((move, index) => (
                    <li key={index}>
                      <strong className="mono">
                        {move.date} · {move.time ?? 'sem horário'} ·{' '}
                        {move.minutes ?? 'duração não estimada'}
                        {move.minutes ? ' min' : ''}
                      </strong>
                      <p>
                        {move.activityIds
                          .map((id) => names[id] ?? 'Atividade preservada do pedido')
                          .join(' · ')}
                      </p>
                      <Button
                        variant="text"
                        size="compact"
                        onClick={() => {
                          setMoves(moves.filter((_, at) => at !== index));
                          changed();
                        }}
                      >
                        Retirar bloco
                      </Button>
                    </li>
                  ))}
                </ol>
              </>
            )}
            <div className="actions">
              <Button
                disabled={
                  busy ||
                  Boolean(pending) ||
                  comparing ||
                  stale ||
                  !(kind === 'content' ? activities.length || removeIds.length || archiveIds.length : moves.length)
                }
                onClick={() => void compare()}
              >
                {comparing ? 'Conferindo…' : 'Conferir antes de aplicar'}
              </Button>
            </div>
            {preview && (
              <section aria-label="Prévia confirmada">
                <SectionHeader
                  title="Mudanças conferidas"
                  description={
                    preview.newEndDate
                      ? `Novo término programado: ${preview.newEndDate}`
                      : undefined
                  }
                />
                {preview.changes.map((change) => (
                  <div key={change.id} className="source-change">
                    <div className="environment-comparison">
                      <div>
                        <strong>Antes</strong>
                        <PreviewRecord value={change.before} />
                      </div>
                      <div>
                        <strong>Depois</strong>
                        <PreviewRecord value={change.after} />
                      </div>
                    </div>
                    {change.reason && <p className="field-help">{change.reason}</p>}
                  </div>
                ))}
                {preview.warnings.map((warning) => (
                  <p key={warning} className="field-help">
                    {warning}
                  </p>
                ))}
                {(state?.revision ?? 0) > preview.revision && (
                  <p role="alert">O contexto mudou. Confira a prévia novamente.</p>
                )}
                <Button
                  variant="primary"
                  disabled={blocked({ type: 'studyCurriculum.content', scope, curriculumId: curriculum.id }) || (state?.revision ?? 0) > preview.revision}
                  onClick={() => void apply()}
                >
                  Aplicar mudanças conferidas
                </Button>
              </section>
            )}
            {error && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
          </div>
        </Surface>
      </div>
    </>
  );
}
function PreviewRecord({ value }: { value: unknown }) {
  const { state } = useApp();
  if (!value || typeof value !== 'object') return <p className="field-help">Ausente</p>;
  const record = value as Record<string, unknown>;
  return (
    <div className="prose">
      <p>
        {typeof record.title === 'string'
          ? record.title
          : typeof record.date === 'string'
            ? record.date
            : 'Registro de conteúdo'}
        {typeof record.time === 'string' ? ` · ${record.time}` : ''}
        {typeof record.plannedMinutes === 'number'
          ? ` · ${record.plannedMinutes} min planejados`
          : ''}
        {Array.isArray(record.pages) && record.pages.length
          ? ` · p. ${record.pages.join(', ')}`
          : ''}
        {Array.isArray(record.activityIds) ? ` · ${record.activityIds.length} atividade(s)` : ''}
        {typeof record.kind === 'string' && record.kind in kinds
          ? ` · ${kinds[record.kind as StudyActivityKind]}`
          : ''}
        {typeof record.originalDate === 'string' ? ` · data original ${record.originalDate}` : ''}
      </p>
      {Array.isArray(record.referenceIds) && record.referenceIds.length > 0 && (
        <p>
          Fontes:{' '}
          {record.referenceIds
            .map(
              (id) =>
                state?.references.find((source) => source.id === id)?.title ?? 'Fonte vinculada',
            )
            .join(' · ')}
        </p>
      )}
    </div>
  );
}
