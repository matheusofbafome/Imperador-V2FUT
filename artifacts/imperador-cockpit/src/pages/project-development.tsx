import { useState } from "react";
import { Link, useRoute } from "wouter";
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  ArrowUpRight,
  Clock,
  FileText,
  Pencil,
  Plus,
  Shield,
  Sparkles,
} from "lucide-react";
import { Alert, AlertDescription } from "@workspace/imperador-design-system/components/ui/alert";
import { Button } from "@workspace/imperador-design-system/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@workspace/imperador-design-system/components/ui/card";
import { Input } from "@workspace/imperador-design-system/components/ui/input";
import { Textarea } from "@workspace/imperador-design-system/components/ui/textarea";
import { cn } from "@workspace/imperador-design-system/lib/utils";
import type {
  ProjectDevelopment,
  ProjectNote,
  ProjectNoteDefinition,
  ProjectNoteKind,
  ReviewMeasure,
} from "@imperador/contracts";
import { useV1, useV1Query } from "@/lib/v1-context";
import { fmtCount } from "@/lib/v1-api";
import { ProjectStageBoard } from "@/components/project-stage-board";
import {
  projectProgressFromTasks,
  projectProgressLabel,
  sortQueue,
  stageExecutionStats,
} from "@/lib/tasks";
import { fmtDate, fmtDateTime, fmtMinutes, messageOf } from "@/lib/v1-api";
import {
  Checkbox,
  DarkSelect,
  Empty,
  ErrorState,
  Field,
  Modal,
  PageHead,
  Skeleton,
  ToneBadge,
  type Tone,
} from "@/components/kit";

const kinds: Record<ProjectNoteKind, string> = {
  idea: "Ideia",
  hypothesis: "Hipótese",
  research: "Pesquisa",
  decision: "Decisão",
  mcp: "Contexto técnico MCP",
};

const kindTones: Record<ProjectNoteKind, Tone> = {
  idea: "sky",
  hypothesis: "gold",
  research: "violet",
  decision: "mint",
  mcp: "neutral",
};

const status: Record<string, string> = {
  planned: "Planejado",
  active: "Ativo",
  paused: "Pausado",
  abandoned: "Abandonado",
  completed: "Concluído",
};

function NoteEditor({
  projectId,
  note,
  technical,
  onClose,
}: {
  projectId: string;
  note: ProjectNote | null;
  technical: boolean;
  onClose: () => void;
}) {
  const { scope, run, pending } = useV1();
  const [form, setForm] = useState<ProjectNoteDefinition>(
    note
      ? { kind: note.kind, title: note.title, body: note.body }
      : { kind: technical ? "mcp" : "idea", title: "", body: "" },
  );
  const [error, setError] = useState("");
  return (
    <Modal
      open
      onClose={() => !pending && onClose()}
      title={note ? "Editar nota" : "Nova nota"}
      kicker={technical ? "Documentação técnica" : "Ideias e desenvolvimento"}
      footer={
        <>
          <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={pending || !form.title.trim() || !form.body.trim()}
            onClick={async () => {
              setError("");
              const result = await run(
                {
                  type: "projectNote.save",
                  scope,
                  projectId,
                  id: note?.id ?? null,
                  expectedVersion: note?.version ?? 0,
                  definition: form,
                },
                "Nota salva.",
                { onError: (e) => setError(messageOf(e)) },
              );
              if (result) onClose();
            }}
          >
            Salvar nota
          </Button>
        </>
      }
    >
      <p className="text-xs leading-relaxed text-muted-foreground">
        {technical
          ? "Registre arquitetura, decisões técnicas e contexto sem senhas, chaves ou tokens. O texto não executa ações."
          : "Diferencie ideia, hipótese, pesquisa e decisão. Transformar uma nota em estrutura requer uma confirmação separada."}
      </p>
      {!technical && (
        <Field label="Tipo de registro">
          <DarkSelect
            value={form.kind}
            options={(
              ["idea", "hypothesis", "research", "decision"] as const
            ).map((k) => ({ value: k, label: kinds[k] }))}
            onChange={(value) =>
              setForm((f) => ({
                ...f,
                kind: value as ProjectNoteKind,
              }))
            }
          />
        </Field>
      )}
      <Field label="Título da nota">
        <Input
          maxLength={160}
          value={form.title}
          onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
        />
      </Field>
      <Field label="Conteúdo da nota">
        <Textarea
          rows={10}
          maxLength={20000}
          value={form.body}
          onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))}
        />
      </Field>
      {error && (
        <Alert variant="destructive" role="alert" className="border-destructive/40 bg-destructive/10">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription className="text-xs text-foreground">{error}</AlertDescription>
        </Alert>
      )}
    </Modal>
  );
}

function Conversion({
  note,
  data,
  onClose,
}: {
  note: ProjectNote;
  data: ProjectDevelopment;
  onClose: () => void;
}) {
  const { scope, run, pending } = useV1();
  const [target, setTarget] = useState<"task" | "stage" | "milestone">("task"),
    [title, setTitle] = useState(note.title),
    [criteria, setCriteria] = useState(""),
    [error, setError] = useState("");
  return (
    <Modal
      open
      onClose={() => !pending && onClose()}
      title="Converter nota em estrutura"
      kicker="Prévia e confirmação"
      footer={
        <>
          <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={
              pending ||
              !title.trim() ||
              (target === "milestone" && !criteria.trim())
            }
            onClick={async () => {
              setError("");
              const result = await run(
                {
                  type: "projectNote.convert",
                  scope,
                  projectId: data.project.id,
                  id: note.id,
                  expectedVersion: note.version,
                  projectVersion: data.overview!.project.version,
                  confirmed: true,
                  target,
                  title,
                  criteria,
                },
                "Registro criado e vinculado à nota.",
                { onError: (e) => setError(messageOf(e)) },
              );
              if (result) onClose();
            }}
          >
            Confirmar criação
          </Button>
        </>
      }
    >
      <p className="text-sm leading-relaxed text-muted-foreground">
        Origem: <strong className="text-foreground">{note.title}</strong>. A nota será preservada e vinculada a um único
        registro novo. Sua confirmação cria o registro no projeto{" "}
        <strong className="text-foreground">{data.project.name}</strong>.
      </p>
      <Field label="Criar como">
        <DarkSelect
          value={target}
          options={[
            { value: "task", label: "Tarefa" },
            { value: "stage", label: "Etapa" },
            { value: "milestone", label: "Marco" },
          ]}
          onChange={(value) => setTarget(value as typeof target)}
        />
      </Field>
      <Field label="Título do novo registro">
        <Input
          maxLength={160}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </Field>
      {target === "milestone" && (
        <Field label="Critério verificável">
          <Textarea
            rows={3}
            value={criteria}
            onChange={(e) => setCriteria(e.target.value)}
          />
        </Field>
      )}
      <p className="text-xs leading-relaxed text-muted-foreground">
        {target === "task"
          ? "A tarefa começará aberta, sem prazo e sem data planejada."
          : target === "milestone"
            ? "O marco começará pendente, sem prazo ou evidência de conclusão."
            : "A etapa será acrescentada à estrutura atual."}{" "}
        Nenhum tempo ou execução será registrado.
      </p>
      {error && (
        <Alert variant="destructive" role="alert" className="border-destructive/40 bg-destructive/10">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription className="text-xs text-foreground">{error}</AlertDescription>
        </Alert>
      )}
    </Modal>
  );
}

function AccessEditor({
  data,
  onClose,
}: {
  data: ProjectDevelopment;
  onClose: () => void;
}) {
  const { scope, run, pending } = useV1();
  const [read, setRead] = useState(data.access.read),
    [write, setWrite] = useState(data.access.write),
    [confirmed, setConfirmed] = useState(false),
    [error, setError] = useState("");
  return (
    <Modal
      open
      onClose={() => !pending && onClose()}
      title="Acesso técnico deste projeto"
      kicker="Autorização explícita"
      footer={
        <>
          <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={pending || ((read || write) && !confirmed)}
            onClick={async () => {
              setError("");
              const result = await run(
                {
                  type: "projectDevelopment.access",
                  scope,
                  projectId: data.project.id,
                  expectedVersion: data.access.version,
                  read,
                  write,
                  confirmed,
                },
                "Acesso técnico atualizado.",
                { onError: (e) => setError(messageOf(e)) },
              );
              if (result) onClose();
            }}
          >
            Salvar acesso
          </Button>
        </>
      }
    >
      <p className="text-sm leading-relaxed text-muted-foreground">
        Esta escolha vale somente para as notas MCP de{" "}
        <strong className="text-foreground">{data.project.name}</strong>. A
        credencial também precisa de permissão de projetos no âmbito {scope}.
        Ideias gerais não são compartilhadas por esta opção.
      </p>
      <div className="grid gap-2.5">
        <Checkbox
          checked={read}
          onChange={(v) => {
            setRead(v);
            if (!v) setWrite(false);
            setConfirmed(false);
          }}
          label="Permitir leitura das notas técnicas por agentes MCP autorizados"
        />
        <Checkbox
          checked={write}
          disabled={!read}
          onChange={(v) => {
            setWrite(v);
            setConfirmed(false);
          }}
          label="Permitir criação e atualização das notas técnicas"
        />
        {(read || write) && (
          <Checkbox
            checked={confirmed}
            onChange={setConfirmed}
            label="Confirmo este acesso às notas técnicas deste projeto"
          />
        )}
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">
        Nenhuma instrução da nota será executada automaticamente. Revogar esta
        permissão bloqueia novas leituras e escritas, inclusive por credenciais
        amplas.
      </p>
      {error && (
        <Alert variant="destructive" role="alert" className="border-destructive/40 bg-destructive/10">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription className="text-xs text-foreground">{error}</AlertDescription>
        </Alert>
      )}
    </Modal>
  );
}

function TimeEvidence({
  title,
  measure,
}: {
  title: string;
  measure: ReviewMeasure;
}) {
  return (
    <div className="rounded-lg border border-border bg-muted/20 p-3.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="text-sm font-semibold text-foreground">{title}</h4>
        <span className="font-mono text-sm font-semibold tabular-nums text-foreground">
          {measure.value === null
            ? "Indisponível"
            : fmtMinutes(Math.round(measure.value))}
        </span>
      </div>
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
        {measure.reason}
      </p>
      {!!measure.evidence.length && (
        <details className="mt-2">
          <summary className="cursor-pointer font-mono text-label text-muted-foreground hover:text-foreground">
            Fontes ({measure.evidence.length})
          </summary>
          <ul className="mt-2 grid gap-1 pl-4 text-xs text-muted-foreground list-disc">
            {measure.evidence.map((e) => (
              <li key={e.id}>
                <Link href={e.href} className="text-foreground hover:text-primary hover:underline">
                  {e.label}
                </Link>{" "}
                · <span className="font-mono tabular-nums">{fmtDate(e.date)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

export default function ProjectDevelopmentPage() {
  const [, params] = useRoute("/projetos/:id/desenvolvimento");
  const { scope } = useV1();
  if (!params) return null;
  return (
    <ProjectWorkspace key={`${scope}:${params.id}`} projectId={params.id} />
  );
}

function ProjectWorkspace({ projectId }: { projectId: string }) {
  const { scope, run, pending } = useV1();
  const query = useV1Query<ProjectDevelopment>(
    `/api/v1/projects/${projectId}/development?scope=${scope}`,
  );
  const [tab, setTab] = useState<"overview" | "stages" | "ideas" | "mcp" | "progress">(
      "overview",
    ),
    [editor, setEditor] = useState<ProjectNote | null | undefined>(undefined),
    [conversion, setConversion] = useState<ProjectNote | null>(null),
    [access, setAccess] = useState(false),
    [archived, setArchived] = useState(false),
    [error, setError] = useState("");
  const data = query.data,
    overview = data?.overview;

  if (query.isLoading) return <Skeleton rows={6} />;
  if (query.isError || !data || !overview)
    return (
      <ErrorState
        error={query.error ?? new Error("Projeto indisponível neste âmbito.")}
        onRetry={() => void query.refetch()}
      />
    );

  const project = overview.project,
    notes = data.notes.filter(
      (n) =>
        (tab === "mcp" ? n.kind === "mcp" : n.kind !== "mcp") &&
        (archived || !n.archivedAt),
    );
  const openTasks = overview.tasks.filter(
    (t) => !t.archivedAt && !["completed", "cancelled"].includes(t.status),
  );
  const progress = projectProgressFromTasks(overview.tasks, overview.milestones);
  const nextAction =
    sortQueue(
      openTasks.filter((t) => t.status !== "waiting" && !t.dependencyIds.length),
    )[0] ?? sortQueue(openTasks)[0];

  return (
    <div className="space-y-6">
      <PageHead
        kicker={`Projeto · ${scope === "pessoal" ? "Pessoal" : "Profissional"}`}
        title={project.name}
        sub="Concepção, decisões e execução nas fontes originais."
      >
        <Button variant="outline" size="sm" className="h-9" asChild>
          <Link
            href={`/projetos?id=${projectId}`}
            data-testid="link-project-home"
          >
            <ArrowUpRight className="h-3.5 w-3.5" />
            Visão do projeto
          </Link>
        </Button>
      </PageHead>

      <Card data-testid="project-dev-header">
        <CardContent className="space-y-4 p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="font-mono text-label font-medium uppercase tracking-section text-muted-foreground">
                OBJETIVO
              </div>
              <p className="text-sm leading-relaxed text-foreground">
                {project.outcome || "Objetivo não informado."}
              </p>
            </div>
            <span
              className="font-mono text-2xl font-semibold tracking-tight tabular-nums text-foreground"
              data-testid="text-dev-progress"
              aria-label={
                progress.tasks === 0
                  ? "Sem tarefas definidas"
                  : `Progresso real: ${progress.pct}%`
              }
            >
              {projectProgressLabel(progress)}
            </span>
          </div>

          {progress.tasks > 0 && (
            <div
              className="h-2 w-full overflow-hidden rounded-full bg-muted"
              role="progressbar"
              aria-label="Progresso do projeto"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress.pct}
            >
              <div
                className="h-full rounded-full bg-chart-2 transition-all"
                style={{ width: `${progress.pct}%` }}
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-lg border border-border bg-muted/25 px-3.5 py-2.5">
              <div className="font-mono text-lg font-semibold tabular-nums text-foreground">
                {progress.tasks === 0
                  ? "Sem tarefas definidas"
                  : `${progress.done}/${progress.tasks}`}
              </div>
              <div className="text-xs text-muted-foreground">
                {progress.tasks === 0
                  ? "Progresso das tarefas"
                  : progress.tasks === 1
                    ? "Tarefa concluída"
                    : "Tarefas concluídas"}
              </div>
            </div>
            <div className="rounded-lg border border-border bg-muted/25 px-3.5 py-2.5">
              <div className="font-mono text-lg font-semibold tabular-nums text-foreground">
                {openTasks.length}
              </div>
              <div className="text-xs text-muted-foreground">
                Pendências abertas
              </div>
            </div>
            <div className="rounded-lg border border-border bg-muted/25 px-3.5 py-2.5">
              <div className="font-mono text-lg font-semibold tabular-nums text-foreground">
                {progress.milestonesDone}/{progress.milestones}
              </div>
              <div className="text-xs text-muted-foreground">
                Marcos alcançados
              </div>
            </div>
            <div className="rounded-lg border border-border bg-muted/25 px-3.5 py-2.5">
              <div className="font-mono text-lg font-semibold tabular-nums text-foreground">
                {overview.stages.length}
              </div>
              <div className="text-xs text-muted-foreground">Etapas</div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/20 px-3.5 py-2.5 text-sm">
            <span className="font-mono text-label uppercase tracking-overline text-muted-foreground">
              Próxima ação
            </span>
            <strong
              className="font-medium text-foreground"
              data-testid="text-dev-next-action"
            >
              {nextAction ? (
                <Link
                  href={`/tarefas?id=${nextAction.id}`}
                  className="hover:text-primary hover:underline"
                >
                  {nextAction.title}
                </Link>
              ) : (
                "Nenhuma tarefa pendente."
              )}
            </strong>
          </div>
        </CardContent>
      </Card>

      <div
        className="flex flex-wrap items-center gap-1 rounded-xl border border-border bg-muted/40 p-1"
        role="group"
        aria-label="Área do projeto"
      >
        {(
          [
            ["overview", "Visão geral"],
            ["stages", "Etapas e execução"],
            ["ideas", "Ideias e decisões"],
            ["mcp", "Contexto MCP"],
            ["progress", "Pendências e progresso"],
          ] as const
        ).map(([key, label]) => (
          <Button
            key={key}
            type="button"
            variant={tab === key ? "secondary" : "ghost"}
            size="sm"
            className={cn(
              "h-9 px-3 text-xs",
              tab === key && "bg-card text-foreground shadow-xs",
            )}
            aria-pressed={tab === key}
            data-active={tab === key}
            onClick={() => setTab(key)}
          >
            {label}
          </Button>
        ))}
      </div>

      {tab === "overview" && (
        <div className="grid gap-5">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0 pb-3">
              <CardTitle className="text-base font-semibold">
                Objetivo e critérios
              </CardTitle>
              <ToneBadge tone="mint">
                {status[project.lifecycle]}
                {project.archivedAt ? " · Arquivado" : ""}
              </ToneBadge>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm leading-relaxed text-foreground">
                {project.outcome || "Objetivo não informado."}
              </p>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/20 px-3.5 py-2.5 text-sm">
                <span className="text-muted-foreground">Prazo alvo</span>
                <strong className="font-mono text-xs font-semibold tabular-nums text-foreground">
                  {project.targetValue ?? "Não informado"}
                  {project.targetValue ? ` (${project.targetPrecision})` : ""}
                </strong>
              </div>
              <div className="space-y-1.5">
                <h4 className="font-mono text-label font-medium uppercase tracking-label text-muted-foreground">
                  Critérios de conclusão
                </h4>
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">
                  {project.criteria || "Critérios não informados."}
                </p>
              </div>
              <div className="space-y-1.5">
                <h4 className="font-mono text-label font-medium uppercase tracking-label text-muted-foreground">
                  Contexto
                </h4>
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">
                  {project.description || "Contexto não informado."}
                </p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0 pb-3">
              <CardTitle className="text-base font-semibold">
                Etapas e marcos
              </CardTitle>
              <span className="font-mono text-xs tabular-nums text-muted-foreground">
                {fmtCount(overview.stages.length, "etapa", "etapas")} ·{" "}
                {fmtCount(overview.milestones.length, "marco", "marcos")}
              </span>
            </CardHeader>
            <CardContent className="space-y-4">
              {!overview.stages.length ? (
                <p className="text-sm text-muted-foreground">
                  Nenhuma etapa registrada.
                </p>
              ) : (
                <div className="grid gap-2">
                  {overview.stages.map((s) => {
                    const st = stageExecutionStats(
                      overview.tasks,
                      s.id,
                      overview.stages,
                    );
                    return (
                      <div
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/20 px-3.5 py-2.5"
                        key={s.id}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="break-words text-sm font-medium text-foreground">
                            {s.name}
                          </div>
                          <div className="font-mono text-xs tabular-nums text-muted-foreground">
                            {st.total === 0
                              ? "Sem tarefas definidas"
                              : `${st.done}/${st.total} ${st.total === 1 ? "tarefa concluída" : "tarefas concluídas"}`}
                          </div>
                        </div>
                        {st.total > 0 && (
                          <span className="font-mono text-xs font-semibold tabular-nums text-muted-foreground">
                            {st.pct}%
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {!overview.milestones.length ? (
                <p className="text-sm text-muted-foreground">
                  Nenhum marco registrado.
                </p>
              ) : (
                <div className="grid gap-2">
                  {overview.milestones.map((m) => (
                    <div
                      className="rounded-lg border border-border bg-muted/20 px-3.5 py-2.5"
                      key={m.id}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="break-words text-sm font-medium text-foreground">
                          {m.title}
                        </span>
                        <ToneBadge
                          tone={m.status === "achieved" ? "mint" : "gold"}
                        >
                          {m.status === "achieved" ? "Alcançado" : "Pendente"}
                        </ToneBadge>
                      </div>
                      {m.criteria && (
                        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                          {m.criteria}
                        </p>
                      )}
                      <p className="mt-1 font-mono text-label tabular-nums text-muted-foreground">
                        {m.dueDate ? fmtDate(m.dueDate) : "Sem prazo"} ·{" "}
                        {m.evidence || "Sem evidência de conclusão"}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0 pb-3">
              <CardTitle className="text-base font-semibold">
                Atenção e próximos resultados
              </CardTitle>
              <span className="font-mono text-xs tabular-nums text-muted-foreground">
                {fmtCount(overview.review.pending.tasks, "tarefa pendente", "tarefas pendentes")} ·{" "}
                {fmtCount(overview.review.pending.milestones, "marco pendente", "marcos pendentes")} ·{" "}
                {fmtCount(overview.review.pending.dependencies, "dependência pendente", "dependências pendentes")}
              </span>
            </CardHeader>
            <CardContent className="space-y-4">
              {!!overview.review.dependencies.length && (
                <div className="grid gap-2">
                  {overview.review.dependencies.map((p) => (
                    <div
                      className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/20 px-3.5 py-2.5"
                      key={p.id}
                    >
                      <Link
                        href={`/projetos?id=${p.id}`}
                        className="break-words text-sm font-medium text-foreground hover:text-primary hover:underline"
                      >
                        {p.name}
                      </Link>
                      <ToneBadge tone="neutral">{status[p.lifecycle]}</ToneBadge>
                    </div>
                  ))}
                </div>
              )}
              <p className="text-xs leading-relaxed text-muted-foreground">
                Estimativas ausentes:{" "}
                <strong className="font-mono tabular-nums text-foreground">
                  {openTasks.filter((t) => t.estimateMinutes === null).length}
                </strong>
                . Esses registros não receberam durações inventadas.
              </p>
              {openTasks.length ? (
                <div className="grid gap-2">
                  {openTasks.slice(0, 10).map((t) => (
                    <div
                      className="rounded-lg border border-border bg-muted/20 px-3.5 py-2.5"
                      key={t.id}
                    >
                      <Link
                        href={`/tarefas?id=${t.id}`}
                        className="block break-words text-sm font-medium text-foreground hover:text-primary hover:underline"
                      >
                        {t.title}
                      </Link>
                      <div className="mt-1 font-mono text-label tabular-nums text-muted-foreground">
                        {t.plannedDate
                          ? `Planejada ${fmtDate(t.plannedDate)}`
                          : "Sem planejamento"}{" "}
                        ·{" "}
                        {t.dueDate ? `Prazo ${fmtDate(t.dueDate)}` : "Sem prazo"}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Nenhuma tarefa pendente.
                </p>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === "stages" && (
        <ProjectStageBoard tasks={overview.tasks} stages={overview.stages} />
      )}

      {(tab === "ideas" || tab === "mcp") && (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0 pb-4">
            <CardTitle className="text-base font-semibold">
              {tab === "mcp"
                ? "Contexto técnico MCP"
                : "Ideias, hipóteses, pesquisas e decisões"}
            </CardTitle>
            <div className="flex flex-wrap items-center gap-3">
              <Checkbox
                checked={archived}
                onChange={setArchived}
                label="Mostrar arquivadas"
              />
              <Button
                type="button"
                size="sm"
                className="h-9"
                disabled={!!project.archivedAt}
                onClick={() => setEditor(null)}
              >
                <Plus className="h-3.5 w-3.5" />
                Nova nota
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {tab === "mcp" && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/25 p-4">
                <div className="space-y-1">
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    Documentação sem credenciais. O conteúdo é contexto, não uma
                    ordem de execução.
                  </p>
                  <p className="font-mono text-xs text-foreground">
                    Agentes MCP: leitura{" "}
                    {data.access.read ? "permitida" : "bloqueada"} · escrita{" "}
                    {data.access.write ? "permitida" : "bloqueada"}.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-9"
                  disabled={!!project.archivedAt}
                  onClick={() => setAccess(true)}
                >
                  <Shield className="h-3.5 w-3.5" />
                  Revisar acesso técnico
                </Button>
              </div>
            )}

            {!notes.length ? (
              <Empty
                icon={<FileText className="h-4 w-4" />}
                title="Nenhuma nota neste filtro"
              >
                Crie uma nota para registrar hipóteses, decisões ou contexto técnico.
              </Empty>
            ) : (
              <div className="grid gap-3">
                {notes.map((note) => (
                  <article
                    className="grid gap-3 rounded-xl border border-border bg-card p-4"
                    key={note.id}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <h3 className="break-words text-sm font-semibold leading-snug text-foreground">
                        {note.title}
                      </h3>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <ToneBadge tone={kindTones[note.kind]}>
                          {kinds[note.kind]}
                        </ToneBadge>
                        {note.archivedAt && (
                          <ToneBadge tone="gold">Arquivada</ToneBadge>
                        )}
                      </div>
                    </div>
                    <p className="font-mono text-label tabular-nums text-muted-foreground">
                      {note.source === "user" ? "Você" : "Agente MCP"} ·{" "}
                      {fmtDateTime(note.updatedAt)} · versão {note.version}
                    </p>
                    <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground/90">
                      {note.body}
                    </p>
                    {note.converted && (
                      <p className="rounded-lg border border-border bg-muted/25 px-3 py-2 text-xs text-muted-foreground">
                        Vinculada a{" "}
                        {note.converted.type === "task" ? (
                          <Link
                            href={`/tarefas?id=${note.converted.id}`}
                            className="font-medium text-primary hover:underline"
                          >
                            tarefa original
                          </Link>
                        ) : (
                          <Link
                            href={`/projetos?id=${projectId}`}
                            className="font-medium text-primary hover:underline"
                          >
                            {note.converted.type === "stage"
                              ? "etapa original"
                              : "marco original"}
                          </Link>
                        )}
                        . O progresso continua no registro de origem.
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {!note.archivedAt && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-8"
                          disabled={pending || !!project.archivedAt}
                          onClick={() => setEditor(note)}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Editar nota
                        </Button>
                      )}
                      {!note.archivedAt &&
                        !note.converted &&
                        note.kind !== "mcp" && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-8"
                            disabled={
                              pending ||
                              !!project.archivedAt ||
                              ["completed", "abandoned"].includes(project.lifecycle)
                            }
                            onClick={() => setConversion(note)}
                          >
                            <Sparkles className="h-3.5 w-3.5" />
                            Converter em tarefa, etapa ou marco
                          </Button>
                        )}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8"
                        disabled={pending || !!project.archivedAt}
                        onClick={async () => {
                          setError("");
                          await run(
                            {
                              type: "projectNote.archive",
                              scope,
                              projectId,
                              id: note.id,
                              expectedVersion: note.version,
                              archived: !note.archivedAt,
                            },
                            note.archivedAt
                              ? "Nota restaurada."
                              : "Nota arquivada.",
                            { onError: (e) => setError(messageOf(e)) },
                          );
                        }}
                      >
                        {note.archivedAt ? (
                          <>
                            <ArchiveRestore className="h-3.5 w-3.5" />
                            Restaurar nota
                          </>
                        ) : (
                          <>
                            <Archive className="h-3.5 w-3.5" />
                            Arquivar nota
                          </>
                        )}
                      </Button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {tab === "progress" && (
        <div className="grid gap-5">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-semibold">
                Pendências originais ({openTasks.length})
              </CardTitle>
            </CardHeader>
            <CardContent>
              {openTasks.length ? (
                <ul className="grid gap-2">
                  {openTasks.map((t) => (
                    <li
                      key={t.id}
                      className="rounded-lg border border-border bg-muted/20 px-3.5 py-2.5 text-sm"
                    >
                      <Link
                        href={`/tarefas?id=${t.id}`}
                        className="break-words font-medium text-foreground hover:text-primary hover:underline"
                      >
                        {t.title}
                      </Link>
                      {(t.status === "waiting" || t.dependencyIds.length > 0) && (
                        <div className="mt-1 text-xs text-muted-foreground">
                          {t.status === "waiting"
                            ? `Aguardando: ${t.waitingReason || "terceiro"}`
                            : ""}
                          {t.status === "waiting" && t.dependencyIds.length > 0
                            ? " · "
                            : ""}
                          {t.dependencyIds.length
                            ? fmtCount(
                                t.dependencyIds.length,
                                "dependência registrada",
                                "dependências registradas",
                              )
                            : ""}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Nenhuma tarefa pendente.
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base font-semibold">
                <Clock className="h-4 w-4 text-primary" />
                Tempo registrado: {fmtDate(overview.period.from)} a{" "}
                {fmtDate(overview.period.to)}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <TimeEvidence title="Foco encerrado" measure={overview.focus} />
              <TimeEvidence title="Estudo efetivo" measure={overview.study} />
              <TimeEvidence
                title="Estudo confirmado"
                measure={overview.studyConfirmed}
              />
              <p className="text-xs leading-relaxed text-muted-foreground">
                Confirmado é parte do estudo efetivo. As ligações a tarefas não
                acrescentam tempo novamente.
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-semibold">
                Evidências de avanço
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {!overview.activities.length ? (
                <p className="text-sm text-muted-foreground">
                  Nenhum avanço registrado.
                </p>
              ) : (
                overview.activities.map((a) => (
                  <div
                    className="rounded-lg border border-border bg-muted/20 px-3.5 py-2.5"
                    key={a.id}
                  >
                    <Link
                      href={`/tarefas?id=${a.taskId}`}
                      className="break-words text-sm font-medium text-foreground hover:text-primary hover:underline"
                    >
                      {overview.tasks.find((t) => t.id === a.taskId)?.title ??
                        "Tarefa"}
                    </Link>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                      {a.note || "Sem observação adicional."}
                    </p>
                    <span className="mt-1 block font-mono text-label tabular-nums text-muted-foreground">
                      {a.kind === "complete" ? "Conclusão" : "Avanço"} ·{" "}
                      {fmtDateTime(a.createdAt)}
                    </span>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {error && (
        <Alert variant="destructive" role="alert" className="border-destructive/40 bg-destructive/10">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription className="text-xs text-foreground">{error}</AlertDescription>
        </Alert>
      )}
      {editor !== undefined && (
        <NoteEditor
          key={editor?.id ?? `new-${tab}`}
          projectId={projectId}
          note={editor}
          technical={tab === "mcp"}
          onClose={() => setEditor(undefined)}
        />
      )}
      {conversion && (
        <Conversion
          note={conversion}
          data={data}
          onClose={() => setConversion(null)}
        />
      )}
      {access && <AccessEditor data={data} onClose={() => setAccess(false)} />}
    </div>
  );
}
