import { Plus, Trash2 } from "lucide-react";
import { Button } from "@workspace/imperador-design-system/components/ui/button";
import { Input } from "@workspace/imperador-design-system/components/ui/input";
import { Textarea } from "@workspace/imperador-design-system/components/ui/textarea";
import type {
  ProjectTemplateContent,
  ProjectTemplateTask,
} from "@imperador/contracts";
import { removeTemplateTask } from "@/lib/project-template-edit";
import { Checkbox, DarkSelect, Field, priorityLabel } from "./kit";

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
    <fieldset
      disabled={disabled}
      className="m-0 grid min-w-0 gap-5 border-0 p-0"
    >
      <div className="grid gap-3.5">
        <Field label="Resultado esperado do modelo">
          <Textarea
            rows={2}
            value={content.outcome}
            onChange={(e) => edit({ outcome: e.target.value })}
          />
        </Field>
        <Field label="Critérios de conclusão do modelo">
          <Textarea
            rows={2}
            value={content.criteria}
            onChange={(e) => edit({ criteria: e.target.value })}
          />
        </Field>
        <Field label="Contexto do projeto">
          <Textarea
            rows={3}
            value={content.description}
            onChange={(e) => edit({ description: e.target.value })}
          />
        </Field>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Datas são dias após o início da nova instância. Campo vazio mantém a
          ausência de prazo. Duração vazia mantém estimativa desconhecida.
        </p>
      </div>

      <section className="grid gap-3 rounded-xl border border-border bg-muted/20 p-4">
        <h3 className="text-sm font-semibold text-foreground">Etapas</h3>
        {content.stages.map((stage, index) => (
          <div
            className="flex flex-wrap items-end gap-2"
            key={stage.key}
          >
            <div className="min-w-[180px] flex-1">
              <Field label={`Etapa ${index + 1}`}>
                <Input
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
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9"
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
              <Trash2 className="h-3.5 w-3.5" />
              Remover
            </Button>
          </div>
        ))}
        <p className="text-xs text-muted-foreground">
          Para remover uma etapa, retire antes seus vínculos nas tarefas.
        </p>
        <div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9"
            onClick={() =>
              edit({
                stages: [
                  ...content.stages,
                  { key: `stage-${crypto.randomUUID()}`, name: "" },
                ],
              })
            }
          >
            <Plus className="h-3.5 w-3.5" />
            Adicionar etapa
          </Button>
        </div>
      </section>

      <section className="grid gap-3 rounded-xl border border-border bg-muted/20 p-4">
        <h3 className="text-sm font-semibold text-foreground">Marcos</h3>
        {content.milestones.map((milestone, index) => (
          <fieldset
            className="grid min-w-0 gap-3 rounded-lg border border-border bg-card p-3.5"
            key={index}
          >
            <legend className="px-1 font-mono text-[11px] font-medium uppercase tracking-[0.09em] text-muted-foreground">
              Marco {index + 1}
            </legend>
            <Field label={`Título do marco ${index + 1}`}>
              <Input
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
              <Textarea
                rows={2}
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
              <Input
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
            <div className="flex justify-end">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 text-destructive hover:text-destructive"
                onClick={() =>
                  edit({
                    milestones: content.milestones.filter(
                      (_, i) => i !== index,
                    ),
                  })
                }
              >
                <Trash2 className="h-3.5 w-3.5" />
                Remover marco {index + 1}
              </Button>
            </div>
          </fieldset>
        ))}
        <div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9"
            onClick={() =>
              edit({
                milestones: [
                  ...content.milestones,
                  { title: "", criteria: "", dueOffsetDays: null },
                ],
              })
            }
          >
            <Plus className="h-3.5 w-3.5" />
            Adicionar marco
          </Button>
        </div>
      </section>

      <section className="grid gap-3 rounded-xl border border-border bg-muted/20 p-4">
        <h3 className="text-sm font-semibold text-foreground">
          Tarefas e subtarefas
        </h3>
        {content.tasks.map((item, index) => (
          <details
            className="group rounded-lg border border-border bg-card p-3.5"
            key={index}
            open={content.tasks.length === 1 || undefined}
          >
            <summary className="cursor-pointer select-none text-sm font-semibold text-foreground marker:text-muted-foreground group-open:mb-3.5">
              {index + 1}. {item.title || "Nova tarefa"}
            </summary>
            <div className="grid min-w-0 gap-3.5">
              <Field label={`Título da tarefa ${index + 1}`}>
                <Input
                  value={item.title}
                  onChange={(e) => task(index, { title: e.target.value })}
                />
              </Field>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Field label={`Prazo relativo da tarefa ${index + 1}`}>
                  <Input
                    type="number"
                    min={0}
                    value={item.dueOffsetDays ?? ""}
                    onChange={(e) =>
                      task(index, { dueOffsetDays: number(e.target.value) })
                    }
                  />
                </Field>
                <Field label={`Estimativa em minutos da tarefa ${index + 1}`}>
                  <Input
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

              <fieldset className="grid min-w-0 gap-2 rounded-lg border border-border bg-muted/20 p-3">
                <legend className="px-1 font-mono text-[11px] font-medium uppercase tracking-[0.09em] text-muted-foreground">
                  Depende de
                </legend>
                {content.tasks.filter((_, i) => i !== index).length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    Sem outras tarefas.
                  </p>
                ) : (
                  <div className="grid gap-1.5">
                    {content.tasks.map((other, i) =>
                      i === index ? null : (
                        <Checkbox
                          key={i}
                          checked={item.dependsOn?.includes(i) ?? false}
                          onChange={(checked) =>
                            task(index, {
                              dependsOn: checked
                                ? [...(item.dependsOn ?? []), i]
                                : (item.dependsOn ?? []).filter(
                                    (id) => id !== i,
                                  ),
                            })
                          }
                          label={`${i + 1}. ${other.title || "Sem título"}`}
                        />
                      ),
                    )}
                  </div>
                )}
              </fieldset>

              <fieldset className="grid min-w-0 gap-2.5 rounded-lg border border-border bg-muted/20 p-3">
                <legend className="px-1 font-mono text-[11px] font-medium uppercase tracking-[0.09em] text-muted-foreground">
                  Checklist
                </legend>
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
                      className="grid gap-2.5 rounded-lg border border-border bg-card p-3"
                    >
                      <Field
                        label={`Item ${checkIndex + 1} da tarefa ${index + 1}`}
                      >
                        <Input
                          value={check.text}
                          onChange={(e) => editCheck({ text: e.target.value })}
                        />
                      </Field>
                      <Checkbox
                        checked={check.required}
                        onChange={(checked) => editCheck({ required: checked })}
                        label="Obrigatório"
                      />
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
                      <div className="flex justify-end">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-8 text-destructive hover:text-destructive"
                          onClick={() =>
                            task(index, {
                              checklist: item.checklist.filter(
                                (_, i) => i !== checkIndex,
                              ),
                            })
                          }
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Remover item {checkIndex + 1}
                        </Button>
                      </div>
                    </div>
                  );
                })}
                <div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8"
                    onClick={() =>
                      task(index, {
                        checklist: [
                          ...item.checklist,
                          { text: "", required: false, subtaskIndex: null },
                        ],
                      })
                    }
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Adicionar item à tarefa {index + 1}
                  </Button>
                </div>
              </fieldset>

              <div className="flex justify-end">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 text-destructive hover:text-destructive"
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
                  <Trash2 className="h-3.5 w-3.5" />
                  Remover tarefa {index + 1}
                </Button>
              </div>
            </div>
          </details>
        ))}
        <div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9"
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
            <Plus className="h-3.5 w-3.5" />
            Adicionar tarefa
          </Button>
        </div>
      </section>

      <section className="grid gap-3 rounded-xl border border-border bg-muted/20 p-4">
        <h3 className="text-sm font-semibold text-foreground">
          Acompanhamentos
        </h3>
        {(content.followups ?? []).map((followup, index) => (
          <div
            className="grid gap-3 rounded-lg border border-border bg-card p-3.5"
            key={index}
          >
            <Field label={`Acompanhamento ${index + 1}`}>
              <Input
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
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
                <Input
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
            <div className="flex justify-end">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 text-destructive hover:text-destructive"
                onClick={() =>
                  edit({
                    followups: content.followups!.filter((_, i) => i !== index),
                  })
                }
              >
                <Trash2 className="h-3.5 w-3.5" />
                Remover acompanhamento {index + 1}
              </Button>
            </div>
          </div>
        ))}
        <div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9"
            onClick={() =>
              edit({
                followups: [
                  ...(content.followups ?? []),
                  { title: "", intervalDays: 7, startOffsetDays: 0 },
                ],
              })
            }
          >
            <Plus className="h-3.5 w-3.5" />
            Adicionar acompanhamento
          </Button>
        </div>
      </section>
    </fieldset>
  );
}
