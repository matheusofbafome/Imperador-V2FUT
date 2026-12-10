import { useRef, useState } from "react";
import type {
  CommandResult,
  ProjectPreparationDraft,
  ProjectPreparationPreview,
  ProjectTemplate,
} from "@imperador/contracts";
import { useV1, useV1Query } from "@/lib/v1-context";
import { isoDate, messageOf, postJson, request } from "@/lib/v1-api";
import {
  DarkSelect,
  DatePicker,
  Empty,
  ErrorState,
  Field,
  Modal,
  Skeleton,
} from "./kit";
import { ProjectTemplateContentEditor } from "./project-template-content";
import "./project-templates.css";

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
        <div className="c-template-actions">
          <button
            className="c-secondary"
            disabled={busy}
            onClick={selected ? back : onClose}
          >
            {selected ? "Voltar ao catálogo" : "Fechar"}
          </button>
          {selected && mode !== "apply" && (
            <button
              className="c-primary"
              disabled={busy || (mode === "edit" && !selected.name.trim())}
              onClick={() => void save()}
            >
              {mode === "edit"
                ? "Salvar modelo"
                : mode === "archive"
                  ? "Confirmar arquivamento"
                  : "Confirmar restauração"}
            </button>
          )}
          {selected && mode === "apply" && (
            <>
              <button
                className="c-secondary"
                disabled={
                  busy || !application.name.trim() || !application.startDate
                }
                onClick={() => void prepare()}
              >
                {working ? "Preparando…" : "Gerar prévia"}
              </button>
              <button
                className="c-primary"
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
              </button>
            </>
          )}
        </div>
      }
    >
      {!selected ? (
        <>
          <p className="c-item-sub">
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
            <div className="c-list">
              {query.data.items.map((template) => (
                <article
                  className="c-card c-pad c-template-fields"
                  key={template.id}
                >
                  <strong>
                    {template.name}
                    {template.archivedAt ? " · arquivado" : ""}
                  </strong>
                  <p>{template.description || "Sem descrição."}</p>
                  <p className="c-item-sub">
                    {template.content.stages.length} etapas ·{" "}
                    {template.content.milestones.length} marcos ·{" "}
                    {template.content.tasks.length} tarefas · versão{" "}
                    {template.version}
                  </p>
                  <p className="c-item-sub">
                    {template.criticalPath.status === "available"
                      ? `Caminho crítico: ${template.criticalPath.durationMinutes} minutos. ${template.criticalPath.explanation}`
                      : `Caminho crítico indisponível: ${template.criticalPath.explanation}`}
                  </p>
                  <div className="c-template-actions">
                    <button
                      className="c-secondary c-sm"
                      onClick={() => choose(template, "edit")}
                    >
                      Editar modelo
                    </button>
                    {template.archivedAt ? (
                      <button
                        className="c-secondary c-sm"
                        onClick={() => choose(template, "restore")}
                      >
                        Restaurar modelo
                      </button>
                    ) : (
                      <>
                        <button
                          className="c-secondary c-sm"
                          onClick={() => choose(template, "archive")}
                        >
                          Arquivar modelo
                        </button>
                        <button
                          className="c-primary c-sm"
                          onClick={() => choose(template, "apply")}
                        >
                          Aplicar modelo
                        </button>
                      </>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
          <div className="c-template-actions">
            <span className="c-item-sub">Página {cursors.length}</span>
            <button
              className="c-secondary c-sm"
              disabled={cursors.length === 1 || query.isFetching}
              onClick={() => setCursors((values) => values.slice(0, -1))}
            >
              Anterior
            </button>
            <button
              className="c-secondary c-sm"
              disabled={!query.data?.nextCursor || query.isFetching}
              onClick={() => {
                if (query.data?.nextCursor)
                  setCursors((values) => [...values, query.data!.nextCursor!]);
              }}
            >
              Próxima
            </button>
          </div>
        </>
      ) : mode === "edit" ? (
        <>
          <Field label="Nome do modelo">
            <input
              className="c-input"
              disabled={busy}
              value={selected.name}
              onChange={(e) =>
                setSelected({ ...selected, name: e.target.value })
              }
            />
          </Field>
          <Field label="Quando usar este modelo">
            <textarea
              className="c-input"
              disabled={busy}
              value={selected.description}
              onChange={(e) =>
                setSelected({ ...selected, description: e.target.value })
              }
            />
          </Field>
          <p className="c-item-sub">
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
        </>
      ) : mode === "apply" ? (
        <>
          <p>
            Modelo: <strong>{selected.name}</strong>. Confira as datas e
            relações antes de criar a nova instância.
          </p>
          <Field label="Nome do novo projeto">
            <input
              className="c-input"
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
            <textarea
              className="c-input"
              disabled={busy}
              value={application.outcome}
              onChange={(e) => editApplication({ outcome: e.target.value })}
            />
          </Field>
          {prepared && (
            <section
              className="c-template-fields"
              aria-label="Prévia do novo projeto"
            >
              <h3>
                Estrutura revisada · modelo versão {prepared.templateVersion}
              </h3>
              <p>
                {prepared.draft.stages.length} etapas ·{" "}
                {prepared.draft.milestones.length} marcos ·{" "}
                {prepared.draft.tasks.length} tarefas ·{" "}
                {prepared.preview.counts.checklist} itens de checklist ·{" "}
                {prepared.draft.followups.length} acompanhamentos.
              </p>
              <ul>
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
              {prepared.draft.tasks.map((task, index) => (
                <article className="c-card c-pad" key={task.clientRef}>
                  <strong>
                    {index + 1}. {task.title}
                  </strong>
                  <p className="c-item-sub">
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
                    <p>
                      Subtarefa de:{" "}
                      {
                        prepared.draft.tasks.find(
                          (parent) => parent.clientRef === task.parentRef,
                        )?.title
                      }
                    </p>
                  )}
                  {!!task.dependencies.length && (
                    <p>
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
                    <ul>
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
              {prepared.preview.conflicts.map((conflict) => (
                <p role="alert" key={conflict.id}>
                  {conflict.message}
                </p>
              ))}
              {prepared.preview.warnings.map((warning) => (
                <label className="c-template-check" key={warning.id}>
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={acknowledged.includes(warning.id)}
                    onChange={(e) =>
                      setAcknowledged((ids) =>
                        e.target.checked
                          ? [...ids, warning.id]
                          : ids.filter((id) => id !== warning.id),
                      )
                    }
                  />
                  Conferi: {warning.message}
                </label>
              ))}
            </section>
          )}
        </>
      ) : (
        <p>
          {mode === "archive"
            ? "O modelo sai do catálogo ativo; projetos já criados continuam independentes. Você poderá restaurá-lo."
            : "O modelo volta ao catálogo ativo e poderá gerar novas instâncias."}{" "}
          <strong>{selected.name}</strong>.
        </p>
      )}
      {errorMessage && (
        <div role="alert">
          <p>{errorMessage}</p>
          <p className="c-item-sub">O rascunho foi preservado.</p>
          {selected && mode !== "apply" && (
            <button
              className="c-secondary"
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
            </button>
          )}
        </div>
      )}
    </Modal>
  );
}
