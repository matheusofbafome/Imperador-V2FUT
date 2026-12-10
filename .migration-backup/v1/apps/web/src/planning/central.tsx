// L2 — Central: ações diretas (Concluir/Registrar avanço) e selo "Em foco agora".
// Mesmos comandos de /tarefas (task.progress com versão), via TaskQuickActions.
import { useState } from 'react';
import type { PriorityReason, Task } from '@imperador/contracts';
import { QuickProgress, TaskQuickActions } from '../QuickProgress';
import { useApp } from '../state';
import { priorityReasonLabels } from './shared';

/** Ações rápidas de uma tarefa na Central, com o diálogo de avanço embutido por tarefa. */
export function PlanningQuickActions({ taskId }: { taskId: string }) {
  const { state } = useApp();
  const [progressTask, setProgressTask] = useState<Task | null>(null);
  const [progressDraft, setProgressDraft] = useState({ note: '', version: 0 });
  const task = state?.tasks.find((item) => item.id === taskId);
  if (!task) return null;
  return (
    <>
      <TaskQuickActions
        task={task}
        collapsed
        onProgress={(value) => {
          setProgressDraft({ note: '', version: value.version });
          setProgressTask(value);
        }}
        onComplete={() => undefined}
      />
      {progressTask && (
        <QuickProgress
          task={progressTask}
          draft={progressDraft}
          onDraft={setProgressDraft}
          onClose={() => setProgressTask(null)}
        />
      )}
    </>
  );
}

/** Motivo da prioridade; a tarefa em foco ganha um selo, nunca só texto. */
export function PriorityReason({ reason }: { reason: PriorityReason }) {
  const label = priorityReasonLabels[reason];
  return reason === 'focus' ? (
    <span className="focus-badge">{label}</span>
  ) : (
    <span className="field-help">{label}</span>
  );
}
