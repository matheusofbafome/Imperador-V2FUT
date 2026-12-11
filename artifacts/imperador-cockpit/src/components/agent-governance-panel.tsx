import { useState } from "react";
import { Link } from "wouter";
import { Copy, KeyRound, Plus, ShieldCheck, SlidersHorizontal } from "lucide-react";
import type { AgentPermissionProfile, Scope } from "@imperador/contracts";
import { useV1, useV1Query } from "@/lib/v1-context";
import { fmtDateTime, patchJson, postCommand, postJson } from "@/lib/v1-api";
import { Empty, ErrorState, Field, Modal, Skeleton } from "./kit";

interface Credential {
  id: string;
  createdAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
  lastUsedAt: string | null;
  scopes: string[];
  grants: string[];
  revokedReason: string | null;
}
interface Operation {
  commandType: string;
  scope: string;
  occurredAt: string;
  operationId?: string;
  id?: string;
  code?: string;
}
interface CredentialHistoryEntry {
  id: number;
  credentialId: string;
  action: "issued" | "rotated" | "revoked" | "expired";
  actorId: string;
  note: string | null;
  createdAt: string;
}
interface ProjectAccessEntry {
  projectId: string;
  projectName: string;
  scope: Scope;
  read: boolean;
  write: boolean;
  version: number;
  updatedAt: string | null;
}
interface Governance {
  credentials: Credential[];
  history?: CredentialHistoryEntry[];
  operations: Operation[];
  failures: Operation[];
  profiles?: AgentPermissionProfile[];
  projectAccess?: ProjectAccessEntry[];
  legacyTokenConfigured: boolean;
  channels: { name: string; protocol: string; mode: string }[];
}

const MODULE_GRANT_GROUPS: ReadonlyArray<{
  module: string;
  label: string;
  actions: ReadonlyArray<{ value: string; label: string }>;
}> = [
  {
    module: "projects",
    label: "Projetos & Templates",
    actions: [
      { value: "projects:read", label: "Ler" },
      { value: "projects:preview", label: "Prévia" },
      { value: "projects:create", label: "Criar" },
      { value: "projects:update", label: "Editar" },
      { value: "projects:archive", label: "Arquivar" },
      { value: "projects:restore", label: "Restaurar" },
      { value: "projects:delete", label: "Excluir" },
    ],
  },
  {
    module: "tasks",
    label: "Tarefas, Tratamento & Revisão",
    actions: [
      { value: "tasks:read", label: "Ler" },
      { value: "tasks:preview", label: "Prévia" },
      { value: "tasks:create", label: "Criar" },
      { value: "tasks:update", label: "Editar" },
      { value: "tasks:archive", label: "Arquivar" },
      { value: "tasks:restore", label: "Restaurar" },
      { value: "tasks:delete", label: "Excluir" },
    ],
  },
  {
    module: "planning",
    label: "Planejamento & Metas",
    actions: [
      { value: "planning:read", label: "Ler" },
      { value: "planning:preview", label: "Prévia" },
      { value: "planning:create", label: "Criar" },
      { value: "planning:update", label: "Editar" },
      { value: "planning:delete", label: "Excluir" },
    ],
  },
  {
    module: "followups",
    label: "Acompanhamentos",
    actions: [
      { value: "followups:read", label: "Ler" },
      { value: "followups:create", label: "Criar" },
      { value: "followups:update", label: "Editar" },
      { value: "followups:delete", label: "Excluir" },
    ],
  },
  {
    module: "calendar",
    label: "Calendário",
    actions: [
      { value: "calendar:read", label: "Ler" },
      { value: "calendar:preview", label: "Prévia" },
      { value: "calendar:create", label: "Criar" },
      { value: "calendar:update", label: "Editar" },
      { value: "calendar:delete", label: "Excluir" },
    ],
  },
  {
    module: "studies",
    label: "Estudos (Pessoal)",
    actions: [
      { value: "studies:read", label: "Ler" },
      { value: "studies:preview", label: "Prévia" },
      { value: "studies:create", label: "Criar" },
      { value: "studies:update", label: "Editar" },
      { value: "studies:archive", label: "Arquivar" },
      { value: "studies:restore", label: "Restaurar" },
    ],
  },
  {
    module: "focus",
    label: "Foco & Pomodoro",
    actions: [
      { value: "focus:read", label: "Ler" },
      { value: "focus:update", label: "Controlar" },
    ],
  },
  {
    module: "notices",
    label: "Avisos",
    actions: [
      { value: "notices:read", label: "Ler" },
      { value: "notices:update", label: "Gerir" },
    ],
  },
  {
    module: "finance",
    label: "Finanças (sensível)",
    actions: [{ value: "finance:sensitive", label: "Acesso financeiro" }],
  },
  {
    module: "settings",
    label: "Automações, Governança & Preferências",
    actions: [
      { value: "settings:read", label: "Ler / Governança" },
      { value: "settings:preview", label: "Prévia automações" },
      { value: "settings:update", label: "Editar automações" },
      { value: "settings:execute", label: "Executar automações" },
      { value: "settings:sensitive", label: "Preferências completas" },
    ],
  },
  {
    module: "export",
    label: "Lixeira & Prévias de Portabilidade",
    actions: [
      { value: "export:read", label: "Ler lixeira" },
      { value: "export:preview", label: "Simular import/restauração" },
    ],
  },
];

function toggleValue(list: string[], value: string): string[] {
  return list.includes(value)
    ? list.filter((item) => item !== value)
    : [...list, value];
}

export function AgentGovernancePanel() {
  const { session, toast } = useV1();
  const q = useV1Query<Governance>("/api/agents/governance");

  // Revoke modal state
  const [revoke, setRevoke] = useState<Credential | null>(null);
  const [reason, setReason] = useState("");

  // Issue / Edit grants modal state
  const [editorMode, setEditorMode] = useState<"issue" | "edit" | null>(null);
  const [editingCredential, setEditingCredential] = useState<Credential | null>(null);
  const [selectedScopes, setSelectedScopes] = useState<string[]>(["pessoal", "profissional"]);
  const [selectedGrants, setSelectedGrants] = useState<string[]>(["identity:read"]);
  const [customOverrides, setCustomOverrides] = useState("");
  const [expiresInDays, setExpiresInDays] = useState("90");
  const [editNote, setEditNote] = useState("");
  const [issuedTokenOnce, setIssuedTokenOnce] = useState<string | null>(null);

  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [projectBusy, setProjectBusy] = useState<string | null>(null);

  const profiles = q.data?.profiles ?? [];

  const applyProfile = (profileId: string) => {
    const found = profiles.find((p) => p.id === profileId);
    if (!found) return;
    setSelectedScopes([...found.scopes]);
    setSelectedGrants([...found.grants]);
    setCustomOverrides("");
  };

  const openIssueModal = () => {
    setError("");
    setIssuedTokenOnce(null);
    setEditingCredential(null);
    const defaultProfile = profiles.find((p) => p.id === "assistente_tatico") ?? profiles[0];
    setSelectedScopes(defaultProfile ? [...defaultProfile.scopes] : ["pessoal", "profissional"]);
    setSelectedGrants(defaultProfile ? [...defaultProfile.grants] : ["identity:read", "tasks:read"]);
    setCustomOverrides("");
    setExpiresInDays("90");
    setEditNote("");
    setEditorMode("issue");
  };

  const openEditModal = (cred: Credential) => {
    setError("");
    setIssuedTokenOnce(null);
    setEditingCredential(cred);
    setSelectedScopes([...cred.scopes]);
    const standardSet = new Set(
      MODULE_GRANT_GROUPS.flatMap((g) => g.actions.map((a) => a.value)),
    );
    standardSet.add("identity:read");
    setSelectedGrants(cred.grants.filter((g) => standardSet.has(g)));
    setCustomOverrides(cred.grants.filter((g) => !standardSet.has(g)).join(", "));
    setEditNote("");
    setEditorMode("edit");
  };

  const collectGrants = (): string[] => {
    const extras = customOverrides
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    return [...new Set(["identity:read", ...selectedGrants, ...extras])];
  };

  const submitEditor = async () => {
    const grants = collectGrants();
    if (!selectedScopes.length) {
      setError("Selecione ao menos um âmbito (pessoal ou profissional).");
      return;
    }
    if (!grants.length) {
      setError("Selecione ao menos uma permissão.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (editorMode === "issue") {
        const days = expiresInDays.trim() ? Number(expiresInDays.trim()) : undefined;
        const result = await postJson<{ credential: Credential; token: string }>(
          session.csrfToken,
          "/api/agents/dot/credentials",
          {
            scopes: selectedScopes,
            grants,
            ...(days ? { expiresInDays: days } : {}),
          },
        );
        setIssuedTokenOnce(result.token);
        await q.refetch();
        toast("Credencial emitida. Copie o token agora — ele não será exibido novamente.");
      } else if (editorMode === "edit" && editingCredential) {
        await patchJson<Credential>(
          session.csrfToken,
          `/api/agents/dot/credentials/${editingCredential.id}/grants`,
          {
            scopes: selectedScopes,
            grants,
            ...(editNote.trim() ? { note: editNote.trim() } : {}),
          },
        );
        await q.refetch();
        setEditorMode(null);
        setEditingCredential(null);
        toast("Permissões atualizadas.");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível salvar as permissões.");
    } finally {
      setBusy(false);
    }
  };

  const confirmRevoke = async () => {
    if (!revoke) return;
    setBusy(true);
    setError("");
    try {
      await postJson(
        session.csrfToken,
        `/api/agents/dot/credentials/${revoke.id}/revoke`,
        { reason: reason.trim() || "Revogada pelo proprietário" },
      );
      await q.refetch();
      setRevoke(null);
      setReason("");
      toast("Acesso revogado.");
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Não foi possível revogar o acesso.",
      );
    } finally {
      setBusy(false);
    }
  };

  const toggleProjectConsent = async (
    entry: ProjectAccessEntry,
    nextRead: boolean,
    nextWrite: boolean,
  ) => {
    setProjectBusy(entry.projectId);
    try {
      await postCommand(session.csrfToken, {
        type: "projectDevelopment.access",
        scope: entry.scope,
        projectId: entry.projectId,
        expectedVersion: entry.version,
        read: nextRead,
        write: nextRead ? nextWrite : false,
        confirmed: true,
      });
      await q.refetch();
      toast(`Consentimento MCP atualizado para "${entry.projectName}".`);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Não foi possível atualizar o consentimento do projeto.");
    } finally {
      setProjectBusy(null);
    }
  };

  return (
    <section className="c-card c-pad c-section">
      <div className="c-panel-title">
        <div className="c-panel-heading">
          <ShieldCheck size={14} color="var(--mint)" />
          <h3>Agentes e permissões MCP</h3>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span className="c-panel-sub">
            {q.data ? `${q.data.credentials.length} credencial(is)` : "Governança"}
          </span>
          <button className="c-secondary c-sm" onClick={openIssueModal}>
            <Plus size={13} /> Nova credencial
          </button>
        </div>
      </div>
      <p className="c-note">
        Controle granular por credencial, âmbito, módulo e operação. Segredos nunca
        são reexibidos e nenhum agente pode ampliar as próprias permissões ou
        consentimentos de projeto.
      </p>
      {q.isLoading ? (
        <Skeleton rows={3} />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : (
        q.data && (
          <>
            {q.data.channels.map((c) => (
              <p key={c.name} className="c-sync">
                {c.name} · protocolo {c.protocol} · {c.mode}
              </p>
            ))}
            {q.data.legacyTokenConfigured && (
              <div role="status" className="c-error" style={{ marginBottom: 12 }}>
                Existe configuração antiga de token de ambiente. Esse método foi
                desativado; reconecte pela autorização OAuth ou credencial
                revogável abaixo.
              </div>
            )}
            {!q.data.credentials.length ? (
              <Empty
                icon={<ShieldCheck size={18} />}
                title="Nenhuma credencial registrada"
              >
                Emita uma credencial com perfil explícito ou conecte via OAuth.
              </Empty>
            ) : (
              <div className="c-list">
                {q.data.credentials.map((c) => {
                  const expired = Boolean(
                    c.expiresAt && Date.parse(c.expiresAt) <= Date.now(),
                  );
                  const active = !c.revokedAt && !expired;
                  return (
                    <div key={c.id} className="c-item">
                      <div className="c-item-main">
                        <div className="c-item-title">
                          Acesso {c.id.slice(0, 8)}{" "}
                          <span
                            className="c-tag"
                            data-tone={
                              c.revokedAt ? "rose" : expired ? "gold" : "mint"
                            }
                          >
                            {c.revokedAt
                              ? "Revogado"
                              : expired
                                ? "Expirado"
                                : "Ativo"}
                          </span>
                        </div>
                        <div className="c-item-sub">
                          Âmbitos: {c.scopes.join(", ")} · {c.grants.length} permissão(ões):{" "}
                          {c.grants.slice(0, 6).join(", ")}
                          {c.grants.length > 6 ? ` +${c.grants.length - 6}` : ""}
                        </div>
                        <div className="c-item-sub">
                          Último uso: {fmtDateTime(c.lastUsedAt)} · Expiração:{" "}
                          {fmtDateTime(c.expiresAt)}
                          {c.revokedReason ? ` · ${c.revokedReason}` : ""}
                        </div>
                      </div>
                      {!c.revokedAt && (
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                          {active && (
                            <button
                              className="c-secondary c-sm"
                              onClick={() => openEditModal(c)}
                            >
                              <SlidersHorizontal size={12} /> Permissões
                            </button>
                          )}
                          <button
                            className="c-secondary c-sm"
                            onClick={() => {
                              setError("");
                              setReason("");
                              setRevoke(c);
                            }}
                          >
                            Revogar
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <details className="c-disclosure">
              <summary>
                <span>Consentimento técnico MCP por projeto</span>
                <span className="c-panel-sub">
                  {q.data.projectAccess?.length ?? 0}
                </span>
              </summary>
              <div className="c-disclosure-body">
                {q.data.projectAccess?.length ? (
                  <div className="c-list">
                    {q.data.projectAccess.map((p) => {
                      const busyRow = projectBusy === p.projectId;
                      return (
                        <div key={p.projectId} className="c-item">
                          <div className="c-item-main">
                            <div className="c-item-title">
                              {p.projectName}{" "}
                              <span className="c-tag" data-tone="slate">
                                {p.scope}
                              </span>
                            </div>
                            <div className="c-item-sub">
                              Notas técnicas MCP:{" "}
                              {p.write
                                ? "Leitura e escrita"
                                : p.read
                                  ? "Somente leitura"
                                  : "Bloqueado (privado)"}
                            </div>
                          </div>
                          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                            <label className="c-sync" style={{ display: "flex", gap: 4, alignItems: "center", cursor: "pointer" }}>
                              <input
                                type="checkbox"
                                disabled={busyRow}
                                checked={p.read}
                                onChange={(e) =>
                                  void toggleProjectConsent(p, e.target.checked, p.write)
                                }
                              />
                              Ler
                            </label>
                            <label className="c-sync" style={{ display: "flex", gap: 4, alignItems: "center", cursor: "pointer" }}>
                              <input
                                type="checkbox"
                                disabled={busyRow || !p.read}
                                checked={p.write}
                                onChange={(e) =>
                                  void toggleProjectConsent(p, true, e.target.checked)
                                }
                              />
                              Escrever
                            </label>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="c-note">Nenhum projeto ativo cadastrado.</p>
                )}
              </div>
            </details>

            <details className="c-disclosure">
              <summary>
                <span>Trilha de alterações de credenciais e permissões</span>
                <span className="c-panel-sub">{q.data.history?.length ?? 0}</span>
              </summary>
              <div className="c-disclosure-body">
                {q.data.history?.length ? (
                  q.data.history.map((h) => (
                    <p key={h.id} className="c-sync">
                      {fmtDateTime(h.createdAt)} · {h.credentialId.slice(0, 8)} ·{" "}
                      {h.action}
                      {h.note ? ` · ${h.note}` : ""}
                    </p>
                  ))
                ) : (
                  <p className="c-note">Nenhuma alteração registrada.</p>
                )}
              </div>
            </details>

            <details className="c-disclosure">
              <summary>
                <span>Operações recentes</span>
                <span className="c-panel-sub">{q.data.operations.length}</span>
              </summary>
              <div className="c-disclosure-body">
                {q.data.operations.length ? (
                  q.data.operations.map((o, i) => (
                    <p key={o.operationId ?? i} className="c-sync">
                      {fmtDateTime(o.occurredAt)} · {o.scope} · {o.commandType} ·
                      persistida
                    </p>
                  ))
                ) : (
                  <p className="c-note">Nenhuma operação registrada.</p>
                )}
              </div>
            </details>
            <details className="c-disclosure">
              <summary>
                <span>Falhas recentes</span>
                <span className="c-panel-sub">{q.data.failures.length}</span>
              </summary>
              <div className="c-disclosure-body">
                {q.data.failures.length ? (
                  q.data.failures.map((o, i) => (
                    <p key={o.id ?? i} className="c-sync">
                      {fmtDateTime(o.occurredAt)} · {o.scope} · {o.commandType} ·{" "}
                      {o.code}
                    </p>
                  ))
                ) : (
                  <p className="c-note">Nenhuma falha registrada.</p>
                )}
              </div>
            </details>
            <p className="c-sync" style={{ marginTop: 12 }}>
              Arquivos financeiros e de calendário passam por prévia e
              confirmação. <Link href="/tarefas">Lotes de tarefas</Link>{" "}
              permitem simular, confirmar e desfazer campos que não receberam
              alterações posteriores.
            </p>
          </>
        )
      )}

      {/* Issue / Edit Permissions Modal */}
      <Modal
        open={editorMode !== null}
        title={
          editorMode === "issue"
            ? "Emitir nova credencial MCP"
            : `Editar permissões · ${editingCredential?.id.slice(0, 8) ?? ""}`
        }
        kicker="Controle do proprietário"
        onClose={() => !busy && setEditorMode(null)}
        footer={
          issuedTokenOnce ? (
            <button
              className="c-primary"
              onClick={() => {
                setIssuedTokenOnce(null);
                setEditorMode(null);
              }}
            >
              Concluir
            </button>
          ) : (
            <>
              <button
                className="c-secondary"
                disabled={busy}
                onClick={() => setEditorMode(null)}
              >
                Cancelar
              </button>
              <button
                className="c-primary"
                disabled={busy}
                onClick={() => void submitEditor()}
              >
                {busy
                  ? "Salvando…"
                  : editorMode === "issue"
                    ? "Emitir credencial"
                    : "Salvar permissões"}
              </button>
            </>
          )
        }
      >
        {issuedTokenOnce ? (
          <div>
            <p className="c-note">
              <KeyRound size={14} style={{ display: "inline", verticalAlign: "-2px" }} />{" "}
              Copie o token agora. Por segurança, apenas o hash fica salvo e este
              valor nunca poderá ser recuperado depois de fechar esta janela.
            </p>
            <div
              style={{
                display: "flex",
                gap: 8,
                alignItems: "center",
                marginTop: 10,
              }}
            >
              <input
                className="c-input"
                readOnly
                value={issuedTokenOnce}
                style={{ fontFamily: "monospace", fontSize: 12 }}
              />
              <button
                className="c-secondary c-sm"
                onClick={() => {
                  void navigator.clipboard?.writeText(issuedTokenOnce);
                  toast("Token copiado.");
                }}
              >
                <Copy size={13} /> Copiar
              </button>
            </div>
          </div>
        ) : (
          <div style={{ display: "grid", gap: 12, maxHeight: "65vh", overflowY: "auto", paddingRight: 4 }}>
            {profiles.length > 0 && (
              <Field label="Perfil rápido">
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {profiles.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className="c-secondary c-sm"
                      title={p.description}
                      onClick={() => applyProfile(p.id)}
                    >
                      {p.name}
                    </button>
                  ))}
                </div>
              </Field>
            )}

            <Field label="Âmbitos autorizados">
              <div style={{ display: "flex", gap: 14 }}>
                {(["pessoal", "profissional"] as const).map((sc) => (
                  <label
                    key={sc}
                    className="c-sync"
                    style={{ display: "flex", gap: 6, alignItems: "center", cursor: "pointer" }}
                  >
                    <input
                      type="checkbox"
                      checked={selectedScopes.includes(sc)}
                      onChange={() =>
                        setSelectedScopes((prev) => toggleValue(prev, sc))
                      }
                    />
                    {sc === "pessoal" ? "Pessoal" : "Profissional"}
                  </label>
                ))}
              </div>
            </Field>

            <Field label="Permissões por módulo e ação">
              <div style={{ display: "grid", gap: 8 }}>
                {MODULE_GRANT_GROUPS.map((group) => (
                  <div
                    key={group.module}
                    style={{
                      border: "1px solid var(--line)",
                      borderRadius: 8,
                      padding: "8px 10px",
                    }}
                  >
                    <div className="c-item-title" style={{ fontSize: 12, marginBottom: 6 }}>
                      {group.label}
                    </div>
                    <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                      {group.actions.map((act) => (
                        <label
                          key={act.value}
                          className="c-sync"
                          style={{ display: "flex", gap: 4, alignItems: "center", cursor: "pointer" }}
                        >
                          <input
                            type="checkbox"
                            checked={selectedGrants.includes(act.value)}
                            onChange={() =>
                              setSelectedGrants((prev) =>
                                toggleValue(prev, act.value),
                              )
                            }
                          />
                          {act.label}
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </Field>

            <Field label="Regras específicas por operação (opcional: op:id ou !op:id separados por vírgula)">
              <input
                className="c-input"
                value={customOverrides}
                onChange={(e) => setCustomOverrides(e.target.value)}
                placeholder="Ex.: op:tasks.treatment.queue, !op:tasks.delete"
              />
            </Field>

            {editorMode === "issue" ? (
              <Field label="Validade em dias (opcional, 1–3650)">
                <input
                  className="c-input"
                  type="number"
                  min={1}
                  max={3650}
                  value={expiresInDays}
                  onChange={(e) => setExpiresInDays(e.target.value)}
                />
              </Field>
            ) : (
              <Field label="Nota de auditoria (opcional)">
                <input
                  className="c-input"
                  value={editNote}
                  onChange={(e) => setEditNote(e.target.value)}
                  maxLength={300}
                  placeholder="Ex.: Reduzido para leitura no âmbito profissional"
                />
              </Field>
            )}

            {error && (
              <div role="alert" className="c-error">
                {error}
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Revoke Modal */}
      <Modal
        open={Boolean(revoke)}
        title="Revogar este acesso?"
        kicker="Governança de agentes"
        onClose={() => !busy && setRevoke(null)}
        footer={
          <>
            <button
              className="c-secondary"
              disabled={busy}
              onClick={() => setRevoke(null)}
            >
              Cancelar
            </button>
            <button
              className="c-primary"
              disabled={busy}
              onClick={() => void confirmRevoke()}
            >
              {busy ? "Revogando…" : "Confirmar revogação"}
            </button>
          </>
        }
      >
        <p className="c-note">
          Novas operações com esta credencial serão recusadas. Os registros já
          salvos permanecem.
        </p>
        <Field label="Motivo opcional">
          <input
            className="c-input"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={300}
          />
        </Field>
        {error && (
          <div role="alert" className="c-error">
            {error}
          </div>
        )}
      </Modal>
    </section>
  );
}
