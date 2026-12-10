import { useState } from 'react';
import type {
  PreparationExistingRef as ExistingRef,
  ProjectPreparationDraft,
  WorkspaceState,
} from '@imperador/contracts';
import { Button, DialogModal } from '@imperador/interface-engine/controls';
import { DataGrid } from '@imperador/interface-engine/primitives';
import { useApp } from './state';
import { messageOf } from './api';

type Kind = 'project' | 'task' | 'reference' | 'subject';
const find = (state: WorkspaceState, kind: Kind, id: string) =>
  kind === 'project'
    ? state.projects.find((item) => item.id === id)
    : kind === 'task'
      ? state.tasks.find((item) => item.id === id)
      : kind === 'reference'
        ? state.references.find((item) => item.id === id)
        : state.subjects.find((item) => item.id === id);
function existingLinks(draft: ProjectPreparationDraft) {
  const links: { kind: Kind; ref: ExistingRef }[] = [
    ...draft.relations.map((item) => ({ kind: 'project' as const, ref: item.project })),
    ...(draft.template ? [{ kind: 'project' as const, ref: draft.template.sourceProject }] : []),
    ...draft.subjects.flatMap((item) =>
      item.kind === 'existing' ? [{ kind: 'subject' as const, ref: item.existing }] : [],
    ),
    ...draft.references.flatMap((item) =>
      item.kind === 'existing' ? [{ kind: 'reference' as const, ref: item.existing }] : [],
    ),
    ...draft.tasks.flatMap((item) =>
      item.dependencies.flatMap((dependency) =>
        'id' in dependency ? [{ kind: 'task' as const, ref: dependency }] : [],
      ),
    ),
  ];
  return links.filter(
    (item, index) =>
      links.findIndex((other) => other.kind === item.kind && other.ref.id === item.ref.id) ===
      index,
  );
}
/** Versions change only after the user reviews the refreshed values. Draft inputs remain untouched. */
export function ProjectPreparationVersions({
  draft,
  onAccept,
}: {
  draft: ProjectPreparationDraft;
  onAccept(value: ProjectPreparationDraft): void;
}) {
  const { state, refresh } = useApp();
  const [open, setOpen] = useState(false),
    [loading, setLoading] = useState(false),
    [error, setError] = useState('');
  const links = existingLinks(draft);
  if (!links.length) return null;
  const rows = links.map(({ kind, ref }) => {
    const record = find(state!, kind, ref.id);
    return {
      key: `${kind}:${ref.id}`,
      kind,
      ref,
      record,
      name: record ? ('name' in record ? record.name : record.title) : 'Registro removido',
      summary: record
        ? 'outcome' in record
          ? `${record.outcome} · ${record.criteria || 'Sem critério'} · ${record.lifecycle}`
          : 'objective' in record
            ? record.objective
            : 'locator' in record
              ? `${record.locator} · ${record.provenance || 'Sem proveniência informada'} · Atena: ${record.atenaAllowed ? 'autorizada' : 'não autorizada'}`
              : `${record.status} · ${record.dueDate}`
        : 'Retire ou substitua este vínculo na etapa correspondente.',
    };
  });
  const missingTemplate = Boolean(
    draft.template &&
    (draft.template.stages.some(
      (stage) => !state!.stages.some((item) => item.id === stage.sourceId),
    ) ||
      draft.template.milestones.some(
        (milestone) => !state!.milestones.some((item) => item.id === milestone.sourceId),
      )),
  );
  async function load() {
    setLoading(true);
    setError('');
    try {
      await refresh();
      setOpen(true);
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setLoading(false);
    }
  }
  function accept() {
    const update = (kind: Kind, ref: ExistingRef) => ({
      ...ref,
      expectedVersion: find(state!, kind, ref.id)!.version,
    });
    onAccept({
      ...draft,
      relations: draft.relations.map((item) => ({
        ...item,
        project: update('project', item.project),
      })),
      template: draft.template
        ? { ...draft.template, sourceProject: update('project', draft.template.sourceProject) }
        : null,
      subjects: draft.subjects.map((item) =>
        item.kind === 'existing' ? { ...item, existing: update('subject', item.existing) } : item,
      ),
      references: draft.references.map((item) =>
        item.kind === 'existing' ? { ...item, existing: update('reference', item.existing) } : item,
      ),
      tasks: draft.tasks.map((item) => ({
        ...item,
        dependencies: item.dependencies.map((dependency) =>
          'id' in dependency ? update('task', dependency) : dependency,
        ),
      })),
    });
    setOpen(false);
  }
  return (
    <>
      <Button
        size="compact"
        variant="text"
        disabled={loading}
        onClick={() => void load()}
      >
        Conferir vínculos existentes
      </Button>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <DialogModal
        open={open}
        onOpenChange={setOpen}
        title="Revisar vínculos existentes"
        description="Confira os dados relidos. Aceitar preserva o rascunho e permite gerar uma nova revisão com essas versões."
      >
        <DataGrid
          rows={rows}
          rowKey={(row) => row.key}
          caption="Registros atuais dos vínculos"
          columns={[
            {
              key: 'name',
              label: 'Registro',
              render: (row) => (
                <>
                  <strong>{row.name}</strong>
                  <p className="field-help">{row.summary}</p>
                </>
              ),
            },
            {
              key: 'version',
              label: 'Situação',
              render: (row) =>
                !row.record
                  ? 'Removido'
                  : row.record.archivedAt
                    ? 'Arquivado'
                    : row.record.version === row.ref.expectedVersion
                      ? 'Sem alteração'
                      : 'Alterado desde a escolha',
            },
          ]}
        />
        {draft.template && (
          <p className="field-help">
            Molde atual:{' '}
            {draft.template.stages
              .map(
                (stage) =>
                  state!.stages.find((item) => item.id === stage.sourceId)?.name ??
                  'Etapa removida',
              )
              .concat(
                draft.template.milestones.map(
                  (milestone) =>
                    state!.milestones.find((item) => item.id === milestone.sourceId)?.title ??
                    'Marco removido',
                ),
              )
              .join(' · ')}
          </p>
        )}
        {(rows.some((row) => !row.record) || missingTemplate) && (
          <p className="error">
            Há vínculos removidos. Volte à etapa correspondente e substitua ou retire a seleção.
          </p>
        )}
        <div className="actions">
          <Button
            variant="primary"
            disabled={
              rows.some((row) => !row.record) || missingTemplate
            }
            onClick={accept}
          >
            Aceitar versões conferidas
          </Button>
          <Button onClick={() => setOpen(false)}>Voltar ao rascunho</Button>
        </div>
      </DialogModal>
    </>
  );
}
