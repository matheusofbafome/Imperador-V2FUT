// TAR-04: regras puras do Kanban operacional. Cada gesto (arrastar, teclado, menu) vira um
// comando de domínio já existente — nada aqui grava estado nem inventa regra própria.
import type { Command, Scope, Task, TaskPriority, TaskStatus } from '@imperador/contracts';

export type DropPlan =
  | { kind: 'noop' }
  | { kind: 'refused'; reason: string }
  | { kind: 'needs-reason'; target: 'waiting' }
  | { kind: 'command'; command: Command };

const stateTargets = ['inbox', 'open', 'in_progress', 'waiting', 'cancelled'] as const;

/** Colunas na ordem do quadro (a mesma de groupTasksByStatus). */
export const boardStatuses: TaskStatus[] = [
  'inbox',
  'open',
  'in_progress',
  'waiting',
  'completed',
  'cancelled',
];

/** Traduz "soltar a tarefa na coluna X" no comando de domínio correspondente. */
export function statusDropPlan(
  task: Task,
  target: TaskStatus,
  scope: Scope,
  options: { readOnly?: boolean; waitingReason?: string } = {},
): DropPlan {
  if (task.status === target) return { kind: 'noop' };
  if (options.readOnly)
    return { kind: 'refused', reason: 'Registro arquivado ou indisponível: restaure antes de mover.' };
  const base = { scope, taskId: task.id, expectedVersion: task.version };
  if (task.status === 'completed') {
    if (target === 'open') return { kind: 'command', command: { type: 'task.reopen', ...base } };
    return { kind: 'refused', reason: 'Reabra a tarefa concluída antes de mudar a situação.' };
  }
  if (target === 'completed')
    return task.status === 'cancelled'
      ? { kind: 'refused', reason: 'Retome a tarefa cancelada antes de concluir.' }
      : {
          kind: 'command',
          command: { type: 'task.progress', ...base, kind: 'complete', note: '' },
        };
  if (task.status === 'cancelled' && target !== 'open')
    return { kind: 'refused', reason: 'Retome a tarefa cancelada (Aberta) antes de continuar.' };
  if (target === 'waiting') {
    const reason = options.waitingReason?.trim();
    if (!reason) return { kind: 'needs-reason', target: 'waiting' };
    return {
      kind: 'command',
      command: { type: 'task.state', ...base, status: 'waiting', waitingReason: reason },
    };
  }
  if ((stateTargets as readonly string[]).includes(target))
    return {
      kind: 'command',
      command: {
        type: 'task.state',
        ...base,
        status: target as (typeof stateTargets)[number],
        waitingReason: '',
      },
    };
  return { kind: 'refused', reason: 'Situação desconhecida.' };
}

/** Vizinha de coluna (esquerda/direita) para o atalho de teclado. */
export function adjacentStatus(from: TaskStatus, delta: -1 | 1, visible: readonly TaskStatus[] = boardStatuses) {
  const index = visible.indexOf(from);
  return index < 0 ? null : (visible[index + delta] ?? null);
}

/**
 * A posição de `task.reorder` é o índice na sequência do projeto (todas as situações) sem a
 * tarefa movida. `projectTasks` já vem na ordem do servidor (project, position, id).
 */
export function reorderPlan(
  projectTasks: readonly Task[],
  taskId: string,
  neighborId: string,
  placement: 'before' | 'after',
  scope: Scope,
): DropPlan {
  const task = projectTasks.find((item) => item.id === taskId);
  const neighbor = projectTasks.find((item) => item.id === neighborId);
  if (!task || !neighbor)
    return { kind: 'refused', reason: 'A tarefa mudou de lugar. Atualize o quadro.' };
  if (task.projectId !== neighbor.projectId)
    return { kind: 'refused', reason: 'Só é possível reordenar dentro do mesmo projeto.' };
  if (task.id === neighbor.id) return { kind: 'noop' };
  const sequence = projectTasks.filter((item) => item.id !== taskId);
  const position = sequence.findIndex((item) => item.id === neighborId) + (placement === 'after' ? 1 : 0);
  const current = projectTasks.findIndex((item) => item.id === taskId);
  if (position === current) return { kind: 'noop' };
  return {
    kind: 'command',
    command: { type: 'task.reorder', scope, taskId, expectedVersion: task.version, position },
  };
}

/** Sobe/desce uma tarefa dentro da própria coluna (mesma situação e mesmo projeto). */
export function stepPlan(
  column: readonly Task[],
  projectTasks: readonly Task[],
  taskId: string,
  delta: -1 | 1,
  scope: Scope,
): DropPlan {
  const index = column.findIndex((item) => item.id === taskId);
  if (index < 0) return { kind: 'refused', reason: 'A tarefa mudou de lugar. Atualize o quadro.' };
  const sameProject = column.filter((item) => item.projectId === column[index].projectId);
  const at = sameProject.findIndex((item) => item.id === taskId);
  const neighbor = sameProject[at + delta];
  if (!neighbor) return { kind: 'noop' };
  return reorderPlan(projectTasks, taskId, neighbor.id, delta < 0 ? 'before' : 'after', scope);
}

const priorityOrder: TaskPriority[] = ['none', 'low', 'normal', 'high', 'urgent'];
export function nextPriority(value: TaskPriority, delta: -1 | 1): TaskPriority {
  const index = priorityOrder.indexOf(value);
  return priorityOrder[Math.min(priorityOrder.length - 1, Math.max(0, index + delta))];
}

/** Mudança de prioridade preserva o resto do planejamento (task.configure é substituição total). */
export function priorityPlan(task: Task, priority: TaskPriority, scope: Scope): DropPlan {
  if (task.priority === priority) return { kind: 'noop' };
  return {
    kind: 'command',
    command: {
      type: 'task.configure',
      scope,
      taskId: task.id,
      expectedVersion: task.version,
      priority,
      dueDate: task.dueDate,
      estimateMinutes: task.estimateMinutes,
      parentTaskId: task.parentTaskId,
      dependencyIds: task.dependencyIds ?? [],
    },
  };
}

/** Soma dias a uma data civil AAAA-MM-DD sem depender de fuso (UTC puro). */
export function addCivilDays(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/** Reagendar = mudar só o dia planejado; natureza do prazo e horários são preservados. */
export function reschedulePlan(task: Task, plannedDate: string | null, scope: Scope): DropPlan {
  if ((task.plannedDate ?? null) === plannedDate) return { kind: 'noop' };
  return {
    kind: 'command',
    command: {
      type: 'task.details',
      scope,
      taskId: task.id,
      expectedVersion: task.version,
      dueKind: task.dueKind ?? 'unspecified',
      dueSource: task.dueSource ?? '',
      dueTime: task.dueTime ?? null,
      plannedDate,
      plannedTime: plannedDate ? (task.plannedTime ?? null) : null,
      planningFlexible: plannedDate ? (task.planningFlexible ?? false) : false,
      restDayException: plannedDate ? (task.restDayException ?? '') : '',
    },
  };
}

/** Edição inline do título (task.update); vazio ou igual não grava. */
export function titlePlan(task: Task, title: string, scope: Scope): DropPlan {
  const next = title.trim();
  if (!next) return { kind: 'refused', reason: 'O título não pode ficar vazio.' };
  if (next === task.title) return { kind: 'noop' };
  return {
    kind: 'command',
    command: { type: 'task.update', scope, taskId: task.id, expectedVersion: task.version, title: next },
  };
}

/** Soma meses a uma data civil AAAA-MM-DD, ajustando para o último dia quando o mês for mais curto. */
export function addCivilMonths(date: string, months: number): string {
  const [year, month, day] = date.split('-').map(Number);
  const target = new Date(Date.UTC(year, month - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  const clampedDay = Math.min(day, lastDay);
  return new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), clampedDay)).toISOString().slice(0, 10);
}
