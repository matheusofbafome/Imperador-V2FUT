import assert from 'node:assert/strict';
import { it } from 'node:test';
import {
  formatLocalDateAsIso,
  isValidIsoYearMonth,
  parseIsoLocalDate,
} from './date-picker-date';

it('accepts only strict YYYY-MM values with months 01 through 12', () => {
  for (const value of ['2026-01', '2026-12']) {
    assert.equal(isValidIsoYearMonth(value), true, value);
  }

  for (const value of [
    '',
    '2026-2',
    '26-02',
    '2026/02',
    '2026-02-01',
    '2026-00',
    '2026-13',
    '2026-99',
  ]) {
    assert.equal(isValidIsoYearMonth(value), false, value);
  }
});

it('parses valid ISO dates as local calendar dates', () => {
  const date = parseIsoLocalDate('2026-12-14');

  assert.ok(date);
  assert.equal(date.getFullYear(), 2026);
  assert.equal(date.getMonth(), 11);
  assert.equal(date.getDate(), 14);
  assert.equal(date.getHours(), 0);
});

it('rejects values that are not strict YYYY-MM-DD dates', () => {
  for (const value of ['2026-2-04', '04/02/2026', '2026-02-04T00:00:00Z', '']) {
    assert.equal(parseIsoLocalDate(value), undefined, value);
  }
});

it('rejects impossible days and months', () => {
  for (const value of ['2023-02-29', '2024-04-31', '2024-00-10', '2024-01-00']) {
    assert.equal(parseIsoLocalDate(value), undefined, value);
  }
});

it('accepts February 29 in leap years and rejects it in common years', () => {
  assert.equal(parseIsoLocalDate('2024-02-29')?.getDate(), 29);
  assert.equal(parseIsoLocalDate('2000-02-29')?.getDate(), 29);
  assert.equal(parseIsoLocalDate('0096-02-29')?.getFullYear(), 96);
  assert.equal(parseIsoLocalDate('1900-02-29'), undefined);
  assert.equal(parseIsoLocalDate('2023-02-29'), undefined);
});

it('formats a selected local date as YYYY-MM-DD without a UTC day shift', () => {
  const selectedDate = new Date(2026, 11, 14, 23, 30);

  assert.equal(formatLocalDateAsIso(selectedDate), '2026-12-14');
});

it('round-trips a local date without changing its calendar day', () => {
  const isoDate = '2026-12-14';
  const parsedDate = parseIsoLocalDate(isoDate);

  assert.ok(parsedDate);
  assert.equal(formatLocalDateAsIso(parsedDate), isoDate);
});

