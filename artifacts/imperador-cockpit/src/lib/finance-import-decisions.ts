import type {
  FinanceCommand,
  FinanceImportDecision,
  FinanceImportInput,
  FinanceImportPreview,
  Scope,
} from "@imperador/contracts";

export type FinanceImportDecisions = Record<
  number,
  FinanceImportDecision | undefined
>;

export function defaultFinanceImportDecisions(
  preview: FinanceImportPreview,
): FinanceImportDecisions {
  return Object.fromEntries(
    preview.lines.map((line) => [
      line.line,
      line.defaultAction &&
      line.defaultAction !== "reconcile" &&
      line.allowed.includes(line.defaultAction)
        ? { line: line.line, action: line.defaultAction, movementId: null }
        : undefined,
    ]),
  );
}

export function financeImportDecisionsComplete(
  preview: FinanceImportPreview,
  decisions: FinanceImportDecisions,
): boolean {
  return (
    preview.lines.length > 0 &&
    preview.lines.every((line) => {
      const decision = decisions[line.line];
      return (
        !!decision &&
        decision.line === line.line &&
        line.allowed.includes(decision.action) &&
        (decision.action === "reconcile"
          ? line.candidates.some(
              (candidate) =>
                candidate.origin === "manual" &&
                candidate.movementId !== null &&
                candidate.movementId === decision.movementId,
            )
          : decision.movementId === null)
      );
    })
  );
}

export function buildFinanceImportCommand(
  scope: Scope,
  input: FinanceImportInput,
  preview: FinanceImportPreview,
  decisions: FinanceImportDecisions,
): Extract<FinanceCommand, { type: "financeImport.confirm" }> {
  if (
    input.accountId !== preview.accountId ||
    !financeImportDecisionsComplete(preview, decisions)
  )
    throw new Error(
      "Revise a conta e as decisões de todas as linhas antes de confirmar.",
    );
  return {
    type: "financeImport.confirm",
    scope,
    ...input,
    previewToken: preview.previewToken,
    decisions: preview.lines.map((line) => decisions[line.line]!),
  };
}
