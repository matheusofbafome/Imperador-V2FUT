function pad2(value: number) {
  return String(value).padStart(2, '0');
}

export function isValidIsoYearMonth(ym: string): boolean {
  if (!/^\d{4}-\d{2}$/.test(ym)) return false;

  const month = Number(ym.slice(5, 7));
  return month >= 1 && month <= 12;
}

export function parseIsoLocalDate(iso: string): Date | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return undefined;

  const [year, month, day] = iso.split('-').map(Number);
  if (month < 1 || month > 12 || day < 1 || day > 31) return undefined;

  const date = new Date(0);
  date.setHours(0, 0, 0, 0);
  date.setFullYear(year, month - 1, day);

  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return undefined;
  }

  return date;
}

export function formatLocalDateAsIso(date: Date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}
