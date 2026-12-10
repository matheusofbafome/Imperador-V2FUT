import type {
  PreparedTask,
  PreparedStudyProgram,
  FollowupInterval,
  Scope,
  WorkspaceState,
} from '@imperador/contracts';
import {
  Button,
  CheckboxField,
  Disclosure,
  SelectField,
  TextField,
} from '@imperador/interface-engine/controls';
import { SectionHeader } from '@imperador/interface-engine/primitives';
import { priorityLabels } from './TaskPlanning';
import { dueKindLabels } from './TaskLifecycle';
import { ProgramScheduleFields, initialProgramSchedule } from './ProjectResourceFields';
import {
  initialPreparedTask,
  initialPreparedFollowup,
  initialPreparedProgram,
  newClientRef,
  preparationStages,
  preparationSubjects,
  type PreparationContent,
} from './ProjectPreparationState';

export function PreparationActions({
  value,
  onChange,
  state,
  scope,
  onError,
  onStudies,
}: {
  value: PreparationContent;
  onChange(value: PreparationContent): void;
  state: WorkspaceState;
  scope: Scope;
  onError(message: string): void;
  onStudies(): void;
}) {
  const stages = preparationStages(value, state),
    subjects = preparationSubjects(value, state);
  const stageOptions = [{ value: 'none', label: 'Sem etapa' }, ...stages];
  const updateTask = (task: PreparedTask) =>
    onChange({
      ...value,
      tasks: value.tasks.map((item) => (item.clientRef === task.clientRef ? task : item)),
    });
  const updateProgram = (program: PreparedStudyProgram) =>
    onChange({
      ...value,
      studyPrograms: value.studyPrograms.map((item) =>
        item.clientRef === program.clientRef ? program : item,
      ),
    });
  function removeTask(ref: string) {
    if (
      value.tasks.some(
        (task) =>
          task.parentRef === ref ||
          task.dependencies.some(
            (dependency) => 'clientRef' in dependency && dependency.clientRef === ref,
          ) ||
          task.checklist.some((item) => item.subtaskRef === ref),
      ) ||
      value.references.some((reference) =>
        reference.targets.some((target) => target.type === 'task' && target.clientRef === ref),
      )
    ) {
      onError(
        'Esta ação tem vínculos no rascunho. Revise subtarefas, dependências e referências antes de removê-la.',
      );
      return;
    }
    onChange({ ...value, tasks: value.tasks.filter((task) => task.clientRef !== ref) });
  }
  return (
    <>
      <SectionHeader
        title="O que pode começar"
        actions={
          <>
            <Button
              size="compact"
              variant="secondary"
              onClick={() => onChange({ ...value, tasks: [...value.tasks, initialPreparedTask()] })}
            >
              Adicionar tarefa
            </Button>
            <Button
              size="compact"
              variant="secondary"
              onClick={() =>
                onChange({ ...value, followups: [...value.followups, initialPreparedFollowup()] })
              }
            >
              Adicionar acompanhamento
            </Button>
            {subjects.length > 0 && (
              <Button
                size="compact"
                variant="secondary"
                onClick={() =>
                  onChange({
                    ...value,
                    studyPrograms: [
                      ...value.studyPrograms,
                      initialPreparedProgram(subjects[0].value),
                    ],
                  })
                }
              >
                Adicionar prática recorrente
              </Button>
            )}
            {scope === 'pessoal' && !subjects.length && (
              <Button size="compact" variant="text" onClick={onStudies}>
                Preparar uma matéria
              </Button>
            )}
          </>
        }
      />
      {value.tasks.map((task, index) => {
        const update = (patch: Partial<PreparedTask>) => updateTask({ ...task, ...patch });
        const plan = (patch: Partial<PreparedTask['planning']>) =>
          update({ planning: { ...task.planning, ...patch } });
        return (
          <section
            key={task.clientRef}
            className="record-form preparation-record"
            aria-label={`Tarefa preparada ${index + 1}`}
          >
            <label htmlFor={`title-${task.clientRef}`}>Nome da tarefa {index + 1}</label>
            <TextField
              id={`title-${task.clientRef}`}
              required
              maxLength={180}
              value={task.title}
              onChange={(event) => update({ title: event.target.value })}
            />
            <div className="project-target-fields">
              <label>
                Prazo da tarefa {index + 1}
                <TextField
                  aria-label={`Prazo da tarefa ${index + 1}`}
                  required
                  placeholder="aaaa-mm-dd"
                  maxLength={10}
                  value={task.dueDate}
                  onChange={(event) => update({ dueDate: event.target.value })}
                />
              </label>
              <label>
                Etapa
                <SelectField
                  aria-label={`Etapa da tarefa ${index + 1}`}
                  value={task.stageRef ?? 'none'}
                  options={stageOptions}
                  onValueChange={(ref) => update({ stageRef: ref === 'none' ? null : ref })}
                />
              </label>
            </div>
            {subjects.length > 0 && (
              <label>
                Matéria da prática
                <SelectField
                  aria-label={`Matéria da tarefa ${index + 1}`}
                  value={task.subjectRef ?? 'none'}
                  onValueChange={(ref) => update({ subjectRef: ref === 'none' ? null : ref })}
                  options={[{ value: 'none', label: 'Tarefa sem vínculo de estudo' }, ...subjects]}
                />
              </label>
            )}
            <Disclosure label={`Mais opções da tarefa ${index + 1}`}>
              <div className="project-target-fields">
                <label>
                  Prioridade
                  <SelectField
                    aria-label={`Prioridade da tarefa ${index + 1}`}
                    value={task.priority}
                    options={Object.entries(priorityLabels).map(([id, label]) => ({
                      value: id,
                      label,
                    }))}
                    onValueChange={(priority) =>
                      update({ priority: priority as PreparedTask['priority'] })
                    }
                  />
                </label>
                <label>
                  Estimativa em minutos
                  <TextField
                    aria-label={`Estimativa da tarefa ${index + 1}`}
                    type="number"
                    min={1}
                    max={10080}
                    step={1}
                    value={task.estimateMinutes ?? ''}
                    onChange={(event) =>
                      update({
                        estimateMinutes:
                          event.target.value === '' ? null : Number(event.target.value),
                      })
                    }
                  />
                </label>
              </div>
              <label>
                Tarefa principal
                <SelectField
                  aria-label={`Tarefa principal de ${index + 1}`}
                  value={task.parentRef ?? 'none'}
                  onValueChange={(ref) => update({ parentRef: ref === 'none' ? null : ref })}
                  options={[
                    { value: 'none', label: 'Ação principal' },
                    ...value.tasks
                      .filter((item) => item.clientRef !== task.clientRef && !item.parentRef)
                      .map((item) => ({
                        value: item.clientRef,
                        label: item.title || 'Tarefa sem título',
                      })),
                  ]}
                />
              </label>
              <label>
                Pré-requisito
                <SelectField
                  aria-label={`Adicionar pré-requisito à tarefa ${index + 1}`}
                  value="none"
                  onValueChange={(selected) => {
                    if (selected === 'none') return;
                    const [kind, id] = selected.split(':');
                    const current = state.tasks.find((item) => item.id === id);
                    const dependency =
                      kind === 'draft'
                        ? { clientRef: id }
                        : current
                          ? { id, expectedVersion: current.version }
                          : null;
                    if (dependency) update({ dependencies: [...task.dependencies, dependency] });
                  }}
                  options={[
                    { value: 'none', label: 'Escolher ação anterior' },
                    ...value.tasks
                      .filter(
                        (item) =>
                          item.clientRef !== task.clientRef &&
                          !task.dependencies.some(
                            (dependency) =>
                              'clientRef' in dependency && dependency.clientRef === item.clientRef,
                          ),
                      )
                      .map((item) => ({
                        value: `draft:${item.clientRef}`,
                        label: `${item.title || 'Tarefa sem título'} · neste projeto`,
                      })),
                    ...state.tasks
                      .filter(
                        (item) =>
                          !item.archivedAt &&
                          !task.dependencies.some(
                            (dependency) => 'id' in dependency && dependency.id === item.id,
                          ),
                      )
                      .map((item) => ({ value: `existing:${item.id}`, label: item.title })),
                  ]}
                />
              </label>
              {task.dependencies.length > 0 && (
                <ul className="task-relations">
                  {task.dependencies.map((dependency, dependencyIndex) => (
                    <li key={'clientRef' in dependency ? dependency.clientRef : dependency.id}>
                      <span>
                        {'clientRef' in dependency
                          ? value.tasks.find((item) => item.clientRef === dependency.clientRef)
                              ?.title || 'Tarefa do rascunho'
                          : state.tasks.find((item) => item.id === dependency.id)?.title ||
                            'Tarefa indisponível'}
                      </span>
                      <Button
                        size="compact"
                        variant="text"
                        onClick={() =>
                          update({
                            dependencies: task.dependencies.filter(
                              (_, position) => position !== dependencyIndex,
                            ),
                          })
                        }
                      >
                        Remover pré-requisito {dependencyIndex + 1}
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
              <label>
                Natureza do prazo
                <SelectField
                  aria-label={`Natureza do prazo da tarefa ${index + 1}`}
                  value={task.planning.dueKind}
                  options={Object.entries(dueKindLabels).map(([id, label]) => ({
                    value: id,
                    label,
                  }))}
                  onValueChange={(dueKind) =>
                    plan({ dueKind: dueKind as PreparedTask['planning']['dueKind'] })
                  }
                />
              </label>
              {task.planning.dueKind === 'external' && (
                <label>
                  Fonte do prazo
                  <TextField
                    aria-label={`Fonte do prazo da tarefa ${index + 1}`}
                    required
                    maxLength={2000}
                    value={task.planning.dueSource}
                    onChange={(event) => plan({ dueSource: event.target.value })}
                  />
                </label>
              )}
              <div className="project-target-fields">
                <label>
                  Hora-limite
                  <TextField
                    aria-label={`Hora-limite da tarefa ${index + 1}`}
                    placeholder="Opcional · hh:mm"
                    maxLength={5}
                    value={task.planning.dueTime ?? ''}
                    onChange={(event) => plan({ dueTime: event.target.value || null })}
                  />
                </label>
                <label>
                  Dia de execução
                  <TextField
                    aria-label={`Dia de execução da tarefa ${index + 1}`}
                    placeholder="Opcional · aaaa-mm-dd"
                    maxLength={10}
                    value={task.planning.plannedDate ?? ''}
                    onChange={(event) => plan({ plannedDate: event.target.value || null })}
                  />
                </label>
                <label>
                  Horário de execução
                  <TextField
                    aria-label={`Horário de execução da tarefa ${index + 1}`}
                    placeholder="Opcional · hh:mm"
                    maxLength={5}
                    value={task.planning.plannedTime ?? ''}
                    onChange={(event) => plan({ plannedTime: event.target.value || null })}
                  />
                </label>
              </div>
              <CheckboxField
                label={`Permitir replanejamento da tarefa ${index + 1}`}
                checked={task.planning.planningFlexible}
                onCheckedChange={(checked) => plan({ planningFlexible: checked === true })}
              />
              <label>
                Exceção de descanso
                <TextField
                  aria-label={`Exceção de descanso da tarefa ${index + 1}`}
                  placeholder="Motivo, somente se planejar no fim de semana"
                  maxLength={1000}
                  value={task.planning.restDayException}
                  onChange={(event) => plan({ restDayException: event.target.value })}
                />
              </label>
              <SectionHeader
                title="Pequenos passos"
                actions={
                  <Button
                    size="compact"
                    variant="text"
                    onClick={() =>
                      update({
                        checklist: [
                          ...task.checklist,
                          { clientRef: newClientRef(), text: '', subtaskRef: null },
                        ],
                      })
                    }
                  >
                    Adicionar passo à tarefa {index + 1}
                  </Button>
                }
              />
              {task.checklist.map((check, checkIndex) => (
                <div key={check.clientRef} className="record-form preparation-record">
                  <label>
                    Passo {checkIndex + 1}
                    <TextField
                      aria-label={`Passo ${checkIndex + 1} da tarefa ${index + 1}`}
                      value={check.text}
                      maxLength={300}
                      required
                      onChange={(event) =>
                        update({
                          checklist: task.checklist.map((item) =>
                            item.clientRef === check.clientRef
                              ? { ...item, text: event.target.value }
                              : item,
                          ),
                        })
                      }
                    />
                  </label>
                  {value.tasks.some((item) => item.parentRef === task.clientRef) && (
                    <SelectField
                      aria-label={`Subtarefa do passo ${checkIndex + 1} da tarefa ${index + 1}`}
                      value={check.subtaskRef ?? 'none'}
                      options={[
                        { value: 'none', label: 'Passo sem tarefa própria' },
                        ...value.tasks
                          .filter((item) => item.parentRef === task.clientRef)
                          .map((item) => ({
                            value: item.clientRef,
                            label: item.title || 'Subtarefa sem título',
                          })),
                      ]}
                      onValueChange={(ref) =>
                        update({
                          checklist: task.checklist.map((item) =>
                            item.clientRef === check.clientRef
                              ? { ...item, subtaskRef: ref === 'none' ? null : ref }
                              : item,
                          ),
                        })
                      }
                    />
                  )}
                  <div className="actions">
                    <Button
                      size="compact"
                      variant="text"
                      onClick={() =>
                        update({
                          checklist: task.checklist.filter(
                            (item) => item.clientRef !== check.clientRef,
                          ),
                        })
                      }
                    >
                      Remover passo {checkIndex + 1}
                    </Button>
                  </div>
                </div>
              ))}
            </Disclosure>
            <div className="actions">
              <Button size="compact" variant="text" onClick={() => removeTask(task.clientRef)}>
                Remover tarefa {index + 1}
              </Button>
            </div>
          </section>
        );
      })}
      {value.followups.map((followup, index) => {
        const update = (patch: Partial<typeof followup>) =>
          onChange({
            ...value,
            followups: value.followups.map((item) =>
              item.clientRef === followup.clientRef ? { ...item, ...patch } : item,
            ),
          });
        return (
          <section
            key={followup.clientRef}
            className="record-form preparation-record"
            aria-label={`Acompanhamento preparado ${index + 1}`}
          >
            <SectionHeader title={`Acompanhamento ${index + 1}`} />
            <label>
              Assunto
              <TextField
                aria-label={`Assunto do acompanhamento ${index + 1}`}
                required
                maxLength={180}
                value={followup.title}
                onChange={(event) => update({ title: event.target.value })}
              />
            </label>
            <div className="project-target-fields">
              <label>
                Primeira checagem
                <TextField
                  aria-label={`Primeira checagem ${index + 1}`}
                  required
                  placeholder="aaaa-mm-dd"
                  maxLength={10}
                  value={followup.nextCheckDate}
                  onChange={(event) => update({ nextCheckDate: event.target.value })}
                />
              </label>
              <label>
                Intervalo
                <SelectField
                  aria-label={`Intervalo do acompanhamento ${index + 1}`}
                  value={String(followup.intervalDays)}
                  onValueChange={(days) =>
                    update({ intervalDays: Number(days) as FollowupInterval })
                  }
                  options={[3, 5, 7, 15, 30].map((days) => ({
                    value: String(days),
                    label: `${days} dias`,
                  }))}
                />
              </label>
            </div>
            <label>
              Limite externo
              <TextField
                aria-label={`Limite externo do acompanhamento ${index + 1}`}
                placeholder="Opcional · aaaa-mm-dd"
                maxLength={10}
                value={followup.externalDueDate ?? ''}
                onChange={(event) => update({ externalDueDate: event.target.value || null })}
              />
            </label>
            <div className="actions">
              <Button
                size="compact"
                variant="text"
                onClick={() =>
                  onChange({
                    ...value,
                    followups: value.followups.filter(
                      (item) => item.clientRef !== followup.clientRef,
                    ),
                  })
                }
              >
                Remover acompanhamento {index + 1}
              </Button>
            </div>
          </section>
        );
      })}
      {value.studyPrograms.map((program, index) => (
        <section
          key={program.clientRef}
          className="record-form preparation-record"
          aria-label={`Prática recorrente ${index + 1}`}
        >
          <SectionHeader title={`Prática recorrente ${index + 1}`} />
          <div className="project-target-fields">
            <label>
              Matéria
              <SelectField
                aria-label={`Matéria do programa ${index + 1}`}
                required
                value={program.subjectRef}
                options={subjects}
                onValueChange={(subjectRef) => updateProgram({ ...program, subjectRef })}
              />
            </label>
            <label>
              Etapa
              <SelectField
                aria-label={`Etapa do programa ${index + 1}`}
                value={program.stageRef ?? 'none'}
                options={stageOptions}
                onValueChange={(ref) =>
                  updateProgram({ ...program, stageRef: ref === 'none' ? null : ref })
                }
              />
            </label>
          </div>
          <ProgramScheduleFields
            prefix={program.clientRef}
            value={initialProgramSchedule({ ...program, minutes: program.minutes || undefined })}
            onChange={(schedule) =>
              updateProgram({
                ...program,
                ...schedule,
                minutes: Number(schedule.minutes),
                endDate: schedule.endDate || null,
                time: schedule.time || null,
              })
            }
          />
          <div className="actions">
            <Button
              size="compact"
              variant="text"
              onClick={() => {
                if (
                  value.references.some((reference) =>
                    reference.targets.some(
                      (target) =>
                        target.type === 'program' && target.clientRef === program.clientRef,
                    ),
                  )
                ) {
                  onError(
                    'Esta prática tem uma referência vinculada. Revise o vínculo antes de removê-la.',
                  );
                  return;
                }
                onChange({
                  ...value,
                  studyPrograms: value.studyPrograms.filter(
                    (item) => item.clientRef !== program.clientRef,
                  ),
                });
              }}
            >
              Remover prática recorrente {index + 1}
            </Button>
          </div>
        </section>
      ))}
    </>
  );
}
