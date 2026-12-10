import type { Scope, WorkspaceState } from "@imperador/contracts";

/** Projeção somente leitura: conserva identidade e origem, sem criar um terceiro âmbito. */
export function generalRows<T>(
  personal: readonly T[],
  professional: readonly T[],
) {
  return (
    [
      ["pessoal", personal],
      ["profissional", professional],
    ] as const
  ).flatMap(([scope, items]) =>
    items.map((item) => ({ scope: scope as Scope, item })),
  );
}
export function generalCounts(
  personal: WorkspaceState,
  professional: WorkspaceState,
) {
  return generalRows([personal], [professional]).map(({ scope, item }) => ({
    scope,
    projects: item.projects.filter(
      (p) => !p.archivedAt && p.lifecycle !== "completed",
    ).length,
    tasks: item.tasks.filter(
      (t) => !t.archivedAt && !["completed", "cancelled"].includes(t.status),
    ).length,
    followups: item.followups.filter((f) => f.status === "active").length,
  }));
}
export const generalSections: Record<string, string> = {
  "/": "inicio",
  "/projetos": "projetos",
  "/tarefas": "tarefas",
  "/tratamento": "tratamento",
  "/calendario": "calendario",
  "/estudos": "estudos",
  "/financeiro": "financeiro",
  "/foco": "foco",
  "/avisos": "avisos",
};
export const generalNavigation = (path: string) =>
  generalSections[path] ? `/geral?view=${generalSections[path]}` : path;
