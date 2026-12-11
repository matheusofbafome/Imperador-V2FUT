import { useMemo, useState } from 'react';
import { Link } from 'wouter';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { GripVertical, LayoutList, Columns3 } from 'lucide-react';
import type { ProjectStage, Task, TaskPriority, TaskStatus } from '@imperador/contracts';
import { useV1 } from '@/lib/v1-context';
import { DarkSelect, priorityLabel, statusLabel } from '@/components/kit';
import { fmtDate } from '@/lib/v1-api';
import { stageExecutionStats } from '@/lib/tasks';

const NO_STAGE = '__none__';
type View = 'list' | 'kanban';
type StatusFilter = 'open' | 'all' | 'completed';

type Group = { id: string; stageId: string | null; name: string; tasks: Task[] };

function TaskCard({ task, stages, onMove, pending, draggable = true }: { task: Task; stages: ProjectStage[]; onMove: (task: Task, stageId: string | null) => void; pending: boolean; draggable?: boolean }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: task.id, disabled: !draggable || pending });
  const blocked = (task.dependencyIds ?? []).length > 0 && task.status !== 'completed';
  return (
    <div className="c-stage-card" ref={setNodeRef} data-dragging={isDragging} data-done={task.status === 'completed'} data-testid={`stage-task-${task.id}`}>
      {draggable && (
        <button
          type="button"
          className="c-stage-grip"
          aria-label={`Arrastar ${task.title}. Use espaço para levantar, setas para mover entre etapas, espaço para soltar.`}
          {...attributes}
          {...listeners}
        >
          <GripVertical size={13} />
        </button>
      )}
      <div className="c-stage-card-main">
        <Link href={`/tarefas?id=${task.id}`} className="c-tasktitle">{task.title}</Link>
        <div className="c-taskproject">
          {statusLabel[task.status as TaskStatus]} · {priorityLabel[task.priority as TaskPriority]}
          {task.dueDate ? ` · prazo ${fmtDate(task.dueDate)}` : ''}
          {blocked ? ' · com dependências' : ''}
        </div>
      </div>
      <DarkSelect
        compact
        ariaLabel={`Mover ${task.title} para etapa`}
        value={task.stageId ?? ''}
        onChange={(v) => onMove(task, v || null)}
        options={[{ value: '', label: 'Sem etapa' }, ...stages.map((s) => ({ value: s.id, label: s.name }))]}
        style={{ width: 138 }}
      />
    </div>
  );
}

function Column({ group, children }: { group: Group; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: group.id });
  return (
    <section ref={setNodeRef} className="c-stage-col" data-over={isOver} aria-label={`Etapa ${group.name}`} data-testid={`stage-column-${group.id}`}>
      {children}
    </section>
  );
}

export function ProjectStageBoard({ tasks, stages }: { tasks: Task[]; stages: ProjectStage[] }) {
  const { scope, run, pending } = useV1();
  const [view, setView] = useState<View>('list');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('open');
  const [priority, setPriority] = useState<string>('');
  const [query, setQuery] = useState('');
  const [activeId, setActiveId] = useState<string | null>(null);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor));

  const orderedStages = useMemo(() => [...stages].sort((a, b) => a.position - b.position), [stages]);
  const eligible = useMemo(() => tasks.filter((t) => !t.archivedAt && t.status !== 'cancelled'), [tasks]);
  const visible = useMemo(
    () =>
      eligible.filter((t) => {
        if (statusFilter === 'open' && t.status === 'completed') return false;
        if (statusFilter === 'completed' && t.status !== 'completed') return false;
        if (priority && t.priority !== priority) return false;
        if (query.trim() && !t.title.toLowerCase().includes(query.trim().toLowerCase())) return false;
        return true;
      }),
    [eligible, statusFilter, priority, query],
  );

  const groups: Group[] = useMemo(
    () => [
      { id: NO_STAGE, stageId: null, name: 'Sem etapa', tasks: visible.filter((t) => !t.stageId || !orderedStages.some((s) => s.id === t.stageId)) },
      ...orderedStages.map((s) => ({ id: s.id, stageId: s.id, name: s.name, tasks: visible.filter((t) => t.stageId === s.id) })),
    ],
    [visible, orderedStages],
  );

  // Mover entre etapas altera somente a etapa: situação, prazos e datas permanecem como estão.
  const move = async (task: Task, stageId: string | null) => {
    if ((task.stageId ?? null) === stageId) return;
    await run({ type: 'task.stage', scope, taskId: task.id, expectedVersion: task.version, stageId }, 'Etapa atualizada.');
  };

  const onDragStart = (e: DragStartEvent) => setActiveId(String(e.active.id));
  const onDragEnd = (e: DragEndEvent) => {
    setActiveId(null);
    if (!e.over) return;
    const task = tasks.find((t) => t.id === e.active.id);
    if (!task) return;
    const target = String(e.over.id);
    void move(task, target === NO_STAGE ? null : target);
  };
  const activeTask = activeId ? tasks.find((t) => t.id === activeId) : undefined;

  return (
    <section className="c-card c-pad c-section" data-testid="project-stage-board">
      <div className="c-panel-title">
        <h3>Execução por etapa</h3>
        <div className="c-filter" role="group" aria-label="Vista">
          <button data-active={view === 'list'} aria-pressed={view === 'list'} onClick={() => setView('list')} data-testid="view-list"><LayoutList size={12} /> Lista</button>
          <button data-active={view === 'kanban'} aria-pressed={view === 'kanban'} onClick={() => setView('kanban')} data-testid="view-kanban"><Columns3 size={12} /> Kanban</button>
        </div>
      </div>
      <div className="c-stage-filters">
        <input className="c-input" aria-label="Buscar tarefa na etapa" placeholder="Buscar tarefa…" value={query} onChange={(e) => setQuery(e.target.value)} />
        <DarkSelect
          compact
          ariaLabel="Situação"
          value={statusFilter}
          onChange={(v) => setStatusFilter(v as StatusFilter)}
          options={[{ value: 'open', label: 'Abertas' }, { value: 'all', label: 'Todas elegíveis' }, { value: 'completed', label: 'Concluídas' }]}
        />
        <DarkSelect
          compact
          ariaLabel="Prioridade"
          value={priority}
          onChange={setPriority}
          options={[{ value: '', label: 'Qualquer prioridade' }, ...(['urgent', 'high', 'normal', 'low', 'none'] as TaskPriority[]).map((p) => ({ value: p, label: priorityLabel[p] }))]}
        />
      </div>
      <p className="c-panel-sub" style={{ margin: '0 0 12px' }}>
        Mover uma tarefa muda só a etapa; situação e prazo não são alterados. Canceladas e arquivadas ficam fora destes indicadores.
      </p>

      <DndContext sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setActiveId(null)}>
        <div className="c-stage-groups" data-view={view}>
          {groups.map((g) => {
            const stats = stageExecutionStats(eligible, g.stageId, orderedStages);
            if (g.stageId === null && stats.total === 0 && g.tasks.length === 0) return null;
            return (
              <Column key={g.id} group={g}>
                <header className="c-stage-col-head">
                  <h4>{g.name}</h4>
                  <span className="c-panel-sub" data-testid={`stage-count-${g.id}`}>{stats.done}/{stats.total} concluídas · {stats.pct}%</span>
                </header>
                <div className="c-progress-lg" role="progressbar" aria-label={`Progresso de ${g.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={stats.pct}>
                  <div className="c-progress" data-tone="mint" style={{ width: `${stats.pct}%` }} />
                </div>
                <div className="c-stage-cards">
                  {g.tasks.map((t) => (
                    <TaskCard key={t.id} task={t} stages={orderedStages} onMove={(task, s) => void move(task, s)} pending={pending} />
                  ))}
                  {g.tasks.length === 0 && <p className="c-editor-empty">{stats.total === 0 ? 'Etapa sem tarefas. Ela não é concluída automaticamente.' : 'Nenhuma tarefa nesta vista.'}</p>}
                </div>
              </Column>
            );
          })}
        </div>
        <DragOverlay>{activeTask ? <div className="c-stage-card c-stage-overlay">{activeTask.title}</div> : null}</DragOverlay>
      </DndContext>
    </section>
  );
}
