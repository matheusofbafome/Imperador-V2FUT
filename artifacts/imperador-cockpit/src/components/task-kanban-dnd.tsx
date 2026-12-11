import { useState, type ReactNode } from 'react';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { GripVertical } from 'lucide-react';
import { cn } from '@workspace/imperador-design-system/lib/utils';
import type { Task, TaskStatus } from '@imperador/contracts';

/**
 * Arraste do Kanban de tarefas. Soltar numa coluna chama o mesmo comando de situação
 * do menu "Mover situação"; o menu continua sendo a alternativa acessível.
 */
export function TaskKanbanDnd({
  tasks,
  onMove,
  disabled,
  children,
}: {
  tasks: Task[];
  onMove: (task: Task, status: TaskStatus) => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor),
  );
  const active = activeId ? tasks.find((t) => t.id === activeId) : undefined;
  return (
    <DndContext
      sensors={sensors}
      onDragStart={(e) => setActiveId(String(e.active.id))}
      onDragCancel={() => setActiveId(null)}
      onDragEnd={(e) => {
        setActiveId(null);
        if (disabled || !e.over) return;
        const task = tasks.find((t) => t.id === e.active.id);
        if (task) onMove(task, String(e.over.id) as TaskStatus);
      }}
    >
      {children}
      <DragOverlay>
        {active ? (
          <div className="w-[290px] rounded-xl border border-primary/50 bg-popover p-3.5 text-sm font-medium leading-snug text-popover-foreground shadow-xl">
            {active.title}
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

export function KanbanDropColumn({
  status,
  children,
  className,
  ...rest
}: {
  status: TaskStatus;
  children: ReactNode;
  className?: string;
  'data-testid'?: string;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  return (
    <div
      ref={setNodeRef}
      data-over={isOver}
      className={cn(
        'flex min-h-[340px] w-[300px] shrink-0 flex-col gap-2.5 rounded-xl border border-border bg-muted/25 p-3 transition-colors xl:w-auto xl:min-w-0 xl:flex-1',
        isOver && 'border-primary/60 bg-primary/5 ring-1 ring-primary/40',
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  );
}

export function KanbanGrip({
  task,
  disabled,
}: {
  task: Task;
  disabled?: boolean;
}) {
  const { attributes, listeners, setNodeRef } = useDraggable({
    id: task.id,
    disabled,
  });
  return (
    <button
      type="button"
      ref={setNodeRef}
      className="flex h-6 w-6 shrink-0 cursor-grab items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-foreground active:cursor-grabbing"
      aria-label={`Arrastar ${task.title} para outra situação. Alternativa: menu Mover situação.`}
      {...attributes}
      {...listeners}
    >
      <GripVertical className="h-3.5 w-3.5" />
    </button>
  );
}
