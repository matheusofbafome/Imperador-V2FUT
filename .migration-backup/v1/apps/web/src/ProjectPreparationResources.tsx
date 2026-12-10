import type {
  PreparedReference,
  PreparedSubject,
  ReferenceTarget,
  WorkspaceState,
} from '@imperador/contracts';
import {
  Button,
  CheckboxField,
  Disclosure,
  SelectField,
} from '@imperador/interface-engine/controls';
import { SectionHeader } from '@imperador/interface-engine/primitives';
import { ReferenceFields, SubjectFields, initialReference } from './ProjectResourceFields';
import {
  newClientRef,
  preparationSubjects,
  type PreparationContent,
} from './ProjectPreparationState';

export function PreparationSubjects({
  value,
  onChange,
  state,
  onError,
  onPrepare,
}: {
  value: PreparationContent;
  onChange(value: PreparationContent): void;
  state: WorkspaceState;
  onError(message: string): void;
  onPrepare(subjectRef: string, recurring: boolean): void;
}) {
  const subjects = (state.subjects ?? []).filter((subject) => !subject.archivedAt);
  const update = (subject: PreparedSubject) =>
    onChange({
      ...value,
      subjects: value.subjects.map((item) =>
        item.clientRef === subject.clientRef ? subject : item,
      ),
    });
  function remove(ref: string) {
    if (
      value.tasks.some((task) => task.subjectRef === ref) ||
      value.studyPrograms.some((program) => program.subjectRef === ref) ||
      value.references.some((reference) =>
        reference.targets.some((target) => target.type === 'subject' && target.clientRef === ref),
      )
    ) {
      onError(
        'Esta matéria está vinculada a uma prática ou referência do rascunho. Revise esses vínculos antes de removê-la.',
      );
      return;
    }
    onChange({ ...value, subjects: value.subjects.filter((subject) => subject.clientRef !== ref) });
  }
  return (
    <>
      <SectionHeader
        title="O que este projeto envolve aprender"
        actions={
          <>
            <Button
              size="compact"
              variant="secondary"
              disabled={!subjects.length}
              onClick={() =>
                onChange({
                  ...value,
                  subjects: [
                    ...value.subjects,
                    {
                      clientRef: newClientRef(),
                      kind: 'existing',
                      existing: { id: '', expectedVersion: 0 },
                    },
                  ],
                })
              }
            >
              Vincular matéria existente
            </Button>
            <Button
              size="compact"
              variant="secondary"
              onClick={() =>
                onChange({
                  ...value,
                  subjects: [
                    ...value.subjects,
                    { clientRef: newClientRef(), kind: 'new', input: { name: '', objective: '' } },
                  ],
                })
              }
            >
              Preparar nova matéria
            </Button>
          </>
        }
      />
      {value.subjects.map((subject, index) => {
        const current =
          subject.kind === 'existing'
            ? subjects.find((item) => item.id === subject.existing.id)
            : null;
        const ready =
          subject.kind === 'new' ? Boolean(subject.input.name.trim()) : Boolean(current);
        return (
          <section
            key={subject.clientRef}
            className="record-form preparation-record"
            aria-label={`Matéria ${index + 1}`}
          >
            {subject.kind === 'new' ? (
              <SubjectFields
                value={subject.input}
                prefix={subject.clientRef}
                onChange={(input) => update({ ...subject, input })}
              />
            ) : (
              <>
                <label htmlFor={`subject-${subject.clientRef}`}>
                  Matéria existente {index + 1}
                </label>
                <SelectField
                  id={`subject-${subject.clientRef}`}
                  aria-label={`Matéria existente ${index + 1}`}
                  required
                  value={subject.existing.id}
                  placeholder="Escolha a matéria"
                  options={subjects.map((item) => ({ value: item.id, label: item.name }))}
                  onValueChange={(id) => {
                    const selected = subjects.find((item) => item.id === id);
                    if (selected)
                      update({ ...subject, existing: { id, expectedVersion: selected.version } });
                  }}
                />
                {current?.objective && <p className="field-help">{current.objective}</p>}
                <p className="field-help">
                  O vínculo conserva o histórico e o objetivo desta matéria.
                </p>
              </>
            )}
            <div className="actions">
              <Button
                size="compact"
                variant="text"
                disabled={!ready}
                onClick={() => onPrepare(subject.clientRef, false)}
              >
                Preparar prática única
              </Button>
              <Button
                size="compact"
                variant="text"
                disabled={!ready}
                onClick={() => onPrepare(subject.clientRef, true)}
              >
                Preparar prática recorrente
              </Button>
              <Button size="compact" variant="text" onClick={() => remove(subject.clientRef)}>
                Remover matéria {index + 1}
              </Button>
            </div>
          </section>
        );
      })}
    </>
  );
}

export function PreparationReferences({
  value,
  onChange,
  state,
}: {
  value: PreparationContent;
  onChange(value: PreparationContent): void;
  state: WorkspaceState;
}) {
  const references = (state.references ?? []).filter((reference) => !reference.archivedAt);
  const subjects = preparationSubjects(value, state);
  const targets: Array<{ type: ReferenceTarget; clientRef: string | null; label: string }> = [
    { type: 'project', clientRef: null, label: 'Projeto' },
    ...value.tasks.map((task) => ({
      type: 'task' as const,
      clientRef: task.clientRef,
      label: `Tarefa: ${task.title || 'Sem título'}`,
    })),
    ...value.milestones.map((milestone) => ({
      type: 'milestone' as const,
      clientRef: milestone.clientRef,
      label: `Marco: ${milestone.title || 'Sem título'}`,
    })),
    ...(value.template?.milestones ?? []).map((milestone) => ({
      type: 'milestone' as const,
      clientRef: milestone.clientRef,
      label: `Marco: ${state.milestones.find((item) => item.id === milestone.sourceId)?.title ?? 'Marco do molde'}`,
    })),
    ...subjects.map((subject) => ({
      type: 'subject' as const,
      clientRef: subject.value,
      label: `Matéria: ${subject.label}`,
    })),
    ...value.studyPrograms.map((program) => ({
      type: 'program' as const,
      clientRef: program.clientRef,
      label: `Programa: ${program.title || 'Sem título'}`,
    })),
  ];
  const update = (reference: PreparedReference) =>
    onChange({
      ...value,
      references: value.references.map((item) =>
        item.clientRef === reference.clientRef ? reference : item,
      ),
    });
  return (
    <>
      <SectionHeader
        title="Fontes e contexto"
        actions={
          <>
            <Button
              size="compact"
              variant="secondary"
              disabled={!references.length}
              onClick={() =>
                onChange({
                  ...value,
                  references: [
                    ...value.references,
                    {
                      clientRef: newClientRef(),
                      kind: 'existing',
                      existing: { id: '', expectedVersion: 0 },
                      targets: [{ type: 'project', clientRef: null }],
                    },
                  ],
                })
              }
            >
              Vincular referência existente
            </Button>
            <Button
              size="compact"
              variant="secondary"
              onClick={() =>
                onChange({
                  ...value,
                  references: [
                    ...value.references,
                    {
                      clientRef: newClientRef(),
                      kind: 'new',
                      input: initialReference(),
                      targets: [{ type: 'project', clientRef: null }],
                    },
                  ],
                })
              }
            >
              Preparar nova referência
            </Button>
          </>
        }
      />
      {value.references.map((reference, index) => (
        <section
          key={reference.clientRef}
          className="record-form preparation-record"
          aria-label={`Referência ${index + 1}`}
        >
          {reference.kind === 'new' ? (
            <ReferenceFields
              value={reference.input}
              prefix={reference.clientRef}
              onChange={(input) => update({ ...reference, input })}
            />
          ) : (
            <>
              <label htmlFor={`reference-${reference.clientRef}`}>
                Referência existente {index + 1}
              </label>
              <SelectField
                id={`reference-${reference.clientRef}`}
                aria-label={`Referência existente ${index + 1}`}
                required
                value={reference.existing.id}
                placeholder="Escolha a referência"
                options={references.map((item) => ({ value: item.id, label: item.title }))}
                onValueChange={(id) => {
                  const selected = references.find((item) => item.id === id);
                  if (selected)
                    update({ ...reference, existing: { id, expectedVersion: selected.version } });
                }}
              />
            </>
          )}
          <Disclosure label={`Onde usar a referência ${index + 1}`}>
            {targets.map((target) => (
              <CheckboxField
                key={`${target.type}:${target.clientRef}`}
                label={target.label}
                checked={reference.targets.some(
                  (item) => item.type === target.type && item.clientRef === target.clientRef,
                )}
                onCheckedChange={(checked) =>
                  update({
                    ...reference,
                    targets: checked
                      ? [...reference.targets, { type: target.type, clientRef: target.clientRef }]
                      : reference.targets.filter(
                          (item) =>
                            !(item.type === target.type && item.clientRef === target.clientRef),
                        ),
                  })
                }
              />
            ))}
          </Disclosure>
          <div className="actions">
            <Button
              size="compact"
              variant="text"
              onClick={() =>
                onChange({
                  ...value,
                  references: value.references.filter(
                    (item) => item.clientRef !== reference.clientRef,
                  ),
                })
              }
            >
              Remover referência {index + 1}
            </Button>
          </div>
        </section>
      ))}
    </>
  );
}
