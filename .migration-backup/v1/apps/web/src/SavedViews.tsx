import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import type { TaskSavedView, TaskView, TaskViewFilters } from '@imperador/contracts';
import { Button, DialogModal, SelectField, TextField } from '@imperador/interface-engine/controls';
import { SectionHeader, Surface } from '@imperador/interface-engine/primitives';
import { useApp } from './state';
import { messageOf } from './api';
import { PageTitle, useDraftGuard } from './ui';

export const initialViewFilters = (): TaskViewFilters => ({
  collection: 'all',
  status: 'all',
  projectId: null,
  priority: 'all',
  query: '',
  records: 'active',
});
export function SavedViews({
  filters,
  view,
  selectedId,
  onApply,
}: {
  filters: TaskViewFilters;
  view: TaskView;
  selectedId: string;
  onApply(view: TaskSavedView | null): void;
}) {
  const { state } = useApp();
  const selected = (state!.savedViews ?? []).find((item) => item.id === selectedId);
  const changed =
    selected &&
    (selected.view !== view || JSON.stringify(selected.filters) !== JSON.stringify(filters));
  return (
    <div className="task-toolbar">
      <label className="compact-field">
        Vista salva
        <SelectField
          aria-label="Vista salva"
          size="compact"
          value={selected?.id ?? 'current'}
          onValueChange={(value) =>
            onApply((state!.savedViews ?? []).find((item) => item.id === value) ?? null)
          }
          options={[
            { value: 'current', label: 'Recorte atual' },
            ...(state!.savedViews ?? []).map((item) => ({ value: item.id, label: item.name })),
          ]}
        />
      </label>
      <div className="actions">
        {changed && <span className="field-help">Filtros modificados</span>}
        <Button asChild size="compact" variant="text">
          <Link to="/tarefas/vistas/nova" state={{ filters, view }}>
            Salvar vista
          </Link>
        </Button>
        {selected && (
          <Button asChild size="compact" variant="text">
            <Link to={`/tarefas/vistas/${selected.id}`} state={{ filters, view }}>
              Gerenciar vista
            </Link>
          </Button>
        )}
      </div>
    </div>
  );
}
export function SavedViewEditor() {
  const { id } = useParams();
  const { state, scope, save, busy, pending, blocked } = useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const [initial] = useState(() => state!.savedViews?.find((view) => view.id === id));
  const command = pending?.request.command;
  const recovery =
    command?.type === 'view.create' && !id
      ? command
      : command?.type === 'view.update' && command.viewId === id
        ? command
        : null;
  const [name, setName] = useState(recovery?.name ?? initial?.name ?? '');
  const [version, setVersion] = useState(
    recovery && 'expectedVersion' in recovery ? recovery.expectedVersion : (initial?.version ?? 0),
  );
  const [filters] = useState<TaskViewFilters>(
    () => recovery?.filters ?? location.state?.filters ?? initial?.filters ?? initialViewFilters(),
  );
  const [view] = useState<TaskView>(
    () => recovery?.view ?? location.state?.view ?? initial?.view ?? 'list',
  );
  const [base, setBase] = useState(initial?.name ?? '');
  const [error, setError] = useState(''),
    [deleting, setDeleting] = useState(false);
  const current = (state!.savedViews ?? []).find((item) => item.id === id);
  const stale = Boolean(current && current.version !== version),
    removed = Boolean(id && !current);
  const dirty =
    name !== base ||
    Boolean(
      initial &&
      (JSON.stringify(filters) !== JSON.stringify(initial.filters) || view !== initial.view),
    );
  const { release, confirmLeave } = useDraftGuard(dirty);
  const blockedOnView = blocked(
    initial ? { type: 'view.update', scope, viewId: initial.id } : { type: 'view.create', scope },
  );
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    try {
      const result = await save(
        initial
          ? {
              type: 'view.update',
              scope,
              viewId: initial.id,
              expectedVersion: version,
              name,
              view,
              filters,
            }
          : { type: 'view.create', scope, name, view, filters },
        '/tarefas',
      );
      if (result) {
        release();
        navigate('/tarefas');
      }
    } catch (problem) {
      setError(messageOf(problem));
    }
  }
  async function remove() {
    if (!initial) return;
    try {
      const result = await save(
        { type: 'view.delete', scope, viewId: initial.id, expectedVersion: version },
        '/tarefas',
      );
      if (result) {
        release();
        navigate('/tarefas');
      }
    } catch (problem) {
      setError(messageOf(problem));
      setDeleting(false);
    }
  }
  return (
    <>
      {confirmLeave}
      <PageTitle eyebrow="Tarefas / Vistas" title={initial ? 'Gerenciar vista' : 'Salvar vista'} />
      <Surface>
        <SectionHeader title="Filtros, sem cópias de tarefas" />
        <form className="record-form" data-dirty={dirty} onSubmit={submit}>
          {stale && (
            <div className="management-review" role="alert">
              <p>
                A vista mudou. Nome atual: {current!.name}. Os filtros escolhidos nesta tela serão
                preservados.
              </p>
              <Button
                onClick={() => {
                  if (name === base) setName(current!.name);
                  setBase(current!.name);
                  setVersion(current!.version);
                }}
              >
                Revisar versão atual
              </Button>
            </div>
          )}
          {removed && <p role="alert">A vista foi removida. O rascunho permanece disponível.</p>}
          <fieldset disabled={blockedOnView || removed}>
            <legend className="engine-sr-only">Vista salva</legend>
            <label htmlFor="view-name">Nome da vista</label>
            <TextField
              id="view-name"
              required
              maxLength={60}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
            <dl className="management-values">
              <dt>Visão</dt>
              <dd>
                {view === 'list' ? 'Lista' : view === 'kanban' ? 'Quadro Kanban' : 'Calendário'}
              </dd>
              <dt>Escopo</dt>
              <dd>
                {filters.collection === 'all'
                  ? 'Todas'
                  : filters.collection === 'standalone'
                    ? 'Avulsas'
                    : 'De projetos'}
              </dd>
              <dt>Registros</dt>
              <dd>
                {filters.records === 'active'
                  ? 'Ativos'
                  : filters.records === 'archived'
                    ? 'Arquivados'
                    : 'Todos'}
              </dd>
              <dt>Busca</dt>
              <dd>{filters.query || 'Sem termo'}</dd>
            </dl>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <div className="form-actions">
              <Button variant="primary" type="submit" disabled={stale}>
                Salvar vista
              </Button>
              <Button asChild variant="text">
                <Link to="/tarefas">Voltar às tarefas</Link>
              </Button>
            </div>
            {initial && (
              <Button variant="text" disabled={stale} onClick={() => setDeleting(true)}>
                Excluir vista
              </Button>
            )}
          </fieldset>
        </form>
      </Surface>
      <DialogModal
        open={deleting}
        onOpenChange={setDeleting}
        title="Excluir vista?"
        description="Somente os filtros salvos serão removidos. Todas as tarefas permanecem."
        dismissible={!busy}
      >
        <div className="actions">
          <Button
            variant="primary"
            disabled={blockedOnView || stale || removed}
            onClick={() => void remove()}
          >
            Confirmar exclusão
          </Button>
          <Button onClick={() => setDeleting(false)}>Cancelar</Button>
        </div>
      </DialogModal>
    </>
  );
}
