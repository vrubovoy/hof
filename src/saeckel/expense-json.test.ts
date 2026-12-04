// Prototype B of M14 (Issue #168): «Записать трату» of the React views — POST
// /saeckel/data/pouches/:id/expense, the same form as the page sends, the same write
// (writeExpense), JSON instead of a page — and, the exercise, a record of Летопись: GET and POST
// /saeckel/data/operations/:id, the same change as the page (changeRecord). Database: hof_test as
// hof_saeckel; who is signed in comes from the stand-in of test-helpers (anna is 1, boris is 2).

import assert from 'node:assert/strict';
import { join } from 'node:path';
import { after, before, beforeEach, describe, test, type TestContext } from 'node:test';
import { migrate } from '../migrate.ts';
import type { ExpenseAnswer, PouchData, RecordAnswer, RecordData } from './data.ts';
import { today } from './dates.ts';
import {
  addOperation,
  addPouch,
  app,
  appWithoutDatabase,
  assertNothingHeld,
  deadPool,
  failingTrigger,
  operations,
  pool,
  post,
  waitingQueries,
} from './test-helpers.ts';

before(() => migrate(pool, join(import.meta.dirname, 'migrations')));
beforeEach(() => pool.query('TRUNCATE operations, pouches RESTART IDENTITY'));
after(() => Promise.all([pool.end(), deadPool.end()]));

const ARCHIVED = 'Мешок в Кладовой: траты в нём не записываются.';
const AMOUNT_ERROR = 'Сумма — число, например 1 240,50.';
const DATE_ERROR = 'Дата — ДД.ММ.ГГГГ, не раньше 01.01.2000 и не дальше года вперёд.';
const NOTE_ERROR = 'Заметка — до 200 символов, одной строкой.';

const spend = (id: number | string, fields: Record<string, string>, who = 'anna') =>
  post(`/saeckel/data/pouches/${id}/expense`, fields, who);

async function answer(res: Response): Promise<ExpenseAnswer> {
  assert.match(res.headers.get('content-type') ?? '', /^application\/json/);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(res.headers.get('location'), null);
  return (await res.json()) as ExpenseAnswer;
}

async function pouchData(id: number): Promise<PouchData> {
  const res = await app.request(`/saeckel/data/pouches/${id}`, {
    headers: { 'x-test-user': 'anna' },
  });
  return (await res.json()) as PouchData;
}

describe('Записать трату of the views (JSON)', () => {
  test('written for the one signed in: 201 with the id, then the new balance and the row', async () => {
    const id = await addPouch(1, 'Продукты');
    const res = await spend(id, { amount: '1 240,50', date: '05.10.2026', note: '  овощи  ' });
    assert.equal(res.status, 201);
    const [record] = await operations();
    assert.ok(record);
    assert.deepEqual(await answer(res), { id: record.id });
    assert.deepEqual(record, {
      id: record.id,
      user_id: 1,
      kind: 'expense',
      amount: '124050',
      currency: 'RUB',
      from_pouch_id: id,
      to_pouch_id: null,
      date: '2026-10-05',
      note: 'овощи',
    });
    const data = await pouchData(id);
    assert.equal(data.pane.balance, '−1 240,50 ₽');
    assert.equal(data.column.pouches[0]!.balance, '−1 240,50 ₽');
    assert.deepEqual(
      data.pane.movements.map(({ id: row, note, amount }) => [row, note, amount]),
      [[record.id, 'овощи', '−1 240,50 ₽']],
    );
    await assertNothingHeld(id);
  });

  // M15.1: these four came from the tests of the page form of M5.3, removed with it.
  test('amounts are stored as exact hundredths, even where a float would not be exact', async () => {
    const id = await addPouch(1, 'Продукты');
    for (const amount of ['0,29', '1,15', '0,57']) {
      assert.equal((await spend(id, { amount, date: '', note: '' })).status, 201, amount);
    }
    assert.deepEqual(
      (await operations()).map((row) => row.amount),
      ['29', '115', '57'],
    );
    assert.equal((await pouchData(id)).pane.balance, '−2,01 ₽');
  });

  test('no date means today in the time zone of the court; ISO is accepted too', async () => {
    const id = await addPouch(1, 'Продукты');
    assert.equal((await spend(id, { amount: '1', date: '', note: '' })).status, 201);
    assert.equal((await spend(id, { amount: '1', date: '2026-01-31', note: '' })).status, 201);
    assert.deepEqual(
      (await operations()).map((row) => row.date),
      [today('Europe/Moscow', new Date()), '2026-01-31'],
    );
  });

  test('two expenses at once: both wait for the row of the pouch, both are written', async () => {
    const id = await addPouch(1, 'Продукты');
    const rival = await pool.connect();
    try {
      await rival.query('BEGIN');
      await rival.query('SELECT 1 FROM pouches WHERE id = $1 FOR UPDATE', [id]);
      const first = spend(id, { amount: '100', date: '05.10.2026', note: 'раз' });
      const second = spend(id, { amount: '0,50', date: '05.10.2026', note: 'два' });
      // Both lock the row of the pouch before they write, so both wait for the rival.
      const waiting = await waitingQueries(2);
      for (const query of waiting) {
        assert.match(
          query,
          /^SELECT is_archived FROM pouches WHERE id = \$1 AND user_id = \$2 FOR UPDATE/,
        );
      }
      await rival.query('COMMIT');
      assert.equal((await first).status, 201);
      assert.equal((await second).status, 201);
    } finally {
      rival.release();
    }
    assert.deepEqual((await operations()).map((row) => row.amount).sort(), ['10000', '50']);
    assert.equal((await pouchData(id)).pane.balance, '−100,50 ₽');
  });

  test('other fields change nothing: the user, the kind, the currency, the pouches', async () => {
    const id = await addPouch(1, 'Продукты');
    const his = await addPouch(2, 'Продукты');
    const res = await spend(id, {
      amount: '5',
      date: '',
      note: '',
      user_id: '2',
      kind: 'income',
      currency: 'EUR',
      from_pouch_id: String(his),
    });
    assert.equal(res.status, 201);
    const [record] = await operations();
    assert.equal(record!.user_id, 1);
    assert.equal(record!.kind, 'expense');
    assert.equal(record!.currency, 'RUB');
    assert.equal(record!.from_pouch_id, id);
  });

  const refusals: [string, Record<string, string>, Record<string, string>][] = [
    ['no amount', { amount: '' }, { amount: AMOUNT_ERROR }],
    ['a zero amount', { amount: '0,00' }, { amount: 'Сумма должна быть больше нуля.' }],
    ['a day that does not exist', { date: '31.02.2026' }, { date: DATE_ERROR }],
    ['a note of two lines', { note: 'раз\nдва' }, { note: NOTE_ERROR }],
    [
      'every field wrong',
      { amount: '-5', date: 'вчера', note: 'a\u0000' },
      { amount: AMOUNT_ERROR, date: DATE_ERROR, note: NOTE_ERROR },
    ],
  ];
  for (const [name, wrong, errors] of refusals) {
    test(`${name}: 400, the error of each field as the page shows it, nothing written`, async () => {
      const id = await addPouch(1, 'Продукты');
      const res = await spend(id, { amount: '1 240,50', date: '05.10.2026', note: '', ...wrong });
      assert.equal(res.status, 400);
      assert.deepEqual(await answer(res), { errors });
      assert.deepEqual(await operations(), []);
      await assertNothingHeld(id);
    });
  }

  test('somebody else’s, a missing or a wrong pouch: the same 404, nothing written', async () => {
    const his = await addPouch(2, 'Продукты');
    for (const id of [String(his), '99', '0', '01', 'abc', '2147483648']) {
      const res = await spend(id, { amount: '1', date: '', note: '' });
      assert.equal(res.status, 404, id);
      assert.deepEqual(await res.json(), { error: 'not found' }, id);
    }
    assert.deepEqual(await operations(), []);
  });

  test('a pouch in the storeroom takes no expense: 400 and why, nothing written', async () => {
    const id = await addPouch(1, 'Старый', true);
    const res = await spend(id, { amount: '1', date: '', note: '' });
    assert.equal(res.status, 400);
    assert.deepEqual(await answer(res), { refusal: ARCHIVED });
    assert.deepEqual(await operations(), []);
    await assertNothingHeld(id);
  });

  test('the pouch goes into the storeroom while the expense waits: the lock sees it, 400', async () => {
    const id = await addPouch(1, 'Продукты');
    const rival = await pool.connect();
    try {
      await rival.query('BEGIN');
      await rival.query('UPDATE pouches SET is_archived = true WHERE id = $1', [id]);
      const pending = spend(id, { amount: '1', date: '', note: '' });
      const [query] = await waitingQueries(1);
      assert.match(query!, /FOR UPDATE/);
      await rival.query('COMMIT');
      const res = await pending;
      assert.equal(res.status, 400);
      assert.deepEqual(await answer(res), { refusal: ARCHIVED });
    } finally {
      rival.release();
    }
    assert.deepEqual(await operations(), []);
  });

  test('a hostile note is written and read back exactly, as text', async () => {
    const id = await addPouch(1, 'Продукты');
    const note = '</script><!-- "a" & \'b\'  ';
    const res = await spend(id, { amount: '1', date: '', note });
    assert.equal(res.status, 201);
    assert.equal((await operations())[0]!.note, note.trim());
    const data = await pouchData(id);
    assert.equal(data.pane.movements[0]!.note, note.trim());
  });

  test('without a session: 401, no redirect, nothing queried or written', async () => {
    const id = await addPouch(1, 'Продукты');
    const res = await post(
      `/saeckel/data/pouches/${id}/expense`,
      { amount: '1' },
      undefined,
      appWithoutDatabase,
    );
    assert.equal(res.status, 401);
    assert.deepEqual(await answer(res), { error: 'session' } as unknown as ExpenseAnswer);
    assert.deepEqual(await operations(), []);
  });

  test('the INSERT fails: 500, nothing written, the client back, the row free', async (t: TestContext) => {
    t.mock.method(console, 'error', () => undefined);
    const id = await addPouch(1, 'Продукты');
    const drop = await failingTrigger('operations', 'INSERT');
    try {
      const res = await spend(id, { amount: '7 777,77', date: '', note: '' });
      assert.equal(res.status, 500);
      await assertNothingHeld(id);
    } finally {
      await drop();
    }
    assert.deepEqual(await operations(), []);
    // The same expense goes through once the database lets it.
    assert.equal((await spend(id, { amount: '7 777,77', date: '', note: '' })).status, 201);
  });

  test('the COMMIT fails: 500, no id of a record that does not exist', async (t: TestContext) => {
    t.mock.method(console, 'error', () => undefined);
    const id = await addPouch(1, 'Продукты');
    const drop = await failingTrigger('operations', 'INSERT', { atCommit: true });
    try {
      const res = await spend(id, { amount: '1', date: '', note: '' });
      assert.equal(res.status, 500);
      assert.equal(res.headers.get('location'), null);
      await assertNothingHeld(id);
    } finally {
      await drop();
    }
    assert.deepEqual(await operations(), []);
  });
});

describe('a record of Летопись of the views (JSON)', () => {
  const save = (id: number | string, fields: Record<string, string>, who = 'anna') =>
    post(`/saeckel/data/operations/${id}`, fields, who);
  const read = (path: string) => app.request(path, { headers: { 'x-test-user': 'anna' } });

  test('read: its form as the page fills it, the place it was opened from, the way back', async () => {
    const food = await addPouch(1, 'Продукты');
    await addPouch(1, 'Квартира');
    const id = await addOperation(1, 'expense', 124050, { from: food }, '2026-10-05', 'овощи');
    const res = await read(`/saeckel/data/operations/${id}?page=2&pouch=${food}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const data = (await res.json()) as RecordData;
    assert.equal(data.heading, 'Трата · 05.10.2026');
    assert.equal(data.back, `/saeckel/history?pouch=${food}&page=2#op-${id}`);
    assert.deepEqual(data.place, { page: '2', pouch: String(food) });
    assert.deepEqual(data.form?.lists, [{ field: 'from', label: 'Из мешка' }]);
    assert.deepEqual(data.form?.values, {
      from: String(food),
      to: '',
      amount: '1\u00a0240,50',
      date: '05.10.2026',
      note: 'овощи',
    });
    assert.deepEqual(
      data.form?.pouches.map((pouch) => pouch.name),
      ['Продукты', 'Квартира'],
    );
  });

  test('saved: 200 and the way back to its row; the record and the balances follow', async () => {
    const food = await addPouch(1, 'Продукты');
    const flat = await addPouch(1, 'Квартира');
    const id = await addOperation(1, 'expense', 100, { from: food });
    const res = await save(id, {
      from: String(flat),
      amount: '2,50',
      date: '06.10.2026',
      note: 'свет',
      page: '2',
    });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), {
      back: `/saeckel/history?page=2#op-${id}`,
    });
    const [record] = await operations();
    assert.deepEqual(
      [record!.from_pouch_id, record!.amount, record!.date, record!.note, record!.kind],
      [flat, '250', '2026-10-06', 'свет', 'expense'],
    );
    assert.equal((await pouchData(food)).pane.balance, '0,00\u00a0₽');
    assert.equal((await pouchData(flat)).pane.balance, '−2,50\u00a0₽');
  });

  test('refused: 400, the errors of the fields and lists, nothing changed', async () => {
    const food = await addPouch(1, 'Продукты');
    const his = await addPouch(2, 'Чужой');
    const id = await addOperation(1, 'expense', 100, { from: food }, '2026-10-05', 'было');
    const res = await save(id, { from: String(his), amount: 'x', date: '', note: '' });
    assert.equal(res.status, 400);
    const answer = (await res.json()) as RecordAnswer;
    assert.ok('errors' in answer);
    assert.deepEqual(Object.keys(answer.errors).sort(), ['amount']);
    const missing = await save(id, { from: String(his), amount: '1', date: '', note: '' });
    assert.equal(missing.status, 400);
    assert.deepEqual(await missing.json(), { errors: { from: 'Мешок не найден.' } });
    assert.deepEqual(
      (await operations()).map((row) => [row.amount, row.note]),
      [['100', 'было']],
    );
  });

  test('a pouch of it in the storeroom: 400 and the record to read, nothing changed', async () => {
    const old = await addPouch(1, 'Старый');
    const id = await addOperation(1, 'expense', 100, { from: old }, '2026-10-05', 'было');
    await pool.query('UPDATE pouches SET is_archived = true');
    const res = await save(id, { from: String(old), amount: '5', date: '', note: '' });
    assert.equal(res.status, 400);
    const answer = (await res.json()) as RecordAnswer;
    assert.ok('record' in answer);
    assert.equal(answer.record.form, null);
    assert.deepEqual(answer.record.stored, [{ id: old, name: 'Старый' }]);
    assert.equal((await operations())[0]!.amount, '100');
  });

  test('somebody else’s, a missing one and a wrong id: the same 404, read or saved', async () => {
    const his = await addPouch(2, 'Чужой');
    const hisRecord = await addOperation(2, 'expense', 100, { from: his });
    for (const id of [String(hisRecord), '99', 'abc']) {
      assert.equal((await read(`/saeckel/data/operations/${id}`)).status, 404, id);
      assert.equal((await save(id, { amount: '1' })).status, 404, id);
    }
    assert.equal((await operations())[0]!.amount, '100');
  });

  test('a hostile note is saved and read back exactly', async () => {
    const food = await addPouch(1, 'Продукты');
    const id = await addOperation(1, 'expense', 100, { from: food });
    const note = '</script><!-- "a" & \'b\'';
    const res = await save(id, { from: String(food), amount: '1', date: '', note });
    assert.equal(res.status, 200);
    const data = (await (await read(`/saeckel/data/operations/${id}`)).json()) as RecordData;
    assert.equal(data.form?.values.note, note);
  });

  test('without a session: 401, nothing changed', async () => {
    const food = await addPouch(1, 'Продукты');
    const id = await addOperation(1, 'expense', 100, { from: food });
    const res = await post(
      `/saeckel/data/operations/${id}`,
      { amount: '5' },
      undefined,
      appWithoutDatabase,
    );
    assert.equal(res.status, 401);
    assert.equal((await operations())[0]!.amount, '100');
  });
});
