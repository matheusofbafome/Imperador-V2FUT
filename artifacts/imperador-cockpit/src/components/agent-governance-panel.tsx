import { useState } from "react";
import { Link } from "wouter";
import { ShieldCheck } from "lucide-react";
import { useV1, useV1Query } from "@/lib/v1-context";
import { fmtDateTime, postJson } from "@/lib/v1-api";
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
interface Governance {
  credentials: Credential[];
  operations: Operation[];
  failures: Operation[];
  legacyTokenConfigured: boolean;
  channels: { name: string; protocol: string; mode: string }[];
}

export function AgentGovernancePanel() {
  const { session, toast } = useV1();
  const q = useV1Query<Governance>("/api/agents/governance");
  const [revoke, setRevoke] = useState<Credential | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const confirm = async () => {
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
  return (
    <section className="c-card c-pad c-section">
      <div className="c-panel-title">
        <div className="c-panel-heading">
          <ShieldCheck size={14} color="var(--mint)" />
          <h3>Agentes e integrações</h3>
        </div>
        <span className="c-panel-sub">
          {q.data ? `${q.data.credentials.length} credencial(is)` : "Governança"}
        </span>
      </div>
      <p className="c-note">
        Permissões, atividade e falhas dos acessos autorizados. Nenhuma fonte
        externa é espelhada automaticamente.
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
                desativado; reconecte pela autorização OAuth abaixo.
              </div>
            )}
            {!q.data.credentials.length ? (
              <Empty
                icon={<ShieldCheck size={18} />}
                title="Nenhuma credencial registrada"
              >
                Uma nova conexão exige sua autorização e permissões explícitas.
              </Empty>
            ) : (
              <div className="c-list">
                {q.data.credentials.map((c) => (
                  <div key={c.id} className="c-item">
                    <div className="c-item-main">
                      <div className="c-item-title">
                        Acesso {c.id.slice(0, 8)}{" "}
                        <span
                          className="c-tag"
                          data-tone={
                            c.revokedAt
                              ? "rose"
                              : c.expiresAt && Date.parse(c.expiresAt) <= Date.now()
                                ? "gold"
                                : "mint"
                          }
                        >
                          {c.revokedAt
                            ? "Revogado"
                            : c.expiresAt && Date.parse(c.expiresAt) <= Date.now()
                              ? "Expirado"
                              : "Ativo"}
                        </span>
                      </div>
                      <div className="c-item-sub">
                        Âmbitos: {c.scopes.join(", ")} · Permissões:{" "}
                        {c.grants.join(", ")}
                      </div>
                      <div className="c-item-sub">
                        Último uso: {fmtDateTime(c.lastUsedAt)} · Expiração:{" "}
                        {fmtDateTime(c.expiresAt)}
                        {c.revokedReason ? ` · ${c.revokedReason}` : ""}
                      </div>
                    </div>
                    {!c.revokedAt && (
                      <button
                        className="c-secondary c-sm"
                        onClick={() => {
                          setError("");
                          setReason("");
                          setRevoke(c);
                        }}
                      >
                        Revogar acesso
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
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
              onClick={() => void confirm()}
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
