import type { ProjectTemplateContent } from "@imperador/contracts";

/** Index references are structural links; removing a referenced task must be an explicit edit first. */
export function removeTemplateTask(
  content: ProjectTemplateContent,
  index: number,
): ProjectTemplateContent {
  if (!content.tasks[index])
    throw new Error("Tarefa do modelo não encontrada.");
  if (
    content.tasks.some(
      (task, position) =>
        position !== index &&
        (task.parentIndex === index ||
          task.dependsOn?.includes(index) ||
          task.checklist.some(
            (item) => typeof item !== "string" && item.subtaskIndex === index,
          )),
    )
  )
    throw new Error(
      "Remova os vínculos de subtarefas, dependências e checklist antes de excluir esta tarefa do modelo.",
    );
  const shift = (value: number | null | undefined) =>
    value == null ? null : value > index ? value - 1 : value;
  return {
    ...content,
    tasks: content.tasks
      .filter((_, position) => position !== index)
      .map((task) => ({
        ...task,
        parentIndex: shift(task.parentIndex),
        dependsOn: task.dependsOn?.map((value) => shift(value)!),
        checklist: task.checklist.map((item) =>
          typeof item === "string"
            ? item
            : { ...item, subtaskIndex: shift(item.subtaskIndex) },
        ),
      })),
  };
}
