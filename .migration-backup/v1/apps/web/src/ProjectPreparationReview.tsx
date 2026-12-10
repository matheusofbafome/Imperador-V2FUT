import type {
  ProjectPreparationDraft,
  ProjectPreparationPreview,
  Scope,
  WorkspaceState,
} from '@imperador/contracts';
import { Button, CheckboxField, Disclosure } from '@imperador/interface-engine/controls';
import { DataGrid, SectionHeader, Skeleton } from '@imperador/interface-engine/primitives';
import { initialProjectDetails } from './ProjectOrganizationFields';
import { projectStateLabels, projectTargetLabel } from './ProjectLifecycle';
import {
  preparationStages,
  preparationSubjects,
  type PreparationStep,
} from './ProjectPreparationState';

export function ProjectPreparationReview({
  draft,
  scope,
  state,
  preview,
  rich,
  loading,
  stale,
  acknowledged,
  onAcknowledge,
  onRefresh,
  onEdit,
}: {
  draft: ProjectPreparationDraft;
  scope: Scope;
  state: WorkspaceState;
  preview: ProjectPreparationPreview | null;
  rich: boolean;
  loading: boolean;
  stale: boolean;
  acknowledged: string[];
  onAcknowledge(id: string, value: boolean): void;
  onRefresh(): void;
  onEdit(step: PreparationStep): void;
}) {
  const details = draft.project.details ?? initialProjectDetails();
  const subjects = preparationSubjects(draft, state),
    stages = preparationStages(draft, state);
  const rows = [
    ...stages.map((stage) => ({
      id: stage.value,
      label: stage.label,
      kind: 'Nova etapa',
      detail: 'Organização do trabalho',
    })),
    ...draft.milestones.map((milestone) => ({
      id: milestone.clientRef,
      label: milestone.title,
      kind: 'Novo marco',
      detail: milestone.dueDate ?? 'Sem data definida',
    })),
    ...(draft.template?.milestones ?? []).map((milestone) => ({
      id: milestone.clientRef,
      label:
        state.milestones.find((item) => item.id === milestone.sourceId)?.title ?? 'Marco do molde',
      kind: 'Novo marco',
      detail: 'Pendente · sem data ou evidência anterior',
    })),
    ...draft.tasks.map((task) => ({
      id: task.clientRef,
      label: task.title,
      kind: task.subjectRef ? 'Prática única' : 'Nova tarefa',
      detail: `Prazo ${task.dueDate}`,
    })),
    ...draft.followups.map((followup) => ({
      id: followup.clientRef,
      label: followup.title,
      kind: 'Acompanhamento',
      detail: `A cada ${followup.intervalDays} dias · próxima checagem ${followup.nextCheckDate}`,
    })),
    ...draft.subjects.map((subject) => ({
      id: subject.clientRef,
      label: subjects.find((item) => item.value === subject.clientRef)?.label ?? '',
      kind: subject.kind === 'new' ? 'Nova matéria' : 'Matéria existente',
      detail: subject.kind === 'new' ? 'Um histórico novo' : 'Somente o vínculo será acrescentado',
    })),
    ...draft.studyPrograms.map((program) => ({
      id: program.clientRef,
      label: program.title,
      kind: 'Programa de estudo',
      detail: `${program.minutes} min por prática · ${program.weekdays.length} dias por semana`,
    })),
    ...draft.references.map((reference) => ({
      id: reference.clientRef,
      label:
        reference.kind === 'new'
          ? reference.input.title
          : (state.references?.find((item) => item.id === reference.existing.id)?.title ??
            'Referência indisponível'),
      kind: reference.kind === 'new' ? 'Nova referência' : 'Referência existente',
      detail: `${reference.targets.length} vínculo${reference.targets.length === 1 ? '' : 's'}`,
    })),
    ...draft.relations.map((relation) => ({
      id: relation.clientRef,
      label:
        state.projects.find((project) => project.id === relation.project.id)?.name ??
        'Projeto indisponível',
      kind: 'Relação de projeto',
      detail:
        relation.type === 'depends_on'
          ? relation.direction === 'outgoing'
            ? `${draft.project.name} depende de ${state.projects.find((project) => project.id === relation.project.id)?.name ?? 'projeto indisponível'}`
            : `${state.projects.find((project) => project.id === relation.project.id)?.name ?? 'Projeto indisponível'} depende de ${draft.project.name}`
          : relation.type === 'related_to'
            ? 'Relação informativa'
            : relation.direction === 'incoming'
              ? 'Projeto superior'
              : 'Projeto subordinado',
    })),
  ];
  return (
    <>
      <SectionHeader
        title="Objetivo"
        actions={
          <Button variant="text" size="compact" onClick={() => onEdit('objective')}>
            Editar objetivo
          </Button>
        }
      />
      <dl className="management-values">
        <dt>Nome</dt>
        <dd className="prose">{draft.project.name.trim()}</dd>
        <dt>Resultado</dt>
        <dd className="prose">{draft.project.outcome.trim() || 'Ainda não definido'}</dd>
        <dt>Âmbito</dt>
        <dd>{scope === 'pessoal' ? 'Pessoal' : 'Profissional'}</dd>
      </dl>
      <SectionHeader
        title="Organização"
        actions={
          draft.project.details ? (
            <Button variant="text" size="compact" onClick={() => onEdit('organization')}>
              Editar organização
            </Button>
          ) : undefined
        }
      />
      <dl className="management-values">
        <dt>Situação</dt>
        <dd>{projectStateLabels[details.lifecycle]}</dd>
        <dt>Critério</dt>
        <dd className="prose">{details.criteria.trim() || 'Definir depois'}</dd>
        <dt>Meta</dt>
        <dd>{projectTargetLabel(details)}</dd>
        {details.description.trim() && (
          <>
            <dt>Contexto</dt>
            <dd className="prose">{details.description.trim()}</dd>
          </>
        )}
      </dl>
      {rich ? (
        <>
          <SectionHeader
            title="Preparação do projeto"
            actions={
              <Button variant="text" size="compact" disabled={loading} onClick={onRefresh}>
                Atualizar revisão
              </Button>
            }
          />
          {loading && <Skeleton label="Conferindo a preparação…" />}
          {stale && (
            <p className="error" role="alert">
              Os dados mudaram. Atualize a revisão antes de salvar.
            </p>
          )}
          {preview && (
            <>
              <p className="field-help">
                {preview.counts.stages} etapas · {preview.counts.milestones} marcos ·{' '}
                {preview.counts.tasks} tarefas · {preview.counts.studyPrograms} programas
              </p>
              {preview.firstAction && (
                <p>
                  Primeira ação preparada: <strong>{preview.firstAction.title}</strong> ·{' '}
                  {preview.firstAction.dueDate}
                </p>
              )}
              {!preview.firstAction &&
                (preview.counts.tasks > 0 || preview.counts.studyPrograms > 0) && (
                  <p className="field-help">
                    Sem ação elegível agora. Confira as dependências e a situação do projeto.
                  </p>
                )}
              {preview.occurrences.map((occurrence) => (
                <p key={occurrence.clientRef} className="field-help">
                  {occurrence.title}:{' '}
                  {occurrence.dueDate
                    ? `${occurrence.kind === 'followup' ? 'primeira checagem' : 'primeira prática'} em ${occurrence.dueDate}`
                    : 'sem nova tarefa nesta confirmação; consulte o estado e o período'}
                </p>
              ))}
              {preview.conflicts.length > 0 && (
                <div role="alert" className="error">
                  <p>Revise estes pontos antes de salvar:</p>
                  <ul>
                    {preview.conflicts.map((conflict) => (
                      <li key={conflict.id}>{conflict.message}</li>
                    ))}
                  </ul>
                </div>
              )}
              {preview.warnings.map((warning) => (
                <CheckboxField
                  key={warning.id}
                  label={warning.message}
                  checked={acknowledged.includes(warning.id)}
                  onCheckedChange={(checked) => onAcknowledge(warning.id, checked === true)}
                />
              ))}
            </>
          )}
          {rows.length > 0 && (
            <DataGrid
              rows={rows}
              rowKey={(row) => row.id}
              caption="Itens da preparação"
              columns={[
                { key: 'name', label: 'Item', render: (row) => row.label },
                { key: 'kind', label: 'Efeito', render: (row) => row.kind },
                { key: 'detail', label: 'Contexto', render: (row) => row.detail },
              ]}
            />
          )}
          <Disclosure label="Ajustar a preparação">
            <div className="actions">
              {draft.relations.length > 0 && (
                <Button variant="text" size="compact" onClick={() => onEdit('relations')}>
                  Editar relações
                </Button>
              )}
              {(draft.stages.length > 0 || draft.milestones.length > 0 || draft.template) && (
                <Button variant="text" size="compact" onClick={() => onEdit('structure')}>
                  Editar etapas e marcos
                </Button>
              )}
              {draft.subjects.length > 0 && (
                <Button variant="text" size="compact" onClick={() => onEdit('studies')}>
                  Editar matérias
                </Button>
              )}
              {(draft.tasks.length > 0 ||
                draft.followups.length > 0 ||
                draft.studyPrograms.length > 0) && (
                <Button variant="text" size="compact" onClick={() => onEdit('actions')}>
                  Editar ações
                </Button>
              )}
              {draft.references.length > 0 && (
                <Button variant="text" size="compact" onClick={() => onEdit('references')}>
                  Editar referências
                </Button>
              )}
            </div>
          </Disclosure>
          <p className="field-help">
            A confirmação salva o conjunto. Estudos e tarefas começam sem realizações registradas.
          </p>
        </>
      ) : (
        <p className="field-help">Etapas, marcos e tarefas podem ser adicionados após a criação.</p>
      )}
    </>
  );
}
