import { useRef, useState } from "react";
import { AlertTriangle, Archive, ArchiveRestore, Pencil, Play } from "lucide-react";
import { Alert, AlertDescription } from "@workspace/imperador-design-system/components/ui/alert";
import { Button } from "@workspace/imperador-design-system/components/ui/button";
import { Input } from "@workspace/imperador-design-system/components/ui/input";
import { Textarea } from "@workspace/imperador-design-system/components/ui/textarea";
import type {
  CommandResult,
  ProjectPreparationDraft,
  ProjectPreparationPreview,
  ProjectTemplate,
} from "@imperador/contracts";
import { useV1, useV1Query } from "@/lib/v1-context";
import { fmtCount, isoDate, messageOf, postJson, request } from "@/lib/v1-api";
import {
  Checkbox,
  DarkSelect,
  DatePicker,
  Empty,
  ErrorState,
  Field,
  Modal,
  Skeleton,
  ToneBadge,
} from "./kit";
import { ProjectTemplateContentEditor } from "./project-template-content";

export function ProjectTemplateCatalog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const { scope, session, run, post, pending } = useV1();
  const applyAttempt = useRef<{ payload: string; id: string } | null>(null);
  const [status, setStatus] = useState("active");
  const [cursors, setCursors] = useState<string[]>(["0"]);
  const query = useV1Query<{
    items: ProjectTemplate[];
    nextCursor: string | null;
  }>(
    `/api/v1/project-templates?scope=${scope}&status=${status}&pageSize=20&cursor=${cursors.at(-1)}`,
  );
  const [selected, setSelected] = useState<ProjectTemplate | null>(null);
  const [mode, setMode] = useState<"edit" | "apply" | "archive" | "restore">(
    "edit",
  );
  const [errorMessage, setErrorMessage] = useState("");
  const [working, setWorking] = useState(false);
  const [application, setApplication] = useState({
    name: "",
    startDate: isoDate(),
    outcome: "",
  });
  const [prepared, setPrepared] = useState<{
    draft: ProjectPreparationDraft;
    preview: ProjectPreparationPreview;
    templateVersion: number;
  } | null>(null);
  const [acknowledged, setAcknowledged] = useState<string[]>([]);
  const busy = pending || working;

  const choose = (template: ProjectTemplate, action: typeof mode) => {
    setSelected(structuredClone(template));
    setMode(action);
    setErrorMessage("");
    setPrepared(null);
    setAcknowledged([]);
    setApplication({
      name: template.name,
      startDate: isoDate(),
      outcome: template.content.outcome,
    });
  };

  const back = () => {
    if (!busy) {
      setSelected(null);
      setErrorMessage("");
      setPrepared(null);
    }
  };

  const prepare = async () => {
    if (!selected || !application.name.trim() || !application.startDate || busy)
      return;
    setWorking(true);
    setErrorMessage("");
    setPrepared(null);
    setAcknowledged([]);
    try {
      const generated = await postJson<{
        draft: ProjectPreparationDraft;
        templateVersion: number;
      }>(
        session.csrfToken,
        `/api/v1/project-templates/${selected.id}/draft?scope=${scope}`,
        { ...application, name: application.name.trim() },
      );
      const preview = await postJson<ProjectPreparationPreview>(
        session.csrfToken,
        `/api/v1/projects/preview?scope=${scope}`,
        { draft: generated.draft },
      );
      setPrepared({
        draft: generated.draft,
        templateVersion: generated.templateVersion,
        preview,
      });
    } catch (error) {
      setErrorMessage(messageOf(error));
    } finally {
      setWorking(false);
    }
  };

  const save = async () => {
    if (!selected || busy) return;
    setErrorMessage("");
    const result = await run(
      mode === "edit"
        ? {
            type: "projectTemplate.update",
            scope,
            templateId: selected.id,
            expectedVersion: selected.version,
            name: selected.name,
            description: selected.description,
            content: selected.content,
          }
        : {
            type:
              mode === "archive"
                ? "projectTemplate.archive"
                : "projectTemplate.restore",
            scope,
            templateId: selected.id,
            expectedVersion: selected.version,
          },
      mode === "edit"
        ? "Modelo atualizado. Instâncias existentes foram preservadas."
        : mode === "archive"
          ? "Modelo arquivado."
          : "Modelo restaurado.",
      { onError: (error) => setErrorMessage(messageOf(error)) },
    );
    if (result) back();
  };

  const editApplication = (patch: Partial<typeof application>) => {
    setApplication({ ...application, ...patch });
    setPrepared(null);
    setAcknowledged([]);
    setErrorMessage("");
  };

  const canApply =
    prepared &&
    !prepared.preview.conflicts.length &&
    prepared.preview.warnings.every((warning) =>
      acknowledged.includes(warning.id),
    );

  return (
    <Modal
      open
      onClose={() => {
        if (!busy) onClose();
      }}
      title={
        !selected
          ? "Modelos de projetos"
          : mode === "edit"
            ? "Editar modelo"
            : mode === "apply"
              ? "Criar projeto a partir do modelo"
              : mode === "archive"
                ? "Arquivar modelo"
                : "Restaurar modelo"
      }
      kicker={`Projetos · ${scope}`}
      footer={
        <div className="flex w-full flex-wrap items-center justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={selected ? back : onClose}
          >
            {selected ? "Voltar ao catálogo" : "Fechar"}
          </Button>
          {selected && mode !== "apply" && (
            <Button
              type="button"
              disabled={busy || (mode === "edit" && !selected.name.trim())}
              onClick={() => void save()}
            >
              {mode === "edit"
                ? "Salvar modelo"
                : mode === "archive"
                  ? "Confirmar arquivamento"
                  : "Confirmar restauração"}
            </Button>
          )}
          {selected && mode === "apply" && (
            <>
              <Button
                type="button"
                variant="outline"
                disabled={
                  busy || !application.name.trim() || !application.startDate
                }
                onClick={() => void prepare()}
              >
                {working ? "Preparando…" : "Gerar prévia"}
              </Button>
              <Button
                type="button"
                disabled={busy || !canApply}
                onClick={async () => {
                  if (!prepared || !canApply) return;
                  setErrorMessage("");
                  const command = {
                    type: "project.prepare",
                    scope,
                    draft: prepared.draft,
                    review: {
                      revision: prepared.preview.revision,
                      draftHash: prepared.preview.draftHash,
                      reviewDay: prepared.preview.reviewDay,
                      acknowledgedWarningIds: acknowledged,
                    },
                  };
                  const payload = JSON.stringify(command);
                  if (applyAttempt.current?.payload !== payload)
                    applyAttempt.current = { payload, id: crypto.randomUUID() };
                  const result = await post<CommandResult>(
                    "/api/commands",
                    { operationId: applyAttempt.current.id, command },
                    "Projeto criado a partir da estrutura revisada.",
                    { onError: (error) => setErrorMessage(messageOf(error)) },
                  );
                  if (result) onCreated(result.receipt.entityId);
                }}
              >
                Confirmar novo projeto
              </Button>
            </>
          )}
        </div>
      }
    >
      {!selected ? (
        <div className="grid gap-4">
          <p className="text-xs leading-relaxed text-muted-foreground">
            Modelos guardam estrutura. Cada aplicação cria IDs próprios e nenhum
            histórico, conclusão ou tempo realizado é copiado. Para criar um
            modelo, abra um projeto e use “Salvar como modelo”.
          </p>
          <Field label="Situação dos modelos">
            <DarkSelect
              value={status}
              onChange={(value) => {
                setStatus(value);
                setCursors(["0"]);
              }}
              options={[
                { value: "active", label: "Ativos" },
                { value: "archived", label: "Arquivados" },
                { value: "all", label: "Todos" },
              ]}
            />
          </Field>
          {query.isLoading ? (
            <Skeleton rows={3} />
          ) : query.isError ? (
            <ErrorState error={query.error} onRetry={() => query.refetch()} />
          ) : !query.data?.items.length ? (
            <Empty title="Nenhum modelo neste filtro">
              Salve a estrutura de um projeto ou altere o filtro.
            </Empty>
          ) : (
            <div className="grid gap-3">
              {query.data.items.map((template) => (
                <article
                  className="grid gap-2.5 rounded-xl border border-border bg-card p-4"
                  key={template.id}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <strong className="text-sm font-semibold leading-snug text-foreground">
                      {template.name}
                    </strong>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <ToneBadge tone="neutral">v{template.version}</ToneBadge>
                      {template.archivedAt ? (
                        <ToneBadge tone="gold">Arquivado</ToneBadge>
                      ) : null}
                    </div>
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {template.description || "Sem descrição."}
                  </p>
                  <p className="font-mono text-label tabular-nums text-muted-foreground">
                    {fmtCount(template.content.stages.length, "etapa", "etapas")} ·{" "}
                    {fmtCount(template.content.milestones.length, "marco", "marcos")} ·{" "}
                    {fmtCount(template.content.tasks.length, "tarefa", "tarefas")}
                  </p>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {template.criticalPath.status === "available"
                      ? `Caminho crítico: ${template.criticalPath.durationMinutes} minutos. ${template.criticalPath.explanation}`
                      : `Caminho crítico indisponível: ${template.criticalPath.explanation}`}
                  </p>
                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8"
                      onClick={() => choose(template, "edit")}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Editar modelo
                    </Button>
                    {template.archivedAt ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8"
                        onClick={() => choose(template, "restore")}
                      >
                        <ArchiveRestore className="h-3.5 w-3.5" />
                        Restaurar modelo
                      </Button>
                    ) : (
                      <>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-8"
                          onClick={() => choose(template, "archive")}
                        >
                          <Archive className="h-3.5 w-3.5" />
                          Arquivar modelo
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          className="h-8"
                          onClick={() => choose(template, "apply")}
                        >
                          <Play className="h-3.5 w-3.5" />
                          Aplicar modelo
                        </Button>
                      </>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <span className="font-mono text-xs tabular-nums text-muted-foreground">
              Página {cursors.length}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8"
              disabled={cursors.length === 1 || query.isFetching}
              onClick={() => setCursors((values) => values.slice(0, -1))}
            >
              Anterior
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8"
              disabled={!query.data?.nextCursor || query.isFetching}
              onClick={() => {
                if (query.data?.nextCursor)
                  setCursors((values) => [...values, query.data!.nextCursor!]);
              }}
            >
              Próxima
            </Button>
          </div>
        </div>
      ) : mode === "edit" ? (
        <div className="grid gap-4">
          <Field label="Nome do modelo">
            <Input
              disabled={busy}
              value={selected.name}
              onChange={(e) =>
                setSelected({ ...selected, name: e.target.value })
              }
            />
          </Field>
          <Field label="Quando usar este modelo">
            <Textarea
              rows={2}
              disabled={busy}
              value={selected.description}
              onChange={(e) =>
                setSelected({ ...selected, description: e.target.value })
              }
            />
          </Field>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Alterações ficam no rascunho até salvar. O servidor valida a
            hierarquia e rejeita dependências cíclicas. Projetos já criados não
            são alterados.
          </p>
          <ProjectTemplateContentEditor
            content={selected.content}
            disabled={busy}
            onChange={(content) => setSelected({ ...selected, content })}
            onError={setErrorMessage}
          />
        </div>
      ) : mode === "apply" ? (
        <div className="grid gap-4">
          <p className="text-sm text-muted-foreground">
            Modelo: <strong className="text-foreground">{selected.name}</strong>.
            Confira as datas e relações antes de criar a nova instância.
          </p>
          <Field label="Nome do novo projeto">
            <Input
              disabled={busy}
              value={application.name}
              onChange={(e) => editApplication({ name: e.target.value })}
            />
          </Field>
          <Field label="Data de início">
            <DatePicker
              value={application.startDate}
              clearable={false}
              disabled={busy}
              onChange={(startDate) => editApplication({ startDate })}
            />
          </Field>
          <Field label="Resultado esperado da nova instância">
            <Textarea
              rows={2}
              disabled={busy}
              value={application.outcome}
              onChange={(e) => editApplication({ outcome: e.target.value })}
            />
          </Field>
          {prepared && (
            <section
              className="grid gap-3 rounded-xl border border-border bg-muted/25 p-4"
              aria-label="Prévia do novo projeto"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-foreground">
                  Estrutura revisada · modelo versão {prepared.templateVersion}
                </h3>
              </div>
              <p className="font-mono text-xs tabular-nums text-muted-foreground">
                {fmtCount(prepared.draft.stages.length, "etapa", "etapas")} ·{" "}
                {fmtCount(prepared.draft.milestones.length, "marco", "marcos")} ·{" "}
                {fmtCount(prepared.draft.tasks.length, "tarefa", "tarefas")} ·{" "}
                {fmtCount(prepared.preview.counts.checklist, "item de checklist", "itens de checklist")} ·{" "}
                {prepared.draft.followups.length} acompanhamentos.
              </p>
              {(prepared.draft.stages.length > 0 ||
                prepared.draft.milestones.length > 0) && (
                <ul className="grid gap-1 pl-4 text-xs text-muted-foreground list-disc">
                  {prepared.draft.stages.map((stage) => (
                    <li key={stage.clientRef}>Etapa: {stage.name}</li>
                  ))}
                  {prepared.draft.milestones.map((milestone) => (
                    <li key={milestone.clientRef}>
                      Marco: {milestone.title} ·{" "}
                      {milestone.dueDate ?? "sem prazo"}
                    </li>
                  ))}
                </ul>
              )}
              <div className="grid gap-2">
                {prepared.draft.tasks.map((task, index) => (
                  <article
                    className="grid gap-1 rounded-lg border border-border bg-card p-3"
                    key={task.clientRef}
                  >
                    <strong className="text-xs font-semibold text-foreground">
                      {index + 1}. {task.title}
                    </strong>
                    <p className="font-mono text-label tabular-nums text-muted-foreground">
                      Prazo: {task.dueDate ?? "sem prazo"} · estimativa:{" "}
                      {task.estimateMinutes === null
                        ? "não informada"
                        : `${task.estimateMinutes} min`}{" "}
                      · etapa:{" "}
                      {prepared.draft.stages.find(
                        (stage) => stage.clientRef === task.stageRef,
                      )?.name ?? "sem etapa"}
                    </p>
                    {task.parentRef && (
                      <p className="text-xs text-muted-foreground">
                        Subtarefa de:{" "}
                        {
                          prepared.draft.tasks.find(
                            (parent) => parent.clientRef === task.parentRef,
                          )?.title
                        }
                      </p>
                    )}
                    {!!task.dependencies.length && (
                      <p className="text-xs text-muted-foreground">
                        Depende de:{" "}
                        {task.dependencies
                          .map((dependency) =>
                            "clientRef" in dependency
                              ? prepared.draft.tasks.find(
                                  (item) =>
                                    item.clientRef === dependency.clientRef,
                                )?.title
                              : "Tarefa existente",
                          )
                          .join(", ")}
                      </p>
                    )}
                    {!!task.checklist.length && (
                      <ul className="grid gap-0.5 pl-4 text-xs text-muted-foreground list-disc">
                        {task.checklist.map((check) => (
                          <li key={check.clientRef}>
                            {check.text}
                            {check.required ? " · obrigatório" : ""}
                            {check.subtaskRef ? " · ligado à subtarefa" : ""}
                          </li>
                        ))}
                      </ul>
                    )}
                  </article>
                ))}
              </div>
              {prepared.preview.conflicts.map((conflict) => (
                <Alert
                  key={conflict.id}
                  variant="destructive"
                  role="alert"
                  className="border-destructive/40 bg-destructive/10"
                >
                  <AlertTriangle className="h-4 w-4" />
                  <AlertDescription className="text-xs text-foreground">
                    {conflict.message}
                  </AlertDescription>
                </Alert>
              ))}
              {prepared.preview.warnings.map((warning) => (
                <Checkbox
                  key={warning.id}
                  disabled={busy}
                  checked={acknowledged.includes(warning.id)}
                  onChange={(checked) =>
                    setAcknowledged((ids) =>
                      checked
                        ? [...ids, warning.id]
                        : ids.filter((id) => id !== warning.id),
                    )
                  }
                  label={`Conferi: ${warning.message}`}
                />
              ))}
            </section>
          )}
        </div>
      ) : (
        <p className="text-sm leading-relaxed text-muted-foreground">
          {mode === "archive"
            ? "O modelo sai do catálogo ativo; projetos já criados continuam independentes. Você poderá restaurá-lo."
            : "O modelo volta ao catálogo ativo e poderá gerar novas instâncias."}{" "}
          <strong className="text-foreground">{selected.name}</strong>.
        </p>
      )}

      {errorMessage && (
        <Alert
          variant="destructive"
          role="alert"
          className="grid gap-2 border-destructive/40 bg-destructive/10"
        >
          <AlertDescription className="grid gap-1.5 text-xs text-foreground">
            <p>{errorMessage}</p>
            <p className="text-muted-foreground">O rascunho foi preservado.</p>
            {selected && mode !== "apply" && (
              <div className="pt-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8"
                  disabled={busy}
                  onClick={async () => {
                    setWorking(true);
                    try {
                      const current = await request<ProjectTemplate>(
                        `/api/v1/project-templates/${selected.id}?scope=${scope}`,
                      );
                      setSelected({ ...selected, version: current.version });
                      setErrorMessage(
                        `Versão ${current.version} carregada. As suas alterações continuam no rascunho; confira antes de sobrescrever a estrutura atual.`,
                      );
                    } catch (error) {
                      setErrorMessage(messageOf(error));
                    } finally {
                      setWorking(false);
                    }
                  }}
                >
                  Usar versão atual e manter minhas alterações
                </Button>
              </div>
            )}
          </AlertDescription>
        </Alert>
      )}
    </Modal>
  );
}
