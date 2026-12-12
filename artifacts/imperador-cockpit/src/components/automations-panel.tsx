import { useState } from "react";
import { ChevronDown, Plus, Zap } from "lucide-react";
import { Alert, AlertDescription } from "@workspace/imperador-design-system/components/ui/alert";
import { Button } from "@workspace/imperador-design-system/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@workspace/imperador-design-system/components/ui/card";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@workspace/imperador-design-system/components/ui/collapsible";
import { Input } from "@workspace/imperador-design-system/components/ui/input";
import { Textarea } from "@workspace/imperador-design-system/components/ui/textarea";
import { cn } from "@workspace/imperador-design-system/lib/utils";
import type {
  AutomationDefinition,
  AutomationPreview,
  AutomationRule,
  AutomationRun,
} from "@imperador/contracts";
import { useV1, useV1Query } from "@/lib/v1-context";
import { fmtDateTime } from "@/lib/v1-api";
import { DarkSelect, Empty, ErrorState, Field, Modal, Skeleton, ToneBadge } from "./kit";

const blank: AutomationDefinition = {
  name: "",
  description: "",
  trigger: "task_overdue",
  action: "notice",
  delayDays: 0,
  minimumPriority: "any",
  dailyLimit: 5,
};
const triggers = [
  { value: "task_overdue", label: "Tarefa com prazo vencido" },
  { value: "task_waiting", label: "Tarefa aguardando retorno" },
  { value: "finance_due", label: "Obrigação com saldo pendente" },
  { value: "study_review", label: "Revisão de estudo devida" },
];
const actions = [
  { value: "notice", label: "Gerar aviso" },
  { value: "suggest_checkin", label: "Sugerir acompanhamento" },
  { value: "suggest_replan", label: "Sugerir replanejamento" },
  { value: "suggest_study", label: "Sugerir revisão de estudo" },
];

function Disclosure({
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
            <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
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
      <CollapsibleContent className="mt-2.5 grid gap-1.5">{children}</CollapsibleContent>
    </Collapsible>
  );
}

export function AutomationsPanel() {
  const { scope, run, post, pending } = useV1();
  const q = useV1Query<{
    rules: AutomationRule[];
    history: AutomationRun[];
    failures: {
      id: string;
      ruleId: string;
      code: string;
      occurredAt: string;
    }[];
  }>(`/api/v1/automations?scope=${scope}`);
  const [editing, setEditing] = useState<AutomationRule | null | undefined>();
  const [form, setForm] = useState(blank);
  const [preview, setPreview] = useState<AutomationPreview | null>(null);
  const [activation, setActivation] = useState<AutomationRule | null>(null);
  const [error, setError] = useState("");
  const onError = (e: unknown) =>
    setError(
      e instanceof Error
        ? e.message
        : "Não foi possível concluir. Seus dados foram preservados.",
    );

  const edit = (rule: AutomationRule | null) => {
    setError("");
    setEditing(rule);
    setForm(
      rule
        ? {
            name: rule.name,
            description: rule.description,
            trigger: rule.trigger,
            action: rule.action,
            delayDays: rule.delayDays,
            minimumPriority: rule.minimumPriority,
            dailyLimit: rule.dailyLimit,
          }
        : blank,
    );
  };

  const save = async () => {
    setError("");
    const result = await run(
      {
        type: "automation.save",
        scope,
        id: editing?.id ?? null,
        expectedVersion: editing?.version ?? 0,
        definition: form,
      },
      "Regra salva em pausa. Revise e ative quando desejar.",
      { onError },
    );
    if (result) setEditing(undefined);
  };

  const simulate = async (rule: AutomationRule) => {
    setError("");
    const p = await post<AutomationPreview>(
      `/api/v1/automations/${rule.id}/preview?scope=${rule.scope}`,
      {},
      undefined,
      { onError },
    );
    if (p) setPreview(p);
  };

  return (
    <Card className="min-w-0 border-border bg-card">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0 pb-3">
        <div className="flex items-center gap-2">
          <Zap className="h-4 w-4 shrink-0 text-chart-3" />
          <CardTitle className="text-sm font-semibold text-foreground">
            Automações internas
          </CardTitle>
        </div>
        <Button type="button" variant="outline" size="sm" className="h-8" onClick={() => edit(null)}>
          <Plus className="h-3.5 w-3.5" />
          Nova regra
        </Button>
      </CardHeader>

      <CardContent className="space-y-4 pt-0">
        <p className="text-xs leading-relaxed text-muted-foreground">
          Regras geram avisos e sugestões. Ativação vale para novas ocorrências; situações
          anteriores só geram avisos após simulação e confirmação.
        </p>

        {error && editing === undefined && !preview && !activation ? (
          <Alert variant="destructive" role="alert">
            <AlertDescription className="text-xs">{error}</AlertDescription>
          </Alert>
        ) : null}

        {q.isLoading ? (
          <Skeleton rows={2} />
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        ) : !q.data?.rules.length ? (
          <Empty icon={<Zap className="h-4 w-4" />} title="Nenhuma regra configurada">
            Comece com uma regra em pausa e confira a simulação.
          </Empty>
        ) : (
          <div className="grid gap-2.5">
            {q.data.rules.map((rule) => (
              <div
                key={rule.id}
                className="flex flex-col gap-3 rounded-lg border border-border bg-muted/30 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-foreground">
                    <span className="break-words">{rule.name}</span>
                    <ToneBadge tone={rule.enabled ? "mint" : "gold"}>
                      {rule.enabled ? "Ativa" : "Pausada"}
                    </ToneBadge>
                  </div>
                  <p className="text-xs text-muted-foreground break-words">
                    {triggers.find((t) => t.value === rule.trigger)?.label} →{" "}
                    {actions.find((a) => a.value === rule.action)?.label} · até {rule.dailyLimit}{" "}
                    por dia
                  </p>
                </div>

                <div className="flex shrink-0 flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8"
                    disabled={pending}
                    onClick={() => edit(rule)}
                  >
                    Editar
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8"
                    disabled={pending}
                    onClick={() => void simulate(rule)}
                  >
                    Simular
                  </Button>
                  <Button
                    type="button"
                    variant={rule.enabled ? "outline" : "default"}
                    size="sm"
                    className="h-8"
                    disabled={pending}
                    onClick={() =>
                      rule.enabled
                        ? void run(
                            {
                              type: "automation.setEnabled",
                              scope: rule.scope,
                              id: rule.id,
                              expectedVersion: rule.version,
                              enabled: false,
                              confirmed: false,
                            },
                            "Regra pausada.",
                            { onError },
                          )
                        : (setError(""), setActivation(rule))
                    }
                  >
                    {rule.enabled ? "Pausar" : "Ativar"}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}

        <Disclosure title="Histórico de execuções" count={q.data?.history.length ?? 0}>
          {q.data?.history.length ? (
            q.data.history.map((r) => (
              <p
                key={r.id}
                className="font-mono text-[11px] leading-relaxed text-muted-foreground break-words"
              >
                {fmtDateTime(r.occurredAt)} ·{" "}
                {q.data?.rules.find((x) => x.id === r.ruleId)?.name ?? "Regra"} ·{" "}
                {r.mode === "scheduled" ? "Agendada" : "Confirmada pelo proprietário"} · aviso
                salvo
              </p>
            ))
          ) : (
            <p className="text-xs text-muted-foreground">Nenhuma execução registrada.</p>
          )}
        </Disclosure>

        <Disclosure title="Falhas recentes" count={q.data?.failures?.length ?? 0}>
          {q.data?.failures?.length ? (
            q.data.failures.map((f) => (
              <p
                key={f.id}
                className="font-mono text-[11px] leading-relaxed text-muted-foreground break-words"
              >
                {fmtDateTime(f.occurredAt)} ·{" "}
                {q.data?.rules.find((r) => r.id === f.ruleId)?.name ?? "Regra"} · {f.code}
              </p>
            ))
          ) : (
            <p className="text-xs text-muted-foreground">Nenhuma falha registrada.</p>
          )}
        </Disclosure>

        <Modal
          open={editing !== undefined}
          title={editing ? "Editar regra" : "Nova regra"}
          onClose={() => !pending && setEditing(undefined)}
          footer={
            <Button
              type="button"
              disabled={pending || !form.name.trim()}
              onClick={() => void save()}
            >
              Salvar em pausa
            </Button>
          }
        >
          {error ? (
            <Alert variant="destructive" role="alert">
              <AlertDescription className="text-xs">{error}</AlertDescription>
            </Alert>
          ) : null}

          <Field label="Nome">
            <Input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              maxLength={120}
            />
          </Field>

          <Field label="Descrição">
            <Textarea
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              rows={3}
            />
          </Field>

          <Field label="Gatilho">
            <DarkSelect
              value={form.trigger}
              options={triggers.filter(
                (t) => scope === "pessoal" || t.value !== "study_review",
              )}
              onChange={(v) =>
                setForm({
                  ...form,
                  trigger: v as AutomationDefinition["trigger"],
                  action: "notice",
                  minimumPriority: "any",
                })
              }
            />
          </Field>

          <Field label="Ação permitida">
            <DarkSelect
              value={form.action}
              options={actions.filter(
                (a) =>
                  a.value === "notice" ||
                  (form.trigger.startsWith("task_") &&
                    ["suggest_checkin", "suggest_replan"].includes(a.value)) ||
                  (form.trigger === "study_review" && a.value === "suggest_study"),
              )}
              onChange={(v) =>
                setForm({ ...form, action: v as AutomationDefinition["action"] })
              }
            />
          </Field>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Dias de espera">
              <Input
                type="number"
                min={0}
                max={30}
                value={form.delayDays}
                onChange={(e) =>
                  setForm({ ...form, delayDays: Number(e.target.value) })
                }
              />
            </Field>
            <Field label="Máximo de avisos por dia">
              <Input
                type="number"
                min={1}
                max={20}
                value={form.dailyLimit}
                onChange={(e) =>
                  setForm({ ...form, dailyLimit: Number(e.target.value) })
                }
              />
            </Field>
          </div>

          {form.trigger.startsWith("task_") ? (
            <Field label="Prioridade de tarefas">
              <DarkSelect
                value={form.minimumPriority}
                options={[
                  { value: "any", label: "Qualquer" },
                  { value: "high", label: "Somente alta ou urgente" },
                ]}
                onChange={(v) =>
                  setForm({ ...form, minimumPriority: v as "any" | "high" })
                }
              />
            </Field>
          ) : null}
        </Modal>

        <Modal
          open={Boolean(activation)}
          title="Autorizar geração de avisos"
          onClose={() => !pending && setActivation(null)}
          footer={
            <Button
              type="button"
              disabled={pending}
              onClick={async () => {
                if (!activation) return;
                const r = await run(
                  {
                    type: "automation.setEnabled",
                    scope: activation.scope,
                    id: activation.id,
                    expectedVersion: activation.version,
                    enabled: true,
                    confirmed: true,
                  },
                  "Regra ativada para novas ocorrências.",
                  { onError },
                );
                if (r) setActivation(null);
              }}
            >
              Confirmar ativação
            </Button>
          }
        >
          <p className="text-xs leading-relaxed text-muted-foreground">
            <strong className="text-foreground">{activation?.name}</strong>: até{" "}
            {activation?.dailyLimit} avisos por dia, na interface, respeitando a janela de silêncio.
            A regra não conclui tarefas, altera prazos ou realiza pagamentos. Você pode pausá-la a
            qualquer momento.
          </p>
          {error ? (
            <Alert variant="destructive" role="alert">
              <AlertDescription className="text-xs">{error}</AlertDescription>
            </Alert>
          ) : null}
        </Modal>

        <Modal
          open={Boolean(preview)}
          title="Simulação da regra"
          onClose={() => !pending && setPreview(null)}
          footer={
            <Button
              type="button"
              disabled={pending || !preview?.candidates.length}
              onClick={async () => {
                if (!preview) return;
                const r = await run(
                  {
                    type: "automation.run",
                    scope: preview.rule.scope,
                    id: preview.rule.id,
                    expectedVersion: preview.rule.version,
                    fingerprint: preview.fingerprint,
                    confirmed: true,
                  },
                  "Avisos gerados conforme a simulação.",
                  { onError },
                );
                if (r) setPreview(null);
              }}
            >
              Confirmar estes avisos
            </Button>
          }
        >
          {error ? (
            <Alert variant="destructive" role="alert">
              <AlertDescription className="text-xs">{error}</AlertDescription>
            </Alert>
          ) : null}
          <p className="text-xs leading-relaxed text-muted-foreground">
            {preview?.total ?? 0} situações encontradas; {preview?.candidates.length ?? 0} cabem no
            limite restante de hoje. Confirmar inclui situações anteriores à ativação.
          </p>
          <div className="grid gap-2">
            {preview?.candidates.map((c) => (
              <div
                key={c.sourceKey}
                className="rounded-lg border border-border bg-muted/30 px-3.5 py-2.5"
              >
                <strong className="block text-xs font-semibold text-foreground break-words">
                  {c.title}
                </strong>
                <p className="mt-0.5 text-xs text-muted-foreground break-words">{c.reason}</p>
              </div>
            ))}
          </div>
        </Modal>
      </CardContent>
    </Card>
  );
}
