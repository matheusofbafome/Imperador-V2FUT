import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type {
  ProjectPreparationDraft,
  ProjectPreparationPreview,
  ProjectStructurePreview,
  ProjectTemplate as SavedTemplate,
} from '@imperador/contracts';
import { parseCivilDate } from '@imperador/domain';
import {
  Button,
  CheckboxField,
  DialogModal,
  SelectField,
  TextAreaField,
  TextField,
} from '@imperador/interface-engine/controls';
import {
  DataGrid,
  EmptyState,
  SectionHeader,
  Skeleton,
  Surface,
} from '@imperador/interface-engine/primitives';
import { useEnvironmentRead } from './environment-ui';
import { civilLabel } from './TaskPlanning';
import { useApp } from './state';
import { request, messageOf } from './api';
import { PageTitle, useDraftGuard } from './ui';

export function ProjectTemplate() {
  const { id } = useParams();
  const { state, scope, save, busy, pending, blocked } = useApp();
  const navigate = useNavigate();
  const command = pending?.request.command;
  const recovery =
    command?.type === 'project.structure.apply' && command.sourceProjectId === id ? command : null;
  const [snapshot, setSnapshot] = useState<ProjectStructurePreview | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState('');
  const [target, setTarget] = useState(recovery?.projectId ?? ''),
    [stageIds, setStageIds] = useState<string[] | null>(recovery?.stageIds ?? null),
    [milestoneIds, setMilestoneIds] = useState<string[] | null>(recovery?.milestoneIds ?? null),
    [preview, setPreview] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const load = useCallback(async () => {
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    setLoading(true);
    setError('');
    try {
      const result = await request<ProjectStructurePreview>(
        `/api/v1/projects/${id}/structure?scope=${scope}`,
        { signal: abort.signal },
      );
      if (!abort.signal.aborted) setSnapshot(result);
    } catch (problem) {
      if (!abort.signal.aborted) setError(messageOf(problem));
    } finally {
      if (!abort.signal.aborted) setLoading(false);
    }
  }, [id, scope]);
  useEffect(() => {
    void load();
    return () => controller.current?.abort();
  }, [load]);
  const selectedStages = stageIds ?? snapshot?.stages.map((stage) => stage.id) ?? [];
  const selectedMilestones =
    milestoneIds ?? snapshot?.milestones.map((milestone) => milestone.id) ?? [];
  const destination = state!.projects.find((project) => project.id === target);
  const stale = Boolean(snapshot && snapshot.revision !== state!.revision);
  const dirty = Boolean(target || stageIds || milestoneIds);
  const { release, confirmLeave } = useDraftGuard(dirty);
  const unavailable =
    !destination || Boolean(destination.archivedAt) || destination.lifecycle === 'completed';
  function toggle(values: string[], id: string, on: boolean) {
    return on ? [...values, id] : values.filter((value) => value !== id);
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!snapshot || !destination) return;
    if (!preview) {
      setPreview(true);
      return;
    }
    setError('');
    try {
      const result = await save(
        {
          type: 'project.structure.apply',
          scope,
          projectId: destination.id,
          expectedVersion: destination.version,
          sourceProjectId: snapshot.sourceProjectId,
          reviewRevision: snapshot.revision,
          stageIds: selectedStages,
          milestoneIds: selectedMilestones,
        },
        `/projetos/${destination.id}`,
      );
      if (result) {
        release();
        navigate(`/projetos/${destination.id}`);
      }
    } catch (problem) {
      setError(messageOf(problem));
    }
  }
  return (
    <>
      {confirmLeave}
      <PageTitle
        eyebrow="Projetos / Molde"
        title={preview ? 'Revisar estrutura' : 'Reutilizar etapas e marcos'}
        description={snapshot?.sourceName}
      />
      <Surface>
        <SectionHeader
          title={preview ? 'O que será acrescentado' : 'Escolha o que aproveitar'}
          actions={
            <Button
              variant="text"
              size="compact"
              disabled={busy || loading}
              onClick={() => {
                setPreview(false);
                setStageIds(null);
                setMilestoneIds(null);
                void load();
              }}
            >
              Atualizar origem
            </Button>
          }
        />
        {loading && !snapshot ? (
          <Skeleton label="Consultando estrutura de origem…" />
        ) : (
          snapshot && (
            <form className="record-form" data-dirty={dirty} onSubmit={submit}>
              {stale && (
                <p className="error" role="alert">
                  O contexto mudou. Atualize a origem e revise a seleção.
                </p>
              )}
              <fieldset disabled={blocked({ type: 'project.structure.apply', scope, projectId: destination?.id ?? '' }) || loading}>
                <legend className="engine-sr-only">Molde de estrutura do projeto</legend>
                {preview ? (
                  <>
                    <p>
                      Destino: <strong>{destination?.name ?? 'Projeto indisponível'}</strong>
                    </p>
                    <p>
                      {selectedStages.length} etapas e {selectedMilestones.length} marcos, com novas
                      identidades.
                    </p>
                    <ul>
                      {snapshot.stages
                        .filter((stage) => selectedStages.includes(stage.id))
                        .map((stage) => (
                          <li key={stage.id}>Etapa: {stage.name}</li>
                        ))}
                      {snapshot.milestones
                        .filter((milestone) => selectedMilestones.includes(milestone.id))
                        .map((milestone) => (
                          <li key={milestone.id}>
                            Marco: {milestone.title}
                            {milestone.criteria ? ` · ${milestone.criteria}` : ''}
                          </li>
                        ))}
                    </ul>
                    <p className="field-help">
                      Marcos começam pendentes, sem data nem evidência. Tarefas, execução e relações
                      não fazem parte do molde.
                    </p>
                  </>
                ) : (
                  <>
                    <label htmlFor="template-destination">Projeto de destino</label>
                    <SelectField
                      id="template-destination"
                      aria-label="Projeto de destino"
                      required
                      value={target}
                      onValueChange={setTarget}
                      placeholder="Escolha outro projeto"
                      options={state!.projects
                        .filter(
                          (project) =>
                            project.id !== id &&
                            !project.archivedAt &&
                            project.lifecycle !== 'completed',
                        )
                        .map((project) => ({ value: project.id, label: project.name }))}
                    />
                    <p className="field-help">
                      O molde acrescenta estrutura a um projeto existente.
                    </p>
                    <SectionHeader title="Etapas" />
                    {snapshot.stages.length ? (
                      snapshot.stages.map((stage) => (
                        <CheckboxField
                          key={stage.id}
                          label={stage.name}
                          checked={selectedStages.includes(stage.id)}
                          onCheckedChange={(value) =>
                            setStageIds(toggle(selectedStages, stage.id, value === true))
                          }
                        />
                      ))
                    ) : (
                      <p className="field-help">A origem não tem etapas.</p>
                    )}
                    <SectionHeader title="Marcos" />
                    {snapshot.milestones.length ? (
                      snapshot.milestones.map((milestone) => (
                        <CheckboxField
                          key={milestone.id}
                          label={milestone.title}
                          checked={selectedMilestones.includes(milestone.id)}
                          onCheckedChange={(value) =>
                            setMilestoneIds(
                              toggle(selectedMilestones, milestone.id, value === true),
                            )
                          }
                        />
                      ))
                    ) : (
                      <p className="field-help">A origem não tem marcos.</p>
                    )}
                  </>
                )}
                {error && (
                  <p className="error" role="alert">
                    {error}
                  </p>
                )}
                <div className="form-actions">
                  <Button
                    variant="primary"
                    type="submit"
                    disabled={
                      stale ||
                      unavailable ||
                      selectedStages.length + selectedMilestones.length === 0
                    }
                  >
                    {preview ? 'Aplicar estrutura' : 'Ver prévia da estrutura'}
                  </Button>
                  {preview && <Button onClick={() => setPreview(false)}>Voltar à seleção</Button>}
                  <Button asChild variant="text">
                    <Link to={`/projetos/${id}`}>Voltar ao projeto</Link>
                  </Button>
                </div>
              </fieldset>
            </form>
          )
        )}
        {!snapshot && error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </Surface>
      {id && <SaveAsTemplate projectId={id} />}
    </>
  );
}

/** Guarda a estrutura atual (etapas, marcos e tarefas com datas relativas) como molde reutilizável. */
function SaveAsTemplate({ projectId }: { projectId: string }) {
  const { state, scope, save, busy, pending, blocked } = useApp();
  const navigate = useNavigate();
  const project = state!.projects.find((item) => item.id === projectId);
  const [name, setName] = useState(''),
    [description, setDescription] = useState(''),
    [error, setError] = useState('');
  const tasks = state!.tasks.filter(
    (task) =>
      task.projectId === projectId &&
      !task.archivedAt &&
      task.status !== 'cancelled' &&
      !task.parentTaskId &&
      !task.followupId,
  );
  const stages = (state!.stages ?? []).filter((stage) => stage.projectId === projectId);
  const milestones = (state!.milestones ?? []).filter((m) => m.projectId === projectId);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!project) return;
    setError('');
    try {
      const result = await save({
        type: 'projectTemplate.save',
        scope,
        projectId,
        expectedVersion: project.version,
        name,
        description,
      });
      if (result) navigate('/projetos/moldes');
    } catch (problem) {
      setError(messageOf(problem));
    }
  }
  return (
    <Surface>
      <SectionHeader
        title="Guardar como molde reutilizável"
        description={`Serão guardadas ${stages.length} etapa(s), ${milestones.length} marco(s) e ${tasks.length} tarefa(s), com prazos relativos à primeira data. Execução, evidências e relações não entram no molde.`}
        actions={
          <Button asChild size="compact" variant="text">
            <Link to="/projetos/moldes">Moldes salvos</Link>
          </Button>
        }
      />
      <form className="record-form" onSubmit={submit}>
        <fieldset disabled={blocked({ type: 'projectTemplate.save', scope, projectId }) || !project}>
          <legend className="engine-sr-only">Novo molde</legend>
          <label htmlFor="template-name">Nome do molde</label>
          <TextField
            id="template-name"
            required
            maxLength={120}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <label htmlFor="template-description">Descrição · opcional</label>
          <TextAreaField
            id="template-description"
            rows={2}
            maxLength={2000}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <div className="form-actions">
            <Button
              type="submit"
              variant="primary"
              disabled={!name.trim() || stages.length + milestones.length + tasks.length === 0}
            >
              Guardar molde
            </Button>
          </div>
        </fieldset>
      </form>
    </Surface>
  );
}

/** Lista dos moldes guardados no âmbito atual. */
export function ProjectTemplates() {
  const { scope, save, pending, blocked } = useApp();
  const read = useEnvironmentRead<{ items: SavedTemplate[] }>(
    `/api/v1/project-templates?scope=${scope}`,
  );
  const [removing, setRemoving] = useState<SavedTemplate | null>(null),
    [error, setError] = useState('');
  const busy = removing ? blocked({ type: 'projectTemplate.delete', scope, templateId: removing.id }) : false;
  const items = read.data?.items ?? [];
  async function remove() {
    if (!removing) return;
    setError('');
    try {
      const result = await save({
        type: 'projectTemplate.delete',
        scope,
        templateId: removing.id,
        expectedVersion: removing.version,
      });
      if (result) {
        setRemoving(null);
        read.refresh();
      }
    } catch (problem) {
      setError(messageOf(problem));
    }
  }
  return (
    <>
      <PageTitle
        eyebrow="Projetos / Moldes"
        title="Moldes de projeto"
        description="Estruturas reutilizáveis. Criar um projeto a partir de um molde sempre passa por uma prévia antes de gravar."
      />
      <Surface>
        {read.error && (
          <p className="error" role="alert">
            {read.error}
          </p>
        )}
        {!read.data && !read.error ? (
          <Skeleton label="Consultando moldes…" />
        ) : items.length === 0 ? (
          <EmptyState
            title="Nenhum molde guardado"
            description="Abra um projeto, escolha “Usar como molde” e guarde sua estrutura."
          />
        ) : (
          <DataGrid
            caption="Moldes guardados"
            rows={items}
            rowKey={(row) => row.id}
            columns={[
              {
                key: 'name',
                label: 'Molde',
                size: 'flex',
                render: (row) => (
                  <Link to={`/projetos/moldes/${row.id}`}>{row.name}</Link>
                ),
              },
              {
                key: 'content',
                label: 'Conteúdo',
                render: (row) =>
                  `${row.content.stages.length} etapas · ${row.content.milestones.length} marcos · ${row.content.tasks.length} tarefas`,
              },
              {
                key: 'actions',
                label: 'Ações',
                align: 'end',
                render: (row) => (
                  <Button
                    size="compact"
                    variant="text"
                    disabled={blocked({ type: 'projectTemplate.delete', scope, templateId: row.id })}
                    onClick={() => setRemoving(row)}
                  >
                    Excluir molde
                  </Button>
                ),
              },
            ]}
          />
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </Surface>
      <DialogModal
        open={Boolean(removing)}
        onOpenChange={(open) => {
          if (!open) setRemoving(null);
        }}
        title="Excluir molde?"
        description="Projetos já criados a partir dele não mudam."
        dismissible={!busy}
      >
        <div className="actions">
          <Button variant="primary" disabled={busy} onClick={() => void remove()}>
            Confirmar exclusão
          </Button>
          <Button onClick={() => setRemoving(null)}>Cancelar</Button>
        </div>
      </DialogModal>
    </>
  );
}

/** Criar projeto a partir do molde: rascunho → prévia do servidor → confirmação (project.prepare). */
export function ProjectTemplateCreate() {
  const { templateId } = useParams();
  const { state, scope, session, save, busy, pending, blocked: isBlocked } = useApp();
  const navigate = useNavigate();
  const read = useEnvironmentRead<SavedTemplate>(
    templateId ? `/api/v1/project-templates/${templateId}?scope=${scope}` : null,
  );
  const template = read.data;
  const [name, setName] = useState(''),
    [outcome, setOutcome] = useState(''),
    [start, setStart] = useState(''),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(false),
    [acknowledged, setAcknowledged] = useState<string[]>([]);
  const [reviewed, setReviewed] = useState<{
    draft: ProjectPreparationDraft;
    preview: ProjectPreparationPreview;
    fingerprint: string;
  } | null>(null);
  const fingerprint = JSON.stringify([name, outcome, start, template?.version]);
  const dirty = Boolean(name || outcome || start);
  const { release, confirmLeave } = useDraftGuard(dirty);
  const stale = Boolean(
    reviewed && (reviewed.fingerprint !== fingerprint || reviewed.preview.revision !== state!.revision),
  );
  async function preview(event: FormEvent) {
    event.preventDefault();
    if (!template || !session) return;
    setError('');
    setReviewed(null);
    setAcknowledged([]);
    setLoading(true);
    try {
      const raw = start.trim();
      const startDate = parseCivilDate(
        /^\d{2}\/\d{2}\/\d{4}$/.test(raw) ? raw.split('/').reverse().join('-') : raw,
      );
      const headers = {
        'Content-Type': 'application/json',
        'X-CSRF-Token': session.csrfToken,
      };
      const { draft } = await request<{ draft: ProjectPreparationDraft }>(
        `/api/v1/project-templates/${template.id}/draft?scope=${scope}`,
        { method: 'POST', headers, body: JSON.stringify({ name, outcome, startDate }) },
      );
      const result = await request<ProjectPreparationPreview>(
        `/api/v1/projects/preview?scope=${scope}`,
        { method: 'POST', headers, body: JSON.stringify({ draft }) },
      );
      setReviewed({ draft, preview: result, fingerprint });
    } catch (problem) {
      setError(messageOf(problem));
    } finally {
      setLoading(false);
    }
  }
  async function create() {
    if (!reviewed || stale) return;
    setError('');
    try {
      const result = await save({
        type: 'project.prepare',
        scope,
        draft: reviewed.draft,
        review: {
          revision: reviewed.preview.revision,
          draftHash: reviewed.preview.draftHash,
          reviewDay: reviewed.preview.reviewDay,
          acknowledgedWarningIds: acknowledged,
        },
      });
      if (result) {
        release();
        navigate(`/projetos/${result.receipt.entityId}`);
      }
    } catch (problem) {
      setError(messageOf(problem));
    }
  }
  const warnings = reviewed?.preview.warnings ?? [];
  const blocked =
    !reviewed ||
    stale ||
    reviewed.preview.conflicts.length > 0 ||
    warnings.some((warning) => !acknowledged.includes(warning.id));
  return (
    <>
      {confirmLeave}
      <PageTitle
        eyebrow="Projetos / Moldes"
        title={template ? `Novo projeto a partir de ${template.name}` : 'Molde'}
        description={template?.description || undefined}
      />
      <Surface>
        {read.error && (
          <p className="error" role="alert">
            {read.error}
          </p>
        )}
        {!template && !read.error ? (
          <Skeleton label="Consultando molde…" />
        ) : (
          template && (
            <form className="record-form" data-dirty={dirty} onSubmit={preview}>
              <fieldset disabled={isBlocked({ type: 'project.prepare', scope }) || loading}>
                <legend className="engine-sr-only">Dados do novo projeto</legend>
                <label htmlFor="template-project-name">Nome do projeto</label>
                <TextField
                  id="template-project-name"
                  required
                  maxLength={120}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
                <label htmlFor="template-project-outcome">Resultado desejado</label>
                <TextAreaField
                  id="template-project-outcome"
                  rows={3}
                  maxLength={2000}
                  value={outcome || ''}
                  placeholder={template.content.outcome}
                  onChange={(event) => setOutcome(event.target.value)}
                />
                <label htmlFor="template-project-start">Data de início</label>
                <TextField
                  id="template-project-start"
                  required
                  maxLength={10}
                  placeholder="dd/mm/aaaa"
                  value={start}
                  onChange={(event) => setStart(event.target.value)}
                />
                <p className="field-help">
                  Prazos das tarefas e marcos são calculados a partir desta data. O projeto começa
                  como planejado, sem execução, evidências ou relações.
                </p>
                <div className="form-actions">
                  <Button type="submit" variant={reviewed ? 'secondary' : 'primary'}>
                    {reviewed ? 'Atualizar prévia' : 'Ver prévia'}
                  </Button>
                  <Button asChild variant="text">
                    <Link to="/projetos/moldes">Voltar aos moldes</Link>
                  </Button>
                </div>
              </fieldset>
            </form>
          )
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </Surface>
      {reviewed && (
        <Surface>
          <SectionHeader
            title="Prévia: o que será criado"
            description={`${reviewed.preview.counts.stages} etapas · ${reviewed.preview.counts.milestones} marcos · ${reviewed.preview.counts.tasks} tarefas · ${reviewed.preview.counts.checklist} itens de checklist`}
          />
          {stale && (
            <p className="error" role="alert">
              Os dados ou o contexto mudaram desde a prévia. Atualize a prévia antes de criar.
            </p>
          )}
          <DataGrid
            caption="Itens do novo projeto"
            rows={[
              ...reviewed.draft.stages.map((row) => ({
                id: row.clientRef,
                kind: 'Etapa',
                label: row.name,
                date: null as string | null,
              })),
              ...reviewed.draft.milestones.map((row) => ({
                id: row.clientRef,
                kind: 'Marco',
                label: row.title,
                date: row.dueDate,
              })),
              ...reviewed.draft.tasks.map((row) => ({
                id: row.clientRef,
                kind: 'Tarefa',
                label: row.title,
                date: row.dueDate as string | null,
              })),
            ]}
            rowKey={(row) => row.id}
            columns={[
              { key: 'kind', label: 'Tipo', render: (row) => row.kind },
              { key: 'label', label: 'Item', size: 'flex', render: (row) => row.label },
              {
                key: 'date',
                label: 'Prazo',
                mono: true,
                render: (row) => (row.date ? civilLabel(row.date) : '—'),
              },
            ]}
          />
          {reviewed.preview.conflicts.map((issue) => (
            <p className="error" role="alert" key={issue.id}>
              {issue.message}
            </p>
          ))}
          {warnings.map((warning) => (
            <CheckboxField
              key={warning.id}
              label={`Conferi: ${warning.message}`}
              checked={acknowledged.includes(warning.id)}
              onCheckedChange={(value) =>
                setAcknowledged((previous) =>
                  value === true
                    ? [...previous, warning.id]
                    : previous.filter((id) => id !== warning.id),
                )
              }
            />
          ))}
          <div className="form-actions">
            <Button
              variant="primary"
              disabled={isBlocked({ type: 'project.prepare', scope }) || blocked}
              onClick={() => void create()}
            >
              Criar projeto
            </Button>
          </div>
        </Surface>
      )}
    </>
  );
}
