import type {
  ProjectTemplateContent,
  ProjectTemplateTask,
} from "@imperador/contracts";
import { removeTemplateTask } from "@/lib/project-template-edit";
import { DarkSelect, Field, priorityLabel } from "./kit";

export function ProjectTemplateContentEditor({
  content,
  onChange,
  onError,
  disabled,
}: {
  content: ProjectTemplateContent;
  onChange: (content: ProjectTemplateContent) => void;
  onError: (message: string) => void;
  disabled: boolean;
}) {
  const edit = (patch: Partial<ProjectTemplateContent>) =>
    onChange({ ...content, ...patch });
  const task = (index: number, patch: Partial<ProjectTemplateTask>) =>
    edit({
      tasks: content.tasks.map((item, position) =>
        position === index ? { ...item, ...patch } : item,
      ),
    });
  const number = (value: string) => (value === "" ? null : Number(value));
  return (
    <fieldset disabled={disabled} className="c-template-fields">
      <Field label="Resultado esperado do modelo">
        <textarea
          className="c-input"
          value={content.outcome}
          onChange={(e) => edit({ outcome: e.target.value })}
        />
      </Field>
      <Field label="Critérios de conclusão do modelo">
        <textarea
          className="c-input"
          value={content.criteria}
          onChange={(e) => edit({ criteria: e.target.value })}
        />
      </Field>
      <Field label="Contexto do projeto">
        <textarea
          className="c-input"
          value={content.description}
          onChange={(e) => edit({ description: e.target.value })}
        />
      </Field>
      <p className="c-item-sub">
        Datas são dias após o início da nova instância. Campo vazio mantém a
        ausência de prazo. Duração vazia mantém estimativa desconhecida.
      </p>
      <section>
        <h3>Etapas</h3>
        {content.stages.map((stage, index) => (
          <div className="c-template-row" key={stage.key}>
            <Field label={`Etapa ${index + 1}`}>
              <input
                className="c-input"
                value={stage.name}
                onChange={(e) =>
                  edit({
                    stages: content.stages.map((item) =>
                      item.key === stage.key
                        ? { ...item, name: e.target.value }
                        : item,
                    ),
                  })
                }
              />
            </Field>
            <button
              className="c-secondary c-sm"
              disabled={content.tasks.some(
                (item) => item.stageKey === stage.key,
              )}
              onClick={() =>
                edit({
                  stages: content.stages.filter(
                    (item) => item.key !== stage.key,
                  ),
                })
              }
              aria-label={`Remover etapa ${index + 1}`}
            >
              Remover
            </button>
          </div>
        ))}
        <p className="c-item-sub">
          Para remover uma etapa, retire antes seus vínculos nas tarefas.
        </p>
        <button
          className="c-secondary"
          onClick={() =>
            edit({
              stages: [
                ...content.stages,
                { key: `stage-${crypto.randomUUID()}`, name: "" },
              ],
            })
          }
        >
          Adicionar etapa
        </button>
      </section>
      <section>
        <h3>Marcos</h3>
        {content.milestones.map((milestone, index) => (
          <fieldset className="c-card c-pad c-template-fields" key={index}>
            <legend>Marco {index + 1}</legend>
            <Field label={`Título do marco ${index + 1}`}>
              <input
                className="c-input"
                value={milestone.title}
                onChange={(e) =>
                  edit({
                    milestones: content.milestones.map((item, i) =>
                      i === index ? { ...item, title: e.target.value } : item,
                    ),
                  })
                }
              />
            </Field>
            <Field label={`Critérios do marco ${index + 1}`}>
              <textarea
                className="c-input"
                value={milestone.criteria}
                onChange={(e) =>
                  edit({
                    milestones: content.milestones.map((item, i) =>
                      i === index
                        ? { ...item, criteria: e.target.value }
                        : item,
                    ),
                  })
                }
              />
            </Field>
            <Field label={`Dias após início · marco ${index + 1}`}>
              <input
                className="c-input"
                type="number"
                min={0}
                value={milestone.dueOffsetDays ?? ""}
                onChange={(e) =>
                  edit({
                    milestones: content.milestones.map((item, i) =>
                      i === index
                        ? { ...item, dueOffsetDays: number(e.target.value) }
                        : item,
                    ),
                  })
                }
              />
            </Field>
            <button
              className="c-secondary c-sm"
              onClick={() =>
                edit({
                  milestones: content.milestones.filter((_, i) => i !== index),
                })
              }
            >
              Remover marco {index + 1}
            </button>
          </fieldset>
        ))}
        <button
          className="c-secondary"
          onClick={() =>
            edit({
              milestones: [
                ...content.milestones,
                { title: "", criteria: "", dueOffsetDays: null },
              ],
            })
          }
        >
          Adicionar marco
        </button>
      </section>
      <section>
        <h3>Tarefas e subtarefas</h3>
        {content.tasks.map((item, index) => (
          <details
            className="c-card c-pad c-template-task"
            key={index}
            open={content.tasks.length === 1 || undefined}
          >
            <summary>
              {index + 1}. {item.title || "Nova tarefa"}
            </summary>
            <div className="c-template-fields">
              <Field label={`Título da tarefa ${index + 1}`}>
                <input
                  className="c-input"
                  value={item.title}
                  onChange={(e) => task(index, { title: e.target.value })}
                />
              </Field>
              <div className="c-row">
                <Field label={`Etapa da tarefa ${index + 1}`}>
                  <DarkSelect
                    disabled={disabled}
                    value={item.stageKey ?? ""}
                    onChange={(stageKey) =>
                      task(index, { stageKey: stageKey || null })
                    }
                    options={[
                      { value: "", label: "Sem etapa" },
                      ...content.stages.map((stage) => ({
                        value: stage.key,
                        label: stage.name || "Etapa sem nome",
                      })),
                    ]}
                  />
                </Field>
                <Field label={`Tarefa principal de ${index + 1}`}>
                  <DarkSelect
                    disabled={disabled}
                    value={
                      item.parentIndex == null ? "" : String(item.parentIndex)
                    }
                    onChange={(parentIndex) =>
                      task(index, { parentIndex: number(parentIndex) })
                    }
                    options={[
                      { value: "", label: "Tarefa principal" },
                      ...content.tasks.flatMap((other, i) =>
                        i === index
                          ? []
                          : [
                              {
                                value: String(i),
                                label: `${i + 1}. ${other.title || "Sem título"}`,
                              },
                            ],
                      ),
                    ]}
                  />
                </Field>
              </div>
              <div className="c-row3">
                <Field label={`Prazo relativo da tarefa ${index + 1}`}>
                  <input
                    className="c-input"
                    type="number"
                    min={0}
                    value={item.dueOffsetDays ?? ""}
                    onChange={(e) =>
                      task(index, { dueOffsetDays: number(e.target.value) })
                    }
                  />
                </Field>
                <Field label={`Estimativa em minutos da tarefa ${index + 1}`}>
                  <input
                    className="c-input"
                    type="number"
                    min={1}
                    value={item.estimateMinutes ?? ""}
                    onChange={(e) =>
                      task(index, { estimateMinutes: number(e.target.value) })
                    }
                  />
                </Field>
                <Field label={`Prioridade da tarefa ${index + 1}`}>
                  <DarkSelect
                    disabled={disabled}
                    value={item.priority}
                    onChange={(priority) =>
                      task(index, {
                        priority: priority as ProjectTemplateTask["priority"],
                      })
                    }
                    options={Object.entries(priorityLabel).map(
                      ([value, label]) => ({ value, label }),
                    )}
                  />
                </Field>
              </div>
              <fieldset>
                <legend>Depende de</legend>
                {content.tasks.filter((_, i) => i !== index).length === 0 ? (
                  <p className="c-item-sub">Sem outras tarefas.</p>
                ) : (
                  content.tasks.map((other, i) =>
                    i === index ? null : (
                      <label key={i} className="c-template-check">
                        <input
                          type="checkbox"
                          checked={item.dependsOn?.includes(i) ?? false}
                          onChange={(e) =>
                            task(index, {
                              dependsOn: e.target.checked
                                ? [...(item.dependsOn ?? []), i]
                                : (item.dependsOn ?? []).filter(
                                    (id) => id !== i,
                                  ),
                            })
                          }
                        />
                        {i + 1}. {other.title || "Sem título"}
                      </label>
                    ),
                  )
                )}
              </fieldset>
              <fieldset>
                <legend>Checklist</legend>
                {item.checklist.map((raw, checkIndex) => {
                  const check =
                    typeof raw === "string"
                      ? { text: raw, required: false, subtaskIndex: null }
                      : raw;
                  const editCheck = (patch: Partial<typeof check>) =>
                    task(index, {
                      checklist: item.checklist.map((current, position) =>
                        position === checkIndex
                          ? { ...check, ...patch }
                          : current,
                      ),
                    });
                  return (
                    <div
                      key={checkIndex}
                      className="c-template-fields c-card c-pad"
                    >
                      <Field
                        label={`Item ${checkIndex + 1} da tarefa ${index + 1}`}
                      >
                        <input
                          className="c-input"
                          value={check.text}
                          onChange={(e) => editCheck({ text: e.target.value })}
                        />
                      </Field>
                      <label className="c-template-check">
                        <input
                          type="checkbox"
                          checked={check.required}
                          onChange={(e) =>
                            editCheck({ required: e.target.checked })
                          }
                        />
                        Obrigatório
                      </label>
                      <Field label={`Subtarefa do item ${checkIndex + 1}`}>
                        <DarkSelect
                          disabled={disabled}
                          value={
                            check.subtaskIndex == null
                              ? ""
                              : String(check.subtaskIndex)
                          }
                          onChange={(subtaskIndex) =>
                            editCheck({ subtaskIndex: number(subtaskIndex) })
                          }
                          options={[
                            {
                              value: "",
                              label: "Item de checklist independente",
                            },
                            ...content.tasks.flatMap((child, i) =>
                              child.parentIndex === index
                                ? [
                                    {
                                      value: String(i),
                                      label: `${i + 1}. ${child.title || "Sem título"}`,
                                    },
                                  ]
                                : [],
                            ),
                          ]}
                        />
                      </Field>
                      <button
                        className="c-secondary c-sm"
                        onClick={() =>
                          task(index, {
                            checklist: item.checklist.filter(
                              (_, i) => i !== checkIndex,
                            ),
                          })
                        }
                      >
                        Remover item {checkIndex + 1}
                      </button>
                    </div>
                  );
                })}
                <button
                  className="c-secondary c-sm"
                  onClick={() =>
                    task(index, {
                      checklist: [
                        ...item.checklist,
                        { text: "", required: false, subtaskIndex: null },
                      ],
                    })
                  }
                >
                  Adicionar item à tarefa {index + 1}
                </button>
              </fieldset>
              <button
                className="c-secondary c-sm"
                onClick={() => {
                  try {
                    onChange(removeTemplateTask(content, index));
                  } catch (error) {
                    onError(
                      error instanceof Error
                        ? error.message
                        : "Não foi possível remover a tarefa.",
                    );
                  }
                }}
              >
                Remover tarefa {index + 1}
              </button>
            </div>
          </details>
        ))}
        <button
          className="c-secondary"
          onClick={() =>
            edit({
              tasks: [
                ...content.tasks,
                {
                  title: "",
                  stageKey: null,
                  dueOffsetDays: null,
                  priority: "normal",
                  estimateMinutes: null,
                  checklist: [],
                  parentIndex: null,
                  dependsOn: [],
                },
              ],
            })
          }
        >
          Adicionar tarefa
        </button>
      </section>
      <section>
        <h3>Acompanhamentos</h3>
        {(content.followups ?? []).map((followup, index) => (
          <div className="c-card c-pad c-template-fields" key={index}>
            <Field label={`Acompanhamento ${index + 1}`}>
              <input
                className="c-input"
                value={followup.title}
                onChange={(e) =>
                  edit({
                    followups: content.followups!.map((item, i) =>
                      i === index ? { ...item, title: e.target.value } : item,
                    ),
                  })
                }
              />
            </Field>
            <div className="c-row">
              <Field label={`Intervalo do acompanhamento ${index + 1}`}>
                <DarkSelect
                  disabled={disabled}
                  value={String(followup.intervalDays)}
                  onChange={(value) =>
                    edit({
                      followups: content.followups!.map((item, i) =>
                        i === index
                          ? {
                              ...item,
                              intervalDays: Number(
                                value,
                              ) as typeof item.intervalDays,
                            }
                          : item,
                      ),
                    })
                  }
                  options={[3, 5, 7, 15, 30].map((days) => ({
                    value: String(days),
                    label: `${days} dias`,
                  }))}
                />
              </Field>
              <Field label={`Dias até primeira checagem ${index + 1}`}>
                <input
                  className="c-input"
                  type="number"
                  min={0}
                  value={followup.startOffsetDays}
                  onChange={(e) =>
                    edit({
                      followups: content.followups!.map((item, i) =>
                        i === index
                          ? { ...item, startOffsetDays: Number(e.target.value) }
                          : item,
                      ),
                    })
                  }
                />
              </Field>
            </div>
            <button
              className="c-secondary c-sm"
              onClick={() =>
                edit({
                  followups: content.followups!.filter((_, i) => i !== index),
                })
              }
            >
              Remover acompanhamento {index + 1}
            </button>
          </div>
        ))}
        <button
          className="c-secondary"
          onClick={() =>
            edit({
              followups: [
                ...(content.followups ?? []),
                { title: "", intervalDays: 7, startOffsetDays: 0 },
              ],
            })
          }
        >
          Adicionar acompanhamento
        </button>
      </section>
    </fieldset>
  );
}
