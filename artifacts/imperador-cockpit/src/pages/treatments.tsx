import { useEffect, useState } from "react";
import { Link, useSearch } from "wouter";
import {
  Archive,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock3,
  FolderKanban,
  Gauge,
  GitBranch,
  Hourglass,
  ListChecks,
  ListTodo,
  MessageSquarePlus,
  Plus,
  Save,
  SkipForward,
  SlidersHorizontal,
  Timer,
} from "lucide-react";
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
  Stat,
  priorityLabel,
  statusLabel,
} from "@/components/kit";
import {
  addDays,
  fmtDate,
  fmtDateTime,
  fmtMinutes,
  isoDate,
  parseDate,
} from "@/lib/v1-api";

const priorityTone: Record<TaskPriority, string> = {
  urgent: "rose",
  high: "gold",
  normal: "sky",
  low: "mint",
  none: "muted",
};

const blank: TreatmentNotes = {
  observation: "",
  blockers: "",
  decision: "",
  evidence: "",
  nextStep: "",
  result: "",
  reviewOn: "",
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
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState("");
  const [page, setPage] = useState(0);
  const [focusMode, setFocusMode] = useState(false);
  const [filter, setFilter] = useState<
    "decide" | "context" | "all" | "decided"
  >("decide");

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

  const select = (i: TreatmentQueueItem) => {
    setSelected(i.task.id);
    setNotes(notesOf(i.treatment));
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
  };

  useEffect(() => {
    setSelected(null);
    setBase(null);
    setPage(0);
  }, [scope]);

  useEffect(() => {
    if (!q.data || selected) return;
    const id = new URLSearchParams(search).get("id") ?? q.data.resumeTaskId;
    const initial = q.data.items.find((i) => i.task.id === id);
    if (initial) select(initial);
  }, [q.data, search, selected]);

  const list = (q.data?.items ?? []).filter((i) => {
    if (filter === "all") return true;
    if (filter === "decided") return i.decidedToday;
    if (filter === "context") return !i.pending && !i.decidedToday;
    return i.pending;
  });

  const currentIdx = list.findIndex((i) => i.task.id === selected);
  const filterLabel = {
    decide: "Decisões",
    context: "Contexto",
    all: "Todas",
    decided: "Decididas hoje",
  }[filter];

  // Keep the page of the list in step with the selected task (J/K, advance after saving, links).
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
      if (completing || progressing || archiving || spawnMode || waitingModal)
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

  const draftDirty = Boolean(item && JSON.stringify(notes) !== JSON.stringify(notesOf(item.treatment)));

  const stale = Boolean(
    item &&
      base &&
      (item.task.version !== base.taskVersion ||
        (item.treatment?.version ?? 0) !== base.version ||
        q.data?.date !== base.date),
  );

  const changeFilter = (value: typeof filter) => {
    setFilter(value);
    setPage(0);
    const next = (q.data?.items ?? []).filter((i) =>
      value === "all"
        ? true
        : value === "decided"
          ? i.decidedToday
          : value === "context"
            ? !i.pending && !i.decidedToday
            : i.pending,
    );
    if (selected && next.some((i) => i.task.id === selected)) return;
    // Local edits stay untouched: the open record is kept and flagged as outside the selection.
    if (draftDirty || !next.length) return;
    select(next[0]);
  };

  const selectByIdFromFresh = (
    fresh: TreatmentQueue | undefined,
    taskId: string,
  ) => {
    const found = fresh?.items.find((i) => i.task.id === taskId);
    if (found) {
      setSelected(found.task.id);
      setNotes(notesOf(found.treatment));
      setBase({
        version: found.treatment?.version ?? 0,
        taskVersion: found.task.version,
        date: fresh!.date,
      });
      syncTaskControls(found.task);
      setConfirmed(false);
      setError("");
      return true;
    }
    return false;
  };

  const advanceToNext = (
    fresh: TreatmentQueue | undefined,
    currentTaskId: string,
  ) => {
    const next = fresh?.items.find(
      (i) =>
        i.task.id !== currentTaskId &&
        i.pending,
    );
    if (next) {
      selectByIdFromFresh(fresh, next.task.id);
    } else if (!fresh?.items.some((i) => i.task.id === currentTaskId)) {
      const first = fresh?.items[0];
      if (first) selectByIdFromFresh(fresh, first.task.id);
      else setSelected(null);
    }
  };

  const save = async (status: TreatmentStatus, override: Partial<TreatmentNotes> = {}) => {
    if (!item || !base) return;
    setError("");
    const result = await run(
      {
        type: "treatment.save",
        scope,
        taskId: item.task.id,
        date: base.date,
        expectedVersion: base.version,
        taskVersion: base.taskVersion,
        status,
        notes: { ...notes, ...override },
        confirmed: status === "treated" && confirmed,
      },
      status === "treated"
        ? "Tratamento concluído; o estado da tarefa foi preservado."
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
    if (result) {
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
      spawnMode === "prereq"
        ? "Pré-requisito criado."
        : "Subtarefa criada.",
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
    i.decidedToday
      ? "Decidida hoje"
      : i.pending
        ? i.treatment?.status === "skipped"
          ? "Pulada · ainda precisa de decisão"
          : i.treatment?.status === "draft"
            ? "Rascunho · precisa de decisão"
            : "Precisa de decisão"
        : "Em contexto";

  const hasDetailedNotes = Boolean(
    notes.observation.trim() ||
      notes.blockers.trim() ||
      notes.evidence.trim() ||
      notes.result.trim(),
  );

  const pendingRequiredChecklist = checklist.filter(
    (c) => c.required && !c.done,
  ).length;

  return (
    <>
      <PageHead
        kicker="Ambiente · Tarefas"
        title="Tratamento diário"
        sub="Central de tratamento das tarefas ativas: desdobre pré-requisitos e subtarefas, registre esperas, resolva pendências ou conclua direto aqui."
      >
        <Link className="c-secondary" href="/tarefas">
          <ListTodo size={14} /> Todas as tarefas
        </Link>
      </PageHead>

      {q.isLoading ? (
        <Skeleton rows={5} />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : !Array.isArray(q.data?.groups) ? (
        <div role="alert" className="c-error" data-testid="treatment-outdated">
          A resposta do servidor está em uma versão anterior à desta tela. Recarregue a página (Ctrl+F5); se persistir, reinicie a API.
          <button type="button" className="c-secondary c-sm" onClick={() => window.location.reload()} style={{ marginLeft: 8 }}>
            Recarregar
          </button>
        </div>
      ) : (
        <>
          <p className="c-panel-sub" style={{ margin: "0 0 6px" }} data-testid="treatment-global-caption">
            Totais de {scope === "pessoal" ? "Pessoal" : "Profissional"} hoje, independentes do filtro da fila.
          </p>
          <section className="c-overview" aria-label="Totais do tratamento (todo o âmbito)">
            <Stat
              tone="gold"
              icon={<Clock3 size={13} />}
              label="Precisam de decisão"
              value={q.data!.pending}
              detail={`${q.data!.skipped} puladas · não é a lista de atrasos`}
              testid="stat-treatment-remaining"
            />
            <Stat
              tone="mint"
              icon={<CheckCircle2 size={13} />}
              label="Decididas hoje"
              value={q.data!.treated}
              detail={fmtDate(q.data!.date)}
              testid="stat-treatment-done"
            />
            <Stat
              tone="violet"
              icon={<Gauge size={13} />}
              label="Em contexto"
              value={q.data!.context}
              detail="Sem sinal de revisão agora; continuam acessíveis"
              testid="stat-treatment-coverage"
            />
            <Stat
              tone="sky"
              icon={<ListTodo size={13} />}
              label="Abertas no total"
              value={q.data!.totalOpen}
              detail="Estar aberta não significa atrasada"
              testid="stat-treatment-total"
            />
          </section>

          <div className="c-treatment-layout" data-focus={focusMode}>
            <section
              className="c-card c-pad c-treatment-queue"
              aria-label="Fila de tratamento"
            >
              <div className="c-panel-title">
                <div className="c-panel-heading">
                  <ClipboardList size={14} color="var(--mint)" />
                  <h2>Decisões</h2>
                </div>
                <span className="c-panel-sub">
                  {filterLabel}: {list.length}
                </span>
              </div>
              <div
                className="c-triage-progress"
                role="progressbar"
                aria-valuenow={q.data!.coverage}
                aria-valuetext={`${q.data!.treated} decididas de ${q.data!.treated + q.data!.pending} que precisavam de decisão hoje`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Cobertura diária"
              >
                <span style={{ width: `${q.data!.coverage}%` }} />
              </div>
              <div className="c-filter" role="group" aria-label="Filtrar fila">
                {(
                  [
                    ["decide", "Decisões"],
                    ["context", "Contexto"],
                    ["all", "Todas"],
                    ["decided", "Decididas"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    type="button"
                    key={value}
                    data-active={filter === value}
                    aria-pressed={filter === value}
                    onClick={() => changeFilter(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {q.data!.groups.length > 0 && (
                <div className="c-treatment-groups" data-testid="treatment-study-groups">
                  {q.data!.groups.map((g) => (
                    <details className="c-more" key={g.key}>
                      <summary>
                        <span>{g.name}</span>
                        <span className="c-panel-sub">
                          {g.total} em estudo · {g.pending} a decidir
                          {g.overdue ? ` · ${g.overdue} vencida(s), a mais antiga em ${fmtDate(g.oldestDueDate!)}` : ""}
                        </span>
                      </summary>
                      <div className="c-list">
                        {g.taskIds
                          .map((id) => q.data!.items.find((x) => x.task.id === id)!)
                          .slice(0, 30)
                          .map((x) => (
                            <button
                              type="button"
                              className="c-item c-treatment-item"
                              key={x.task.id}
                              aria-pressed={selected === x.task.id}
                              onClick={() => select(x)}
                            >
                              <span className="c-item-main">
                                <span className="c-item-title">{x.task.title}</span>
                                <span className="c-item-sub">{x.need.reason}</span>
                              </span>
                              <ArrowRight size={13} aria-hidden="true" />
                            </button>
                          ))}
                        {g.total > 30 && (
                          <span className="c-panel-sub">
                            Mostrando 30 de {g.total}; use a visão Todas para o restante. Agrupar não trata nem conclui várias de uma vez.
                          </span>
                        )}
                      </div>
                    </details>
                  ))}
                </div>
              )}
              <div className="c-list c-treatment-queue-items">
                {!list.length ? (
                  <Empty
                    icon={<CheckCircle2 size={18} />}
                    title="Nenhuma tarefa nesta seleção"
                  >
                    {filter === "decide"
                      ? "Nada precisa de decisão agora. As demais abertas ficam em Contexto e Todas."
                      : "Nenhuma tarefa nesta visão."}
                  </Empty>
                ) : (
                  list.slice(page * 20, page * 20 + 20).map((i) => (
                    <button
                      type="button"
                      className="c-item c-treatment-item"
                      aria-pressed={selected === i.task.id}
                      key={i.task.id}
                      onClick={() => select(i)}
                    >
                      <span
                        className="c-tone-dot"
                        data-tone={
                          i.decidedToday
                            ? "mint"
                            : priorityTone[i.task.priority]
                        }
                      />
                      <span className="c-item-main">
                        <span className="c-item-title">{i.task.title}</span>
                        <span className="c-item-sub">
                          {projectName(i)} · {statusLabel[i.task.status]}
                        </span>
                        <span className="c-item-sub">
                          {i.need.reason}
                        </span>
                        <span
                          className="c-tag"
                          data-tone={
                            i.decidedToday ? "mint" : i.pending ? "gold" : "sky"
                          }
                        >
                          {reviewLabel(i)}
                        </span>
                      </span>
                      <ArrowRight size={13} aria-hidden="true" />
                    </button>
                  ))
                )}
              </div>
              {list.length > 20 && (
                <div className="c-treatment-pagination">
                  <button
                    className="c-secondary c-sm"
                    disabled={!page}
                    onClick={() => setPage(page - 1)}
                  >
                    Anterior
                  </button>
                  <span className="c-panel-sub">
                    {page + 1} / {Math.ceil(list.length / 20)}
                  </span>
                  <button
                    className="c-secondary c-sm"
                    disabled={(page + 1) * 20 >= list.length}
                    onClick={() => setPage(page + 1)}
                  >
                    Próxima
                  </button>
                </div>
              )}
            </section>

            {task && item ? (
              <section
                className="c-treatment-record"
                aria-label="Prontuário da tarefa"
              >
                <div className="c-treatment-focusbar" data-testid="treatment-focusbar">
                  <button
                    type="button"
                    className="c-secondary c-sm"
                    aria-pressed={focusMode}
                    onClick={() => setFocusMode((v) => !v)}
                    data-testid="button-treatment-focus-mode"
                  >
                    {focusMode ? "Mostrar fila" : "Modo foco"}
                  </button>
                  {focusMode && (
                    <>
                      <button type="button" className="c-secondary c-sm" disabled={pending || draftDirty || currentIdx <= 0} onClick={() => stepQueue(-1)}>
                        <ChevronLeft size={12} /> Anterior
                      </button>
                      <button type="button" className="c-secondary c-sm" disabled={pending || draftDirty || currentIdx === -1 || currentIdx >= list.length - 1} onClick={() => stepQueue(1)}>
                        Próxima <ChevronRight size={12} />
                      </button>
                      <span className="c-panel-sub" aria-live="polite">
                        {draftDirty ? "Rascunho com alterações: salve ou conclua o tratamento antes de trocar de tarefa." : "Atalhos: J próxima, K anterior."}
                      </span>
                    </>
                  )}
                </div>
                <article className="c-card c-next">
                  <div className="c-next-top">
                    <span className="c-live-dot" />
                    <span>
                      EM REVISÃO
                      {currentIdx >= 0
                        ? ` · ${currentIdx + 1} DE ${list.length}`
                        : ""}
                    </span>
                    <div className="c-right c-triage-nav">
                      <span className="c-kbd-hint">J / K</span>
                      <button
                        type="button"
                        className="c-secondary c-sm"
                        disabled={currentIdx <= 0}
                        onClick={() => stepQueue(-1)}
                        aria-label="Tarefa anterior na fila"
                      >
                        <ChevronLeft size={13} />
                      </button>
                      <button
                        type="button"
                        className="c-secondary c-sm"
                        disabled={
                          currentIdx === -1 || currentIdx >= list.length - 1
                        }
                        onClick={() => stepQueue(1)}
                        aria-label="Próxima tarefa na fila"
                      >
                        <ChevronRight size={13} />
                      </button>
                    </div>
                  </div>
                  <h2>{task.title}</h2>
                  <div className="c-next-meta">
                    <span>{projectName(item)}</span>
                    <span className="c-meta-dot">•</span>
                    <span className="c-tag" data-tone="sky">
                      {statusLabel[task.status]}
                    </span>
                    <span
                      className="c-tag"
                      data-tone={priorityTone[task.priority]}
                    >
                      {priorityLabel[task.priority]}
                    </span>
                    <span
                      className="c-tag"
                      data-tone={
                        item.decidedToday ? "mint" : item.pending ? "gold" : "sky"
                      }
                    >
                      {reviewLabel(item)}
                    </span>
                    {task.studySubjectId && (
                      <span className="c-tag" data-tone="violet">
                        Estudos
                      </span>
                    )}
                    {item.blockedBy.length > 0 && (
                      <span className="c-tag" data-tone="rose">
                        {item.blockedBy.length} pré-requisito(s) pendente(s)
                      </span>
                    )}
                  </div>
                  {currentIdx === -1 && (
                    <p className="c-note" role="status" data-testid="treatment-outside-filter" style={{ margin: "10px 0 0", position: "relative", zIndex: 1 }}>
                      Esta tarefa não está na seleção "{filterLabel}".
                      {draftDirty ? " Seu rascunho foi preservado; salve ou conclua antes de trocar de tarefa." : " Escolha outra na fila ou mude o filtro."}
                    </p>
                  )}
                  <div className="c-treatment-decision" data-testid="treatment-decision-bar" style={{ marginTop: 10, position: "relative", zIndex: 1 }}>
                    <p className="c-note" style={{ margin: "0 0 8px" }}>
                      <strong>{item.pending || item.decidedToday ? "Por que está aqui:" : "Contexto:"}</strong>{" "}
                      {item.need.reason}
                      {item.lastDecisionDate ? ` · última decisão em ${fmtDate(item.lastDecisionDate)}` : ""}
                      {item.need.nextReviewDate && !item.pending ? ` · próxima revisão ${fmtDate(item.need.nextReviewDate)}` : ""}
                    </p>
                    <div className="c-action-bar">
                      <Checkbox
                        checked={confirmed}
                        onChange={setConfirmed}
                        label="Revisei a situação atual desta tarefa."
                      />
                      <button
                        className="c-primary"
                        disabled={pending || stale || !confirmed}
                        onClick={() =>
                          void save("treated", notes.decision.trim() ? {} : { decision: "Manter plano atual" })
                        }
                        data-testid="button-treatment-decide-top"
                      >
                        <Check size={14} />{" "}
                        {notes.decision.trim() && notes.decision !== "Manter plano atual"
                          ? "Registrar decisão"
                          : "Manter plano e avançar"}
                      </button>
                      <label className="c-panel-sub">
                        Rever em{" "}
                        <input
                          type="date"
                          className="c-input"
                          min={q.data!.date}
                          value={notes.reviewOn ?? ""}
                          onChange={(e) => setNotes({ ...notes, reviewOn: e.target.value })}
                          aria-label="Rever em"
                        />
                      </label>
                    </div>
                    <p className="c-panel-sub" style={{ margin: "6px 0 0" }}>
                      Tratar não conclui a tarefa. Sem data, a revisão volta por mudança material, pela próxima checagem ou em {q.data!.periodicDays} dias; prazos em até {q.data!.nearDueDays} dias antecipam a revisão.
                    </p>
                  </div>
                  {task.waitingReason && (
                    <p
                      className="c-note"
                      style={{ marginTop: 10, marginBottom: 0, position: "relative", zIndex: 1 }}
                    >
                      <strong style={{ color: "var(--gold)" }}>Aguardando:</strong>{" "}
                      {task.waitingReason}
                    </p>
                  )}
                  <div className="c-treatment-dates">
                    <span>
                      Prazo{" "}
                      <strong>
                        {task.dueDate ? fmtDate(task.dueDate) : "não definido"}
                      </strong>
                    </span>
                    <span>
                      Planejamento{" "}
                      <strong>
                        {task.plannedDate
                          ? fmtDate(task.plannedDate)
                          : "não definido"}
                      </strong>
                    </span>
                    {task.estimateMinutes && (
                      <span>
                        Estimativa{" "}
                        <strong>{fmtMinutes(task.estimateMinutes)}</strong>
                      </span>
                    )}
                  </div>
                  <div className="c-next-bottom">
                    <button
                      type="button"
                      className="c-secondary"
                      disabled={pending || item.blockedBy.length > 0}
                      onClick={() => {
                        setActionError("");
                        setCompleteNote("");
                        setResolveChecklist(false);
                        setCompleting(true);
                      }}
                      title={
                        item.blockedBy.length > 0
                          ? "Resolva os pré-requisitos antes de concluir esta tarefa"
                          : "Concluir esta tarefa diretamente"
                      }
                      data-testid="button-treatment-complete-task"
                    >
                      <CheckCircle2 size={14} /> Concluir tarefa
                    </button>
                    <button
                      type="button"
                      className="c-secondary"
                      disabled={pending}
                      onClick={() => {
                        setActionError("");
                        setProgressNote("");
                        setProgressing(true);
                      }}
                      data-testid="button-treatment-progress-task"
                    >
                      <MessageSquarePlus size={13} /> Registrar avanço
                    </button>
                    <button
                      type="button"
                      className="c-secondary"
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
                      <Hourglass size={13} /> Aguardar retorno
                    </button>
                    <Link
                      className="c-secondary"
                      href={`/foco?${task.studySubjectId ? "modo=estudo&" : ""}tarefa=${task.id}`}
                    >
                      <Timer size={13} /> Foco
                    </Link>
                    <Link className="c-secondary" href={`/tarefas?id=${task.id}`}>
                      <ListTodo size={13} /> Abrir tarefa
                    </Link>
                    {task.projectId && (
                      <Link
                        className="c-secondary"
                        href={`/projetos?id=${task.projectId}`}
                      >
                        <FolderKanban size={13} /> Projeto
                      </Link>
                    )}
                    <button
                      type="button"
                      className="c-secondary"
                      disabled={pending}
                      onClick={() => {
                        setActionError("");
                        setArchiving(true);
                      }}
                      title="Arquivar esta tarefa"
                    >
                      <Archive size={13} /> Arquivar
                    </button>
                  </div>
                </article>

                {/* Pendências, pré-requisitos e subtarefas inline */}
                <details
                  className="c-card c-pad c-more-card"
                  key={`pend-${task.id}-${item.blockedBy.length > 0}`}
                  open={item.blockedBy.length > 0}
                  data-testid="treatment-pending-details"
                >
                  <summary>
                    Pendências e desdobramentos
                    <span className="c-panel-sub">
                      {item.blockedBy.length > 0
                        ? `${item.blockedBy.length} pré-requisito(s) pendente(s) · `
                        : "sem pré-requisitos pendentes · "}
                      checklist {checklist.filter((c) => c.done).length}/{checklist.length}
                    </span>
                  </summary>
                  <div className="c-panel-title">
                    <div className="c-panel-heading">
                      <ListChecks size={14} color="var(--gold)" />
                      <h3>Pendências e desdobramentos</h3>
                    </div>
                    <div className="c-action-bar">
                      <button
                        type="button"
                        className="c-secondary c-sm"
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
                        <GitBranch size={12} /> + Tarefa antes
                      </button>
                      <button
                        type="button"
                        className="c-secondary c-sm"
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
                        <Plus size={12} /> Subtarefa
                      </button>
                    </div>
                  </div>
                  {actionError && (
                    <div
                      role="alert"
                      className="c-error"
                      style={{ marginBottom: 12 }}
                    >
                      {actionError}
                    </div>
                  )}

                  {/* Checklist / pendências internas */}
                  <div style={{ display: "grid", gap: 8 }}>
                    <div className="c-panel-sub">
                      Checklist / pendências ({checklist.filter((c) => c.done).length}/
                      {checklist.length} resolvidas)
                    </div>
                    {checklist.length > 0 && (
                      <div style={{ display: "grid", gap: 6 }}>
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
                    )}
                    <div
                      style={{
                        display: "flex",
                        gap: 8,
                        alignItems: "center",
                        flexWrap: "wrap",
                      }}
                    >
                      <input
                        className="c-input"
                        style={{ flex: "1 1 220px" }}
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
                      <button
                        type="button"
                        className="c-secondary c-sm"
                        disabled={pending || !newCheckText.trim()}
                        onClick={() => void addChecklistItem()}
                        data-testid="button-treatment-add-checklist"
                      >
                        <Plus size={12} /> Adicionar
                      </button>
                    </div>
                  </div>

                  {/* Pré-requisitos (dependências) */}
                  {task.dependencyIds.length > 0 && (
                    <div className="c-treatment-checklist">
                      <div className="c-panel-sub">
                        Pré-requisitos ({item.blockedBy.length} pendente(s) de{" "}
                        {task.dependencyIds.length})
                      </div>
                      <div className="c-list">
                        {task.dependencyIds.map((id) => {
                          const dep = state?.tasks.find((t) => t.id === id);
                          const isPending = item.blockedBy.includes(id);
                          return (
                            <div className="c-item" key={id}>
                              <div className="c-item-main">
                                <div className="c-item-title">
                                  {dep?.title ?? "Pré-requisito indisponível"}{" "}
                                  <span
                                    className="c-tag"
                                    data-tone={isPending ? "gold" : "mint"}
                                  >
                                    {isPending ? "Pendente" : "Resolvido"}
                                  </span>
                                </div>
                                {dep?.plannedDate && (
                                  <div className="c-item-sub">
                                    Planejada {fmtDate(dep.plannedDate)}
                                  </div>
                                )}
                              </div>
                              {dep && isPending && (
                                <div className="c-item-actions">
                                  {q.data?.items.some(
                                    (qi) => qi.task.id === dep.id,
                                  ) && (
                                    <button
                                      type="button"
                                      className="c-secondary c-sm"
                                      onClick={() => {
                                        const found = q.data?.items.find(
                                          (qi) => qi.task.id === dep.id,
                                        );
                                        if (found) select(found);
                                      }}
                                    >
                                      Tratar
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    className="c-primary c-sm"
                                    disabled={pending}
                                    onClick={() => void completeRelatedTask(dep)}
                                  >
                                    <Check size={12} /> Resolver
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Subtarefas */}
                  {subtasks.length > 0 && (
                    <div className="c-treatment-checklist">
                      <div className="c-panel-sub">
                        Subtarefas (
                        {
                          subtasks.filter((s) => s.status === "completed")
                            .length
                        }
                        /{subtasks.length} concluídas)
                      </div>
                      <div className="c-list">
                        {subtasks.map((sub) => {
                          const done = sub.status === "completed";
                          return (
                            <div className="c-item" key={sub.id}>
                              <div className="c-item-main">
                                <div className="c-item-title">
                                  {sub.title}{" "}
                                  <span
                                    className="c-tag"
                                    data-tone={done ? "mint" : "sky"}
                                  >
                                    {statusLabel[sub.status]}
                                  </span>
                                </div>
                                {sub.plannedDate && (
                                  <div className="c-item-sub">
                                    Planejada {fmtDate(sub.plannedDate)}
                                  </div>
                                )}
                              </div>
                              {!done && (
                                <div className="c-item-actions">
                                  {q.data?.items.some(
                                    (qi) => qi.task.id === sub.id,
                                  ) && (
                                    <button
                                      type="button"
                                      className="c-secondary c-sm"
                                      onClick={() => {
                                        const found = q.data?.items.find(
                                          (qi) => qi.task.id === sub.id,
                                        );
                                        if (found) select(found);
                                      }}
                                    >
                                      Tratar
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    className="c-primary c-sm"
                                    disabled={pending}
                                    onClick={() =>
                                      void completeRelatedTask(sub)
                                    }
                                  >
                                    <Check size={12} /> Concluir
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </details>

                {/* Ação rápida na tarefa */}
                <details className="c-card c-pad c-more-card" key={`quick-${task.id}`} data-testid="treatment-quick-details">
                  <summary>
                    Ação rápida na tarefa
                    <span className="c-panel-sub">
                      {statusLabel[task.status]} · prioridade {priorityLabel[task.priority].toLowerCase()} · altera a tarefa original
                    </span>
                  </summary>
                  <div className="c-panel-title">
                    <div className="c-panel-heading">
                      <SlidersHorizontal size={14} color="var(--sky)" />
                      <h3>Ação rápida na tarefa</h3>
                    </div>
                    <span className="c-panel-sub">Altera a tarefa original</span>
                  </div>
                  <div className="c-treatment-quick">
                    <Field label="Situação">
                      <DarkSelect
                        value={editStatus}
                        options={statusOptions}
                        onChange={(v) =>
                          setEditStatus(v as Exclude<TaskStatus, "completed">)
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
                    <div>
                      <Field label="Planejamento">
                        <DatePicker
                          value={editPlannedDate}
                          onChange={setEditPlannedDate}
                        />
                      </Field>
                      <div
                        className="c-quick-chips"
                        aria-label="Atalhos de planejamento"
                      >
                        <button
                          type="button"
                          className="c-chip"
                          data-active={editPlannedDate === todayIso}
                          onClick={() => setEditPlannedDate(todayIso)}
                        >
                          Hoje
                        </button>
                        <button
                          type="button"
                          className="c-chip"
                          data-active={editPlannedDate === tomorrowIso}
                          onClick={() => setEditPlannedDate(tomorrowIso)}
                        >
                          Amanhã
                        </button>
                        <button
                          type="button"
                          className="c-chip"
                          data-active={editPlannedDate === in3DaysIso}
                          onClick={() => setEditPlannedDate(in3DaysIso)}
                        >
                          +3 dias
                        </button>
                        <button
                          type="button"
                          className="c-chip"
                          data-active={editPlannedDate === nextWeekIso}
                          onClick={() => setEditPlannedDate(nextWeekIso)}
                        >
                          +7 dias
                        </button>
                        {editPlannedDate && (
                          <button
                            type="button"
                            className="c-chip"
                            onClick={() => setEditPlannedDate("")}
                          >
                            Sem data
                          </button>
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
                    <div style={{ marginTop: 10 }}>
                      <Field label="Aguardando quem / o quê">
                        <input
                          className="c-input"
                          value={editWaitingReason}
                          onChange={(e) => setEditWaitingReason(e.target.value)}
                          placeholder="Ex.: Professor chegar, aprovação do cliente..."
                        />
                      </Field>
                    </div>
                  )}
                  {taskDirty && (
                    <div className="c-treatment-quick-bar">
                      <span className="c-note" style={{ margin: 0 }}>
                        Há alterações pendentes nos campos da tarefa.
                      </span>
                      <div className="c-action-bar">
                        <button
                          type="button"
                          className="c-secondary c-sm"
                          disabled={pending}
                          onClick={() => syncTaskControls(task)}
                        >
                          Descartar
                        </button>
                        <button
                          type="button"
                          className="c-primary c-sm"
                          disabled={pending}
                          onClick={() => void applyTaskAdjustment()}
                          data-testid="button-treatment-apply-task"
                        >
                          <Check size={13} /> Aplicar ajuste na tarefa
                        </button>
                      </div>
                    </div>
                  )}
                </details>

                {/* Registro de acompanhamento */}
                <div className="c-card c-pad c-treatment-form">
                  <div className="c-panel-title">
                    <div className="c-panel-heading">
                      <ClipboardList size={14} color="var(--mint)" />
                      <h3>Registro de acompanhamento</h3>
                    </div>
                    <span className="c-panel-sub">{fmtDate(q.data!.date)}</span>
                  </div>
                  <p className="c-note">
                    Finalizar o tratamento registra sua revisão do dia sem
                    concluir a tarefa automaticamente.
                  </p>
                  {stale && (
                    <div role="alert" className="c-error">
                      <span>A origem mudou; seu rascunho está preservado.</span>
                      <div className="c-action-bar">
                        <button
                          className="c-secondary c-sm"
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
                          Conferi a versão atual; manter anotações
                        </button>
                        <button
                          className="c-secondary c-sm"
                          onClick={() => select(item)}
                        >
                          Recarregar
                        </button>
                      </div>
                    </div>
                  )}
                  {error && (
                    <div role="alert" className="c-error">
                      {error}
                    </div>
                  )}
                  <div
                    className="c-quick-chips"
                    style={{ marginBottom: 12 }}
                    aria-label="Decisões rápidas"
                  >
                    {decisionPresets.map((preset) => (
                      <button
                        type="button"
                        key={preset}
                        className="c-chip"
                        data-active={notes.decision === preset}
                        onClick={() => setNotes({ ...notes, decision: preset })}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                  <div className="c-treatment-fields">
                    <Field label="Decisão de acompanhamento">
                      <textarea
                        className="c-input"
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
                      <textarea
                        className="c-input"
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

                  <details
                    className="c-disclosure"
                    key={`${task.id}-${hasDetailedNotes ? "open" : "closed"}`}
                    open={hasDetailedNotes}
                  >
                    <summary>
                      <span>Campos detalhados da revisão</span>
                      <span className="c-panel-sub">
                        Observações, bloqueios, evidências e resultado
                      </span>
                    </summary>
                    <div
                      className="c-treatment-fields"
                      style={{ marginTop: 10 }}
                    >
                      <Field label="Observações">
                        <textarea
                          className="c-input"
                          rows={2}
                          value={notes.observation}
                          maxLength={4000}
                          onChange={(e) =>
                            setNotes({ ...notes, observation: e.target.value })
                          }
                        />
                      </Field>
                      <Field label="Bloqueios observados">
                        <textarea
                          className="c-input"
                          rows={2}
                          value={notes.blockers}
                          maxLength={4000}
                          onChange={(e) =>
                            setNotes({ ...notes, blockers: e.target.value })
                          }
                        />
                      </Field>
                      <Field label="Evidências">
                        <textarea
                          className="c-input"
                          rows={2}
                          value={notes.evidence}
                          maxLength={4000}
                          onChange={(e) =>
                            setNotes({ ...notes, evidence: e.target.value })
                          }
                        />
                      </Field>
                      <Field label="Resultado da revisão">
                        <textarea
                          className="c-input"
                          rows={2}
                          value={notes.result}
                          maxLength={4000}
                          onChange={(e) =>
                            setNotes({ ...notes, result: e.target.value })
                          }
                        />
                      </Field>
                    </div>
                  </details>

                  <div className="c-treatment-save">
                    {!confirmed && (
                      <span className="c-panel-sub">
                        Para registrar a decisão, marque "Revisei a situação atual" na barra de decisão, no topo do prontuário.
                      </span>
                    )}
                    <div className="c-action-bar">
                      <button
                        className="c-secondary"
                        disabled={pending || stale}
                        onClick={() => void save("draft")}
                      >
                        <Save size={13} /> Salvar rascunho
                      </button>
                      <button
                        className="c-secondary"
                        disabled={pending || stale}
                        onClick={() => void save("skipped")}
                      >
                        <SkipForward size={13} /> Pular
                      </button>
                      <button
                        className="c-primary"
                        disabled={pending || stale || !confirmed}
                        onClick={() =>
                          void save(
                            "treated",
                            notes.decision.trim() ? {} : { decision: "Manter plano atual" },
                          )
                        }
                        data-testid="button-treatment-keep-and-advance"
                      >
                        <Check size={14} />{" "}
                        {notes.decision.trim() && notes.decision !== "Manter plano atual"
                          ? "Registrar decisão e avançar"
                          : "Manter plano e avançar"}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Histórico */}
                <div className="c-card c-pad">
                  <div className="c-panel-title" style={{ marginBottom: 4 }}>
                    <h3>Histórico</h3>
                  </div>
                  <details className="c-disclosure" style={{ marginTop: 6 }}>
                    <summary>
                      <span>Histórico e evidências da tarefa</span>
                      <span className="c-panel-sub">{activities.length}</span>
                    </summary>
                    <div className="c-disclosure-body">
                      {!activities.length ? (
                        <p className="c-note">
                          Nenhuma evolução registrada nesta tarefa.
                        </p>
                      ) : (
                        activities
                          .slice(-30)
                          .reverse()
                          .map((a) => (
                            <div className="c-item" key={a.id}>
                              <div className="c-item-main">
                                <div className="c-item-sub">
                                  {fmtDateTime(a.createdAt)} ·{" "}
                                  {a.kind === "complete"
                                    ? "Conclusão"
                                    : "Avanço"}
                                </div>
                                <p className="c-note">{a.note}</p>
                              </div>
                            </div>
                          ))
                      )}
                    </div>
                  </details>
                  <details className="c-disclosure">
                    <summary>
                      <span>Tratamentos anteriores</span>
                      <span className="c-panel-sub">
                        {history.data?.length ?? 0}
                      </span>
                    </summary>
                    <div className="c-disclosure-body">
                      {history.isLoading ? (
                        <Skeleton rows={2} />
                      ) : history.isError ? (
                        <ErrorState
                          error={history.error}
                          onRetry={() => history.refetch()}
                        />
                      ) : !history.data?.length ? (
                        <p className="c-note">Nenhum tratamento anterior.</p>
                      ) : (
                        history.data.map((h) => (
                          <div className="c-item" key={h.id}>
                            <div className="c-item-main">
                              <div className="c-item-title">
                                {fmtDate(h.date)} ·{" "}
                                {h.status === "treated"
                                  ? "Tratada"
                                  : h.status === "skipped"
                                    ? "Pulada"
                                    : "Rascunho"}
                              </div>
                              <p className="c-note">
                                {h.decision ||
                                  h.result ||
                                  h.observation ||
                                  "Sem observações adicionais."}
                              </p>
                              {h.nextStep && (
                                <div className="c-item-sub">
                                  Próximo passo: {h.nextStep}
                                </div>
                              )}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </details>
                </div>
              </section>
            ) : (
              <Empty
                icon={<ClipboardList size={18} />}
                title="Escolha uma tarefa para revisar"
              >
                O prontuário reúne ações diretas na tarefa, pendências,
                desdobramentos e histórico de acompanhamento.
              </Empty>
            )}
          </div>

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
                <button
                  className="c-secondary"
                  disabled={pending}
                  onClick={() => setSpawnMode(null)}
                >
                  Cancelar
                </button>
                <button
                  className="c-primary"
                  disabled={pending || !spawnTitle.trim()}
                  onClick={() => void submitSpawnTask()}
                  data-testid="button-confirm-spawn-task"
                >
                  <Plus size={14} />{" "}
                  {spawnMode === "prereq"
                    ? "Criar e vincular pré-requisito"
                    : "Criar subtarefa"}
                </button>
              </>
            }
          >
            <div className="c-form-stack">
              <p className="c-note">
                {spawnMode === "prereq" ? (
                  <>
                    A nova tarefa será criada no mesmo projeto e vinculada como
                    pré-requisito de{" "}
                    <strong style={{ color: "var(--ink)" }}>
                      {task?.title}
                    </strong>
                    .
                  </>
                ) : (
                  <>
                    A nova subtarefa ficará vinculada diretamente a{" "}
                    <strong style={{ color: "var(--ink)" }}>
                      {task?.title}
                    </strong>
                    .
                  </>
                )}
              </p>
              <Field label="Título da nova tarefa *">
                <input
                  className="c-input"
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
              <div className="c-row">
                <Field label="Prioridade">
                  <DarkSelect
                    value={spawnPriority}
                    options={priorityOptions}
                    onChange={(v) => setSpawnPriority(v as TaskPriority)}
                  />
                </Field>
                <div>
                  <Field label="Planejada para">
                    <DatePicker
                      value={spawnPlannedDate}
                      onChange={setSpawnPlannedDate}
                    />
                  </Field>
                  <div className="c-quick-chips">
                    <button
                      type="button"
                      className="c-chip"
                      data-active={spawnPlannedDate === todayIso}
                      onClick={() => setSpawnPlannedDate(todayIso)}
                    >
                      Hoje
                    </button>
                    <button
                      type="button"
                      className="c-chip"
                      data-active={spawnPlannedDate === tomorrowIso}
                      onClick={() => setSpawnPlannedDate(tomorrowIso)}
                    >
                      Amanhã
                    </button>
                  </div>
                </div>
              </div>
              <Checkbox
                checked={spawnOpenAfter}
                onChange={setSpawnOpenAfter}
                label="Já abrir a nova tarefa aqui no tratamento para continuar tratando"
              />
              {actionError && (
                <div role="alert" className="c-error">
                  {actionError}
                </div>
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
                <button
                  className="c-secondary"
                  disabled={pending}
                  onClick={() => setWaitingModal(false)}
                >
                  Cancelar
                </button>
                <button
                  className="c-primary"
                  disabled={pending || !waitReason.trim()}
                  onClick={() => void submitWaiting()}
                  data-testid="button-confirm-wait-task"
                >
                  <Hourglass size={14} /> Salvar espera
                </button>
              </>
            }
          >
            <div className="c-form-stack">
              <p className="c-note">
                Marca{" "}
                <strong style={{ color: "var(--ink)" }}>{task?.title}</strong>{" "}
                como Aguardando e reagenda o retorno para a data escolhida.
              </p>
              <Field label="O que está aguardando? *">
                <input
                  className="c-input"
                  autoFocus
                  value={waitReason}
                  onChange={(e) => setWaitReason(e.target.value)}
                  placeholder="Ex.: Professor chegar, aprovação do orçamento..."
                />
              </Field>
              <div className="c-row">
                <Field label="Responsável / pessoa (opcional)">
                  <input
                    className="c-input"
                    value={waitResponsible}
                    onChange={(e) => setWaitResponsible(e.target.value)}
                    placeholder="Ex.: Professor, cliente, equipe..."
                  />
                </Field>
                <div>
                  <Field label="Checar novamente em">
                    <DatePicker value={waitDate} onChange={setWaitDate} />
                  </Field>
                  <div className="c-quick-chips">
                    <button
                      type="button"
                      className="c-chip"
                      data-active={waitDate === tomorrowIso}
                      onClick={() => setWaitDate(tomorrowIso)}
                    >
                      +1 dia
                    </button>
                    <button
                      type="button"
                      className="c-chip"
                      data-active={waitDate === in3DaysIso}
                      onClick={() => setWaitDate(in3DaysIso)}
                    >
                      +3 dias
                    </button>
                    <button
                      type="button"
                      className="c-chip"
                      data-active={waitDate === nextWeekIso}
                      onClick={() => setWaitDate(nextWeekIso)}
                    >
                      +7 dias
                    </button>
                  </div>
                </div>
              </div>
              <Checkbox
                checked={waitCreateFollowup}
                onChange={setWaitCreateFollowup}
                label="Criar também um Acompanhamento para cobrar esse retorno na data escolhida"
              />
              {actionError && (
                <div role="alert" className="c-error">
                  {actionError}
                </div>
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
                <button
                  className="c-secondary"
                  disabled={pending}
                  onClick={() => setCompleting(false)}
                >
                  Cancelar
                </button>
                <button
                  className="c-primary"
                  disabled={
                    pending ||
                    (pendingRequiredChecklist > 0 && !resolveChecklist)
                  }
                  onClick={() => void confirmCompleteTask()}
                  data-testid="button-confirm-complete-task"
                >
                  <CheckCircle2 size={14} /> Confirmar conclusão
                </button>
              </>
            }
          >
            <p className="c-note">
              Esta ação conclui{" "}
              <strong style={{ color: "var(--ink)" }}>{task?.title}</strong> na
              fonte original e a remove da fila ativa de tratamento.
            </p>
            <Field label="Nota de conclusão (opcional)">
              <textarea
                className="c-input"
                rows={2}
                value={completeNote}
                onChange={(e) => setCompleteNote(e.target.value)}
                placeholder="Resumo breve ou evidência da conclusão..."
              />
            </Field>
            {pendingRequiredChecklist > 0 && (
              <div style={{ marginTop: 10 }}>
                <Checkbox
                  checked={resolveChecklist}
                  onChange={setResolveChecklist}
                  label={`Marcar os ${pendingRequiredChecklist} item(ns) obrigatório(s) do checklist como concluídos`}
                />
              </div>
            )}
            {actionError && (
              <div role="alert" className="c-error" style={{ marginTop: 10 }}>
                {actionError}
              </div>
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
                <button
                  className="c-secondary"
                  disabled={pending}
                  onClick={() => setProgressing(false)}
                >
                  Cancelar
                </button>
                <button
                  className="c-primary"
                  disabled={pending || !progressNote.trim()}
                  onClick={() => void confirmProgressTask()}
                >
                  <MessageSquarePlus size={14} /> Salvar avanço
                </button>
              </>
            }
          >
            <p className="c-note">
              Registra uma evolução real em{" "}
              <strong style={{ color: "var(--ink)" }}>{task?.title}</strong> sem
              concluir a tarefa.
            </p>
            <Field label="O que avançou? *">
              <textarea
                className="c-input"
                rows={3}
                autoFocus
                value={progressNote}
                onChange={(e) => setProgressNote(e.target.value)}
                placeholder="Ex.: Protótipo validado; falta revisar textos finais..."
              />
            </Field>
            {actionError && (
              <div role="alert" className="c-error" style={{ marginTop: 10 }}>
                {actionError}
              </div>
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
                <button
                  className="c-secondary"
                  disabled={pending}
                  onClick={() => setArchiving(false)}
                >
                  Cancelar
                </button>
                <button
                  className="c-primary"
                  disabled={pending}
                  onClick={() => void confirmArchiveTask()}
                >
                  <Archive size={14} /> Confirmar arquivamento
                </button>
              </>
            }
          >
            <p className="c-note">
              <strong style={{ color: "var(--ink)" }}>{task?.title}</strong>{" "}
              sairá da fila ativa e poderá ser restaurada em Tarefas →
              Arquivadas.
            </p>
            {actionError && (
              <div role="alert" className="c-error" style={{ marginTop: 10 }}>
                {actionError}
              </div>
            )}
          </Modal>
        </>
      )}
    </>
  );
}
