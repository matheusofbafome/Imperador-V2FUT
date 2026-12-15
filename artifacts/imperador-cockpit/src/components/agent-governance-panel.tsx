import { useState } from "react";
import { Link } from "wouter";
import {
  ChevronDown,
  Copy,
  KeyRound,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react";
import { Alert, AlertDescription } from "@workspace/imperador-design-system/components/ui/alert";
import { Button } from "@workspace/imperador-design-system/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@workspace/imperador-design-system/components/ui/card";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@workspace/imperador-design-system/components/ui/collapsible";
import { Input } from "@workspace/imperador-design-system/components/ui/input";
import { cn } from "@workspace/imperador-design-system/lib/utils";
import type { AgentPermissionProfile, Scope } from "@imperador/contracts";
import { useV1, useV1Query } from "@/lib/v1-context";
import { fmtCount, fmtDateTime, patchJson, postCommand, postJson } from "@/lib/v1-api";
import { Checkbox, Empty, ErrorState, Field, Modal, Skeleton, ToneBadge } from "./kit";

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

function DisclosureSection({
  title,
  count,
  children,
}: {
  title: string;
  count: number;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="border-t border-border pt-3">
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className="flex w-full items-center justify-between gap-2 py-1 text-left text-xs font-semibold text-foreground hover:text-primary"
        >
          <span>{title}</span>
          <span className="flex items-center gap-2">
            <span className="font-mono text-label tabular-nums text-muted-foreground">
              {count}
            </span>
            <ChevronDown
              className={cn(
                "h-3.5 w-3.5 text-muted-foreground transition-transform",
                open && "rotate-180",
              )}
            />
          </span>
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-2.5 grid gap-2">{children}</CollapsibleContent>
    </Collapsible>
  );
}

export function AgentGovernancePanel() {
  const { session, toast } = useV1();
  const q = useV1Query<Governance>("/api/agents/governance");

  const [revoke, setRevoke] = useState<Credential | null>(null);
  const [reason, setReason] = useState("");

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
      toast(
        e instanceof Error
          ? e.message
          : "Não foi possível atualizar o consentimento do projeto.",
      );
    } finally {
      setProjectBusy(null);
    }
  };

  return (
    <Card className="min-w-0 border-border bg-card">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0 pb-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 shrink-0 text-chart-2" />
          <CardTitle className="text-sm font-semibold text-foreground">
            Agentes e permissões MCP
          </CardTitle>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ToneBadge tone="neutral">
            {q.data ? `${q.data.credentials.length} credencial(is)` : "Governança"}
          </ToneBadge>
          <Button type="button" variant="outline" size="sm" className="h-8" onClick={openIssueModal}>
            <Plus className="h-3.5 w-3.5" />
            Nova credencial
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-4 pt-0">
        <p className="text-xs leading-relaxed text-muted-foreground">
          Controle granular por credencial, âmbito, módulo e operação. Segredos nunca são
          reexibidos e nenhum agente pode ampliar as próprias permissões ou consentimentos de
          projeto.
        </p>

        {q.isLoading ? (
          <Skeleton rows={3} />
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        ) : (
          q.data && (
            <div className="space-y-4">
              {q.data.channels.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {q.data.channels.map((c) => (
                    <ToneBadge key={c.name} tone="neutral">
                      {c.name} · {c.protocol} · {c.mode}
                    </ToneBadge>
                  ))}
                </div>
              ) : null}

              {q.data.legacyTokenConfigured ? (
                <Alert variant="destructive" role="status">
                  <AlertDescription className="text-xs">
                    Existe configuração antiga de token de ambiente. Esse método foi desativado;
                    reconecte pela autorização OAuth ou credencial revogável abaixo.
                  </AlertDescription>
                </Alert>
              ) : null}

              {!q.data.credentials.length ? (
                <Empty
                  icon={<ShieldCheck className="h-4 w-4" />}
                  title="Nenhuma credencial registrada"
                >
                  Emita uma credencial com perfil explícito ou conecte via OAuth.
                </Empty>
              ) : (
                <div className="grid gap-2.5">
                  {q.data.credentials.map((c) => {
                    const expired = Boolean(
                      c.expiresAt && Date.parse(c.expiresAt) <= Date.now(),
                    );
                    const active = !c.revokedAt && !expired;
                    return (
                      <div
                        key={c.id}
                        className="flex flex-col gap-3 rounded-lg border border-border bg-muted/30 px-3.5 py-3 sm:flex-row sm:items-start sm:justify-between"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-foreground">
                            <span className="font-mono">Acesso {c.id.slice(0, 8)}</span>
                            <ToneBadge
                              tone={c.revokedAt ? "rose" : expired ? "gold" : "mint"}
                            >
                              {c.revokedAt ? "Revogado" : expired ? "Expirado" : "Ativo"}
                            </ToneBadge>
                          </div>
                          <p className="text-xs text-muted-foreground break-words">
                            Âmbitos: {c.scopes.join(", ")} · {fmtCount(c.grants.length, "permissão", "permissões")}:{" "}
                            <span className="font-mono text-label">
                              {c.grants.slice(0, 6).join(", ")}
                              {c.grants.length > 6 ? ` +${c.grants.length - 6}` : ""}
                            </span>
                          </p>
                          <p className="font-mono text-label text-muted-foreground break-words">
                            Último uso: {fmtDateTime(c.lastUsedAt)} · Expiração:{" "}
                            {fmtDateTime(c.expiresAt)}
                            {c.revokedReason ? ` · ${c.revokedReason}` : ""}
                          </p>
                        </div>

                        {!c.revokedAt ? (
                          <div className="flex shrink-0 flex-wrap gap-2">
                            {active ? (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-8"
                                onClick={() => openEditModal(c)}
                              >
                                <SlidersHorizontal className="h-3.5 w-3.5" />
                                Permissões
                              </Button>
                            ) : null}
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-8 text-destructive hover:text-destructive"
                              onClick={() => {
                                setError("");
                                setReason("");
                                setRevoke(c);
                              }}
                            >
                              Revogar
                            </Button>
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}

              <DisclosureSection
                title="Consentimento técnico MCP por projeto"
                count={q.data.projectAccess?.length ?? 0}
              >
                {q.data.projectAccess?.length ? (
                  <div className="grid gap-2">
                    {q.data.projectAccess.map((p) => {
                      const busyRow = projectBusy === p.projectId;
                      return (
                        <div
                          key={p.projectId}
                          className="flex flex-col gap-2 rounded-lg border border-border bg-muted/30 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-foreground">
                              <span className="break-words">{p.projectName}</span>
                              <ToneBadge tone="neutral">{p.scope}</ToneBadge>
                            </div>
                            <p className="text-xs text-muted-foreground">
                              Notas técnicas MCP:{" "}
                              {p.write
                                ? "Leitura e escrita"
                                : p.read
                                  ? "Somente leitura"
                                  : "Bloqueado (privado)"}
                            </p>
                          </div>
                          <div className="flex shrink-0 flex-wrap items-center gap-4">
                            <Checkbox
                              checked={p.read}
                              disabled={busyRow}
                              onChange={(checked) =>
                                void toggleProjectConsent(p, checked, p.write)
                              }
                              label="Ler"
                            />
                            <Checkbox
                              checked={p.write}
                              disabled={busyRow || !p.read}
                              onChange={(checked) =>
                                void toggleProjectConsent(p, true, checked)
                              }
                              label="Escrever"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">Nenhum projeto ativo cadastrado.</p>
                )}
              </DisclosureSection>

              <DisclosureSection
                title="Trilha de alterações de credenciais e permissões"
                count={q.data.history?.length ?? 0}
              >
                {q.data.history?.length ? (
                  q.data.history.map((h) => (
                    <p
                      key={h.id}
                      className="font-mono text-label leading-relaxed text-muted-foreground break-words"
                    >
                      {fmtDateTime(h.createdAt)} · {h.credentialId.slice(0, 8)} · {h.action}
                      {h.note ? ` · ${h.note}` : ""}
                    </p>
                  ))
                ) : (
                  <p className="text-xs text-muted-foreground">Nenhuma alteração registrada.</p>
                )}
              </DisclosureSection>

              <DisclosureSection
                title="Operações recentes"
                count={q.data.operations.length}
              >
                {q.data.operations.length ? (
                  q.data.operations.map((o, i) => (
                    <p
                      key={o.operationId ?? i}
                      className="font-mono text-label leading-relaxed text-muted-foreground break-words"
                    >
                      {fmtDateTime(o.occurredAt)} · {o.scope} · {o.commandType} · persistida
                    </p>
                  ))
                ) : (
                  <p className="text-xs text-muted-foreground">Nenhuma operação registrada.</p>
                )}
              </DisclosureSection>

              <DisclosureSection
                title="Falhas recentes"
                count={q.data.failures.length}
              >
                {q.data.failures.length ? (
                  q.data.failures.map((o, i) => (
                    <p
                      key={o.id ?? i}
                      className="font-mono text-label leading-relaxed text-muted-foreground break-words"
                    >
                      {fmtDateTime(o.occurredAt)} · {o.scope} · {o.commandType} · {o.code}
                    </p>
                  ))
                ) : (
                  <p className="text-xs text-muted-foreground">Nenhuma falha registrada.</p>
                )}
              </DisclosureSection>

              <p className="border-t border-border pt-3 text-xs leading-relaxed text-muted-foreground">
                Arquivos financeiros e de calendário passam por prévia e confirmação.{" "}
                <Link href="/tarefas" className="font-medium text-primary underline underline-offset-4">
                  Lotes de tarefas
                </Link>{" "}
                permitem simular, confirmar e desfazer campos que não receberam alterações
                posteriores.
              </p>
            </div>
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
              <Button
                type="button"
                onClick={() => {
                  setIssuedTokenOnce(null);
                  setEditorMode(null);
                }}
              >
                Concluir
              </Button>
            ) : (
              <>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => setEditorMode(null)}
                >
                  Cancelar
                </Button>
                <Button
                  type="button"
                  disabled={busy}
                  onClick={() => void submitEditor()}
                >
                  {busy
                    ? "Salvando…"
                    : editorMode === "issue"
                      ? "Emitir credencial"
                      : "Salvar permissões"}
                </Button>
              </>
            )
          }
        >
          {issuedTokenOnce ? (
            <div className="space-y-3">
              <p className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
                <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-chart-2" />
                <span>
                  Copie o token agora. Por segurança, apenas o hash fica salvo e este valor nunca
                  poderá ser recuperado depois de fechar esta janela.
                </span>
              </p>
              <div className="flex items-center gap-2">
                <Input
                  className="min-w-0 flex-1 font-mono text-xs"
                  readOnly
                  value={issuedTokenOnce}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-9 shrink-0"
                  onClick={() => {
                    void navigator.clipboard?.writeText(issuedTokenOnce);
                    toast("Token copiado.");
                  }}
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copiar
                </Button>
              </div>
            </div>
          ) : (
            <div className="grid gap-4">
              {profiles.length > 0 ? (
                <Field label="Perfil rápido">
                  <div className="flex flex-wrap gap-1.5">
                    {profiles.map((p) => (
                      <Button
                        key={p.id}
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 text-xs"
                        title={p.description}
                        onClick={() => applyProfile(p.id)}
                      >
                        {p.name}
                      </Button>
                    ))}
                  </div>
                </Field>
              ) : null}

              <div className="space-y-2">
                <div className="font-mono text-label font-medium uppercase tracking-label text-muted-foreground">
                  Âmbitos autorizados
                </div>
                <div className="flex flex-wrap gap-4">
                  {(["pessoal", "profissional"] as const).map((sc) => (
                    <Checkbox
                      key={sc}
                      checked={selectedScopes.includes(sc)}
                      onChange={() =>
                        setSelectedScopes((prev) => toggleValue(prev, sc))
                      }
                      label={sc === "pessoal" ? "Pessoal" : "Profissional"}
                    />
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <div className="font-mono text-label font-medium uppercase tracking-label text-muted-foreground">
                  Permissões por módulo e ação
                </div>
                <div className="grid gap-2">
                  {MODULE_GRANT_GROUPS.map((group) => (
                    <div
                      key={group.module}
                      className="rounded-lg border border-border bg-muted/30 p-3"
                    >
                      <div className="mb-2 text-xs font-semibold text-foreground">
                        {group.label}
                      </div>
                      <div className="flex flex-wrap gap-x-4 gap-y-2">
                        {group.actions.map((act) => (
                          <Checkbox
                            key={act.value}
                            checked={selectedGrants.includes(act.value)}
                            onChange={() =>
                              setSelectedGrants((prev) =>
                                toggleValue(prev, act.value),
                              )
                            }
                            label={act.label}
                          />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <Field label="Regras específicas por operação (opcional: op:id ou !op:id separados por vírgula)">
                <Input
                  value={customOverrides}
                  onChange={(e) => setCustomOverrides(e.target.value)}
                  placeholder="Ex.: op:tasks.treatment.queue, !op:tasks.delete"
                />
              </Field>

              {editorMode === "issue" ? (
                <Field label="Validade em dias (opcional, 1–3650)">
                  <Input
                    type="number"
                    min={1}
                    max={3650}
                    value={expiresInDays}
                    onChange={(e) => setExpiresInDays(e.target.value)}
                  />
                </Field>
              ) : (
                <Field label="Nota de auditoria (opcional)">
                  <Input
                    value={editNote}
                    onChange={(e) => setEditNote(e.target.value)}
                    maxLength={300}
                    placeholder="Ex.: Reduzido para leitura no âmbito profissional"
                  />
                </Field>
              )}

              {error ? (
                <Alert variant="destructive" role="alert">
                  <AlertDescription className="text-xs">{error}</AlertDescription>
                </Alert>
              ) : null}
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
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => setRevoke(null)}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={busy}
                onClick={() => void confirmRevoke()}
              >
                {busy ? "Revogando…" : "Confirmar revogação"}
              </Button>
            </>
          }
        >
          <p className="text-xs leading-relaxed text-muted-foreground">
            Novas operações com esta credencial serão recusadas. Os registros já salvos permanecem.
          </p>
          <Field label="Motivo opcional">
            <Input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={300}
            />
          </Field>
          {error ? (
            <Alert variant="destructive" role="alert">
              <AlertDescription className="text-xs">{error}</AlertDescription>
            </Alert>
          ) : null}
        </Modal>
      </CardContent>
    </Card>
  );
}
