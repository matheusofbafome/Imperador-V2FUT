import test from 'node:test';
import assert from 'node:assert/strict';
import { createFsrsState, advanceFsrsState, fsrsPlannedDate, previewFsrsIntervals } from '../apps/api/src/studies-fsrs';

test('FSRS mantém parâmetros, identidade e resultado reproduzível após serialização', async () => {
  const first = await createFsrsState(new Date('2026-12-03T10:00:00Z'));
  const copy = JSON.parse(JSON.stringify(first));
  const a = await advanceFsrsState(first, 3, new Date('2026-12-03T10:01:00Z'));
  const b = await advanceFsrsState(copy, 3, new Date('2026-12-03T10:01:00Z'));
  assert.deepEqual(a, b);
  assert.equal(first.lastReviewAt, null);
  assert.equal(a.state.card.cardId, first.card.cardId);
  assert.equal(a.state.card.reps, 1);
  assert.equal(a.state.algorithm, 'FSRS-7');
  assert.equal(a.state.config.enableFuzz, false);
  assert.equal((a.state.config.weights as number[]).length, 34);
  assert.equal(a.log.rating, 3);
  assert.equal(a.log.reviewTime, '2026-12-03T10:01:00.000Z');
  const next = await advanceFsrsState(
    JSON.parse(JSON.stringify(a.state)),
    1,
    new Date(a.state.dueAt),
  );
  assert.equal(next.state.card.reps, 2);
  assert.equal(next.log.rating, 1);
});

test('FSRS recusa relógio regressivo, parâmetros divergentes e estado incompleto', async () => {
  const initial = await createFsrsState(new Date('2026-12-03T10:00:00Z'));
  await assert.rejects(
    advanceFsrsState(initial, 3, new Date('2026-12-03T09:59:59Z')),
    /preceder a criação/,
  );
  const { state } = await advanceFsrsState(initial, 3, new Date('2026-12-03T10:01:00Z'));
  await assert.rejects(advanceFsrsState(state, 2, new Date('2026-12-03T10:00:00Z')), /posterior/);
  await assert.rejects(
    advanceFsrsState(
      { ...state, config: { ...state.config, enableFuzz: true } },
      2,
      new Date('2026-12-04'),
    ),
    /configuração/,
  );
  await assert.rejects(
    advanceFsrsState({ ...state, card: {} }, 2, new Date('2026-12-04')),
    /instantes/,
  );
  await assert.rejects(advanceFsrsState(state, 0 as 1, new Date('2026-12-04')), /recordar/);
});

test('data útil de revisão preserva vencimento calculado e segue fuso e descanso da política (DST)', () => {
  const policy = {
    timezone: 'Europe/Madrid',
    restDays: [0, 6],
    restDayExceptions: [],
  } as unknown as Parameters<typeof fsrsPlannedDate>[1];
  assert.equal(fsrsPlannedDate('2026-12-05T10:00:00Z', policy), '2026-12-07');
  assert.equal(fsrsPlannedDate('2026-12-06T23:30:00Z', policy), '2026-12-07');
  assert.equal(fsrsPlannedDate('2026-10-25T01:30:00Z', policy), '2026-10-26');
  assert.equal(fsrsPlannedDate('2026-12-04T10:00:00Z', policy), '2026-12-04');
  // L1: sem sábado/domingo fixos — com descanso só às quartas, o sábado é dia útil.
  const wednesday = { ...policy, timezone: 'America/Sao_Paulo', restDays: [3] } as typeof policy;
  assert.equal(fsrsPlannedDate('2026-12-05T15:00:00Z', wednesday), '2026-12-05');
  assert.equal(fsrsPlannedDate('2026-12-09T15:00:00Z', wednesday), '2026-12-10');
});

test('EST-20: prévia do próximo intervalo é determinística, não avança o cartão e respeita o vencimento', async () => {
  const at = new Date('2030-02-04T12:00:00Z');
  const state = await createFsrsState(at);
  const preview = await previewFsrsIntervals(state, new Date('2030-02-04T12:05:00Z'));
  assert.equal(preview.length, 4);
  assert.deepEqual(preview.map((item) => item.rating), [1, 2, 3, 4]);
  for (const item of preview) assert.ok(Date.parse(item.dueAt) >= at.valueOf(), 'nunca agenda para trás');
  assert.ok(
    Date.parse(preview[0].dueAt) <= Date.parse(preview[3].dueAt),
    'não lembrar agenda antes de achar fácil',
  );
  // A prévia não avança o estado: o cartão continua sem resposta registrada.
  assert.equal(state.lastReviewAt, null);
  assert.equal(state.card.reps, 0);
  // Determinística após serialização (mesmo estado, mesma prévia).
  const again = await previewFsrsIntervals(JSON.parse(JSON.stringify(state)), new Date('2030-02-04T12:05:00Z'));
  assert.deepEqual(preview, again);
});

test('EST-21: retenção desejada é persistida por cartão, validada e muda o intervalo sem reiniciar o cartão', async () => {
  const at = new Date('2030-02-04T12:00:00Z');
  const low = await createFsrsState(at, { desiredRetention: 0.8 });
  const high = await createFsrsState(at, { desiredRetention: 0.95 });
  assert.equal(low.config.desiredRetention, 0.8);
  assert.equal((await createFsrsState(at)).config.desiredRetention, 0.9);
  await assert.rejects(createFsrsState(at, { desiredRetention: 0.2 }), /retenção/);
  await assert.rejects(createFsrsState(at, { desiredRetention: 1 }), /retenção/);
  // Mesma resposta, mesmo instante: retenção menor nunca agenda antes que a maior.
  let a = low,
    b = high,
    clock = at;
  for (let i = 0; i < 4; i++) {
    clock = new Date(Math.max(Date.parse(a.dueAt), Date.parse(b.dueAt)) + 1000);
    a = (await advanceFsrsState(a, 3, clock)).state;
    b = (await advanceFsrsState(b, 3, clock)).state;
  }
  assert.equal(a.config.desiredRetention, 0.8, 'a configuração acompanha o cartão');
  assert.equal(a.card.reps, 4);
  const adulterated = { ...low, config: { ...low.config, desiredRetention: 5 } };
  await assert.rejects(advanceFsrsState(adulterated, 3, new Date(at.valueOf() + 60_000)), /retenção/);
});
