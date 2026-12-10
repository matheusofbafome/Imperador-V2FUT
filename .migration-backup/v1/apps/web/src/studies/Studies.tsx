import { useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import type {
  Command,
  CurriculumActivity,
  StudyActivityKind,
  StudyMaterial,
  StudyOverview,
  StudyBlock,
} from '@imperador/contracts';
import { Button, Disclosure, SelectField, TextField } from '@imperador/interface-engine/controls';
import {
  DataGrid,
  EmptyState,
  Surface,
} from '@imperador/interface-engine/primitives';
import { RecordList } from '@imperador/interface-engine/RecordList';
import { useApp } from '../state';
import { PageTitle } from '../ui';
import { ResourceEditor } from '../ProjectResources';
import { EnvironmentEditor } from '../EnvironmentEditor';
import {
  EnvironmentBoundary,
  EnvironmentNav,
  useEnvironmentRead,
  useCollectionParams,
} from '../environment-ui';
import {
  CivilField,
  durationSeconds,
  MutationButton,
  pagesFrom,
  ReferenceField,
  SourceLink,
  StudyCollection,
  studyPath,
  SubjectField,
  today,
} from './shared';
import { messageOf } from '../api';
import {
  Curricula,
  CurriculumDetail,
  CurriculumEditor,
  CurriculumChange,
  ActivityReport,
} from './StudyCurriculum';
import {
  Evaluations,
  EvaluationEditor,
  EvaluationDetail,
  Reviews,
  ReviewEditor,
  ReviewDetail,
} from './StudyRecords';
import { Sessions, SessionEditor, SessionDetail, QuickStudyStart } from './StudySession';
import { CurriculumImport, ReviewGenerate, ReviewQueue } from './StudyReviewCycle';
import { StudyAgendaPanel } from './StudyAgenda';
import { StudyPlanPanel } from './StudyPlanPanel';
import { StudySettingsPanel } from './StudySettingsPanel';
import { CardsTransfer } from './StudyCardsTransfer';
import './studies.css';

const modules = [
  { label: 'Agora', path: '/estudos' },
  { label: 'Matérias', path: '/estudos/materias', matches: ['/estudos/materias/'] },
  {
    label: 'Planejamento',
    path: '/estudos/curriculos',
    matches: ['/estudos/curriculos/', '/estudos/programas', '/estudos/cronograma'],
  },
  { label: 'Materiais', path: '/estudos/materiais', matches: ['/estudos/materiais/'] },
  {
    label: 'Histórico',
    path: '/estudos/sessoes',
    matches: ['/estudos/sessoes/', '/estudos/avaliacoes'],
  },
  { label: 'Revisões', path: '/estudos/revisoes', matches: ['/estudos/revisoes/'] },
];
export function StudiesRoutes() {
  const { scope } = useApp(),
    { pathname } = useLocation();
  if (scope !== 'pessoal')
    return (
      <>
        <PageTitle eyebrow="Imperador / Estudos" title="Estudos pessoais" />
        <Surface>
          <EmptyState
            title="Este ambiente pertence ao contexto pessoal"
            description="Escolha Pessoal na barra superior para consultar seus estudos."
          />
        </Surface>
      </>
    );
  return (
    <>
      <EnvironmentNav label="Módulos de Estudos" path={pathname} items={modules} />
      {['curriculos', 'programas', 'cronograma'].some((part) =>
        pathname.startsWith(`/estudos/${part}`),
      ) && (
        <EnvironmentNav
          label="Planejamento de estudos"
          path={pathname}
          items={[
            { label: 'Currículos', path: '/estudos/curriculos', matches: ['/estudos/curriculos/'] },
            { label: 'Programas', path: '/estudos/programas', matches: ['/estudos/programas/'] },
            { label: 'Cronograma', path: '/estudos/cronograma' },
          ]}
        />
      )}
      {['sessoes', 'avaliacoes'].some((part) => pathname.startsWith(`/estudos/${part}`)) && (
        <EnvironmentNav
          label="Histórico de estudos"
          path={pathname}
          items={[
            { label: 'Sessões', path: '/estudos/sessoes', matches: ['/estudos/sessoes/'] },
            { label: 'Avaliações', path: '/estudos/avaliacoes', matches: ['/estudos/avaliacoes/'] },
          ]}
        />
      )}
      <Routes>
        <Route index element={<StudyHome />} />
        <Route path="materias" element={<Subjects />} />
        <Route path="materias/nova" element={<ResourceEditor kind="subject" />} />
        <Route path="materias/:id" element={<SubjectDetail />} />
        <Route path="materias/:id/editar" element={<ResourceEditor kind="subject" />} />
        <Route path="programas" element={<Programs />} />
        <Route path="programas/novo" element={<ResourceEditor kind="program" />} />
        <Route path="programas/:id" element={<ResourceEditor kind="program" />} />
        <Route path="materiais" element={<Materials />} />
        <Route path="materiais/novo" element={<MaterialEditor />} />
        <Route path="materiais/:id" element={<MaterialEditor />} />
        <Route path="curriculos" element={<Curricula />} />
        <Route path="curriculos/novo" element={<CurriculumEditor />} />
        <Route path="curriculos/:id" element={<CurriculumDetail />} />
        <Route path="curriculos/:id/editar" element={<CurriculumEditor />} />
        <Route path="curriculos/:id/conteudo" element={<CurriculumChange kind="content" />} />
        <Route path="curriculos/:id/planejar" element={<CurriculumChange kind="replan" />} />
        <Route path="curriculos/:id/relatar" element={<ActivityReport />} />
        <Route path="curriculos/:id/nova-versao" element={<CurriculumImport />} />
        <Route path="atividades/:id" element={<ActivityRedirect />} />
        <Route path="cronograma" element={<Schedule />} />
        <Route path="sessoes" element={<Sessions />} />
        <Route path="sessoes/iniciar" element={<SessionEditor />} />
        <Route path="sessoes/registrar" element={<SessionEditor reported />} />
        <Route path="sessoes/:id" element={<SessionDetail />} />
        <Route path="avaliacoes" element={<Evaluations />} />
        <Route path="avaliacoes/nova" element={<EvaluationEditor />} />
        <Route path="avaliacoes/:id" element={<EvaluationDetail />} />
        <Route path="avaliacoes/:id/editar" element={<EvaluationEditor />} />
        <Route path="revisoes" element={<Reviews />} />
        <Route path="revisoes/nova" element={<ReviewEditor />} />
        <Route path="revisoes/hoje" element={<ReviewQueue />} />
        <Route path="revisoes/gerar" element={<ReviewGenerate />} />
        <Route path="revisoes/intercambio" element={<CardsTransfer />} />
        <Route path="revisoes/:id" element={<ReviewDetail />} />
        <Route path="revisoes/:id/editar" element={<ReviewEditor />} />
        <Route path="*" element={<Navigate to="/estudos" replace />} />
      </Routes>
    </>
  );
}
function StudyHome() {
  const { scope } = useApp(),
    read = useEnvironmentRead<StudyOverview>(studyPath('overview', scope));
  const data = read.data;
  return (
    <>
      <PageTitle
        eyebrow="Imperador / Estudos"
        title="O que você vai estudar?"
        description="Matéria, cronograma e revisões do dia."
        actions={
          <>
            <QuickStudyStart />
            <Button asChild variant="text">
              <Link to="/estudos/sessoes/registrar">Registrar estudo realizado</Link>
            </Button>
          </>
        }
      />
      <EnvironmentBoundary data={data} error={read.error} refresh={read.refresh}>
        {data && (
          <>
            <Surface label="Matérias">
              <div className="collection-heading">
                <h2>Matérias</h2>
                <Button asChild size="compact" variant="secondary">
                  <Link to="/estudos/materias/nova">Nova matéria</Link>
                </Button>
              </div>
              {(data.subjectProgress ?? []).length ? (
                <RecordList
                  rows={data.subjectProgress ?? []}
                  rowKey={(item) => item.subjectId}
                  title={(item) => (
                    <Link to={`/estudos/materias/${item.subjectId}`}>{item.name}</Link>
                  )}
                  description={(item) =>
                    `${item.done}/${item.activities} atividades · ${
                      item.remainingMinutes >= 60
                        ? `${Math.floor(item.remainingMinutes / 60)} h${item.remainingMinutes % 60 ? ` ${item.remainingMinutes % 60} min` : ''} restantes`
                        : `${item.remainingMinutes} min restantes`
                    }${item.unestimated > 0 ? ` · ${item.unestimated} sem estimativa` : ''}`
                  }
                />
              ) : (
                <EmptyState
                  title="Nenhuma matéria ainda"
                  description="Crie uma matéria para começar a planejar seu cronograma."
                  action={
                    <Button asChild>
                      <Link to="/estudos/materias/nova">Criar primeira matéria</Link>
                    </Button>
                  }
                />
              )}
            </Surface>
            {data.dueReviews > 0 && (
              <Surface>
                <div className="actions">
                  <h2>Revisões pendentes</h2>
                  <Button asChild variant="primary">
                    <Link to="/estudos/revisoes/hoje">Revisar hoje ({data.dueReviews})</Link>
                  </Button>
                  {data.deferredReviews ? (
                    <span className="field-help">{data.deferredReviews} adiada(s) pelo descanso</span>
                  ) : null}
                </div>
              </Surface>
            )}
            <StudyAgendaPanel
              agenda={data.agenda}
              warnings={data.scheduleWarnings}
              dueReviews={data.dueReviews}
              nextReviewAt={data.nextReviewAt}
            />
            {data.lastSession && (
              <Surface label="Onde parei">
                <h2>Onde parei</h2>
                <p>
                  {data.lastSession.subjectName}
                  {data.lastSession.topic ? ` · ${data.lastSession.topic}` : ''} ({data.lastSession.date})
                </p>
                <QuickStudyStart
                  variant="secondary"
                  label="Continuar de onde parei"
                  context={{
                    subjectId: data.lastSession.subjectId,
                    topic: data.lastSession.topic || undefined,
                  }}
                />
              </Surface>
            )}
            {data.plan && <StudyPlanPanel plan={data.plan} />}
            <StudySettingsPanel overview={data} refresh={read.refresh} />
          </>
        )}
      </EnvironmentBoundary>
    </>
  );
}
function Subjects() {
  const { state } = useApp(),
    { params, set } = useCollectionParams();
  const archived = params.get('archived') === '1';
  const items = (state?.subjects ?? []).filter((item) => Boolean(item.archivedAt) === archived);
  return (
    <>
      <PageTitle
        eyebrow="Estudos / Matérias"
        title="Matérias"
        actions={
          <Button asChild variant="primary">
            <Link to="/estudos/materias/nova">Nova matéria</Link>
          </Button>
        }
      />
      <Surface>
        <Button variant="text" onClick={() => set({ archived: archived ? null : '1' })}>
          {archived ? 'Ver disponíveis' : 'Ver arquivadas'}
        </Button>
        {items.length ? (
          <RecordList
            rows={items}
            rowKey={(item) => item.id}
            title={(item) => <Link to={`/estudos/materias/${item.id}`}>{item.name}</Link>}
            description={(item) => item.objective}
            context={(item) => (item.archivedAt ? 'Arquivada' : 'Disponível')}
          />
        ) : (
          <EmptyState
            title="Nenhuma matéria neste recorte"
            description="Crie uma matéria para organizar seu estudo."
          />
        )}
      </Surface>
    </>
  );
}
function SubjectDetail() {
  const { id } = useParams(),
    { state } = useApp();
  const subject = state?.subjects.find((item) => item.id === id);
  return subject ? (
    <>
      <PageTitle
        eyebrow="Estudos / Matéria"
        title={subject.name}
        description={subject.objective}
        actions={
          <>
            <QuickStudyStart
              label="Estudar esta matéria"
              context={{ subjectId: subject.id, topic: subject.name }}
            />
            <Button asChild>
              <Link to={`/estudos/materias/${id}/editar`}>Gerenciar matéria</Link>
            </Button>
          </>
        }
      />
      <SubjectSchedule subjectId={subject.id} />
      <Surface>
        <div className="actions">
          <Button asChild>
            <Link to={`/estudos/materiais?subjectId=${id}`}>Materiais</Link>
          </Button>
          <Button asChild>
            <Link to={`/estudos/curriculos?subjectId=${id}`}>Currículos</Link>
          </Button>
          <Button asChild>
            <Link to={`/estudos/sessoes?subjectId=${id}`}>Sessões registradas</Link>
          </Button>
          <Button asChild>
            <Link to={`/estudos/revisoes?subjectId=${id}`}>Revisões</Link>
          </Button>
        </div>
        <ul className="task-relations">
          {state!.subjectProjects
            .filter((item) => item.subjectId === id)
            .map((link) => (
              <li key={link.projectId}>
                <Link to={`/projetos/${link.projectId}`}>
                  {state!.projects.find((item) => item.id === link.projectId)?.name ??
                    'Consultar projeto'}
                </Link>
              </li>
            ))}
        </ul>
      </Surface>
    </>
  ) : (
    <EmptyState
      title="Matéria indisponível neste contexto"
      description="Consulte a lista de matérias para continuar."
    />
  );
}

const ACTIVITY_KINDS: Array<{ value: StudyActivityKind; label: string }> = [
  { value: 'lesson', label: 'Aula' },
  { value: 'reading', label: 'Leitura' },
  { value: 'exercise', label: 'Exercícios' },
  { value: 'review', label: 'Revisão' },
  { value: 'assessment', label: 'Avaliação' },
  { value: 'other', label: 'Outro' },
];

/** Cronograma da matéria: adiciona/agenda atividades e gera a tarefa vinculada. */
function SubjectSchedule({ subjectId }: { subjectId: string }) {
  const { scope, save } = useApp();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<StudyActivityKind>('lesson');
  const [date, setDate] = useState(today());
  const [time, setTime] = useState('');
  const [minutes, setMinutes] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  async function submit() {
    setError('');
    try {
      const seconds = minutes.trim() ? durationSeconds(minutes) : null;
      const ok = await save({
        type: 'studyActivity.schedule',
        scope,
        subjectId,
        activityId: null,
        title: title.trim(),
        kind,
        date,
        time: time.trim() || null,
        minutes: seconds !== null ? Math.round(seconds / 60) : null,
        notes: notes.trim(),
      } as Command);
      if (ok) {
        setTitle('');
        setTime('');
        setMinutes('');
        setNotes('');
      }
    } catch (reason) {
      setError(messageOf(reason));
    }
  }
  return (
    <Surface label="Cronograma da matéria">
      <div className="collection-heading">
        <h2>Cronograma</h2>
        <Button size="compact" variant="secondary" onClick={() => setOpen((v) => !v)}>
          {open ? 'Fechar' : 'Adicionar atividade'}
        </Button>
      </div>
      {open && (
        <div className="study-fields">
          <label>
            Título da atividade
            <TextField
              value={title}
              maxLength={200}
              placeholder="Ex.: Aula 1 — Operações básicas"
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <label>
            Tipo
            <SelectField
              aria-label="Tipo de atividade"
              value={kind}
              onValueChange={(value) => setKind(value as StudyActivityKind)}
              options={ACTIVITY_KINDS}
            />
          </label>
          <CivilField label="Data" value={date} onChange={setDate} />
          <label>
            Horário (opcional)
            <TextField
              value={time}
              placeholder="HH:MM"
              maxLength={5}
              onChange={(event) => setTime(event.target.value)}
            />
          </label>
          <label>
            Duração estimada (min)
            <TextField
              value={minutes}
              inputMode="numeric"
              placeholder="60"
              onChange={(event) => setMinutes(event.target.value)}
            />
          </label>
          <label>
            Observações (opcional)
            <TextField value={notes} maxLength={2000} onChange={(event) => setNotes(event.target.value)} />
          </label>
          <div className="actions">
            <Button variant="primary" disabled={!title.trim() || !date} onClick={submit}>
              Agendar e gerar tarefa
            </Button>
          </div>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
        </div>
      )}
      <StudyCollection<StudyBlock>
        collection="blocks"
        title="Atividades agendadas"
        filters={{ subjectId }}
        search={false}
      >
        {(items) => (
          <DataGrid
            caption="Cronograma da matéria"
            rows={items}
            rowKey={(item) => item.id}
            columns={[
              { key: 'date', label: 'Data', mono: true, render: (item) => item.date },
              {
                key: 'time',
                label: 'Início',
                mono: true,
                render: (item) => item.time ?? 'Sem horário',
              },
              {
                key: 'duration',
                label: 'Min',
                mono: true,
                align: 'end',
                render: (item) => item.plannedMinutes ?? '—',
              },
              {
                key: 'contents',
                label: 'Conteúdo',
                render: (item) => (
                  <Link to={`/estudos/curriculos/${item.curriculumId}`}>
                    {item.activityIds.length} atividade(s)
                  </Link>
                ),
              },
              {
                key: 'start',
                label: 'Sessão',
                render: (item) =>
                  item.status === 'planned' ? (
                    <QuickStudyStart
                      variant="secondary"
                      size="compact"
                      label="Estudar esta atividade"
                      context={{ subjectId, blockId: item.id }}
                    />
                  ) : (
                    'Indisponível'
                  ),
              },
            ]}
          />
        )}
      </StudyCollection>
    </Surface>
  );
}
function Programs() {
  const { state } = useApp(),
    { params, set } = useCollectionParams();
  const archived = params.get('archived') === '1',
    items = (state?.studyPrograms ?? []).filter((item) => Boolean(item.archivedAt) === archived);
  return (
    <>
      <PageTitle
        eyebrow="Estudos / Planejamento"
        title="Programas de prática"
        actions={
          <Button asChild variant="primary">
            <Link to="/estudos/programas/novo">Novo programa</Link>
          </Button>
        }
      />
      <Surface>
        <Button variant="text" onClick={() => set({ archived: archived ? null : '1' })}>
          {archived ? 'Ver disponíveis' : 'Ver arquivados'}
        </Button>
        {items.length ? (
          <RecordList
            rows={items}
            rowKey={(item) => item.id}
            title={(item) => <Link to={`/estudos/programas/${item.id}`}>{item.title}</Link>}
            description={(item) => (
              <>
                {item.goal}
                {item.generationIssue && <p className="field-help">{item.generationIssue}</p>}
              </>
            )}
            context={(item) => (
              <>
                {item.status === 'active'
                  ? 'Ativo'
                  : item.status === 'paused'
                    ? 'Pausado'
                    : 'Encerrado'}
                <br />
                {item.nextDate ?? 'Sem próxima ocorrência'}
              </>
            )}
          />
        ) : (
          <EmptyState
            title="Nenhum programa neste recorte"
            description="Crie um programa para organizar práticas recorrentes."
          />
        )}
      </Surface>
    </>
  );
}
function Materials() {
  return (
    <>
      <PageTitle
        eyebrow="Estudos / Materiais"
        title="Fontes para aprender"
        description="O contexto de estudo aponta para a mesma fonte da Biblioteca."
      />
      <StudyCollection<StudyMaterial>
        collection="materials"
        title="Materiais"
        actions={
          <Button asChild variant="primary">
            <Link to="/estudos/materiais/novo">Vincular material</Link>
          </Button>
        }
      >
        {(items) => (
          <RecordList
            rows={items}
            rowKey={(item) => item.id}
            title={(item) => (
              <Link to={`/estudos/materiais/${item.id}`}>{item.referenceTitle}</Link>
            )}
            description={(item) => [item.course, item.module].filter(Boolean).join(' · ')}
            context={(item) => (
              <>
                {item.pages.length ? `p. ${item.pages.join(', ')}` : 'Páginas não informadas'}{' '}
                {!item.archivedAt && (
                  <QuickStudyStart
                    variant="secondary"
                    label="Estudar este material"
                    context={{
                      subjectId: item.subjectId,
                      referenceId: item.referenceId,
                      topic: item.module || item.course || item.referenceTitle,
                    }}
                  />
                )}
              </>
            )}
          />
        )}
      </StudyCollection>
    </>
  );
}
function MaterialEditor() {
  const { id } = useParams(),
    { scope, pending } = useApp();
  const read = useEnvironmentRead<StudyMaterial>(id ? studyPath(`materials/${id}`, scope) : null),
    item = read.data;
  const recovery = pending?.request.command;
  const input = (value: StudyMaterial) => ({
    subjectId: value.subjectId,
    referenceId: value.referenceId,
    course: value.course,
    module: value.module,
    pagesText: value.pages.join(', '),
  });
  const initial = item
    ? input(item)
    : { subjectId: '', referenceId: '', course: '', module: '', pagesText: '' };
  const recovering =
    (recovery?.type === 'studyMaterial.create' && !id) ||
    (recovery?.type === 'studyMaterial.update' && recovery.id === id)
      ? recovery
      : null;
  return (
    <>
      <PageTitle
        eyebrow="Estudos / Material"
        title={item ? 'Contexto do material' : 'Vincular material à matéria'}
        actions={
          item && !item.archivedAt ? (
            <QuickStudyStart
              label="Estudar este material"
              context={{
                subjectId: item.subjectId,
                referenceId: item.referenceId,
                topic: item.module || item.course || item.referenceTitle,
              }}
            />
          ) : undefined
        }
      />
      <EnvironmentBoundary data={!id || item} error={read.error} refresh={read.refresh}>
        {(!id || item) && (
          <EnvironmentEditor
            key={id ?? 'new'}
            initial={initial}
            current={initial}
            version={item?.version ?? 0}
            recovery={
              recovering
                ? {
                    subjectId: recovering.subjectId,
                    referenceId: recovering.referenceId,
                    course: recovering.course,
                    module: recovering.module,
                    pagesText: recovering.pages.join(', '),
                  }
                : undefined
            }
            recoveryVersion={
              recovering?.type === 'studyMaterial.update' ? recovering.expectedVersion : undefined
            }
            locked={Boolean(item?.archivedAt)}
            destination={(result) => `/estudos/materiais/${result}`}
            command={(draft, expectedVersion) =>
              ({
                type: id ? 'studyMaterial.update' : 'studyMaterial.create',
                scope,
                ...(id ? { id, expectedVersion } : {}),
                subjectId: draft.subjectId,
                referenceId: draft.referenceId,
                course: draft.course,
                module: draft.module,
                pages: pagesFrom(draft.pagesText),
              }) as import('@imperador/contracts').Command
            }
            preview={(draft) => (
              <p>
                {draft.course} · {draft.module} · {draft.pagesText || 'Sem páginas'}
              </p>
            )}
          >
            {(draft, setDraft) => (
              <>
                <SubjectField
                  disabled={Boolean(id)}
                  value={draft.subjectId}
                  onChange={(subjectId) => setDraft({ ...draft, subjectId })}
                />
                <ReferenceField
                  disabled={Boolean(id)}
                  required
                  value={draft.referenceId || null}
                  onChange={(referenceId) => setDraft({ ...draft, referenceId: referenceId ?? '' })}
                />
                <Disclosure label="Curso, módulo e páginas">
                  <div className="study-fields">
                    <label>
                      Curso
                      <TextField
                        value={draft.course}
                        maxLength={140}
                        onChange={(event) => setDraft({ ...draft, course: event.target.value })}
                      />
                    </label>
                    <label>
                      Módulo
                      <TextField
                        value={draft.module}
                        maxLength={140}
                        onChange={(event) => setDraft({ ...draft, module: event.target.value })}
                      />
                    </label>
                    <label>
                      Páginas
                      <TextField
                        value={draft.pagesText}
                        placeholder="Ex.: 12, 13, 14"
                        onChange={(event) => setDraft({ ...draft, pagesText: event.target.value })}
                      />
                    </label>
                  </div>
                </Disclosure>
              </>
            )}
          </EnvironmentEditor>
        )}
      </EnvironmentBoundary>
      {item && (
        <Surface>
          <SourceLink id={item.referenceId} />
          <MutationButton
            label={item.archivedAt ? 'Restaurar material' : 'Arquivar material'}
            description="A fonte original e os registros de estudo serão preservados."
            command={{
              type: item.archivedAt ? 'studyMaterial.restore' : 'studyMaterial.archive',
              scope,
              id: item.id,
              expectedVersion: item.version,
            }}
          />
        </Surface>
      )}
    </>
  );
}
function Schedule() {
  const [draft, setDraft] = useState({ from: today(), to: '' });
  const [range, setRange] = useState(draft);
  return (
    <>
      <PageTitle
        eyebrow="Estudos / Planejamento"
        title="Cronograma"
        description="Blocos reservados, com duração planejada separada do tempo registrado."
      />
      <Surface>
        <div className="study-inline-fields">
          <CivilField
            label="A partir de"
            value={draft.from}
            onChange={(value) => setDraft({ ...draft, from: value })}
          />
          <CivilField
            required={false}
            label="Até"
            value={draft.to}
            onChange={(value) => setDraft({ ...draft, to: value })}
          />
        </div>
        <div className="actions">
          <Button onClick={() => setRange(draft)}>Consultar período</Button>
        </div>
      </Surface>
      <StudyCollection<StudyBlock>
        collection="blocks"
        title="Blocos de estudo"
        key={`${range.from}:${range.to}`}
        filters={{ from: range.from, to: range.to }}
        search={false}
      >
        {(items) => (
          <DataGrid
            caption="Planejamento de estudo"
            rows={items}
            rowKey={(item) => item.id}
            columns={[
              { key: 'date', label: 'Data', mono: true, render: (item) => item.date },
              {
                key: 'time',
                label: 'Início',
                mono: true,
                render: (item) => item.time ?? 'Sem horário',
              },
              {
                key: 'duration',
                label: 'Minutos',
                mono: true,
                align: 'end',
                render: (item) => item.plannedMinutes ?? 'Não estimado',
              },
              {
                key: 'contents',
                label: 'Conteúdo',
                render: (item) => (
                  <Link to={`/estudos/curriculos/${item.curriculumId}`}>
                    {item.activityIds.length} atividade(s)
                  </Link>
                ),
              },
              {
                key: 'status',
                label: 'Estado',
                render: (item) => (item.status === 'planned' ? 'Planejado' : 'Cancelado'),
              },
              {
                key: 'start',
                label: 'Sessão',
                render: (item) =>
                  item.status === 'planned' ? (
                    <QuickStudyStart
                      variant="secondary"
                      size="compact"
                      label="Estudar este bloco"
                      context={{ subjectId: item.subjectId, blockId: item.id }}
                    />
                  ) : (
                    'Indisponível'
                  ),
              },
            ]}
          />
        )}
      </StudyCollection>
    </>
  );
}
function ActivityRedirect() {
  const { id } = useParams(),
    { scope } = useApp();
  const read = useEnvironmentRead<CurriculumActivity>(studyPath(`activities/${id}`, scope));
  return (
    <EnvironmentBoundary data={read.data} error={read.error} refresh={read.refresh}>
      {read.data && <Navigate replace to={`/estudos/curriculos/${read.data.curriculumId}`} />}
    </EnvironmentBoundary>
  );
}
