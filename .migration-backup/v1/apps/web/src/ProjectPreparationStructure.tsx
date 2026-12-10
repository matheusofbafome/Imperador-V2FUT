import type { PreparedRelation, WorkspaceState } from '@imperador/contracts';
import { ArrowDown, ArrowUp } from 'lucide-react';
import {
  Button,
  CheckboxField,
  Disclosure,
  SelectField,
  TextAreaField,
  TextField,
} from '@imperador/interface-engine/controls';
import { SectionHeader } from '@imperador/interface-engine/primitives';
import { newClientRef, type PreparationContent } from './ProjectPreparationState';

export function PreparationRelations({
  value,
  onChange,
  state,
}: {
  value: PreparedRelation[];
  onChange(value: PreparedRelation[]): void;
  state: WorkspaceState;
}) {
  const projects = state.projects.filter((project) => !project.archivedAt);
  return (
    <>
      <SectionHeader
        title="Como este projeto se conecta"
        actions={
          <Button
            size="compact"
            variant="secondary"
            disabled={!projects.length}
            onClick={() =>
              onChange([
                ...value,
                {
                  clientRef: newClientRef(),
                  project: { id: '', expectedVersion: 0 },
                  direction: 'outgoing',
                  type: 'related_to',
                },
              ])
            }
          >
            Adicionar relação
          </Button>
        }
      />
      {!projects.length && (
        <p className="field-help">
          As relações ficam disponíveis quando houver outro projeto neste contexto.
        </p>
      )}
      {value.map((relation, index) => {
        const update = (patch: Partial<PreparedRelation>) =>
          onChange(
            value.map((item) =>
              item.clientRef === relation.clientRef ? { ...item, ...patch } : item,
            ),
          );
        const type =
          relation.type === 'parent_of'
            ? relation.direction === 'incoming'
              ? 'child'
              : 'parent'
            : relation.type === 'depends_on' && relation.direction === 'incoming'
              ? 'required_by'
              : relation.type;
        return (
          <section
            key={relation.clientRef}
            className="record-form preparation-record"
            aria-label={`Relação ${index + 1}`}
          >
            <div className="project-target-fields">
              <label>
                Relação
                <SelectField
                  aria-label={`Tipo da relação ${index + 1}`}
                  value={type}
                  onValueChange={(next) =>
                    update({
                      type:
                        next === 'child' || next === 'parent'
                          ? 'parent_of'
                          : next === 'required_by'
                            ? 'depends_on'
                            : (next as PreparedRelation['type']),
                      direction:
                        next === 'child' || next === 'required_by' ? 'incoming' : 'outgoing',
                    })
                  }
                  options={[
                    { value: 'related_to', label: 'Relacionado a' },
                    { value: 'depends_on', label: 'Depende de' },
                    { value: 'required_by', label: 'É pré-requisito de' },
                    { value: 'child', label: 'Faz parte de' },
                    { value: 'parent', label: 'Contém o projeto' },
                  ]}
                />
              </label>
              <label>
                Projeto relacionado
                <SelectField
                  aria-label={`Projeto da relação ${index + 1}`}
                  required
                  value={relation.project.id}
                  placeholder="Escolha um projeto"
                  options={projects.map((project) => ({ value: project.id, label: project.name }))}
                  onValueChange={(id) => {
                    const project = projects.find((item) => item.id === id);
                    if (project) update({ project: { id, expectedVersion: project.version } });
                  }}
                />
              </label>
            </div>
            {relation.type === 'depends_on' && (
              <p className="field-help">
                {relation.direction === 'incoming'
                  ? 'O outro projeto aguardará a conclusão deste projeto.'
                  : 'Este projeto aguardará a conclusão do pré-requisito selecionado.'}
              </p>
            )}
            <div className="actions">
              <Button
                size="compact"
                variant="text"
                onClick={() =>
                  onChange(value.filter((item) => item.clientRef !== relation.clientRef))
                }
              >
                Remover relação {index + 1}
              </Button>
            </div>
          </section>
        );
      })}
    </>
  );
}

export function PreparationStructure({
  value,
  onChange,
  state,
  onError,
}: {
  value: PreparationContent;
  onChange(value: PreparationContent): void;
  state: WorkspaceState;
  onError(message: string): void;
}) {
  const source = state.projects.find((project) => project.id === value.template?.sourceProject.id);
  const sourceStages = state.stages.filter((stage) => stage.projectId === source?.id);
  const sourceMilestones = state.milestones.filter(
    (milestone) => milestone.projectId === source?.id,
  );
  const used = (ref: string) =>
    value.tasks.some((task) => task.stageRef === ref) ||
    value.studyPrograms.some((program) => program.stageRef === ref);
  function removeStage(ref: string) {
    if (used(ref)) {
      onError(
        'Esta etapa está vinculada a uma ação ou prática. Escolha outra etapa nesses itens antes de removê-la.',
      );
      return;
    }
    onChange({ ...value, stages: value.stages.filter((stage) => stage.clientRef !== ref) });
  }
  function reorder(index: number, direction: -1 | 1) {
    const stages = [...value.stages],
      next = index + direction;
    if (next < 0 || next >= stages.length) return;
    [stages[index], stages[next]] = [stages[next], stages[index]];
    onChange({ ...value, stages });
  }
  return (
    <>
      <Disclosure label="Aproveitar um projeto como molde">
        <label htmlFor="preparation-template">Projeto de origem</label>
        <SelectField
          id="preparation-template"
          aria-label="Projeto de origem"
          value={source?.id ?? 'none'}
          onValueChange={(id) => {
            if (value.template?.stages.some((stage) => used(stage.clientRef))) {
              onError(
                'Há ações vinculadas às etapas do molde. Revise esses vínculos antes de trocar a origem.',
              );
              return;
            }
            const project = state.projects.find((item) => item.id === id);
            onChange({
              ...value,
              template: project
                ? {
                    sourceProject: { id: project.id, expectedVersion: project.version },
                    stages: [],
                    milestones: [],
                  }
                : null,
            });
          }}
          options={[
            { value: 'none', label: 'Começar sem molde' },
            ...state.projects.map((project) => ({
              value: project.id,
              label: `${project.name}${project.archivedAt ? ' · arquivado' : ''}`,
            })),
          ]}
        />
        {value.template && source && (
          <>
            <p className="field-help">
              Escolha etapas e marcos. Datas, tarefas e realizações anteriores ficam na origem.
            </p>
            {sourceStages.map((stage) => (
              <CheckboxField
                key={stage.id}
                label={`Etapa: ${stage.name}`}
                checked={value.template!.stages.some((item) => item.sourceId === stage.id)}
                onCheckedChange={(checked) => {
                  const previous = value.template!.stages.find(
                    (item) => item.sourceId === stage.id,
                  );
                  if (!checked && previous && used(previous.clientRef)) {
                    onError(
                      'A etapa do molde está em uso. Revise as ações vinculadas antes de removê-la.',
                    );
                    return;
                  }
                  onChange({
                    ...value,
                    template: {
                      ...value.template!,
                      stages: checked
                        ? [
                            ...value.template!.stages,
                            { clientRef: newClientRef(), sourceId: stage.id },
                          ]
                        : value.template!.stages.filter((item) => item.sourceId !== stage.id),
                    },
                  });
                }}
              />
            ))}
            {sourceMilestones.map((milestone) => (
              <CheckboxField
                key={milestone.id}
                label={`Marco: ${milestone.title}`}
                checked={value.template!.milestones.some((item) => item.sourceId === milestone.id)}
                onCheckedChange={(checked) =>
                  onChange({
                    ...value,
                    template: {
                      ...value.template!,
                      milestones: checked
                        ? [
                            ...value.template!.milestones,
                            { clientRef: newClientRef(), sourceId: milestone.id },
                          ]
                        : value.template!.milestones.filter(
                            (item) => item.sourceId !== milestone.id,
                          ),
                    },
                  })
                }
              />
            ))}
            {!sourceStages.length && !sourceMilestones.length && (
              <p className="field-help">
                Este projeto ainda não tem etapas ou marcos para reutilizar.
              </p>
            )}
          </>
        )}
      </Disclosure>
      <SectionHeader
        title="Novas etapas"
        actions={
          <Button
            size="compact"
            variant="secondary"
            onClick={() =>
              onChange({
                ...value,
                stages: [...value.stages, { clientRef: newClientRef(), name: '' }],
              })
            }
          >
            Adicionar etapa
          </Button>
        }
      />
      {value.stages.map((stage, index) => (
        <div key={stage.clientRef} className="record-form preparation-record">
          <label htmlFor={`stage-${stage.clientRef}`}>Etapa {index + 1}</label>
          <TextField
            id={`stage-${stage.clientRef}`}
            required
            maxLength={120}
            value={stage.name}
            onChange={(event) =>
              onChange({
                ...value,
                stages: value.stages.map((item) =>
                  item.clientRef === stage.clientRef ? { ...item, name: event.target.value } : item,
                ),
              })
            }
          />
          <div className="actions">
            <Button
              size="compact"
              variant="text"
              aria-label={`Subir etapa ${index + 1}`}
              disabled={index === 0}
              onClick={() => reorder(index, -1)}
            >
              <ArrowUp size={16} strokeWidth={1.5} aria-hidden />
            </Button>
            <Button
              size="compact"
              variant="text"
              aria-label={`Descer etapa ${index + 1}`}
              disabled={index === value.stages.length - 1}
              onClick={() => reorder(index, 1)}
            >
              <ArrowDown size={16} strokeWidth={1.5} aria-hidden />
            </Button>
            <Button size="compact" variant="text" onClick={() => removeStage(stage.clientRef)}>
              Remover etapa {index + 1}
            </Button>
          </div>
        </div>
      ))}
      <SectionHeader
        title="Novos marcos"
        actions={
          <Button
            size="compact"
            variant="secondary"
            onClick={() =>
              onChange({
                ...value,
                milestones: [
                  ...value.milestones,
                  { clientRef: newClientRef(), title: '', criteria: '', dueDate: null },
                ],
              })
            }
          >
            Adicionar marco
          </Button>
        }
      />
      {value.milestones.map((milestone, index) => {
        const update = (patch: Partial<typeof milestone>) =>
          onChange({
            ...value,
            milestones: value.milestones.map((item) =>
              item.clientRef === milestone.clientRef ? { ...item, ...patch } : item,
            ),
          });
        return (
          <section
            key={milestone.clientRef}
            className="record-form preparation-record"
            aria-label={`Marco ${index + 1}`}
          >
            <label htmlFor={`milestone-${milestone.clientRef}`}>Título do marco {index + 1}</label>
            <TextField
              id={`milestone-${milestone.clientRef}`}
              required
              maxLength={180}
              value={milestone.title}
              onChange={(event) => update({ title: event.target.value })}
            />
            <Disclosure label={`Critério e data do marco ${index + 1}`}>
              <label htmlFor={`criteria-${milestone.clientRef}`}>Critério do marco</label>
              <TextAreaField
                id={`criteria-${milestone.clientRef}`}
                rows={2}
                maxLength={2000}
                value={milestone.criteria}
                onChange={(event) => update({ criteria: event.target.value })}
              />
              <label htmlFor={`date-${milestone.clientRef}`}>Data do marco</label>
              <TextField
                id={`date-${milestone.clientRef}`}
                placeholder="Opcional · aaaa-mm-dd"
                maxLength={10}
                value={milestone.dueDate ?? ''}
                onChange={(event) => update({ dueDate: event.target.value || null })}
              />
            </Disclosure>
            <div className="actions">
              <Button
                size="compact"
                variant="text"
                onClick={() =>
                  onChange({
                    ...value,
                    milestones: value.milestones.filter(
                      (item) => item.clientRef !== milestone.clientRef,
                    ),
                  })
                }
              >
                Remover marco {index + 1}
              </Button>
            </div>
          </section>
        );
      })}
    </>
  );
}
