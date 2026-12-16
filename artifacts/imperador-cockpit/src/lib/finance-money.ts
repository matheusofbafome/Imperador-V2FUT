import {
  formatCents,
  parseMoneyText,
} from "@imperador/domain/src/finance";
import type { FinanceCurrency } from "@imperador/contracts";
export { financeCurrencies, formatCents as formatFinanceMoney } from "@imperador/domain/src/finance";

export function formatBalanceWithAccounts(
  cents: number,
  currency: FinanceCurrency,
  activeAccountCount: number,
): string {
  return activeAccountCount > 0 ? formatCents(cents, currency) : "Sem contas";
}

export function readFinanceMoney(
  text: string,
  signed = false,
): { cents: number | null; error: string | null } {
  try {
    return { cents: parseMoneyText(text, { signed }), error: null };
  } catch (error) {
    return {
      cents: null,
      error:
        error instanceof Error
          ? error.message
          : "Informe um valor monetário válido.",
    };
  }
}

/** Editing keeps integer cents intact, including negative opening balances. */
export function financeMoneyInput(cents: number): string {
  const absolute = Math.abs(cents);
  return `${cents < 0 ? "-" : ""}${Math.floor(absolute / 100)},${String(absolute % 100).padStart(2, "0")}`;
}
