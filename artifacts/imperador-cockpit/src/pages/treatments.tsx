import { useEffect, useState } from "react";
import { Link, useSearch } from "wouter";
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  FolderKanban,
  GitBranch,
  History,
  Hourglass,
  ListChecks,
  ListTodo,
  MessageSquarePlus,
  MoreHorizontal,
  PanelLeft,
  Plus,
  Save,
  SkipForward,
  SlidersHorizontal,
  Timer,
} from "lucide-react";
import { Alert, AlertDescription } from "@workspace/imperador-design-system/components/ui/alert";
import { Button } from "@workspace/imperador-design-system/components/ui/button";
import { Card, CardContent } from "@workspace/imperador-design-system/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/imperador-design-system/components/ui/dropdown-menu";
import { Input } from "@workspace/imperador-design-system/components/ui/input";
import { Kbd } from "@workspace/imperador-design-system/components/ui/kbd";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@workspace/imperador-design-system/components/ui/sheet";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@workspace/imperador-design-system/components/ui/tabs";
import { Textarea } from "@workspace/imperador-design-system/components/ui/textarea";
import { cn } from "@workspace/imperador-design-system/lib/utils";
import type {
  Task,
  TaskPriority,
  TaskStatus,
  TaskTreatment,
  TreatmentNotes,
  TreatmentQueue,
  TreatmentQueueItem,
  TreatmentStatus,
} from "@imperador/contracts";
import { useV1, useV1Query } from "@/lib/v1-context";
import {
  Checkbox,
  DarkSelect,
  DatePicker,
  Empty,
  ErrorState,
  Field,
  Modal,
  PageHead,
  Skeleton,
  ToneBadge,
  priorityLabel,
  statusLabel,
  toneDotClasses,
  type Tone,
} from "@/components/kit";
import {
  addDays,
  fmtCount,
  fmtDate,
  fmtDateTime,
  fmtMinutes,
  isoDate,
  parseDate,
} from "@/lib/v1-api";

type QueueFilter =
  | "execution"
  | "decide"
  | "returns"
  | "context"
  | "all"
  | "decided";
type WorkspaceTab = "decision" | "pending" | "adjust" | "history";

const inFilter = (i: TreatmentQueueItem, f: QueueFilter) =>
  f === "all"
    ? true
    : f === "decided"
      ? i.decidedToday
      : f === "execution"
        ? i.executionToday
        : f === "returns"
          ? i.deferred ||
            i.need.category === "waiting_return" ||
            i.need.category === "scheduled_review"
      : f === "context"
        ? !i.pending && !i.decidedToday
        : i.pending;

const priorityTone: Record<TaskPriority, Tone> = {
  urgent: "rose",
  high: "gold",
  normal: "sky",
  low: "mint",
  none: "neutral",
};

const blank: TreatmentNotes = {
  observation: "",
  blockers: "",
  decision: "",
  evidence: "",
  nextStep: "",
  result: "",
  reviewOn: "",
  deferredUntil: "",
};

const notesOf = (t: TaskTreatment | null): TreatmentNotes =>
  t
    ? (Object.fromEntries(
        Object.keys(blank).map((k) => [k, t[k as keyof TreatmentNotes]]),
      ) as unknown as TreatmentNotes)
    : blank;

const statusOptions: Array<{
  value: Exclude<TaskStatus, "completed">;
  label: string;
}> = [
  { value: "inbox", label: "Entrada" },
  { value: "open", label: "A fazer" },
  { value: "in_progress", label: "Em andamento" },
  { value: "waiting", label: "Aguardando" },
  { value: "cancelled", label: "Cancelada" },
];

const priorityOptions: Array<{ value: TaskPriority; label: string }> = [
  { value: "none", label: "Nenhuma" },
  { value: "low", label: "Baixa" },
  { value: "normal", label: "Normal" },
  { value: "high", label: "Alta" },
  { value: "urgent", label: "Urgente" },
];

const decisionPresets = [
  "Manter plano atual",
  "Priorizar hoje",
  "Replanejar para próximo ciclo",
  "Aguardar retorno externo",
  "Destravar bloqueio antes de avançar",
];

export default function Treatments() {
  const { scope, state, run, post, pending } = useV1();
  const search = useSearch();
  const q = useV1Query<TreatmentQueue>(`/api/v1/treatments?scope=${scope}`);
  const [selected, setSelected] = useState<string | null>(null);
  const [notes, setNotes] = useState<TreatmentNotes>(blank);
  const [base, setBase] = useState<{
    version: number;
    taskVersion: number;
    date: string;
  } | null>(null);
  const [savingTreatment, setSavingTreatment] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState("");
  const [page, setPage] = useState(0);
  const [queueOpen, setQueueOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("decision");
  const [showDetailedNotes, setShowDetailedNotes] = useState(false);
  const [filter, setFilter] = useState<QueueFilter>("decide");

  // Quick operational edits on the task itself
  const [editStatus, setEditStatus] =
    useState<Exclude<TaskStatus, "completed">>("open");
  const [editWaitingReason, setEditWaitingReason] = useState("");
  const [editPriority, setEditPriority] = useState<TaskPriority>("normal");
  const [editPlannedDate, setEditPlannedDate] = useState("");
  const [editDueDate, setEditDueDate] = useState("");
  const [actionError, setActionError] = useState("");

  // Inline checklist / pending item input
  const [newCheckText, setNewCheckText] = useState("");
  const [newCheckRequired, setNewCheckRequired] = useState(false);

  // Explicit task modals
  const [completing, setCompleting] = useState(false);
  const [completeNote, setCompleteNote] = useState("");
  const [resolveChecklist, setResolveChecklist] = useState(false);
  const [progressing, setProgressing] = useState(false);
  const [progressNote, setProgressNote] = useState("");
  const [archiving, setArchiving] = useState(false);

  // Spawn prerequisite or subtask modal
  const [spawnMode, setSpawnMode] = useState<"prereq" | "subtask" | null>(null);
  const [spawnTitle, setSpawnTitle] = useState("");
  const [spawnPriority, setSpawnPriority] = useState<TaskPriority>("high");
  const [spawnPlannedDate, setSpawnPlannedDate] = useState("");
  const [spawnOpenAfter, setSpawnOpenAfter] = useState(true);

  // Waiting / external dependency + follow-up modal
  const [waitingModal, setWaitingModal] = useState(false);
  const [waitReason, setWaitReason] = useState("");
  const [waitResponsible, setWaitResponsible] = useState("");
  const [waitDate, setWaitDate] = useState("");
  const [waitCreateFollowup, setWaitCreateFollowup] = useState(true);

  const history = useV1Query<TaskTreatment[]>(
    selected
      ? `/api/v1/treatments/history?scope=${scope}&taskId=${selected}`
      : null,
  );

  const item = q.data?.items.find((i) => i.task.id === selected);

  const syncTaskControls = (t: Task) => {
    setEditStatus(t.status === "completed" ? "open" : t.status);
    setEditWaitingReason(t.waitingReason ?? "");
    setEditPriority(t.priority);
    setEditPlannedDate(t.plannedDate ?? "");
    setEditDueDate(t.dueDate ?? "");
    setActionError("");
  };

  const select = (i: TreatmentQueueItem, closeDrawer = false) => {
    const nextNotes = notesOf(i.treatment);
    setSelected(i.task.id);
    setNotes(nextNotes);
    setBase({
      version: i.treatment?.version ?? 0,
      taskVersion: i.task.version,
      date: q.data!.date,
    });
    syncTaskControls(i.task);
    setConfirmed(false);
    setError("");
    setNewCheckText("");
    setNewCheckRequired(false);
    setActiveTab("decision");
    setShowDetailedNotes(
      Boolean(
        nextNotes.observation.trim() ||
          nextNotes.blockers.trim() ||
          nextNotes.evidence.trim() ||
          nextNotes.result.trim(),
      ),
    );
    if (closeDrawer) setQueueOpen(false);
  };

  useEffect(() => {
    setSelected(null);
    setBase(null);
    setPage(0);
  }, [scope]);

  useEffect(() => {
    if (!q.data || selected) return;
    const wanted = new URLSearchParams(search).get("id");
    const id = wanted ?? q.data.resumeTaskId;
    const initial = q.data.items.find((i) => i.task.id === id);
    if (initial && (wanted || inFilter(initial, filter))) {
      select(initial);
      return;
    }
    if (!wanted && !q.data.pending) {
      const execution = q.data.items.find((i) => i.executionToday);
      const returnItem = q.data.items.find(
        (i) =>
          i.need.category === "deferred" ||
          i.need.category === "waiting_return" ||
          i.need.category === "scheduled_review",
      );
      const contextItem = q.data.items.find(
        (i) => i.need.category === "context",
      );
      const fallback = execution ?? returnItem ?? contextItem;
      if (fallback) {
        setFilter(
          execution ? "execution" : returnItem ? "returns" : "context",
        );
        select(fallback);
      }
    }
  }, [q.data, search, selected, filter]);

  const list = (q.data?.items ?? []).filter((i) => inFilter(i, filter));

  const currentIdx = list.findIndex((i) => i.task.id === selected);
  const filterLabel = {
    execution: "Execução hoje",
    decide: "Decisões",
    returns: "Retornos",
    context: "Contexto",
    all: "Todas",
    decided: "Decididas hoje",
  }[filter];
  const categoryLabel = {
    decision: "A decidir",
    execution_today: "Executar hoje",
    waiting_return: "Aguardando retorno",
    deferred: "Adiada",
    scheduled_review: "Revisão agendada",
    context: "Contexto",
  } as const;

  useEffect(() => {
    if (currentIdx >= 0) setPage(Math.floor(currentIdx / 20));
  }, [currentIdx]);

  const stepQueue = (delta: number) => {
    if (!list.length) return;
    const nextIdx =
      currentIdx === -1
        ? 0
        : Math.max(0, Math.min(list.length - 1, currentIdx + delta));
    const target = list[nextIdx];
    if (target && target.task.id !== selected) {
      select(target);
      setPage(Math.floor(nextIdx / 20));
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        completing ||
        progressing ||
        archiving ||
        spawnMode ||
        waitingModal ||
        queueOpen
      )
        return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        (e.target as HTMLElement | null)?.isContentEditable
      )
        return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "j" || e.key === "J") {
        e.preventDefault();
        stepQueue(1);
      } else if (e.key === "k" || e.key === "K") {
        e.preventDefault();
        stepQueue(-1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const draftDirty = Boolean(
    item && JSON.stringify(notes) !== JSON.stringify(notesOf(item.treatment)),
  );

  const stale = Boolean(
    item &&
      base &&
      (item.task.version !== base.taskVersion ||
        (item.treatment?.version ?? 0) !== base.version ||
        q.data?.date !== base.date),
  );

  const changeFilter = (value: QueueFilter) => {
    setFilter(value);
    setPage(0);
    const next = (q.data?.items ?? []).filter((i) => inFilter(i, value));
    if (selected && next.some((i) => i.task.id === selected)) return;
    if (draftDirty || !next.length) return;
    select(next[0]);
  };

  const selectByIdFromFresh = (
    fresh: TreatmentQueue | undefined,
    taskId: string,
  ) => {
    const found = fresh?.items.find((i) => i.task.id === taskId);
    if (found) {
      const nextNotes = notesOf(found.treatment);
      setSelected(found.task.id);
      setNotes(nextNotes);
      setBase({
        version: found.treatment?.version ?? 0,
        taskVersion: found.task.version,
        date: fresh!.date,
      });
      syncTaskControls(found.task);
      setConfirmed(false);
      setError("");
      setShowDetailedNotes(
        Boolean(
          nextNotes.observation.trim() ||
            nextNotes.blockers.trim() ||
            nextNotes.evidence.trim() ||
            nextNotes.result.trim(),
        ),
      );
      return true;
    }
    return false;
  };

  const advanceToNext = (
    fresh: TreatmentQueue | undefined,
    currentTaskId: string,
  ) => {
    const fl = (fresh?.items ?? []).filter((i) => inFilter(i, filter));
    const idx = fl.findIndex((i) => i.task.id === currentTaskId);
    const next =
      idx >= 0 ? fl[idx + 1] : fl.find((i) => i.task.id !== currentTaskId);
    if (next) {
      selectByIdFromFresh(fresh, next.task.id);
      setActiveTab("decision");
    } else if (idx >= 0) {
      selectByIdFromFresh(fresh, currentTaskId);
    } else {
      setSelected(null);
    }
  };

  const save = async (
    status: TreatmentStatus,
    override: Partial<TreatmentNotes> = {},
  ) => {
    if (!item || !base) return;
    setSavingTreatment(true);
    try {
      setError("");
      const savedNotes = { ...notes, ...override };
      const deferring = status === "treated" && Boolean(savedNotes.deferredUntil);
      const result = await run(
        {
          type: "treatment.save",
          scope,
          taskId: item.task.id,
          date: base.date,
          expectedVersion: base.version,
          taskVersion: base.taskVersion,
          status,
          notes: savedNotes,
          confirmed: status === "treated" && confirmed,
        },
        deferring
          ? `Revisão adiada até ${fmtDate(savedNotes.deferredUntil!)}; tarefa preservada.`
          : status === "treated"
          ? "Decisão registrada; o estado da tarefa foi preservado."
          : status === "skipped"
            ? "Pulo registrado. A tarefa continua pendente de revisão."
            : "Rascunho salvo para retomar.",
        {
          onError: (e) => {
            setError(
              e instanceof Error
                ? e.message
                : "Falha ao salvar. Rascunho preservado.",
            );
            void q.refetch();
          },
        },
      );
      if (!result) return;
      const fresh = (await q.refetch()).data;
      const saved = fresh?.items.find((i) => i.task.id === item.task.id);
      if (saved)
        setBase({
          version: saved.treatment?.version ?? 0,
          taskVersion: saved.task.version,
          date: fresh!.date,
        });
      setConfirmed(false);
      if (status !== "draft") {
        advanceToNext(fresh, item.task.id);
      }
    } finally {
      setSavingTreatment(false);
    }
  };

  const task = item?.task;
  const checklist = (state?.checklist ?? [])
    .filter((c) => c.taskId === selected)
    .sort((a, b) => a.position - b.position);
  const subtasks = (state?.tasks ?? []).filter(
    (t) => t.parentTaskId === selected && !t.archivedAt,
  );
  const activities =
    state?.activities.filter((a) => a.taskId === selected) ?? [];

  const todayIso = q.data?.date ?? isoDate(new Date());
  const tomorrowIso = isoDate(addDays(parseDate(todayIso), 1));
  const in3DaysIso = isoDate(addDays(parseDate(todayIso), 3));
  const nextWeekIso = isoDate(addDays(parseDate(todayIso), 7));

  const taskDirty = Boolean(
    task &&
      (editStatus !== task.status ||
        (editStatus === "waiting" &&
          editWaitingReason.trim() !== (task.waitingReason ?? "").trim()) ||
        editPriority !== task.priority ||
        editPlannedDate !== (task.plannedDate ?? "") ||
        editDueDate !== (task.dueDate ?? "")),
  );

  const patchTaskEditor = async (
    targetTask: Task,
    overrides: Partial<{
      status: TaskStatus;
      waitingReason: string;
      priority: TaskPriority;
      plannedDate: string | null;
      dueDate: string | null;
      dependencyIds: string[];
    }>,
    successMessage: string,
  ) => {
    setActionError("");
    const body = {
      expectedVersion: targetTask.version,
      operationId: crypto.randomUUID(),
      draft: {
        title: targetTask.title,
        notes: targetTask.notes ?? "",
        status: overrides.status ?? targetTask.status,
        waitingReason:
          overrides.waitingReason !== undefined
            ? overrides.waitingReason
            : targetTask.waitingReason ?? "",
        priority: overrides.priority ?? targetTask.priority,
        dueDate:
          overrides.dueDate !== undefined
            ? overrides.dueDate
            : targetTask.dueDate ?? null,
        estimateMinutes: targetTask.estimateMinutes ?? null,
        parentTaskId: targetTask.parentTaskId ?? null,
        dependencyIds: overrides.dependencyIds ?? targetTask.dependencyIds ?? [],
        dueKind: targetTask.dueKind ?? "unspecified",
        dueSource: targetTask.dueSource ?? "",
        dueTime: targetTask.dueTime ?? null,
        plannedDate:
          overrides.plannedDate !== undefined
            ? overrides.plannedDate
            : targetTask.plannedDate ?? null,
        plannedTime: targetTask.plannedTime ?? null,
        planningFlexible: targetTask.planningFlexible ?? true,
        projectId: targetTask.projectId ?? null,
        stageId: targetTask.stageId ?? null,
      },
    };
    return post<{ item: Task }>(
      `/api/v1/tasks/${targetTask.id}/editor?scope=${scope}`,
      body,
      successMessage,
      {
        onError: (e) => {
          setActionError(
            e instanceof Error ? e.message : "Não foi possível ajustar a tarefa.",
          );
          void q.refetch();
        },
      },
    );
  };

  const applyTaskAdjustment = async () => {
    if (!task) return;
    const res = await patchTaskEditor(
      task,
      {
        status: editStatus,
        waitingReason: editStatus === "waiting" ? editWaitingReason.trim() : "",
        priority: editPriority,
        plannedDate: editPlannedDate || null,
        dueDate: editDueDate || null,
      },
      "Tarefa atualizada.",
    );
    if (res) {
      const fresh = (await q.refetch()).data;
      if (!selectByIdFromFresh(fresh, task.id)) {
        advanceToNext(fresh, task.id);
      }
    }
  };

  const quickReschedulePlannedDate = async (nextDate: string | null) => {
    if (!task) return;
    const normalized = nextDate || null;
    if ((task.plannedDate ?? null) === normalized) return;
    const res = await patchTaskEditor(
      task,
      { plannedDate: normalized },
      normalized
        ? `Planejamento movido para ${fmtDate(normalized)}.`
        : "Data planejada removida.",
    );
    if (res) {
      setEditPlannedDate(normalized ?? "");
      const fresh = (await q.refetch()).data;
      const updated = fresh?.items.find((i) => i.task.id === task.id);
      if (updated) {
        setBase({
          version: updated.treatment?.version ?? 0,
          taskVersion: updated.task.version,
          date: fresh!.date,
        });
      }
    }
  };

  const addChecklistItem = async () => {
    if (!task || !newCheckText.trim()) return;
    setActionError("");
    const res = await run(
      {
        type: "checklist.create",
        scope,
        taskId: task.id,
        expectedVersion: task.version,
        text: newCheckText.trim(),
        required: newCheckRequired,
      },
      "Pendência adicionada ao checklist.",
      {
        onError: (e) => {
          setActionError(
            e instanceof Error ? e.message : "Falha ao adicionar pendência.",
          );
        },
      },
    );
    if (res) {
      setNewCheckText("");
      setNewCheckRequired(false);
      const fresh = (await q.refetch()).data;
      const updated = fresh?.items.find((i) => i.task.id === task.id);
      if (updated) {
        setBase({
          version: updated.treatment?.version ?? 0,
          taskVersion: updated.task.version,
          date: fresh!.date,
        });
      }
    }
  };

  const toggleChecklistItem = async (
    c: { id: string; text: string; done: boolean; required: boolean },
    nextDone: boolean,
  ) => {
    if (!task) return;
    setActionError("");
    const res = await run(
      {
        type: "checklist.update",
        scope,
        taskId: task.id,
        expectedVersion: task.version,
        itemId: c.id,
        text: c.text,
        done: nextDone,
        required: c.required,
      },
      nextDone ? "Pendência marcada como resolvida." : "Pendência reaberta.",
      {
        onError: (e) => {
          setActionError(
            e instanceof Error ? e.message : "Falha ao atualizar checklist.",
          );
        },
      },
    );
    if (res) {
      const fresh = (await q.refetch()).data;
      const updated = fresh?.items.find((i) => i.task.id === task.id);
      if (updated) {
        setBase({
          version: updated.treatment?.version ?? 0,
          taskVersion: updated.task.version,
          date: fresh!.date,
        });
      }
    }
  };

  const completeRelatedTask = async (related: Task) => {
    setActionError("");
    const res = await run(
      {
        type: "task.progress",
        scope,
        taskId: related.id,
        expectedVersion: related.version,
        kind: "complete",
        note: "Resolvida durante o tratamento diário.",
      },
      `Tarefa "${related.title}" concluída.`,
      {
        onError: (e) => {
          setActionError(
            e instanceof Error
              ? e.message
              : "Não foi possível concluir a tarefa vinculada.",
          );
        },
      },
    );
    if (res) {
      await q.refetch();
    }
  };

  const submitSpawnTask = async () => {
    if (!task || !spawnMode || !spawnTitle.trim()) return;
    setActionError("");
    const created = await run(
      {
        type: "task.create",
        scope,
        projectId: task.projectId,
        title: spawnTitle.trim(),
        priority: spawnPriority,
        dueDate: null,
        plannedDate: spawnPlannedDate || null,
        estimateMinutes: null,
        parentTaskId: spawnMode === "subtask" ? task.id : null,
        dependencyIds: [],
      },
      spawnMode === "prereq" ? "Pré-requisito criado." : "Subtarefa criada.",
      {
        onError: (e) => {
          setActionError(
            e instanceof Error ? e.message : "Não foi possível criar a tarefa.",
          );
        },
      },
    );
    if (!created) return;
    const newId = created.receipt.entityId;
    if (spawnMode === "prereq") {
      await patchTaskEditor(
        task,
        { dependencyIds: [...new Set([...task.dependencyIds, newId])] },
        "Pré-requisito vinculado à tarefa atual.",
      );
    }
    setSpawnMode(null);
    setSpawnTitle("");
    const fresh = (await q.refetch()).data;
    if (spawnOpenAfter) {
      setFilter("decide");
      selectByIdFromFresh(fresh, newId);
      setActiveTab("decision");
    } else {
      selectByIdFromFresh(fresh, task.id);
    }
  };

  const submitWaiting = async () => {
    if (!task || !waitReason.trim()) return;
    setActionError("");
    const reasonText = waitResponsible.trim()
      ? `${waitResponsible.trim()}: ${waitReason.trim()}`
      : waitReason.trim();
    const res = await patchTaskEditor(
      task,
      {
        status: "waiting",
        waitingReason: reasonText,
        plannedDate: waitDate || task.plannedDate || null,
      },
      "Tarefa colocada em espera.",
    );
    if (!res) return;
    if (waitCreateFollowup && waitDate) {
      const diffMs =
        parseDate(waitDate).getTime() - parseDate(todayIso).getTime();
      const intervalDays = Math.max(1, Math.round(diffMs / 86_400_000));
      await run(
        {
          type: "followup.create",
          scope,
          projectId: task.projectId,
          title: `Retorno: ${task.title}`,
          intervalDays,
          nextCheckDate: waitDate,
          externalDueDate: null,
          responsible: waitResponsible.trim(),
          nextStep: waitReason.trim(),
        },
        "Acompanhamento de retorno criado.",
        {
          onError: (e) => {
            setActionError(
              e instanceof Error
                ? e.message
                : "Tarefa colocada em espera, mas o acompanhamento não pôde ser criado.",
            );
          },
        },
      );
    }
    setWaitingModal(false);
    setWaitReason("");
    setWaitResponsible("");
    const fresh = (await q.refetch()).data;
    selectByIdFromFresh(fresh, task.id);
  };

  const confirmCompleteTask = async () => {
    if (!task) return;
    setActionError("");
    const res = await run(
      {
        type: "task.progress",
        scope,
        taskId: task.id,
        expectedVersion: task.version,
        kind: "complete",
        note: completeNote.trim() || "Concluída durante o tratamento diário.",
        ...(resolveChecklist ? { resolveChecklist: true } : {}),
      },
      "Tarefa concluída.",
      {
        onError: (e) => {
          setActionError(
            e instanceof Error
              ? e.message
              : "Não foi possível concluir a tarefa.",
          );
        },
      },
    );
    if (res) {
      setCompleting(false);
      setCompleteNote("");
      setResolveChecklist(false);
      const fresh = (await q.refetch()).data;
      advanceToNext(fresh, task.id);
    }
  };

  const confirmProgressTask = async () => {
    if (!task || !progressNote.trim()) return;
    setActionError("");
    const res = await run(
      {
        type: "task.progress",
        scope,
        taskId: task.id,
        expectedVersion: task.version,
        kind: "progress",
        note: progressNote.trim(),
      },
      "Avanço registrado na tarefa.",
      {
        onError: (e) => {
          setActionError(
            e instanceof Error
              ? e.message
              : "Não foi possível registrar o avanço.",
          );
        },
      },
    );
    if (res) {
      setProgressing(false);
      setProgressNote("");
      const fresh = (await q.refetch()).data;
      const updated = fresh?.items.find((i) => i.task.id === task.id);
      if (updated) {
        setBase({
          version: updated.treatment?.version ?? 0,
          taskVersion: updated.task.version,
          date: fresh!.date,
        });
      }
    }
  };

  const confirmArchiveTask = async () => {
    if (!task) return;
    setActionError("");
    const res = await run(
      {
        type: "task.archive",
        scope,
        taskId: task.id,
        expectedVersion: task.version,
      },
      "Tarefa arquivada.",
      {
        onError: (e) => {
          setActionError(
            e instanceof Error
              ? e.message
              : "Não foi possível arquivar a tarefa.",
          );
        },
      },
    );
    if (res) {
      setArchiving(false);
      const fresh = (await q.refetch()).data;
      advanceToNext(fresh, task.id);
    }
  };

  const projectName = (i: TreatmentQueueItem) =>
    state?.projects.find((p) => p.id === i.task.projectId)?.name ??
    (i.task.studySubjectId ? "Estudos" : "Tarefa avulsa");

  const reviewLabel = (i: TreatmentQueueItem) =>
    i.pending
        ? i.treatment?.status === "skipped"
          ? "Pulada"
          : i.treatment?.status === "draft"
            ? "Rascunho"
            : "A decidir"
        : i.deferred
          ? `Adiada até ${i.deferredUntil ? fmtDate(i.deferredUntil) : "retorno"}`
          : i.decidedToday
            ? "Decidida hoje"
            : categoryLabel[i.need.category];

  const pendingRequiredChecklist = checklist.filter(
    (c) => c.required && !c.done,
  ).length;
  const openChecklistCount = checklist.filter((c) => !c.done).length;
  const openSubtasksCount = subtasks.filter(
    (s) => s.status !== "completed",
  ).length;
  const pendingTabCount =
    (item?.blockedBy.length ?? 0) + openChecklistCount + openSubtasksCount;
  const historyTabCount =
    (history.data?.length ?? 0) + activities.length;

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHead
        kicker="Ambiente · Tarefas"
        title="Tratamento diário"
        sub="Uma tarefa por vez. Decida o próximo passo sem ruído."
      >
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-9"
          onClick={() => setQueueOpen(true)}
          data-testid="button-treatment-open-queue"
        >
          <PanelLeft className="h-3.5 w-3.5" />
          Fila
          <span className="ml-1 rounded bg-muted px-1.5 py-0.5 font-mono text-label tabular-nums text-foreground">
            {list.length}
          </span>
        </Button>
        <Button variant="outline" size="sm" className="h-9" asChild>
          <Link href="/tarefas">
            <ListTodo className="h-3.5 w-3.5" />
            Tarefas
          </Link>
        </Button>
      </PageHead>

      {q.isLoading ? (
        <Skeleton rows={4} />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : !Array.isArray(q.data?.groups) ? (
        <Alert
          variant="destructive"
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 border-destructive/40 bg-destructive/10"
          data-testid="treatment-outdated"
        >
          <AlertDescription className="text-xs text-foreground">
            A resposta do servidor está em uma versão anterior à desta tela.
            Recarregue a página (Ctrl+F5); se persistir, reinicie a API.
          </AlertDescription>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8"
            onClick={() => window.location.reload()}
          >
            Recarregar
          </Button>
        </Alert>
      ) : (
        <>
          {/* Compact Top Progress & Filter Bar */}
          <div className="rounded-xl border border-border bg-card px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <dl
                className="flex flex-wrap items-center gap-x-5 gap-y-2"
                aria-label={`Resumo de ${scope === "pessoal" ? "Pessoal" : "Profissional"} hoje`}
                data-testid="treatment-summary"
              >
                <div className="flex items-center gap-2.5">
                  <div
                    className="h-2 w-24 overflow-hidden rounded-full bg-muted sm:w-32"
                    role="progressbar"
                    aria-valuenow={q.data!.coverage}
                    aria-valuetext={`${q.data!.treated} decididas de ${q.data!.treated + q.data!.pending} que precisavam de decisão hoje`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label="Cobertura diária"
                  >
                    <div
                      className="h-full rounded-full bg-chart-2 transition-all"
                      style={{ width: `${q.data!.coverage}%` }}
                    />
                  </div>
                  <span className="font-mono text-xs font-semibold tabular-nums text-chart-2">
                    {q.data!.coverage}%
                  </span>
                </div>

                <div className="flex items-baseline gap-1.5 text-xs">
                  <dd
                    className="font-mono text-sm font-semibold tabular-nums text-chart-3"
                    data-testid="stat-treatment-remaining"
                  >
                    {q.data!.pending}
                  </dd>
                  <dt className="text-muted-foreground">
                    a decidir
                    {q.data!.skipped > 0 ? ` (${q.data!.skipped} puladas)` : ""}
                  </dt>
                </div>

                <div className="flex items-baseline gap-1.5 text-xs">
                  <dd
                    className="font-mono text-sm font-semibold tabular-nums text-chart-2"
                    data-testid="stat-treatment-done"
                  >
                    {q.data!.treated}
                  </dd>
                  <dt className="text-muted-foreground">decididas</dt>
                </div>

                <div className="hidden items-baseline gap-1.5 text-xs sm:flex">
                  <dd
                    className="font-mono text-sm font-semibold tabular-nums text-primary"
                    data-testid="stat-treatment-coverage"
                  >
                    {q.data!.context}
                  </dd>
                  <dt className="text-muted-foreground">contexto</dt>
                </div>

                <div className="hidden items-baseline gap-1.5 text-xs md:flex">
                  <dd
                    className="font-mono text-sm font-semibold tabular-nums text-foreground"
                    data-testid="stat-treatment-total"
                  >
                    {q.data!.totalOpen}
                  </dd>
                  <dt className="text-muted-foreground">abertas</dt>
                </div>
              </dl>

              <div
                className="flex max-w-full flex-wrap items-center gap-1 rounded-lg border border-border bg-muted/40 p-1"
                role="group"
                aria-label="Filtrar fila"
              >
                {(
                  [
                    ["execution", "Hoje", q.data!.executionToday],
                    ["decide", "Decisões", q.data!.pending],
                    [
                      "returns",
                      "Retornos",
                      q.data!.deferred + q.data!.waiting + q.data!.scheduled,
                    ],
                    ["context", "Contexto", q.data!.context],
                    ["all", "Todas", q.data!.totalOpen],
                    ["decided", "Decididas", q.data!.treated],
                  ] as const
                ).map(([value, label, count]) => (
                  <Button
                    type="button"
                    key={value}
                    variant={filter === value ? "secondary" : "ghost"}
                    size="sm"
                    className={cn(
                      "h-8 px-2.5 text-xs",
                      filter === value && "bg-card text-foreground shadow-xs",
                    )}
                    data-active={filter === value}
                    data-testid={`filter-treatment-${value}`}
                    aria-pressed={filter === value}
                    onClick={() => changeFilter(value)}
                  >
                    {label}
                    <span className="ml-1 font-mono text-label tabular-nums text-muted-foreground">
                      {count}
                    </span>
                  </Button>
                ))}
              </div>
            </div>
          </div>

          {/* Central Focused Triage Workspace */}
          {task && item ? (
            <section
              className="space-y-4"
              aria-label="Prontuário da tarefa"
              data-focus="true"
            >
              {/* Triage Navigation Strip */}
              <div
                className="flex flex-wrap items-center justify-between gap-2"
                data-testid="treatment-focusbar"
              >
                <div className="flex items-center gap-2.5">
                  <span className="inline-flex items-center gap-2 font-mono text-label font-medium uppercase tracking-section text-muted-foreground">
                    <span className="h-2 w-2 rounded-full bg-chart-2" />
                    {currentIdx >= 0
                      ? `Tarefa ${currentIdx + 1} de ${list.length}`
                      : `Fora de "${filterLabel}"`}
                  </span>
                  {draftDirty && (
                    <ToneBadge tone="gold">Rascunho não salvo</ToneBadge>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <span className="mr-1 hidden items-center gap-1 text-label text-muted-foreground sm:inline-flex">
                    <Kbd>K</Kbd>
                    <Kbd>J</Kbd>
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 px-2.5"
                    disabled={pending || draftDirty || currentIdx <= 0}
                    onClick={() => stepQueue(-1)}
                    aria-label="Tarefa anterior na fila"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Anterior</span>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 px-2.5"
                    disabled={
                      pending ||
                      draftDirty ||
                      currentIdx === -1 ||
                      currentIdx >= list.length - 1
                    }
                    onClick={() => stepQueue(1)}
                    aria-label="Próxima tarefa na fila"
                  >
                    <span className="hidden sm:inline">Próxima</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </Button>

                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="h-8 w-8"
                        data-testid="menu-treatment-task-actions"
                        aria-label="Mais ações e atalhos da tarefa"
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-56">
                      <DropdownMenuItem asChild>
                        <Link href={`/tarefas?id=${task.id}`}>
                          <ListTodo className="h-3.5 w-3.5" />
                          Abrir prontuário completo
                        </Link>
                      </DropdownMenuItem>
                      {task.projectId && (
                        <DropdownMenuItem asChild>
                          <Link href={`/projetos?id=${task.projectId}`}>
                            <FolderKanban className="h-3.5 w-3.5" />
                            Abrir projeto
                          </Link>
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        disabled={pending}
                        className="text-destructive focus:text-destructive"
                        onSelect={() => {
                          setActionError("");
                          setArchiving(true);
                        }}
                      >
                        <Archive className="h-3.5 w-3.5" />
                        Arquivar tarefa
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>

              {/* Main Focused Card */}
              <Card className="border-border bg-card shadow-sm">
                {/* Card Header: Task Identity, Direct Actions & Context */}
                <div className="space-y-3.5 rounded-t-xl border-b border-border bg-muted/15 px-6 py-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-medium text-muted-foreground">
                        {projectName(item)}
                      </span>
                      <span className="text-muted-foreground/50">/</span>
                      <ToneBadge tone="sky">
                        {statusLabel[task.status]}
                      </ToneBadge>
                      <ToneBadge tone={priorityTone[task.priority]}>
                        {priorityLabel[task.priority]}
                      </ToneBadge>
                      <ToneBadge
                        tone={
                          item.pending
                            ? "gold"
                            : item.deferred || item.decidedToday
                              ? "mint"
                              : "sky"
                        }
                      >
                        {reviewLabel(item)}
                      </ToneBadge>
                      <ToneBadge
                        tone={
                          item.need.category === "decision"
                            ? "gold"
                            : item.need.category === "deferred"
                              ? "gold"
                              : "sky"
                        }
                      >
                        {categoryLabel[item.need.category]}
                      </ToneBadge>
                      {item.executionToday &&
                        item.need.category !== "execution_today" && (
                          <ToneBadge tone="mint">Executar hoje</ToneBadge>
                        )}
                      {task.studySubjectId && (
                        <ToneBadge tone="violet">Estudos</ToneBadge>
                      )}
                      {item.blockedBy.length > 0 && (
                        <ToneBadge tone="rose">
                          {fmtCount(item.blockedBy.length, "pré-requisito", "pré-requisitos")}
                        </ToneBadge>
                      )}
                    </div>

                    <div
                      className="flex flex-wrap items-center gap-1.5"
                      role="group"
                      aria-label="Ações diretas na tarefa"
                      data-testid="treatment-quick-actions"
                    >
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 gap-1.5 border-chart-2/35 bg-chart-2/10 text-chart-2 hover:bg-chart-2/20 hover:text-chart-2"
                        disabled={pending || item.blockedBy.length > 0}
                        title={
                          item.blockedBy.length > 0
                            ? "Resolva os pré-requisitos antes de concluir esta tarefa"
                            : "Concluir esta tarefa"
                        }
                        onClick={() => {
                          setActionError("");
                          setCompleteNote("");
                          setResolveChecklist(false);
                          setCompleting(true);
                        }}
                        data-testid="button-treatment-complete-task"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Concluir
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 gap-1.5"
                        disabled={pending}
                        onClick={() => {
                          setActionError("");
                          setProgressNote("");
                          setProgressing(true);
                        }}
                        data-testid="button-treatment-progress-task"
                      >
                        <MessageSquarePlus className="h-3.5 w-3.5 text-chart-4" />
                        Avanço
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 gap-1.5"
                        disabled={pending}
                        onClick={() => {
                          setActionError("");
                          setWaitReason(task.waitingReason ?? "");
                          setWaitResponsible("");
                          setWaitDate(in3DaysIso);
                          setWaitCreateFollowup(true);
                          setWaitingModal(true);
                        }}
                        data-testid="button-treatment-wait-task"
                      >
                        <Hourglass className="h-3.5 w-3.5 text-chart-3" />
                        Aguardar
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 gap-1.5"
                        asChild
                      >
                        <Link
                          href={`/foco?${task.studySubjectId ? "modo=estudo&" : ""}tarefa=${task.id}`}
                        >
                          <Timer className="h-3.5 w-3.5 text-primary" />
                          Foco
                        </Link>
                      </Button>
                    </div>
                  </div>

                  <h2 className="break-words text-lg font-semibold leading-snug tracking-tight text-foreground">
                    {task.title}
                  </h2>

                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-muted-foreground">
                    <span>
                      Prazo{" "}
                      <strong className="font-mono tabular-nums text-foreground">
                        {task.dueDate ? fmtDate(task.dueDate) : "sem prazo"}
                      </strong>
                    </span>
                    <span>
                      Planejado{" "}
                      <strong className="font-mono tabular-nums text-foreground">
                        {task.plannedDate
                          ? fmtDate(task.plannedDate)
                          : "não agendado"}
                      </strong>
                    </span>
                    {task.estimateMinutes && (
                      <span>
                        Estimativa{" "}
                        <strong className="font-mono tabular-nums text-foreground">
                          {fmtMinutes(task.estimateMinutes)}
                        </strong>
                      </span>
                    )}
                  </div>

                  <p className="text-xs leading-relaxed text-muted-foreground">
                    <strong className="text-foreground/90">
                      {item.pending
                        ? "Motivo principal:"
                        : item.executionToday
                          ? "Execução:"
                          : item.deferred
                            ? "Retorno:"
                            : "Contexto:"}
                    </strong>{" "}
                    {item.need.reason}
                    {item.lastDecisionDate
                      ? ` · última decisão em ${fmtDate(item.lastDecisionDate)}`
                      : ""}
                    {item.need.nextReviewDate &&
                    !item.pending &&
                    !item.need.reason.includes(
                      fmtDate(item.need.nextReviewDate),
                    )
                      ? ` · ${item.deferred ? "adiada até" : "próxima revisão"} ${fmtDate(item.need.nextReviewDate)}`
                      : ""}
                  </p>
                  {item.need.secondaryReasons.length > 0 && (
                    <ul
                      className="grid gap-1 pl-4 text-xs leading-relaxed text-muted-foreground"
                      aria-label="Outros motivos ativos"
                      data-testid="treatment-secondary-reasons"
                    >
                      {item.need.secondaryReasons.map((reason) => (
                        <li key={reason}>{reason}</li>
                      ))}
                    </ul>
                  )}

                  {task.waitingReason && (
                    <div className="rounded-lg border border-chart-3/30 bg-chart-3/10 px-3.5 py-2 text-xs text-foreground">
                      <strong className="text-chart-3">Aguardando:</strong>{" "}
                      {task.waitingReason}
                    </div>
                  )}

                  {currentIdx === -1 && (
                    <Alert
                      role="status"
                      className="border-chart-3/40 bg-chart-3/10"
                      data-testid="treatment-outside-filter"
                    >
                      <AlertDescription className="text-xs text-foreground">
                        Esta tarefa não está na seleção &quot;{filterLabel}&quot;.
                        {draftDirty
                          ? " Seu rascunho foi preservado; salve ou conclua antes de trocar."
                          : " Abra a fila ou mude o filtro para continuar."}
                      </AlertDescription>
                    </Alert>
                  )}
                </div>

                {/* Clean Tabbed Body (Replaces stacked accordions) */}
                <Tabs
                  value={activeTab}
                  onValueChange={(v) => setActiveTab(v as WorkspaceTab)}
                  className="w-full"
                >
                  <div className="border-b border-border px-6 pt-3">
                    <TabsList className="h-auto w-full flex-wrap justify-start gap-1 rounded-none bg-transparent p-0">
                      <TabsTrigger
                        value="decision"
                        className="relative rounded-none border-b-2 border-transparent px-3 pb-2.5 pt-1 text-xs font-medium text-muted-foreground data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none"
                      >
                        <ClipboardList className="mr-1.5 h-3.5 w-3.5" />
                        Decisão
                      </TabsTrigger>
                      <TabsTrigger
                        value="pending"
                        className="relative rounded-none border-b-2 border-transparent px-3 pb-2.5 pt-1 text-xs font-medium text-muted-foreground data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none"
                        data-testid="treatment-pending-details"
                      >
                        <ListChecks className="mr-1.5 h-3.5 w-3.5" />
                        Pendências
                        {pendingTabCount > 0 && (
                          <span className="ml-1.5 rounded bg-muted px-1.5 py-0.5 font-mono text-micro tabular-nums text-foreground">
                            {pendingTabCount}
                          </span>
                        )}
                      </TabsTrigger>
                      <TabsTrigger
                        value="adjust"
                        className="relative rounded-none border-b-2 border-transparent px-3 pb-2.5 pt-1 text-xs font-medium text-muted-foreground data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none"
                        data-testid="treatment-quick-details"
                      >
                        <SlidersHorizontal className="mr-1.5 h-3.5 w-3.5" />
                        Ajustar tarefa
                        {taskDirty && (
                          <span className="ml-1.5 h-1.5 w-1.5 rounded-full bg-primary" />
                        )}
                      </TabsTrigger>
                      <TabsTrigger
                        value="history"
                        className="relative rounded-none border-b-2 border-transparent px-3 pb-2.5 pt-1 text-xs font-medium text-muted-foreground data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none"
                      >
                        <History className="mr-1.5 h-3.5 w-3.5" />
                        Histórico
                        {historyTabCount > 0 && (
                          <span className="ml-1.5 rounded bg-muted px-1.5 py-0.5 font-mono text-micro tabular-nums text-muted-foreground">
                            {historyTabCount}
                          </span>
                        )}
                      </TabsTrigger>
                    </TabsList>
                  </div>

                  {/* TAB 1: DECISÃO */}
                  <TabsContent
                    value="decision"
                    className="m-0"
                    data-testid="treatment-decision-bar"
                  >
                    <CardContent className="space-y-4 p-5">
                      {savingTreatment && (
                        <div
                          className="rounded-lg border border-border bg-muted/30 px-3 py-2 text-sm text-muted-foreground"
                          role="status"
                          aria-live="polite"
                        >
                          Salvando a revisão e sincronizando os dados…
                        </div>
                      )}

                      {stale && !savingTreatment && (
                        <Alert
                          variant="destructive"
                          role="alert"
                          className="border-destructive/40 bg-destructive/10"
                        >
                          <AlertTriangle className="h-4 w-4" />
                          <AlertDescription className="grid gap-2 text-sm leading-relaxed text-foreground">
                            <span>
                              A tarefa, o tratamento ou o dia mudou desde que você abriu esta tela. Se você escreveu algo, o rascunho continua aqui. Confira os dados atualizados antes de continuar.
                            </span>
                            <div className="flex flex-wrap gap-2">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-10"
                                onClick={() => {
                                  setBase({
                                    version: item.treatment?.version ?? 0,
                                    taskVersion: task.version,
                                    date: q.data!.date,
                                  });
                                  setConfirmed(false);
                                  setError("");
                                }}
                              >
                                Conferir dados e manter anotações
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-10"
                                onClick={() => select(item)}
                              >
                                Descartar alterações e recarregar
                              </Button>
                            </div>
                          </AlertDescription>
                        </Alert>
                      )}

                      {error && (
                        <Alert
                          variant="destructive"
                          role="alert"
                          className="border-destructive/40 bg-destructive/10"
                        >
                          <AlertTriangle className="h-4 w-4" />
                          <AlertDescription className="text-xs text-foreground">
                            {error}
                          </AlertDescription>
                        </Alert>
                      )}

                      {/* Quick Decision Presets */}
                      <div className="space-y-2">
                        <span className="block font-mono text-label font-medium uppercase tracking-label text-muted-foreground">
                          Decisão rápida
                        </span>
                        <div
                          className="flex flex-wrap gap-1.5"
                          aria-label="Decisões rápidas"
                        >
                          {decisionPresets.map((preset) => (
                            <Button
                              type="button"
                              key={preset}
                              variant={
                                notes.decision === preset
                                  ? "secondary"
                                  : "outline"
                              }
                              size="sm"
                              className={cn(
                                "h-8 px-3 text-xs",
                                notes.decision === preset &&
                                  "border-primary/60 bg-primary/15 text-primary",
                              )}
                              data-active={notes.decision === preset}
                              onClick={() =>
                                setNotes({ ...notes, decision: preset })
                              }
                            >
                              {preset}
                            </Button>
                          ))}
                        </div>
                      </div>

                      {/* Inline Quick Reschedule */}
                      <div
                        className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-border bg-muted/20 px-3.5 py-2.5"
                        data-testid="treatment-inline-reschedule"
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="mr-1 font-mono text-label font-medium uppercase tracking-label text-muted-foreground">
                            Reagendar planejamento
                          </span>
                          {(
                            [
                              [todayIso, "Hoje"],
                              [tomorrowIso, "Amanhã"],
                              [in3DaysIso, "+3 dias"],
                              [nextWeekIso, "+7 dias"],
                            ] as const
                          ).map(([iso, label]) => (
                            <Button
                              key={label}
                              type="button"
                              variant={
                                task.plannedDate === iso
                                  ? "secondary"
                                  : "outline"
                              }
                              size="sm"
                              disabled={pending}
                              className={cn(
                                "h-7 px-2.5 text-xs",
                                task.plannedDate === iso &&
                                  "border-primary/60 bg-primary/15 text-primary",
                              )}
                              data-active={task.plannedDate === iso}
                              onClick={() =>
                                void quickReschedulePlannedDate(iso)
                              }
                            >
                              {label}
                            </Button>
                          ))}
                          {task.plannedDate && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={pending}
                              className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
                              onClick={() =>
                                void quickReschedulePlannedDate(null)
                              }
                            >
                              Sem data
                            </Button>
                          )}
                        </div>
                        <div className="w-[164px]">
                          <DatePicker
                            value={task.plannedDate ?? ""}
                            onChange={(v) =>
                              void quickReschedulePlannedDate(v || null)
                            }
                            placeholder="Outra data"
                            disabled={pending}
                          />
                        </div>
                      </div>

                      {actionError && (
                        <Alert
                          variant="destructive"
                          role="alert"
                          className="border-destructive/40 bg-destructive/10"
                        >
                          <AlertTriangle className="h-4 w-4" />
                          <AlertDescription className="text-xs text-foreground">
                            {actionError}
                          </AlertDescription>
                        </Alert>
                      )}

                      {/* Primary Inputs */}
                      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                        <Field label="Decisão de acompanhamento">
                          <Textarea
                            rows={2}
                            value={notes.decision}
                            maxLength={4000}
                            placeholder="Manter prazo, reagendar, priorizar, delegar..."
                            onChange={(e) =>
                              setNotes({ ...notes, decision: e.target.value })
                            }
                          />
                        </Field>
                        <Field label="Próximo passo">
                          <Textarea
                            rows={2}
                            value={notes.nextStep}
                            maxLength={4000}
                            placeholder="Qual a próxima ação concreta?"
                            onChange={(e) =>
                              setNotes({ ...notes, nextStep: e.target.value })
                            }
                          />
                        </Field>
                      </div>

                      {/* Optional Detailed Notes Toggle */}
                      <div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-auto justify-start whitespace-normal px-2 py-1 text-left text-xs text-muted-foreground hover:text-foreground"
                          onClick={() => setShowDetailedNotes((v) => !v)}
                        >
                          <ChevronDown
                            className={cn(
                              "h-3.5 w-3.5 transition-transform",
                              showDetailedNotes && "rotate-180",
                            )}
                          />
                          {showDetailedNotes
                            ? "Ocultar notas detalhadas"
                            : "Adicionar observações, bloqueios ou evidências"}
                        </Button>

                        {showDetailedNotes && (
                          <div className="mt-3 grid grid-cols-1 gap-3.5 rounded-xl border border-border bg-muted/20 p-4 md:grid-cols-2">
                            <Field label="Observações">
                              <Textarea
                                rows={2}
                                value={notes.observation}
                                maxLength={4000}
                                onChange={(e) =>
                                  setNotes({
                                    ...notes,
                                    observation: e.target.value,
                                  })
                                }
                              />
                            </Field>
                            <Field label="Bloqueios observados">
                              <Textarea
                                rows={2}
                                value={notes.blockers}
                                maxLength={4000}
                                onChange={(e) =>
                                  setNotes({
                                    ...notes,
                                    blockers: e.target.value,
                                  })
                                }
                              />
                            </Field>
                            <Field label="Evidências">
                              <Textarea
                                rows={2}
                                value={notes.evidence}
                                maxLength={4000}
                                onChange={(e) =>
                                  setNotes({
                                    ...notes,
                                    evidence: e.target.value,
                                  })
                                }
                              />
                            </Field>
                            <Field label="Resultado da revisão">
                              <Textarea
                                rows={2}
                                value={notes.result}
                                maxLength={4000}
                                onChange={(e) =>
                                  setNotes({ ...notes, result: e.target.value })
                                }
                              />
                            </Field>
                          </div>
                        )}
                      </div>

                      {/* Confirmation & Action Bar */}
                      <div className="space-y-3.5 border-t border-border pt-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <Checkbox
                            checked={confirmed}
                            onChange={setConfirmed}
                            label="Revisei a situação atual desta tarefa."
                          />
                          <div className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2 sm:max-w-xl">
                            <Field label="Rever em">
                              <DatePicker
                                value={notes.reviewOn ?? ""}
                                onChange={(v) =>
                                  setNotes({ ...notes, reviewOn: v })
                                }
                                placeholder="Automático"
                                ariaLabel="Data da próxima revisão"
                                testId="input-treatment-review-date"
                              />
                            </Field>
                            <Field label="Adiar revisão até">
                              <DatePicker
                                value={notes.deferredUntil ?? ""}
                                onChange={(v) =>
                                  setNotes({ ...notes, deferredUntil: v })
                                }
                                placeholder="Escolha uma data"
                                ariaLabel="Data para adiar a revisão"
                                testId="input-treatment-deferred-date"
                              />
                            </Field>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <Button
                              type="button"
                              size="sm"
                              className="h-9 px-4"
                              disabled={pending || stale || !confirmed}
                              onClick={() =>
                                void save(
                                  "treated",
                                  {
                                    deferredUntil: "",
                                    ...(notes.decision.trim()
                                      ? {}
                                      : { decision: "Manter plano atual" }),
                                  },
                                )
                              }
                              aria-describedby={
                                !confirmed
                                  ? "treatment-confirm-hint"
                                  : undefined
                              }
                              data-testid="button-treatment-keep-and-advance"
                            >
                              <Check className="h-3.5 w-3.5" />
                              {notes.decision.trim() &&
                              notes.decision !== "Manter plano atual"
                                ? "Registrar decisão e avançar"
                                : "Manter plano e avançar"}
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-9"
                              disabled={
                                pending ||
                                stale ||
                                !confirmed ||
                                !notes.deferredUntil ||
                                notes.deferredUntil <= q.data!.date
                              }
                              onClick={() =>
                                void save("treated", {
                                  deferredUntil: notes.deferredUntil,
                                  reviewOn: "",
                                  decision:
                                    notes.decision.trim() ||
                                    `Adiar até ${fmtDate(notes.deferredUntil)}`,
                                })
                              }
                              aria-describedby={
                                !confirmed ? "treatment-confirm-hint" : undefined
                              }
                              data-testid="button-treatment-defer"
                            >
                              <Hourglass className="h-3.5 w-3.5" />
                              Adiar revisão
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-9"
                              disabled={pending || stale}
                              onClick={() => void save("draft")}
                            >
                              <Save className="h-3.5 w-3.5" />
                              Rascunho
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-9 text-muted-foreground hover:text-foreground"
                              disabled={pending || stale}
                              onClick={() => void save("skipped")}
                            >
                              <SkipForward className="h-3.5 w-3.5" />
                              Pular
                            </Button>
                          </div>

                          {!confirmed && (
                            <span
                              className="text-xs text-muted-foreground"
                              id="treatment-confirm-hint"
                            >
                              Confirme a revisão para avançar.
                            </span>
                          )}
                        </div>

                        <p className="text-label text-muted-foreground">
                          Registrar não conclui nem altera a tarefa. Sem data
                          manual, a revisão retorna em {q.data!.periodicDays} dias
                          ou quando o prazo entrar em {q.data!.nearDueDays} dias.
                          &nbsp;Adiamentos não escondem prazos externos críticos
                          nem mudanças materiais.
                        </p>
                      </div>
                    </CardContent>
                  </TabsContent>

                  {/* TAB 2: PENDÊNCIAS E DESDOBRAMENTOS */}
                  <TabsContent value="pending" className="m-0">
                    <CardContent className="space-y-4 p-5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-label uppercase tracking-overline text-muted-foreground">
                          Checklist ({checklist.filter((c) => c.done).length}/
                          {checklist.length})
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-8"
                            disabled={pending}
                            onClick={() => {
                              setActionError("");
                              setSpawnTitle("");
                              setSpawnPriority("high");
                              setSpawnPlannedDate(todayIso);
                              setSpawnOpenAfter(true);
                              setSpawnMode("prereq");
                            }}
                            data-testid="button-treatment-new-prereq"
                          >
                            <GitBranch className="h-3.5 w-3.5" />
                            + Tarefa antes
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-8"
                            disabled={pending}
                            onClick={() => {
                              setActionError("");
                              setSpawnTitle("");
                              setSpawnPriority("normal");
                              setSpawnPlannedDate(todayIso);
                              setSpawnOpenAfter(false);
                              setSpawnMode("subtask");
                            }}
                            data-testid="button-treatment-new-subtask"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Subtarefa
                          </Button>
                        </div>
                      </div>

                      {actionError && (
                        <Alert
                          variant="destructive"
                          role="alert"
                          className="border-destructive/40 bg-destructive/10"
                        >
                          <AlertTriangle className="h-4 w-4" />
                          <AlertDescription className="text-xs text-foreground">
                            {actionError}
                          </AlertDescription>
                        </Alert>
                      )}

                      <div className="space-y-2.5">
                        {checklist.length > 0 ? (
                          <div className="grid gap-1.5">
                            {checklist.map((c) => (
                              <Checkbox
                                key={c.id}
                                checked={c.done}
                                onChange={(checked) =>
                                  void toggleChecklistItem(c, checked)
                                }
                                label={`${c.text}${c.required ? " (obrigatória)" : ""}`}
                              />
                            ))}
                          </div>
                        ) : (
                          <p className="text-xs text-muted-foreground">
                            Nenhum item no checklist ainda.
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-2.5 pt-1">
                          <Input
                            className="min-w-[220px] flex-1"
                            value={newCheckText}
                            onChange={(e) => setNewCheckText(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" && newCheckText.trim()) {
                                e.preventDefault();
                                void addChecklistItem();
                              }
                            }}
                            placeholder="Adicionar pendência ou etapa necessária..."
                            data-testid="input-treatment-new-checklist"
                          />
                          <Checkbox
                            checked={newCheckRequired}
                            onChange={setNewCheckRequired}
                            label="Obrigatória"
                          />
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-9"
                            disabled={pending || !newCheckText.trim()}
                            onClick={() => void addChecklistItem()}
                            data-testid="button-treatment-add-checklist"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Adicionar
                          </Button>
                        </div>
                      </div>

                      {task.dependencyIds.length > 0 && (
                        <div className="space-y-2.5 border-t border-border pt-4">
                          <div className="font-mono text-label uppercase tracking-overline text-muted-foreground">
                            Pré-requisitos (
                            {fmtCount(item.blockedBy.length, "pendente", "pendentes")} de{" "}
                            {fmtCount(task.dependencyIds.length, "pré-requisito", "pré-requisitos")})
                          </div>
                          <div className="grid gap-2">
                            {task.dependencyIds.map((id) => {
                              const dep = state?.tasks.find((t) => t.id === id);
                              const isPending = item.blockedBy.includes(id);
                              return (
                                <div
                                  className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-border bg-muted/20 p-3"
                                  key={id}
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="break-words text-sm font-medium text-foreground">
                                        {dep?.title ??
                                          "Pré-requisito indisponível"}
                                      </span>
                                      <ToneBadge
                                        tone={isPending ? "gold" : "mint"}
                                      >
                                        {isPending ? "Pendente" : "Resolvido"}
                                      </ToneBadge>
                                    </div>
                                    {dep?.plannedDate && (
                                      <div className="mt-0.5 font-mono text-label tabular-nums text-muted-foreground">
                                        Planejada {fmtDate(dep.plannedDate)}
                                      </div>
                                    )}
                                  </div>
                                  {dep && isPending && (
                                    <div className="flex items-center gap-1.5">
                                      {q.data?.items.some(
                                        (qi) => qi.task.id === dep.id,
                                      ) && (
                                        <Button
                                          type="button"
                                          variant="outline"
                                          size="sm"
                                          className="h-8"
                                          onClick={() => {
                                            const found = q.data?.items.find(
                                              (qi) => qi.task.id === dep.id,
                                            );
                                            if (found) select(found);
                                          }}
                                        >
                                          Tratar
                                        </Button>
                                      )}
                                      <Button
                                        type="button"
                                        size="sm"
                                        className="h-8"
                                        disabled={pending}
                                        onClick={() =>
                                          void completeRelatedTask(dep)
                                        }
                                      >
                                        <Check className="h-3 w-3" />
                                        Resolver
                                      </Button>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {subtasks.length > 0 && (
                        <div className="space-y-2.5 border-t border-border pt-4">
                          <div className="font-mono text-label uppercase tracking-overline text-muted-foreground">
                            Subtarefas (
                            {subtasks.filter((s) => s.status === "completed").length}/
                            {subtasks.length}{" "}
                            {subtasks.length === 1 ? "concluída" : "concluídas"})
                          </div>
                          <div className="grid gap-2">
                            {subtasks.map((sub) => {
                              const done = sub.status === "completed";
                              return (
                                <div
                                  className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-border bg-muted/20 p-3"
                                  key={sub.id}
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="break-words text-sm font-medium text-foreground">
                                        {sub.title}
                                      </span>
                                      <ToneBadge tone={done ? "mint" : "sky"}>
                                        {statusLabel[sub.status]}
                                      </ToneBadge>
                                    </div>
                                    {sub.plannedDate && (
                                      <div className="mt-0.5 font-mono text-label tabular-nums text-muted-foreground">
                                        Planejada {fmtDate(sub.plannedDate)}
                                      </div>
                                    )}
                                  </div>
                                  {!done && (
                                    <div className="flex items-center gap-1.5">
                                      {q.data?.items.some(
                                        (qi) => qi.task.id === sub.id,
                                      ) && (
                                        <Button
                                          type="button"
                                          variant="outline"
                                          size="sm"
                                          className="h-8"
                                          onClick={() => {
                                            const found = q.data?.items.find(
                                              (qi) => qi.task.id === sub.id,
                                            );
                                            if (found) select(found);
                                          }}
                                        >
                                          Tratar
                                        </Button>
                                      )}
                                      <Button
                                        type="button"
                                        size="sm"
                                        className="h-8"
                                        disabled={pending}
                                        onClick={() =>
                                          void completeRelatedTask(sub)
                                        }
                                      >
                                        <Check className="h-3 w-3" />
                                        Concluir
                                      </Button>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </CardContent>
                  </TabsContent>

                  {/* TAB 3: AJUSTAR TAREFA */}
                  <TabsContent value="adjust" className="m-0">
                    <CardContent className="space-y-3 p-5">
                      {actionError && (
                        <Alert
                          variant="destructive"
                          role="alert"
                          className="border-destructive/40 bg-destructive/10"
                        >
                          <AlertTriangle className="h-4 w-4" />
                          <AlertDescription className="text-xs text-foreground">
                            {actionError}
                          </AlertDescription>
                        </Alert>
                      )}

                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <Field label="Situação">
                          <DarkSelect
                            value={editStatus}
                            options={statusOptions}
                            onChange={(v) =>
                              setEditStatus(
                                v as Exclude<TaskStatus, "completed">,
                              )
                            }
                          />
                        </Field>
                        <Field label="Prioridade">
                          <DarkSelect
                            value={editPriority}
                            options={priorityOptions}
                            onChange={(v) => setEditPriority(v as TaskPriority)}
                          />
                        </Field>
                        <div className="space-y-2">
                          <Field label="Planejamento">
                            <DatePicker
                              value={editPlannedDate}
                              onChange={setEditPlannedDate}
                            />
                          </Field>
                          <div
                            className="flex flex-wrap gap-1.5"
                            aria-label="Atalhos de planejamento"
                          >
                            {(
                              [
                                [todayIso, "Hoje"],
                                [tomorrowIso, "Amanhã"],
                                [in3DaysIso, "+3 dias"],
                                [nextWeekIso, "+7 dias"],
                              ] as const
                            ).map(([iso, label]) => (
                              <Button
                                key={label}
                                type="button"
                                variant={
                                  editPlannedDate === iso
                                    ? "secondary"
                                    : "outline"
                                }
                                size="sm"
                                className="h-7 px-2 text-xs"
                                data-active={editPlannedDate === iso}
                                onClick={() => setEditPlannedDate(iso)}
                              >
                                {label}
                              </Button>
                            ))}
                            {editPlannedDate && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-7 px-2 text-xs"
                                onClick={() => setEditPlannedDate("")}
                              >
                                Sem data
                              </Button>
                            )}
                          </div>
                        </div>
                        <Field label="Prazo">
                          <DatePicker
                            value={editDueDate}
                            onChange={setEditDueDate}
                          />
                        </Field>
                      </div>

                      {editStatus === "waiting" && (
                        <Field label="Aguardando quem / o quê">
                          <Input
                            value={editWaitingReason}
                            onChange={(e) =>
                              setEditWaitingReason(e.target.value)
                            }
                            placeholder="Ex.: Professor chegar, aprovação do cliente..."
                          />
                        </Field>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-border pt-4">
                        <span className="text-xs text-muted-foreground">
                          {taskDirty
                            ? "Há alterações pendentes na tarefa original."
                            : "Ajuste situação, prioridade ou datas diretamente daqui."}
                        </span>
                        <div className="flex items-center gap-2">
                          {taskDirty && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-9"
                              disabled={pending}
                              onClick={() => syncTaskControls(task)}
                            >
                              Descartar
                            </Button>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            className="h-9"
                            disabled={pending || !taskDirty}
                            onClick={() => void applyTaskAdjustment()}
                            data-testid="button-treatment-apply-task"
                          >
                            <Check className="h-3.5 w-3.5" />
                            Aplicar ajuste
                          </Button>
                        </div>
                      </div>
                    </CardContent>
                  </TabsContent>

                  {/* TAB 4: HISTÓRICO */}
                  <TabsContent value="history" className="m-0">
                    <CardContent className="grid grid-cols-1 gap-4 p-5 md:grid-cols-2">
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between font-mono text-label uppercase tracking-overline text-muted-foreground">
                          <span>Tratamentos anteriores</span>
                          <span className="tabular-nums">
                            {history.data?.length ?? 0}
                          </span>
                        </div>
                        {history.isLoading ? (
                          <Skeleton rows={2} />
                        ) : history.isError ? (
                          <ErrorState
                            error={history.error}
                            onRetry={() => history.refetch()}
                          />
                        ) : !history.data?.length ? (
                          <p className="text-xs text-muted-foreground">
                            Nenhum tratamento anterior registrado.
                          </p>
                        ) : (
                          <div className="grid gap-2">
                            {history.data.map((h) => (
                              <div
                                className="rounded-lg border border-border bg-muted/20 p-3"
                                key={h.id}
                              >
                                <div className="font-mono text-xs font-semibold tabular-nums text-foreground">
                                  {fmtDate(h.date)} ·{" "}
                                  {h.deferredUntil
                                    ? `Adiada até ${fmtDate(h.deferredUntil)}`
                                    : h.status === "treated"
                                      ? "Decisão registrada"
                                      : h.status === "skipped"
                                      ? "Pulada"
                                      : "Rascunho"}
                                </div>
                                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                                  {h.decision ||
                                    h.result ||
                                    h.observation ||
                                    "Sem observações adicionais."}
                                </p>
                                {h.nextStep && (
                                  <div className="mt-1 text-xs text-foreground/90">
                                    Próximo passo: {h.nextStep}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between font-mono text-label uppercase tracking-overline text-muted-foreground">
                          <span>Evoluções e evidências</span>
                          <span className="tabular-nums">
                            {activities.length}
                          </span>
                        </div>
                        {!activities.length ? (
                          <p className="text-xs text-muted-foreground">
                            Nenhuma evolução registrada nesta tarefa.
                          </p>
                        ) : (
                          <div className="grid gap-2">
                            {activities
                              .slice(-30)
                              .reverse()
                              .map((a) => (
                                <div
                                  className="rounded-lg border border-border bg-muted/20 p-3"
                                  key={a.id}
                                >
                                  <div className="font-mono text-label tabular-nums text-muted-foreground">
                                    {fmtDateTime(a.createdAt)} ·{" "}
                                    {a.kind === "complete"
                                      ? "Conclusão"
                                      : "Avanço"}
                                  </div>
                                  <p className="mt-1 text-xs leading-relaxed text-foreground">
                                    {a.note}
                                  </p>
                                </div>
                              ))}
                          </div>
                        )}
                      </div>
                    </CardContent>
                  </TabsContent>
                </Tabs>
              </Card>
            </section>
          ) : (
            <Empty
              icon={<CheckCircle2 className="h-5 w-5 text-chart-2" />}
              title={
                filter === "decide"
                  ? "Tudo decidido por hoje"
                  : "Nenhuma tarefa selecionada"
              }
              action={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setQueueOpen(true)}
                >
                  <PanelLeft className="h-3.5 w-3.5" />
                  Abrir fila ({list.length})
                </Button>
              }
            >
              {filter === "decide"
                ? "Nenhuma tarefa pendente de decisão agora. Use os filtros no topo para revisar tarefas em contexto ou já decididas."
                : "Abra a fila para escolher uma tarefa ou altere o filtro no topo."}
            </Empty>
          )}

          {/* Slide-over Queue Drawer */}
          <Sheet open={queueOpen} onOpenChange={setQueueOpen}>
            <SheetContent
              side="left"
              className="flex w-full flex-col gap-0 border-border bg-popover p-0 sm:max-w-[420px]"
              aria-label="Fila de tratamento"
            >
              <SheetHeader className="border-b border-border px-5 py-4 text-left">
                <SheetTitle className="flex items-center gap-2 text-base font-semibold">
                  <ClipboardList className="h-4 w-4 text-chart-2" />
                  Fila de tratamento
                </SheetTitle>
                <SheetDescription className="text-xs text-muted-foreground">
                  {filterLabel} · {fmtCount(list.length, "tarefa", "tarefas")}
                </SheetDescription>
              </SheetHeader>

              <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
                {q.data!.groups.length > 0 && (
                  <div
                    className="grid gap-2"
                    data-testid="treatment-study-groups"
                  >
                    {q.data!.groups.map((g) => (
                      <details
                        className="rounded-lg border border-border bg-muted/20 p-2.5"
                        key={g.key}
                      >
                        <summary className="cursor-pointer text-xs font-semibold text-foreground">
                          <span>{g.name}</span>
                          <span className="mt-0.5 block font-mono text-label font-normal tabular-nums text-muted-foreground">
                            {g.total} em estudo · {g.pending} a decidir
                            {g.overdue
                              ? ` · ${fmtCount(g.overdue, "tarefa vencida", "tarefas vencidas")}, a mais antiga em ${fmtDate(g.oldestDueDate!)}`
                              : ""}
                          </span>
                        </summary>
                        <div className="mt-2 grid gap-1.5">
                          {g.taskIds
                            .map(
                              (id) =>
                                q.data!.items.find((x) => x.task.id === id)!,
                            )
                            .slice(0, 30)
                            .map((x) => (
                              <button
                                type="button"
                                key={x.task.id}
                                aria-pressed={selected === x.task.id}
                                onClick={() => select(x, true)}
                                className={cn(
                                  "flex w-full items-center gap-2 rounded-lg border p-2 text-left transition-colors hover:border-primary/40",
                                  selected === x.task.id
                                    ? "border-primary/60 bg-primary/10"
                                    : "border-border bg-card",
                                )}
                              >
                                <span className="min-w-0 flex-1">
                                  <span className="block break-words text-xs font-medium text-foreground">
                                    {x.task.title}
                                  </span>
                                  <span className="mt-0.5 block text-label text-muted-foreground">
                                    {x.need.reason}
                                  </span>
                                </span>
                                <ArrowRight
                                  className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
                                  aria-hidden="true"
                                />
                              </button>
                            ))}
                        </div>
                      </details>
                    ))}
                  </div>
                )}

                {!list.length ? (
                  <Empty
                    icon={<CheckCircle2 className="h-4 w-4" />}
                    title="Fila vazia nesta seleção"
                  >
                    Altere o filtro para ver outras tarefas abertas ou já
                    decididas hoje.
                  </Empty>
                ) : (
                  <div className="grid gap-2">
                    {list.slice(page * 20, page * 20 + 20).map((i) => {
                      const isSel = selected === i.task.id;
                      const dotTone = i.decidedToday
                        ? "mint"
                        : priorityTone[i.task.priority];
                      return (
                        <button
                          type="button"
                          aria-pressed={isSel}
                          key={i.task.id}
                          onClick={() => select(i, true)}
                          className={cn(
                            "flex w-full items-start gap-2.5 rounded-xl border p-3 text-left transition-colors hover:border-primary/40",
                            isSel
                              ? "border-primary/60 bg-primary/10 ring-1 ring-primary/25"
                              : "border-border bg-card",
                          )}
                        >
                          <span
                            className={cn(
                              "mt-1.5 h-2 w-2 shrink-0 rounded-full",
                              toneDotClasses[dotTone] ?? toneDotClasses.neutral,
                            )}
                          />
                          <span className="min-w-0 flex-1 space-y-1">
                            <span className="block break-words text-sm font-medium leading-snug text-foreground">
                              {i.task.title}
                            </span>
                            <span className="block text-xs text-muted-foreground">
                              {projectName(i)} · {statusLabel[i.task.status]} ·{" "}
                              {categoryLabel[i.need.category]}
                              {i.executionToday &&
                                i.need.category !== "execution_today" &&
                                " · executar hoje"}
                            </span>
                            <span className="block text-label leading-relaxed text-muted-foreground">
                              {i.need.reason}
                              {i.need.secondaryReasons.length > 0 &&
                                ` · +${fmtCount(i.need.secondaryReasons.length, "motivo", "motivos")}`}
                            </span>
                          </span>
                          <ArrowRight
                            className="mt-1 h-3.5 w-3.5 shrink-0 text-muted-foreground"
                            aria-hidden="true"
                          />
                        </button>
                      );
                    })}
                  </div>
                )}

                {list.length > 20 && (
                  <div className="flex items-center justify-between gap-2 pt-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8"
                      disabled={!page}
                      onClick={() => setPage(page - 1)}
                    >
                      Anterior
                    </Button>
                    <span className="font-mono text-xs tabular-nums text-muted-foreground">
                      {page + 1} / {Math.ceil(list.length / 20)}
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8"
                      disabled={(page + 1) * 20 >= list.length}
                      onClick={() => setPage(page + 1)}
                    >
                      Próxima
                    </Button>
                  </div>
                )}
              </div>
            </SheetContent>
          </Sheet>

          {/* Modal: Criar pré-requisito ou subtarefa */}
          <Modal
            open={spawnMode !== null && Boolean(task)}
            onClose={() => !pending && setSpawnMode(null)}
            kicker={
              spawnMode === "prereq"
                ? "Desdobramento · Pré-requisito"
                : "Desdobramento · Subtarefa"
            }
            title={
              spawnMode === "prereq"
                ? "Criar tarefa necessária antes desta"
                : "Criar subtarefa"
            }
            footer={
              <>
                <Button
                  type="button"
                  variant="outline"
                  disabled={pending}
                  onClick={() => setSpawnMode(null)}
                >
                  Cancelar
                </Button>
                <Button
                  type="button"
                  disabled={pending || !spawnTitle.trim()}
                  onClick={() => void submitSpawnTask()}
                  data-testid="button-confirm-spawn-task"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {spawnMode === "prereq"
                    ? "Criar e vincular pré-requisito"
                    : "Criar subtarefa"}
                </Button>
              </>
            }
          >
            <div className="grid gap-3.5">
              <p className="text-sm leading-relaxed text-muted-foreground">
                {spawnMode === "prereq" ? (
                  <>
                    A nova tarefa será criada no mesmo projeto e vinculada como
                    pré-requisito de{" "}
                    <strong className="text-foreground">{task?.title}</strong>.
                  </>
                ) : (
                  <>
                    A nova subtarefa ficará vinculada diretamente a{" "}
                    <strong className="text-foreground">{task?.title}</strong>.
                  </>
                )}
              </p>
              <Field label="Título da nova tarefa *">
                <Input
                  autoFocus
                  value={spawnTitle}
                  onChange={(e) => setSpawnTitle(e.target.value)}
                  placeholder={
                    spawnMode === "prereq"
                      ? "Ex.: Assistir aula introdutória antes..."
                      : "Ex.: Separar anotações da aula..."
                  }
                />
              </Field>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Prioridade">
                  <DarkSelect
                    value={spawnPriority}
                    options={priorityOptions}
                    onChange={(v) => setSpawnPriority(v as TaskPriority)}
                  />
                </Field>
                <div className="space-y-2">
                  <Field label="Planejada para">
                    <DatePicker
                      value={spawnPlannedDate}
                      onChange={setSpawnPlannedDate}
                    />
                  </Field>
                  <div className="flex flex-wrap gap-1.5">
                    <Button
                      type="button"
                      variant={
                        spawnPlannedDate === todayIso ? "secondary" : "outline"
                      }
                      size="sm"
                      className="h-7 px-2 text-xs"
                      data-active={spawnPlannedDate === todayIso}
                      onClick={() => setSpawnPlannedDate(todayIso)}
                    >
                      Hoje
                    </Button>
                    <Button
                      type="button"
                      variant={
                        spawnPlannedDate === tomorrowIso
                          ? "secondary"
                          : "outline"
                      }
                      size="sm"
                      className="h-7 px-2 text-xs"
                      data-active={spawnPlannedDate === tomorrowIso}
                      onClick={() => setSpawnPlannedDate(tomorrowIso)}
                    >
                      Amanhã
                    </Button>
                  </div>
                </div>
              </div>
              <Checkbox
                checked={spawnOpenAfter}
                onChange={setSpawnOpenAfter}
                label="Já abrir a nova tarefa aqui no tratamento para continuar tratando"
              />
              {actionError && (
                <Alert
                  variant="destructive"
                  role="alert"
                  className="border-destructive/40 bg-destructive/10"
                >
                  <AlertTriangle className="h-4 w-4" />
                  <AlertDescription className="text-xs text-foreground">
                    {actionError}
                  </AlertDescription>
                </Alert>
              )}
            </div>
          </Modal>

          {/* Modal: Aguardar retorno / dependência externa */}
          <Modal
            open={waitingModal && Boolean(task)}
            onClose={() => !pending && setWaitingModal(false)}
            kicker="Espera e retorno"
            title="Colocar tarefa em espera"
            footer={
              <>
                <Button
                  type="button"
                  variant="outline"
                  disabled={pending}
                  onClick={() => setWaitingModal(false)}
                >
                  Cancelar
                </Button>
                <Button
                  type="button"
                  disabled={pending || !waitReason.trim()}
                  onClick={() => void submitWaiting()}
                  data-testid="button-confirm-wait-task"
                >
                  <Hourglass className="h-3.5 w-3.5" />
                  Salvar espera
                </Button>
              </>
            }
          >
            <div className="grid gap-3.5">
              <p className="text-sm leading-relaxed text-muted-foreground">
                Marca <strong className="text-foreground">{task?.title}</strong>{" "}
                como Aguardando e reagenda o retorno para a data escolhida.
              </p>
              <Field label="O que está aguardando? *">
                <Input
                  autoFocus
                  value={waitReason}
                  onChange={(e) => setWaitReason(e.target.value)}
                  placeholder="Ex.: Professor chegar, aprovação do orçamento..."
                />
              </Field>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Responsável / pessoa (opcional)">
                  <Input
                    value={waitResponsible}
                    onChange={(e) => setWaitResponsible(e.target.value)}
                    placeholder="Ex.: Professor, cliente, equipe..."
                  />
                </Field>
                <div className="space-y-2">
                  <Field label="Checar novamente em">
                    <DatePicker value={waitDate} onChange={setWaitDate} />
                  </Field>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        [tomorrowIso, "+1 dia"],
                        [in3DaysIso, "+3 dias"],
                        [nextWeekIso, "+7 dias"],
                      ] as const
                    ).map(([iso, label]) => (
                      <Button
                        key={label}
                        type="button"
                        variant={waitDate === iso ? "secondary" : "outline"}
                        size="sm"
                        className="h-7 px-2 text-xs"
                        data-active={waitDate === iso}
                        onClick={() => setWaitDate(iso)}
                      >
                        {label}
                      </Button>
                    ))}
                  </div>
                </div>
              </div>
              <Checkbox
                checked={waitCreateFollowup}
                onChange={setWaitCreateFollowup}
                label="Criar também um Acompanhamento para cobrar esse retorno na data escolhida"
              />
              {actionError && (
                <Alert
                  variant="destructive"
                  role="alert"
                  className="border-destructive/40 bg-destructive/10"
                >
                  <AlertTriangle className="h-4 w-4" />
                  <AlertDescription className="text-xs text-foreground">
                    {actionError}
                  </AlertDescription>
                </Alert>
              )}
            </div>
          </Modal>

          {/* Modal: Concluir tarefa */}
          <Modal
            open={completing && Boolean(task)}
            onClose={() => !pending && setCompleting(false)}
            kicker="Ação direta na tarefa"
            title="Concluir tarefa agora?"
            footer={
              <>
                <Button
                  type="button"
                  variant="outline"
                  disabled={pending}
                  onClick={() => setCompleting(false)}
                >
                  Cancelar
                </Button>
                <Button
                  type="button"
                  disabled={
                    pending ||
                    (pendingRequiredChecklist > 0 && !resolveChecklist)
                  }
                  onClick={() => void confirmCompleteTask()}
                  data-testid="button-confirm-complete-task"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Confirmar conclusão
                </Button>
              </>
            }
          >
            <p className="text-sm leading-relaxed text-muted-foreground">
              Esta ação conclui{" "}
              <strong className="text-foreground">{task?.title}</strong> na
              fonte original e a remove da fila ativa de tratamento.
            </p>
            <Field label="Nota de conclusão (opcional)">
              <Textarea
                rows={2}
                value={completeNote}
                onChange={(e) => setCompleteNote(e.target.value)}
                placeholder="Resumo breve ou evidência da conclusão..."
              />
            </Field>
            {pendingRequiredChecklist > 0 && (
              <Checkbox
                checked={resolveChecklist}
                onChange={setResolveChecklist}
                label={
                  pendingRequiredChecklist === 1
                    ? "Marcar o item obrigatório do checklist como concluído"
                    : `Marcar os ${pendingRequiredChecklist} itens obrigatórios do checklist como concluídos`
                }
              />
            )}
            {actionError && (
              <Alert
                variant="destructive"
                role="alert"
                className="border-destructive/40 bg-destructive/10"
              >
                <AlertTriangle className="h-4 w-4" />
                <AlertDescription className="text-xs text-foreground">
                  {actionError}
                </AlertDescription>
              </Alert>
            )}
          </Modal>

          {/* Modal: Registrar avanço */}
          <Modal
            open={progressing && Boolean(task)}
            onClose={() => !pending && setProgressing(false)}
            kicker="Ação direta na tarefa"
            title="Registrar avanço"
            footer={
              <>
                <Button
                  type="button"
                  variant="outline"
                  disabled={pending}
                  onClick={() => setProgressing(false)}
                >
                  Cancelar
                </Button>
                <Button
                  type="button"
                  disabled={pending || !progressNote.trim()}
                  onClick={() => void confirmProgressTask()}
                >
                  <MessageSquarePlus className="h-3.5 w-3.5" />
                  Salvar avanço
                </Button>
              </>
            }
          >
            <p className="text-sm leading-relaxed text-muted-foreground">
              Registra uma evolução real em{" "}
              <strong className="text-foreground">{task?.title}</strong> sem
              concluir a tarefa.
            </p>
            <Field label="O que avançou? *">
              <Textarea
                rows={3}
                autoFocus
                value={progressNote}
                onChange={(e) => setProgressNote(e.target.value)}
                placeholder="Ex.: Protótipo validado; falta revisar textos finais..."
              />
            </Field>
            {actionError && (
              <Alert
                variant="destructive"
                role="alert"
                className="border-destructive/40 bg-destructive/10"
              >
                <AlertTriangle className="h-4 w-4" />
                <AlertDescription className="text-xs text-foreground">
                  {actionError}
                </AlertDescription>
              </Alert>
            )}
          </Modal>

          {/* Modal: Arquivar */}
          <Modal
            open={archiving && Boolean(task)}
            onClose={() => !pending && setArchiving(false)}
            kicker="Ação direta na tarefa"
            title="Arquivar esta tarefa?"
            footer={
              <>
                <Button
                  type="button"
                  variant="outline"
                  disabled={pending}
                  onClick={() => setArchiving(false)}
                >
                  Cancelar
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={pending}
                  onClick={() => void confirmArchiveTask()}
                >
                  <Archive className="h-3.5 w-3.5" />
                  Confirmar arquivamento
                </Button>
              </>
            }
          >
            <p className="text-sm leading-relaxed text-muted-foreground">
              <strong className="text-foreground">{task?.title}</strong> sairá
              da fila ativa e poderá ser restaurada em Tarefas → Arquivadas.
            </p>
            {actionError && (
              <Alert
                variant="destructive"
                role="alert"
                className="border-destructive/40 bg-destructive/10"
              >
                <AlertTriangle className="h-4 w-4" />
                <AlertDescription className="text-xs text-foreground">
                  {actionError}
                </AlertDescription>
              </Alert>
            )}
          </Modal>
        </>
      )}
    </div>
  );
}
