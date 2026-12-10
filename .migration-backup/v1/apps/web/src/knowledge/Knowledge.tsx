import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
} from 'react-router-dom';
import type {
  KnowledgeEntry,
  KnowledgeList,
  KnowledgeDetailsInput,
  KnowledgeDocumentState,
  KnowledgeSyncPackage,
  KnowledgeSyncPreview,
  KnowledgeSyncDecision,
  KnowledgeStudyLinks,
  ReferenceInput,
} from '@imperador/contracts';
import { parseKnowledgeSyncPackage } from '@imperador/domain';
import {
  Button,
  CheckboxField,
  DialogModal,
  Disclosure,
  FileField,
  SelectField,
  TextAreaField,
  TextField,
} from '@imperador/interface-engine/controls';
import {
  DataGrid,
  EmptyState,
  SectionHeader,
  Surface,
} from '@imperador/interface-engine/primitives';
import { ListReader, RecordList } from '@imperador/interface-engine/RecordList';
import { useApp } from '../state';
import { dateTime, PageTitle, useDraftGuard } from '../ui';
import {
  CollectionSearch,
  CollectionPages,
  EnvironmentBoundary,
  EnvironmentNav,
  useCollectionParams,
  useEnvironmentRead,
} from './shared';
import { EnvironmentEditor } from '../EnvironmentEditor';
import {
  locateReaderPoint,
  readerParagraphs,
  readingMethodLabel,
  visibleReaderOffset,
} from './reading';
import { ReferenceFields, initialReference } from '../ProjectResourceFields';
import { messageOf, request } from '../api';
import { civilToday } from '../settings/preferences';
import { SourceFiles } from './LibraryFiles';
import { SourceNotes, SourceQuickCapture } from './KnowledgeNotes';
import { useReadingAutosave } from './useReadingAutosave';
import './knowledge.css';

const documentLabels: Record<KnowledgeDocumentState, string> = {
  prepared: 'Preparado',
  sent: 'Enviado',
  received: 'Recebido',
  accepted: 'Aceito',
  rejected: 'Rejeitado',
};
const nav = [
  { label: 'Biblioteca', path: '/conhecimento/biblioteca', matches: ['/conhecimento/biblioteca/'] },
  { label: 'Documentos', path: '/conhecimento/documentos', matches: ['/conhecimento/documentos/'] },
  { label: 'Revisão de fontes', path: '/conhecimento/revisao' },
  { label: 'Atualizar fontes', path: '/conhecimento/atualizacoes' },
];
export function KnowledgeRoutes() {
  const { pathname } = useLocation();
  return (
    <>
      <EnvironmentNav label="Módulos de Conhecimento" items={nav} path={pathname} />
      <Routes>
        <Route index element={<Navigate to="biblioteca" replace />} />
        <Route path="biblioteca" element={<Library />} />
        <Route path="biblioteca/:id" element={<Library />} />
        <Route path="documentos" element={<Library documents />} />
        <Route path="documentos/:id" element={<Library documents />} />
        <Route path="revisao" element={<Library reviewing />} />
        <Route path="revisao/:id" element={<Library reviewing />} />
        <Route path="nova" element={<SourceEditor />} />
        <Route path="documentos/novo" element={<SourceEditor document />} />
        <Route path="biblioteca/:id/editar" element={<SourceEditor />} />
        <Route path="biblioteca/:id/documento" element={<DocumentEditor />} />
        <Route path="atualizacoes" element={<SourceSync />} />
      </Routes>
    </>
  );
}
function Library({
  documents = false,
  reviewing = false,
}: {
  documents?: boolean;
  reviewing?: boolean;
}) {
  const { id } = useParams(),
    { scope, state } = useApp();
  const { params, set, page, pageSize } = useCollectionParams();
  const base = documents
    ? '/conhecimento/documentos'
    : reviewing
      ? '/conhecimento/revisao'
      : '/conhecimento/biblioteca';
  const location = useLocation();
  const query = new URLSearchParams({
    scope,
    q: params.get('q') ?? '',
    status: reviewing ? 'review' : (params.get('status') ?? 'active'),
    kind: documents ? 'document' : 'all',
    course: params.get('course') ?? '',
    module: params.get('module') ?? '',
    tag: params.get('tag') ?? '',
    page: String(page),
    pageSize: String(pageSize),
  });
  if (params.get('projectId')) query.set('projectId', params.get('projectId')!);
  const read = useEnvironmentRead<KnowledgeList>(`/api/v1/knowledge?${query}`);
  const title = documents ? 'Documentos' : reviewing ? 'Revisão de fontes' : 'Biblioteca';
  useEffect(() => {
    const target = location.state?.focusReference;
    if (id || typeof target !== 'string' || !read.data) return;
    const frame = requestAnimationFrame(() =>
      document.querySelector<HTMLElement>(`[data-reference-id="${CSS.escape(target)}"]`)?.focus(),
    );
    return () => cancelAnimationFrame(frame);
  }, [id, Boolean(read.data), location.state]);
  const facets = read.data?.facets;
  const list = (
    <Surface padding="none">
      <div className="knowledge-toolbar">
        <SectionHeader
          title={title}
          actions={
            <Button asChild size="compact" variant="primary">
              <Link to={documents ? '/conhecimento/documentos/novo' : '/conhecimento/nova'}>
                {documents ? 'Novo documento' : 'Nova referência'}
              </Link>
            </Button>
          }
        />
        <CollectionSearch
          label="Buscar nas fontes"
          value={params.get('q') ?? ''}
          onSearch={(q) => set({ q, page: 1 })}
        />
        {!documents && !reviewing && (
          <Disclosure label="Captura rápida">
            <SourceQuickCapture onDone={read.refresh} />
          </Disclosure>
        )}
        <Disclosure label="Filtros da biblioteca">
          <div className="environment-filter-grid">
            {!reviewing && (
              <label>
                Estado
                <SelectField
                  aria-label="Estado das fontes"
                  value={params.get('status') ?? 'active'}
                  onValueChange={(status) => set({ status, page: 1 })}
                  options={[
                    { value: 'active', label: 'Disponíveis' },
                    { value: 'archived', label: 'Arquivadas' },
                    { value: 'review', label: 'Revisar' },
                    { value: 'all', label: 'Todas' },
                  ]}
                />
              </label>
            )}
            {(['course', 'module', 'tag'] as const).map((field) => (
              <label key={field}>
                {field === 'course' ? 'Curso' : field === 'module' ? 'Módulo' : 'Marcador'}
                <SelectField
                  aria-label={
                    field === 'course'
                      ? 'Curso da fonte'
                      : field === 'module'
                        ? 'Módulo da fonte'
                        : 'Marcador da fonte'
                  }
                  value={params.get(field) || 'all'}
                  onValueChange={(value) =>
                    set({ [field]: value === 'all' ? null : value, page: 1 })
                  }
                  options={[
                    { value: 'all', label: 'Todos' },
                    ...(
                      facets?.[
                        field === 'course' ? 'courses' : field === 'module' ? 'modules' : 'tags'
                      ] ?? []
                    ).map((item) => ({
                      value: item.value,
                      label: `${item.value} · ${item.count}`,
                    })),
                  ]}
                />
              </label>
            ))}
            <label>
              Projeto
              <SelectField
                aria-label="Projeto das fontes"
                value={params.get('projectId') || 'all'}
                onValueChange={(value) =>
                  set({ projectId: value === 'all' ? null : value, page: 1 })
                }
                options={[
                  { value: 'all', label: 'Todos' },
                  ...(state?.projects ?? []).map((project) => ({
                    value: project.id,
                    label: project.name,
                  })),
                ]}
              />
            </label>
          </div>
          <Button
            variant="text"
            size="compact"
            onClick={() =>
              set({
                q: null,
                status: null,
                course: null,
                module: null,
                tag: null,
                projectId: null,
                page: 1,
              })
            }
          >
            Limpar filtros
          </Button>
        </Disclosure>
      </div>
      <EnvironmentBoundary data={read.data} error={read.error} refresh={read.refresh}>
        {read.data && (
          <>
            {read.data.items.length ? (
              <RecordList
                rows={read.data.items}
                rowKey={(source) => source.id}
                currentId={id}
                title={(source) => (
                  <Link data-reference-id={source.id} to={`${base}/${source.id}?${params}`}>
                    {source.title}
                  </Link>
                )}
                description={(source) => (
                  <>
                    {source.provenance || source.locator}
                    <br />
                    {source.linkCount} vínculo(s){source.course && ` · ${source.course}`}
                  </>
                )}
                context={(source) =>
                  source.archivedAt ? (
                    'Arquivada'
                  ) : source.document ? (
                    <>
                      {documentLabels[source.document.state]}
                      {source.expired && (
                        <>
                          <br />
                          Validade vencida
                        </>
                      )}
                    </>
                  ) : source.reviewState === 'needs-review' ? (
                    'Revisar'
                  ) : (
                    'Referência'
                  )
                }
              />
            ) : (
              <div className="knowledge-toolbar">
                {/* G3 (auditoria 26–28): vazio inicial × filtro sem resultado × fila de revisão vazia, com CTA. */}
                {['q', 'status', 'course', 'module', 'tag', 'projectId'].some((key) => params.get(key)) ? (
                  <EmptyState
                    title={documents ? 'Nenhum documento neste recorte' : 'Nenhuma fonte neste recorte'}
                    description="Os filtros ou a busca não encontraram registros. Ajuste-os para ver tudo de novo."
                    action={
                      <Button
                        size="compact"
                        onClick={() => set({ q: null, status: null, course: null, module: null, tag: null, projectId: null, page: 1 })}
                      >
                        Limpar filtros
                      </Button>
                    }
                  />
                ) : reviewing ? (
                  <EmptyState
                    title="Nenhuma fonte aguardando revisão"
                    description="A fila mostra fontes marcadas como “revisar” ou com documento vencido. Biblioteca com fontes e fila vazia significa que tudo está conferido."
                    action={
                      <Button asChild size="compact">
                        <Link to="/conhecimento/biblioteca">Abrir a Biblioteca</Link>
                      </Button>
                    }
                  />
                ) : (
                  <EmptyState
                    title={documents ? 'Nenhum documento cadastrado' : 'Adicione sua primeira referência'}
                    description={
                      documents
                        ? 'Registre um documento com estado declarado (preparado, enviado, recebido…) e evidência; depois anexe o arquivo na própria fonte.'
                        : 'Uma referência pode ser um endereço (URL) ou um texto seu. Depois você pode anexar PDF, texto ou imagem a ela.'
                    }
                    action={
                      <Button asChild size="compact" variant="primary">
                        <Link to={documents ? '/conhecimento/documentos/novo' : '/conhecimento/nova'}>
                          {documents ? 'Novo documento' : 'Nova referência'}
                        </Link>
                      </Button>
                    }
                  />
                )}
              </div>
            )}
            {read.data.total > 0 && (
              <div className="knowledge-toolbar">
                <CollectionPages
                  page={read.data.page}
                  pageSize={read.data.pageSize}
                  total={read.data.total}
                  onPage={(value) => set({ page: value })}
                  onSize={(value) => set({ pageSize: value, page: 1 })}
                />
              </div>
            )}
          </>
        )}
      </EnvironmentBoundary>
    </Surface>
  );
  return (
    <>
      <PageTitle
        eyebrow="Imperador / Conhecimento"
        title={title}
        description="Fontes e evidências, com origem e vínculos preservados."
      />
      <ListReader
        list={list}
        reader={id ? <SourceReader key={id} id={id} back={`${base}?${params}`} /> : undefined}
      />
    </>
  );
}
function SourceReader({ id, back }: { id: string; back: string }) {
  const { scope, state, save, busy, pending, blocked } = useApp();
  const read = useEnvironmentRead<KnowledgeEntry>(`/api/v1/knowledge/${id}?scope=${scope}`);
  const [error, setError] = useState(''),
    [action, setAction] = useState<'archive' | 'restore' | null>(null);
  const blockedOnEntry = blocked({ type: 'knowledge.reading', scope, referenceId: id });
  const contentRef = useRef<HTMLElement>(null),
    toolbarRef = useRef<HTMLDivElement>(null),
    markRef = useRef<HTMLSpanElement>(null),
    resumedRef = useRef(false);
  const [mark, setMark] = useState<{ index: number; utf16: number } | null>(null);
  const entry = read.data,
    body = entry?.details.body || entry?.reference.excerpt || '';
  const paragraphs = useMemo(() => readerParagraphs(body), [body]);
  const resumeMethod = entry?.reading.updatedAt ? entry.readingResume.method : 'none';
  // BIB-02: o ponto de leitura é guardado automaticamente (sem refrescar a tela a cada gravação).
  useReadingAutosave(entry, scope, contentRef, toolbarRef, Boolean(body) && !entry?.reference.archivedAt && !pending, read.refresh);
  useEffect(() => {
    if (!mark) return;
    markRef.current?.scrollIntoView({ block: 'center' });
    contentRef.current
      ?.querySelector<HTMLElement>(`[data-reading-index="${mark.index}"]`)
      ?.focus({ preventScroll: true });
  }, [mark]);
  useEffect(() => {
    // Ao abrir a fonte, volta uma vez ao ponto guardado.
    if (!entry || resumedRef.current || resumeMethod === 'none' || !paragraphs.length) return;
    resumedRef.current = true;
    setMark(locateReaderPoint(paragraphs, entry.readingResume.offset));
  }, [entry, paragraphs, resumeMethod]);
  async function mutate(kind: 'archive' | 'restore' | 'review' | 'reading') {
    if (!entry) return;
    setError('');
    try {
      const point = contentRef.current
        ? visibleReaderOffset(contentRef.current, toolbarRef.current)
        : 0;
      const result = await save(
        kind === 'reading'
          ? {
              type: 'knowledge.reading',
              scope,
              referenceId: id,
              expectedReadingVersion: entry.reading.version,
              contentHash: entry.contentHash,
              offset: point,
            }
          : kind === 'review'
            ? {
                type: 'knowledge.review',
                scope,
                referenceId: id,
                expectedVersion: entry.reference.version,
              }
            : {
                type: `reference.${kind}`,
                scope,
                referenceId: id,
                expectedVersion: entry.reference.version,
              },
      );
      if (result) {
        setAction(null);
        if (kind === 'reading') setMark(null);
        read.refresh();
      }
    } catch (reason) {
      setError(messageOf(reason));
      setAction(null);
    }
  }
  function resume() {
    if (!entry || resumeMethod === 'none') return;
    const point = locateReaderPoint(paragraphs, entry.readingResume.offset);
    // Novo objeto força o efeito mesmo quando o ponto não mudou.
    setMark(point ? { ...point } : null);
  }
  const targetLink = (type: string, targetId: string) => {
    const record =
      type === 'project'
        ? state?.projects.find((item) => item.id === targetId)
        : type === 'task'
          ? state?.tasks.find((item) => item.id === targetId)
          : type === 'milestone'
            ? state?.milestones.find((item) => item.id === targetId)
            : type === 'subject'
              ? state?.subjects.find((item) => item.id === targetId)
              : state?.studyPrograms.find((item) => item.id === targetId);
    const path =
      type === 'project'
        ? 'projetos'
        : type === 'task'
          ? 'tarefas'
          : type === 'milestone'
            ? 'marcos'
            : type === 'subject'
              ? 'estudos/materias'
              : 'estudos/programas';
    return record ? (
      <Link to={`/${path}/${targetId}`}>{'name' in record ? record.name : record.title}</Link>
    ) : (
      <span>Vínculo indisponível neste contexto</span>
    );
  };
  return (
    <EnvironmentBoundary data={read.data} error={read.error} refresh={read.refresh}>
      {entry && (
        <Surface>
          <div className="knowledge-reader-toolbar" ref={toolbarRef}>
            <Button asChild size="compact" variant="text">
              <Link to={back} state={{ focusReference: id }}>
                Voltar à lista
              </Link>
            </Button>
            <Button
              size="compact"
              disabled={blockedOnEntry || !body}
              onClick={() => void mutate('reading')}
            >
              Guardar ponto de leitura
            </Button>
            {resumeMethod !== 'none' && (
              <Button size="compact" variant="text" onClick={resume}>
                {readingMethodLabel[resumeMethod]}
              </Button>
            )}
          </div>
          <SectionHeader
            title={entry.reference.title}
            description={entry.reference.provenance || entry.reference.locator}
          />
          <div className="actions">
            <span className="status">
              {entry.reference.archivedAt
                ? 'Arquivada'
                : entry.details.reviewState === 'needs-review'
                  ? 'Revisar fonte'
                  : 'Disponível'}
            </span>
            {entry.details.document && (
              <span className="status">
                {documentLabels[entry.details.document.state]} · declarado
              </span>
            )}
          </div>
          {entry.reading.updatedAt && (
            <p className="field-help knowledge-reading-point">
              Ponto guardado em {dateTime(entry.reading.updatedAt)}
              {entry.reading.percentBasis !== null &&
                ` · ${String(Math.round(entry.reading.percentBasis / 10) / 10).replace('.', ',')}% do texto`}
              {entry.reading.excerpt && ` · “${entry.reading.excerpt.slice(0, 80)}…”`}
              {!entry.readingCurrent &&
                (resumeMethod === 'excerpt'
                  ? ' · O texto mudou; o trecho guardado foi reencontrado.'
                  : resumeMethod === 'percent'
                    ? ' · O texto mudou e o trecho não foi reencontrado; a retomada usa a posição aproximada.'
                    : ' · O texto mudou desde seu último ponto de leitura.')}
            </p>
          )}
          <article ref={contentRef} className="knowledge-body" aria-label="Conteúdo da fonte">
            {paragraphs.length ? (
              paragraphs.map((paragraph) => (
                <p
                  key={paragraph.index}
                  data-reading-offset={paragraph.offset}
                  data-reading-index={paragraph.index}
                  tabIndex={-1}
                >
                  {mark?.index === paragraph.index ? (
                    <>
                      {paragraph.text.slice(0, mark.utf16)}
                      <span ref={markRef} className="knowledge-resume-point" aria-hidden="true" />
                      {paragraph.text.slice(mark.utf16)}
                    </>
                  ) : (
                    paragraph.text
                  )}
                </p>
              ))
            ) : (
              <p className="field-help">Nenhum texto foi guardado nesta referência.</p>
            )}
          </article>
          {entry.reference.kind === 'url' && (
            <Button asChild variant="text" size="compact">
              <a href={entry.reference.locator} target="_blank" rel="noopener noreferrer">
                Abrir fonte original
              </a>
            </Button>
          )}
          <Disclosure label="Origem, vínculos e uso pela Atena">
            <dl className="management-values">
              <dt>Referência</dt>
              <dd className="prose">{entry.reference.locator}</dd>
              <dt>Proveniência</dt>
              <dd>{entry.reference.provenance || 'Não informada'}</dd>
              <dt>Uso pela Atena</dt>
              <dd>
                {entry.reference.atenaAllowed ? 'Conteúdo autorizado' : 'Conteúdo não autorizado'}
              </dd>
              <dt>Atualização</dt>
              <dd className="mono">{dateTime(entry.reference.updatedAt)}</dd>
            </dl>
            <ul className="task-relations">
              {entry.links.map((link) => (
                <li key={link.id}>{targetLink(link.targetType, link.targetId)}</li>
              ))}
            </ul>
            <Button asChild size="compact" variant="text">
              <Link to={`/referencias/${id}`}>Gerenciar vínculos</Link>
            </Button>
          </Disclosure>
          <Disclosure label="Anotações, conexões e compartilhamento">
            <SourceNotes entry={entry} refresh={read.refresh} />
          </Disclosure>
          <Disclosure label="Arquivos privados (PDF, texto, imagem)">
            <SourceFiles referenceId={id} archived={Boolean(entry.reference.archivedAt)} />
          </Disclosure>
          {entry.studyLinkTotal > 0 && (
            <Disclosure label={`Usada em Estudos (${entry.studyLinkTotal})`}>
              <SourceStudyLinks id={id} />
            </Disclosure>
          )}
          {entry.details.document && (
            <Disclosure label="Estado e histórico do documento">
              <p>{documentLabels[entry.details.document.state]} · declaração com evidência.</p>
              <p className="prose">
                {entry.details.document.evidence || 'Preparado, sem envio declarado.'}
              </p>
              <p className="field-help">
                Validade: {entry.details.document.validUntil || 'Não informada'}
              </p>
              {entry.details.document.validUntil &&
                entry.details.document.validUntil <
                  civilToday() && <p className="field-help">A validade informada já terminou.</p>}
              <ol className="activity-list">
                {entry.documentHistory.map((item) => (
                  <li key={item.id}>
                    <strong>{documentLabels[item.state]}</strong>
                    <p className="prose">{item.evidence}</p>
                    <time className="mono">{dateTime(item.recordedAt)}</time>
                  </li>
                ))}
              </ol>
            </Disclosure>
          )}
          <Disclosure label="Manutenção da fonte">
            <div className="actions">
              <Button asChild size="compact" disabled={Boolean(entry.reference.archivedAt)}>
                <Link to={`/conhecimento/biblioteca/${id}/editar`}>Editar fonte</Link>
              </Button>
              <Button asChild size="compact" disabled={Boolean(entry.reference.archivedAt)}>
                <Link to={`/conhecimento/biblioteca/${id}/documento`}>
                  {entry.details.document ? 'Registrar estado documental' : 'Tratar como documento'}
                </Link>
              </Button>
              <Button
                size="compact"
                disabled={blockedOnEntry || Boolean(entry.reference.archivedAt)}
                onClick={() => void mutate('review')}
              >
                Marcar fonte revisada
              </Button>
              <Button
                size="compact"
                variant="text"
                disabled={blockedOnEntry}
                onClick={() => setAction(entry.reference.archivedAt ? 'restore' : 'archive')}
              >
                {entry.reference.archivedAt ? 'Restaurar fonte' : 'Arquivar fonte'}
              </Button>
            </div>
          </Disclosure>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <DialogModal
            open={Boolean(action)}
            onOpenChange={(open) => {
              if (!open) setAction(null);
            }}
            title={action === 'archive' ? 'Arquivar esta fonte?' : 'Restaurar esta fonte?'}
            description="O conteúdo e os vínculos existentes serão preservados."
          >
            <div className="actions">
              <Button onClick={() => setAction(null)}>Cancelar</Button>
              <Button
                variant="primary"
                disabled={blockedOnEntry}
                onClick={() => action && void mutate(action)}
              >
                Confirmar
              </Button>
            </div>
          </DialogModal>
        </Surface>
      )}
    </EnvironmentBoundary>
  );
}
function SourceStudyLinks({ id }: { id: string }) {
  const { scope } = useApp();
  const [page, setPage] = useState(1);
  const read = useEnvironmentRead<KnowledgeStudyLinks>(
    `/api/v1/knowledge/${id}/study-links?scope=${scope}&page=${page}&pageSize=25`,
  );
  const paths = {
    material: 'materiais',
    curriculum: 'curriculos',
    activity: 'atividades',
    session: 'sessoes',
    evaluation: 'avaliacoes',
    review: 'revisoes',
  };
  return (
    <EnvironmentBoundary data={read.data} error={read.error} refresh={read.refresh}>
      {read.data && (
        <>
          <ul className="task-relations">
            {read.data.items.map((item) => (
              <li key={`${item.kind}:${item.id}`}>
                <Link to={`/estudos/${paths[item.kind]}/${item.id}`}>{item.title}</Link>
                <span className="field-help">{item.archivedAt ? 'Arquivado' : 'Disponível'}</span>
              </li>
            ))}
          </ul>
          <CollectionPages
            page={read.data.page}
            pageSize={25}
            total={read.data.total}
            onPage={setPage}
          />
        </>
      )}
    </EnvironmentBoundary>
  );
}
type SourceDraft = ReferenceInput & Omit<KnowledgeDetailsInput, 'tags'> & { tagText: string };
const initialDetails: KnowledgeDetailsInput = {
  body: '',
  course: '',
  module: '',
  tags: [],
  reviewState: 'current',
};
const sourceDraft = (reference: ReferenceInput, details: KnowledgeDetailsInput): SourceDraft => ({
  title: reference.title,
  kind: reference.kind,
  locator: reference.locator,
  excerpt: reference.excerpt,
  provenance: reference.provenance,
  atenaAllowed: reference.atenaAllowed,
  body: details.body,
  course: details.course,
  module: details.module,
  reviewState: details.reviewState,
  tagText: details.tags.join(', '),
});
function sourceParts(draft: SourceDraft) {
  const { body, course, module, reviewState, tagText, ...reference } = draft;
  return {
    reference,
    details: {
      body,
      course,
      module,
      reviewState,
      tags: tagText
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean),
    },
  };
}
/** BIB-05: cola um endereço e sugere título/trecho/procedência; nada é gravado até salvar a fonte. */
function SourceUrlCapture({ draft, onSuggest }: { draft: SourceDraft; onSuggest: (value: Partial<SourceDraft>) => void }) {
  const { scope, session } = useApp();
  const [address, setAddress] = useState('');
  const [message, setMessage] = useState('');
  const [working, setWorking] = useState(false);
  async function suggest() {
    if (!session || !address.trim()) return;
    setWorking(true);
    setMessage('');
    try {
      const result = await request<{ url: string; title: string; excerpt: string; provenance: string; fetched: boolean }>(
        `/api/v1/knowledge/capture?scope=${scope}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrfToken },
          body: JSON.stringify({ url: address.trim() }),
        },
        20000,
      );
      onSuggest({
        locator: result.url,
        title: draft.title || result.title,
        excerpt: draft.excerpt || result.excerpt,
        provenance: draft.provenance || result.provenance,
      });
      setMessage(
        result.fetched
          ? 'Dados sugeridos a partir da página. Confira antes de salvar.'
          : 'Endereço registrado; não foi possível ler a página. Complete os dados se quiser.',
      );
    } catch (reason) {
      setMessage(messageOf(reason));
    } finally {
      setWorking(false);
    }
  }
  return (
    <>
      <label htmlFor="knowledge-capture-url">Colar endereço (opcional)</label>
      <TextField
        id="knowledge-capture-url"
        value={address}
        maxLength={2000}
        placeholder="https://..."
        onChange={(event) => setAddress(event.target.value)}
      />
      <div className="form-actions">
        <Button size="compact" disabled={working || !address.trim()} onClick={() => void suggest()}>
          Sugerir dados
        </Button>
      </div>
      {message && (
        <p className="field-help" role="status">
          {message}
        </p>
      )}
    </>
  );
}
function SourceEditor({ document = false }: { document?: boolean }) {
  const { id } = useParams(),
    { scope, pending } = useApp();
  const read = useEnvironmentRead<KnowledgeEntry>(
    id ? `/api/v1/knowledge/${id}?scope=${scope}` : null,
  );
  const command = pending?.request.command;
  const recovery =
    (command?.type === 'knowledge.create' && !id) ||
    (command?.type === 'knowledge.configure' && command.referenceId === id)
      ? command
      : null;
  const data = read.data;
  const initial = data
    ? sourceDraft(data.reference, data.details)
    : sourceDraft(initialReference(), initialDetails);
  return (
    <>
      <PageTitle
        eyebrow="Conhecimento / Biblioteca"
        title={id ? 'Editar fonte' : document ? 'Novo documento' : 'Nova referência'}
      />
      <EnvironmentBoundary data={!id || data} error={read.error} refresh={read.refresh}>
        {(!id || data) && (
          <EnvironmentEditor
            key={id ?? 'new'}
            initial={initial}
            current={initial}
            version={data?.reference.version ?? 0}
            recovery={recovery ? sourceDraft(recovery.reference, recovery.details) : undefined}
            recoveryVersion={
              recovery?.type === 'knowledge.configure' ? recovery.expectedVersion : undefined
            }
            locked={Boolean(data?.reference.archivedAt)}
            label="Salvar fonte"
            destination={(recordId) => `/conhecimento/biblioteca/${recordId}`}
            command={(draft, expectedVersion) =>
              id
                ? {
                    type: 'knowledge.configure',
                    scope,
                    referenceId: id,
                    expectedVersion,
                    ...sourceParts(draft),
                  }
                : { type: 'knowledge.create', scope, document, ...sourceParts(draft) }
            }
            preview={(value) => (
              <dl className="management-values">
                <dt>Título</dt>
                <dd>{value.title}</dd>
                <dt>Fonte</dt>
                <dd>{value.locator}</dd>
                <dt>Trecho</dt>
                <dd className="prose">{value.excerpt}</dd>
                <dt>Conteúdo</dt>
                <dd className="prose">{value.body}</dd>
                <dt>Uso pela Atena</dt>
                <dd>{value.atenaAllowed ? 'Autorizado' : 'Não autorizado'}</dd>
                <dt>Classificação</dt>
                <dd>
                  {[value.course, value.module, value.tagText].filter(Boolean).join(' · ') ||
                    'Não informada'}
                </dd>
              </dl>
            )}
          >
            {(draft, setDraft) => (
              <>
                {!id && <SourceUrlCapture draft={draft} onSuggest={(value) => setDraft({ ...draft, ...value })} />}
                <ReferenceFields
                  value={draft}
                  onChange={(value) => setDraft({ ...draft, ...value })}
                />
                <label htmlFor="knowledge-body">Conteúdo selecionado</label>
                <TextAreaField
                  id="knowledge-body"
                  value={draft.body}
                  onChange={(event) => setDraft({ ...draft, body: event.target.value })}
                  rows={10}
                  maxLength={100000}
                />
                <Disclosure label="Classificação e revisão">
                  <div className="environment-filter-grid">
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
                  </div>
                  <label>
                    Marcadores
                    <TextField
                      value={draft.tagText}
                      onChange={(event) => setDraft({ ...draft, tagText: event.target.value })}
                      placeholder="Separados por vírgula"
                    />
                  </label>
                  <CheckboxField
                    label="Esta fonte precisa de revisão"
                    checked={draft.reviewState === 'needs-review'}
                    onCheckedChange={(checked) =>
                      setDraft({ ...draft, reviewState: checked ? 'needs-review' : 'current' })
                    }
                  />
                </Disclosure>
              </>
            )}
          </EnvironmentEditor>
        )}
      </EnvironmentBoundary>
      <Button asChild variant="text">
        <Link to={id ? `/conhecimento/biblioteca/${id}` : '/conhecimento/biblioteca'}>
          Voltar à biblioteca
        </Link>
      </Button>
    </>
  );
}
function DocumentEditor() {
  const { id } = useParams(),
    { scope, pending } = useApp();
  const read = useEnvironmentRead<KnowledgeEntry>(`/api/v1/knowledge/${id}?scope=${scope}`);
  const recovery =
    pending?.request.command.type === 'knowledge.document' &&
    pending.request.command.referenceId === id
      ? pending.request.command
      : null;
  const initial = read.data?.details.document ?? {
    state: 'prepared' as const,
    evidence: '',
    validUntil: null,
  };
  return (
    <>
      <PageTitle
        eyebrow="Conhecimento / Documento"
        title="Registrar situação documental"
        description="Uma declaração com evidência; esta ação não envia nem valida o documento."
      />
      <EnvironmentBoundary data={read.data} error={read.error} refresh={read.refresh}>
        {read.data && (
          <EnvironmentEditor
            key={id}
            initial={initial}
            current={initial}
            version={read.data.reference.version}
            recovery={recovery?.document}
            recoveryVersion={recovery?.expectedVersion}
            label="Registrar estado"
            locked={Boolean(read.data.reference.archivedAt)}
            destination={() => `/conhecimento/biblioteca/${id}`}
            command={(draft, expectedVersion) => ({
              type: 'knowledge.document',
              scope,
              referenceId: id!,
              expectedVersion,
              document: draft,
            })}
            preview={(draft) => (
              <p className="prose">
                {documentLabels[draft.state]} · {draft.evidence} ·{' '}
                {draft.validUntil || 'Sem validade informada'}
              </p>
            )}
          >
            {(draft, setDraft) => (
              <>
                <label>
                  Estado declarado
                  <SelectField
                    aria-label="Estado declarado"
                    value={draft.state}
                    onValueChange={(value) =>
                      setDraft({ ...draft, state: value as KnowledgeDocumentState })
                    }
                    options={Object.entries(documentLabels).map(([value, label]) => ({
                      value,
                      label,
                    }))}
                  />
                </label>
                <label>
                  Evidência ou relato
                  <TextAreaField
                    required={draft.state !== 'prepared'}
                    value={draft.evidence}
                    onChange={(event) => setDraft({ ...draft, evidence: event.target.value })}
                    rows={4}
                    maxLength={2000}
                  />
                </label>
                <label>
                  Validade informada
                  <TextField
                    placeholder="Opcional · aaaa-mm-dd"
                    maxLength={10}
                    value={draft.validUntil ?? ''}
                    onChange={(event) =>
                      setDraft({ ...draft, validUntil: event.target.value || null })
                    }
                  />
                </label>
              </>
            )}
          </EnvironmentEditor>
        )}
      </EnvironmentBoundary>
    </>
  );
}
function SourceSync() {
  const { scope, session, state, pending, save, busy, blocked } = useApp();
  const recovery =
    pending?.request.command.type === 'knowledge.sync.apply' ? pending.request.command : null;
  const [packet, setPacket] = useState<KnowledgeSyncPackage | null>(recovery?.package ?? null),
    [name, setName] = useState('');
  const [preview, setPreview] = useState<KnowledgeSyncPreview | null>(null),
    [decisions, setDecisions] = useState<KnowledgeSyncDecision[]>(recovery?.decisions ?? []);
  const [error, setError] = useState(''),
    [comparing, setComparing] = useState(false);
  const { release, confirmLeave } = useDraftGuard(Boolean(packet));
  const blockedOnSync = blocked({ type: 'knowledge.sync.apply', scope });
  const controller = useRef<AbortController | null>(null),
    navigate = useNavigate();
  useEffect(() => () => controller.current?.abort(), []);
  async function select(file: File | null) {
    if (!file) return;
    setError('');
    setPreview(null);
    setDecisions([]);
    try {
      if (file.size > 400000) throw Error('O pacote deve ter até 400 kB.');
      const value: unknown = JSON.parse(await file.text());
      if (!value || typeof value !== 'object' || !('sources' in value))
        throw Error('Escolha um pacote de atualização de fontes válido.');
      setPacket(parseKnowledgeSyncPackage(value));
      setName(file.name);
    } catch (reason) {
      setPacket(null);
      setError(reason instanceof Error ? reason.message : 'Não foi possível ler o arquivo.');
    }
  }
  // BIB-06: atualiza uma fonte existente a partir de um arquivo de texto/Markdown, sem JSON.
  const sources = useEnvironmentRead<KnowledgeList>(
    `/api/v1/knowledge?scope=${scope}&status=active&kind=all&page=1&pageSize=50`,
  );
  const [target, setTarget] = useState('');
  async function selectText(file: File | null) {
    if (!file || !target) return;
    setError('');
    setPreview(null);
    setDecisions([]);
    try {
      if (file.size > 100000) throw Error('O arquivo de texto deve ter até 100 kB.');
      const body = await file.text();
      const current = await request<KnowledgeEntry>(`/api/v1/knowledge/${target}?scope=${scope}`);
      const bytes = new TextEncoder().encode(body);
      const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)))
        .map((byte) => byte.toString(16).padStart(2, '0'))
        .join('');
      setPacket(
        parseKnowledgeSyncPackage({
          version: 1,
          sources: [
            {
              referenceId: target,
              origin: { key: `arquivo:${target}`, path: file.name, hash: digest },
              fields: {
                title: current.reference.title,
                excerpt: current.reference.excerpt,
                locator: current.reference.locator,
                provenance: current.reference.provenance,
                body,
              },
            },
          ],
        }),
      );
      setName(file.name);
    } catch (reason) {
      setPacket(null);
      setError(reason instanceof Error ? reason.message : messageOf(reason));
    }
  }
  async function compare() {
    if (!packet || !session) return;
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    setComparing(true);
    setError('');
    try {
      const result = await request<KnowledgeSyncPreview>(
        `/api/v1/knowledge/sync/preview?scope=${scope}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrfToken },
          body: JSON.stringify({ package: packet }),
          signal: abort.signal,
        },
      );
      if (!abort.signal.aborted) {
        setPreview(result);
        setDecisions([]);
      }
    } catch (reason) {
      if (!abort.signal.aborted) setError(messageOf(reason));
    } finally {
      if (!abort.signal.aborted) setComparing(false);
    }
  }
  async function apply() {
    if (!packet || !preview) return;
    setError('');
    try {
      const result = await save({
        type: 'knowledge.sync.apply',
        scope,
        package: packet,
        previewHash: preview.previewHash,
        reviewRevision: preview.revision,
        decisions,
      });
      if (result) {
        release();
        navigate('/conhecimento/biblioteca');
      }
    } catch (reason) {
      setError(messageOf(reason));
    }
  }
  const changes =
    preview?.records.flatMap((record) =>
      record.fields
        .filter((field) => field.changed)
        .map((field) => ({ ...field, referenceId: record.referenceId, title: record.title })),
    ) ?? [];
  const labels = {
    title: 'Título',
    excerpt: 'Trecho',
    locator: 'Referência',
    provenance: 'Proveniência',
    body: 'Conteúdo',
  };
  return (
    <>
      {confirmLeave}
      <PageTitle
        eyebrow="Conhecimento / Atualização seletiva"
        title="Conferir mudanças nas fontes"
        description="Selecione um pacote preparado com as fontes existentes. Nenhuma pasta será lida automaticamente."
      />
      <Surface>
        <div className="record-form" data-dirty={Boolean(packet)}>
          {/* G3 (auditoria 29): etapas explícitas Selecionar → Comparar → Confirmar. */}
          <ol className="knowledge-steps" aria-label="Etapas da atualização seletiva">
            {['Selecionar pacote', 'Comparar diferenças', 'Confirmar escolhas'].map((label, index) => {
              const step = preview ? 2 : packet ? 1 : 0;
              return (
                <li key={label} data-state={index < step ? 'done' : index === step ? 'current' : 'next'} aria-current={index === step ? 'step' : undefined}>
                  {index + 1}. {label}
                </li>
              );
            })}
          </ol>
          <FileField
            label="Selecionar pacote de fontes"
            accept=".json,application/json"
            fileName={name}
            disabled={blockedOnSync || comparing}
            onSelect={(file) => void select(file)}
          />
          <p className="field-help">
            Até 20 fontes e 400 kB. Permissões, vínculos e estados documentais são preservados.
          </p>
          <label htmlFor="sync-source">Ou atualize uma fonte com um arquivo de texto</label>
          <SelectField
            id="sync-source"
            value={target}
            onValueChange={setTarget}
            placeholder="Escolha a fonte"
            options={(sources.data?.items ?? []).map((item) => ({ value: item.id, label: item.title }))}
          />
          <FileField
            label="Selecionar arquivo de texto ou Markdown"
            accept=".txt,.md,text/plain,text/markdown"
            fileName={target ? name : ''}
            disabled={blockedOnSync || comparing || !target}
            onSelect={(file) => void selectText(file)}
          />
          <div className="actions">
            <Button
              disabled={!packet || blockedOnSync || comparing}
              onClick={() => void compare()}
            >
              {comparing ? 'Comparando…' : 'Comparar atualização'}
            </Button>
          </div>
          {!packet && <p className="field-help">Para comparar, selecione primeiro um pacote JSON válido.</p>}
          {preview && (
            <>
              <SectionHeader title={`${preview.records.length} fonte(s) conferida(s)`} />
              {state!.revision > preview.revision && (
                <p role="alert" className="error">
                  O contexto mudou. Compare novamente antes de aplicar.
                </p>
              )}
              {changes.map((field) => (
                <section key={`${field.referenceId}:${field.field}`} className="source-change">
                  <h3>
                    {field.title} · {labels[field.field]}
                  </h3>
                  <div className="environment-comparison">
                    <div>
                      <strong>No Imperador</strong>
                      <p className="prose">{field.before || 'Não informado'}</p>
                    </div>
                    <div>
                      <strong>Na fonte</strong>
                      <p className="prose">{field.incoming || 'Não informado'}</p>
                    </div>
                  </div>
                  {field.state === 'unknown-base' && (
                    <p className="field-help">
                      Base anterior desconhecida; confira ambos os valores.
                    </p>
                  )}
                  <SelectField
                    aria-label={`Escolha para ${labels[field.field]} de ${field.title}`}
                    placeholder="Escolha o valor que ficará"
                    value={
                      decisions.find(
                        (item) =>
                          item.referenceId === field.referenceId && item.field === field.field,
                      )?.choice ?? ''
                    }
                    disabled={blockedOnSync}
                    onValueChange={(choice) =>
                      setDecisions((previous) => [
                        ...previous.filter(
                          (item) =>
                            item.referenceId !== field.referenceId || item.field !== field.field,
                        ),
                        {
                          referenceId: field.referenceId,
                          field: field.field,
                          choice: choice as 'keep' | 'source',
                        },
                      ])
                    }
                    options={[
                      { value: 'keep', label: 'Manter aplicativo' },
                      { value: 'source', label: 'Aceitar fonte' },
                    ]}
                  />
                </section>
              ))}
              {!changes.length && (
                <p>
                  Nenhuma diferença de texto.{' '}
                  {preview.records.some((record) => record.originChanged)
                    ? 'A identificação da origem será atualizada.'
                    : 'As fontes já estão atualizadas.'}
                </p>
              )}
              <Button
                variant="primary"
                disabled={
                  blockedOnSync ||
                  !preview.canApply ||
                  state!.revision > preview.revision ||
                  decisions.length !== changes.length
                }
                onClick={() => void apply()}
              >
                Aplicar seleção conferida
              </Button>
            </>
          )}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
        </div>
      </Surface>
    </>
  );
}
