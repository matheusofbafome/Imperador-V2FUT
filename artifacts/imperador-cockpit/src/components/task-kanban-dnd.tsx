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
import type { Task, TaskStatus } from '@imperador/contracts';

/**
 * Arraste do Kanban de tarefas. Soltar numa coluna chama o mesmo comando de situação
 * do menu "Mover situação"; o menu continua sendo a alternativa acessível.
 */
export function TaskKanbanDnd({ tasks, onMove, disabled, children }: { tasks: Task[]; onMove: (task: Task, status: TaskStatus) => void; disabled?: boolean; children: ReactNode }) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor));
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
      <DragOverlay>{active ? <div className="c-kcard c-kcard-overlay">{active.title}</div> : null}</DragOverlay>
    </DndContext>
  );
}

export function KanbanDropColumn({ status, children, ...rest }: { status: TaskStatus; children: ReactNode; 'data-testid'?: string }) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  return (
    <div className="c-col" ref={setNodeRef} data-over={isOver} {...rest}>
      {children}
    </div>
  );
}

export function KanbanGrip({ task, disabled }: { task: Task; disabled?: boolean }) {
  const { attributes, listeners, setNodeRef } = useDraggable({ id: task.id, disabled });
  return (
    <button
      type="button"
      ref={setNodeRef}
      className="c-kgrip"
      aria-label={`Arrastar ${task.title} para outra situação. Alternativa: menu Mover situação.`}
      {...attributes}
      {...listeners}
    >
      <GripVertical size={13} />
    </button>
  );
}
