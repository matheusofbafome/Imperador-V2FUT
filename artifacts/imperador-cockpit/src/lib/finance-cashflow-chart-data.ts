export interface FinanceCashflowChartSource {
  accountName: string;
  realizedInCents: number;
  realizedOutCents: number;
}

export interface FinanceCashflowChartDatum {
  name: string;
  realizedIn: number;
  realizedOut: number;
}

export function buildFinanceCashflowChartData(
  accounts: FinanceCashflowChartSource[],
): FinanceCashflowChartDatum[] {
  return accounts.map((account) => ({
    name: account.accountName,
    realizedIn: Number((account.realizedInCents / 100).toFixed(2)),
    realizedOut: Number((account.realizedOutCents / 100).toFixed(2)),
  }));
}
