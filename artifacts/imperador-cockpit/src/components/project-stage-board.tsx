import { useMemo, useRef, useState, type ReactNode } from 'react';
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
  type KeyboardCoordinateGetter,
} from '@dnd-kit/core';
import { Columns3, GripVertical, LayoutList, Search } from 'lucide-react';
import { Button } from '@workspace/imperador-design-system/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@workspace/imperador-design-system/components/ui/card';
import { Input } from '@workspace/imperador-design-system/components/ui/input';
import { cn } from '@workspace/imperador-design-system/lib/utils';
import type { ProjectStage, Task, TaskPriority, TaskStatus } from '@imperador/contracts';
import { useV1 } from '@/lib/v1-context';
import { DarkSelect, PriorityBadge, ToneBadge, priorityLabel, statusLabel } from '@/components/kit';
import { fmtDate } from '@/lib/v1-api';
import { stageExecutionStats } from '@/lib/tasks';

const NO_STAGE = '__none__';
type View = 'list' | 'kanban';
type StatusFilter = 'open' | 'all' | 'completed';

type Group = { id: string; stageId: string | null; name: string; tasks: Task[] };

function TaskCard({
  task,
  stages,
  onMove,
  pending,
  draggable = true,
  compact = false,
}: {
  task: Task;
  stages: ProjectStage[];
  onMove: (task: Task, stageId: string | null) => void;
  pending: boolean;
  draggable?: boolean;
  compact?: boolean;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: task.id,
    disabled: !draggable || pending,
  });
  const blocked = (task.dependencyIds ?? []).length > 0 && task.status !== 'completed';
  const done = task.status === 'completed';

  return (
    <div
      ref={setNodeRef}
      data-dragging={isDragging}
      data-done={done}
      data-testid={`stage-task-${task.id}`}
      className={cn(
        'group rounded-lg border border-border bg-card p-3 transition-colors hover:border-border/80',
        compact ? 'grid gap-2.5' : 'flex flex-wrap items-center gap-3',
        isDragging && 'opacity-40 ring-1 ring-primary/40',
        done && 'opacity-65',
      )}
    >
      <div className="flex min-w-0 flex-1 items-start gap-2.5">
        {draggable && (
          <button
            type="button"
            className="mt-0.5 flex h-9 w-9 shrink-0 cursor-grab touch-none items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-foreground active:cursor-grabbing"
            aria-label={`Arrastar ${task.title}. Use espaço para levantar, setas para mover entre etapas, espaço para soltar.`}
            {...attributes}
            {...listeners}
          >
            <GripVertical className="h-3.5 w-3.5" />
          </button>
        )}
        <div className="min-w-0 flex-1 space-y-1.5">
          <Link
            href={`/tarefas?id=${task.id}`}
            className={cn(
              'block break-words text-sm font-medium leading-snug text-foreground hover:text-primary',
              done && 'line-through text-muted-foreground',
            )}
          >
            {task.title}
          </Link>
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            <ToneBadge tone="neutral">{statusLabel[task.status as TaskStatus]}</ToneBadge>
            <PriorityBadge priority={task.priority as TaskPriority} />
            {task.dueDate && (
              <span className="font-mono text-label tabular-nums">
                Prazo {fmtDate(task.dueDate)}
              </span>
            )}
            {blocked && <ToneBadge tone="violet">Com dependências</ToneBadge>}
          </div>
        </div>
      </div>

      <div className={cn(compact ? 'w-full' : 'w-[164px] shrink-0')}>
        <DarkSelect
          compact
          ariaLabel={`Mover ${task.title} para etapa`}
          value={task.stageId ?? ''}
          onChange={(v) => onMove(task, v || null)}
          options={[
            { value: '', label: 'Sem etapa' },
            ...stages.map((s) => ({ value: s.id, label: s.name })),
          ]}
        />
      </div>
    </div>
  );
}

function Column({
  group,
  view,
  children,
}: {
  group: Group;
  view: View;
  children: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: group.id });
  return (
    <section
      ref={setNodeRef}
      data-over={isOver}
      aria-label={`Etapa ${group.name}`}
      data-testid={`stage-column-${group.id}`}
      className={cn(
        'flex flex-col gap-3 rounded-xl border border-border bg-muted/25 p-3.5 transition-colors',
        view === 'kanban' ? 'w-[310px] shrink-0' : 'w-full',
        isOver && 'border-primary/60 bg-primary/5 ring-1 ring-primary/40',
      )}
    >
      {children}
    </section>
  );
}

export function ProjectStageBoard({
  tasks,
  stages,
}: {
  tasks: Task[];
  stages: ProjectStage[];
}) {
  const { scope, run, pending } = useV1();
  const [view, setView] = useState<View>('list');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('open');
  const [priority, setPriority] = useState<string>('');
  const [query, setQuery] = useState('');
  const [activeId, setActiveId] = useState<string | null>(null);
  const keyboardHasMovedRef = useRef(false);

  const keyboardCoordinates: KeyboardCoordinateGetter = (
    event,
    { active, currentCoordinates, context },
  ) => {
    const forward =
      view === 'kanban' ? event.code === 'ArrowRight' : event.code === 'ArrowDown';
    const backward =
      view === 'kanban' ? event.code === 'ArrowLeft' : event.code === 'ArrowUp';
    if (!forward && !backward) return;

    const task = tasks.find((item) => item.id === String(active));
    const groups = [NO_STAGE, ...orderedStages.map((stage) => stage.id)];
    const currentId = String(
      keyboardHasMovedRef.current
        ? context.over?.id ?? task?.stageId ?? NO_STAGE
        : task?.stageId ?? NO_STAGE,
    );
    const currentIndex = groups.indexOf(currentId);
    if (currentIndex < 0) return currentCoordinates;

    const destinationIndex = Math.max(
      0,
      Math.min(groups.length - 1, currentIndex + (forward ? 1 : -1)),
    );
    const destination = context.droppableRects.get(groups[destinationIndex]);
    const collisionRect = context.collisionRect;
    if (!destination || !collisionRect) return currentCoordinates;
    keyboardHasMovedRef.current = true;

    return {
      x: destination.left + (destination.width - collisionRect.width) / 2,
      y: destination.top + (destination.height - collisionRect.height) / 2,
    };
  };

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: keyboardCoordinates }),
  );

  const orderedStages = useMemo(
    () => [...stages].sort((a, b) => a.position - b.position),
    [stages],
  );
  const eligible = useMemo(
    () => tasks.filter((t) => !t.archivedAt && t.status !== 'cancelled'),
    [tasks],
  );
  const visible = useMemo(
    () =>
      eligible.filter((t) => {
        if (statusFilter === 'open' && t.status === 'completed') return false;
        if (statusFilter === 'completed' && t.status !== 'completed') return false;
        if (priority && t.priority !== priority) return false;
        if (query.trim() && !t.title.toLowerCase().includes(query.trim().toLowerCase()))
          return false;
        return true;
      }),
    [eligible, statusFilter, priority, query],
  );

  const groups: Group[] = useMemo(
    () => [
      {
        id: NO_STAGE,
        stageId: null,
        name: 'Sem etapa',
        tasks: visible.filter(
          (t) => !t.stageId || !orderedStages.some((s) => s.id === t.stageId),
        ),
      },
      ...orderedStages.map((s) => ({
        id: s.id,
        stageId: s.id,
        name: s.name,
        tasks: visible.filter((t) => t.stageId === s.id),
      })),
    ],
    [visible, orderedStages],
  );

  // Mover entre etapas altera somente a etapa: situação, prazos e datas permanecem como estão.
  const move = async (task: Task, stageId: string | null) => {
    if ((task.stageId ?? null) === stageId) return;
    await run(
      {
        type: 'task.stage',
        scope,
        taskId: task.id,
        expectedVersion: task.version,
        stageId,
      },
      'Etapa atualizada.',
    );
  };

  const onDragStart = (e: DragStartEvent) => {
    keyboardHasMovedRef.current = false;
    setActiveId(String(e.active.id));
  };
  const onDragEnd = (e: DragEndEvent) => {
    keyboardHasMovedRef.current = false;
    setActiveId(null);
    if (!e.over) return;
    const task = tasks.find((t) => t.id === e.active.id);
    if (!task) return;
    const target = String(e.over.id);
    void move(task, target === NO_STAGE ? null : target);
  };
  const activeTask = activeId ? tasks.find((t) => t.id === activeId) : undefined;

  return (
    <Card data-testid="project-stage-board">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0 pb-4">
        <CardTitle className="text-base font-semibold">Execução por etapa</CardTitle>
        <div
          className="inline-flex items-center rounded-lg border border-border bg-muted/50 p-1"
          role="group"
          aria-label="Vista"
        >
          <Button
            type="button"
            variant={view === 'list' ? 'secondary' : 'ghost'}
            size="sm"
            className="h-7 px-2.5 text-xs"
            data-active={view === 'list'}
            aria-pressed={view === 'list'}
            onClick={() => setView('list')}
            data-testid="view-list"
          >
            <LayoutList className="h-3.5 w-3.5" />
            Lista
          </Button>
          <Button
            type="button"
            variant={view === 'kanban' ? 'secondary' : 'ghost'}
            size="sm"
            className="h-7 px-2.5 text-xs"
            data-active={view === 'kanban'}
            aria-pressed={view === 'kanban'}
            onClick={() => setView('kanban')}
            data-testid="view-kanban"
          >
            <Columns3 className="h-3.5 w-3.5" />
            Kanban
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="h-9 pl-8"
              aria-label="Buscar tarefa na etapa"
              placeholder="Buscar tarefa…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="w-[170px]">
            <DarkSelect
              compact
              ariaLabel="Situação"
              value={statusFilter}
              onChange={(v) => setStatusFilter(v as StatusFilter)}
              options={[
                { value: 'open', label: 'Abertas' },
                { value: 'all', label: 'Todas elegíveis' },
                { value: 'completed', label: 'Concluídas' },
              ]}
            />
          </div>
          <div className="w-[180px]">
            <DarkSelect
              compact
              ariaLabel="Prioridade"
              value={priority}
              onChange={setPriority}
              options={[
                { value: '', label: 'Qualquer prioridade' },
                ...(['urgent', 'high', 'normal', 'low', 'none'] as TaskPriority[]).map(
                  (p) => ({ value: p, label: priorityLabel[p] }),
                ),
              ]}
            />
          </div>
        </div>

        <p className="text-xs leading-relaxed text-muted-foreground">
          Mover uma tarefa muda só a etapa; situação e prazo não são alterados.
          Canceladas e arquivadas ficam fora destes indicadores.
        </p>

        <DndContext
          sensors={sensors}
          onDragStart={onDragStart}
          onDragEnd={onDragEnd}
          onDragCancel={() => {
            keyboardHasMovedRef.current = false;
            setActiveId(null);
          }}
        >
          <div
            data-view={view}
            className={cn(
              view === 'kanban'
                ? 'flex items-start gap-4 overflow-x-auto pb-2'
                : 'grid gap-4',
            )}
          >
            {groups.map((g) => {
              const stats = stageExecutionStats(eligible, g.stageId, orderedStages);
              if (g.stageId === null && stats.total === 0 && g.tasks.length === 0)
                return null;
              return (
                <Column key={g.id} group={g} view={view}>
                  <header className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="break-words text-sm font-semibold text-foreground">
                      {g.name}
                    </h4>
                    <span
                      className="font-mono text-label tabular-nums text-muted-foreground"
                      data-testid={`stage-count-${g.id}`}
                    >
                      {stats.total === 0
                        ? 'Sem tarefas definidas'
                        : `${stats.done}/${stats.total} ${stats.total === 1 ? 'tarefa concluída' : 'tarefas concluídas'} · ${stats.pct}%`}
                    </span>
                  </header>
                  {stats.total > 0 && (
                    <div
                      className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
                      role="progressbar"
                      aria-label={`Progresso de ${g.name}`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={stats.pct}
                    >
                      <div
                        className="h-full rounded-full bg-chart-2 transition-all"
                        style={{ width: `${stats.pct}%` }}
                      />
                    </div>
                  )}
                  <div className="grid gap-2">
                    {g.tasks.map((t) => (
                      <TaskCard
                        key={t.id}
                        task={t}
                        stages={orderedStages}
                        onMove={(task, s) => void move(task, s)}
                        pending={pending}
                        compact={view === 'kanban'}
                      />
                    ))}
                    {g.tasks.length === 0 && (
                      <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
                        {stats.total === 0
                          ? 'Etapa sem tarefas. Ela não é concluída automaticamente.'
                          : 'Nenhuma tarefa nesta vista.'}
                      </p>
                    )}
                  </div>
                </Column>
              );
            })}
          </div>
          <DragOverlay>
            {activeTask ? (
              <div className="max-w-[300px] rounded-lg border border-primary/50 bg-popover px-3 py-2.5 text-sm font-medium text-popover-foreground shadow-lg">
                {activeTask.title}
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      </CardContent>
    </Card>
  );
}
