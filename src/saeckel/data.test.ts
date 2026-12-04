// Prototype B of M14 (Issue #167): the JSON reads of Säckel for the React views and the data the
// shell of a view address embeds. Database: hof_test as hof_saeckel; who is signed in comes from
// the stand-in of test-helpers (anna is 1, boris is 2).

import assert from 'node:assert/strict';
import { join } from 'node:path';
import { after, before, beforeEach, describe, test } from 'node:test';
import { embedJson } from '../embed.ts';
import { migrate } from '../migrate.ts';
import type { HistoryData, PouchData, PouchesData } from './data.ts';
import { addOperation, addPouch, app, CORE_SCRIPTS, deadPool, get, pool } from './test-helpers.ts';

before(() => migrate(pool, join(import.meta.dirname, 'migrations')));
beforeEach(() => pool.query('TRUNCATE operations, pouches RESTART IDENTITY'));
after(() => Promise.all([pool.end(), deadPool.end()]));

const ANNA = 1;
const BORIS = 2;

// The answer as the server gives it, the shell not drawn.
function raw(path: string, who?: string) {
  return app.request(path, { headers: who === undefined ? {} : { 'x-test-user': who } });
}

// The data a shell embeds.
function embedded(page: string): unknown {
  const data = /<script type="application\/json" id="hof-data">([^<]*)<\/script>/.exec(page);
  assert.ok(data !== null, 'no data in the shell');
  return JSON.parse(data[1]!);
}

const READS = ['/saeckel/data/pouches', '/saeckel/data/pouches/1', '/saeckel/data/history'];

describe('the JSON reads of the views', () => {
  test('without a session: 401, no-store, never the redirect a page gets', async () => {
    await addPouch(ANNA, 'Продукты');
    for (const path of READS) {
      const res = await raw(path);
      assert.equal(res.status, 401, path);
      assert.equal(res.headers.get('cache-control'), 'no-store', path);
      assert.equal(res.headers.get('location'), null, path);
      assert.deepEqual(await res.json(), { error: 'session' }, path);
    }
  });

  test('JSON, no-store, the bundle, the stylesheet and the scripts of the views named', async () => {
    await addPouch(ANNA, 'Продукты');
    for (const path of READS) {
      const res = await raw(path, 'anna');
      assert.equal(res.status, 200, path);
      assert.match(res.headers.get('content-type') ?? '', /^application\/json/, path);
      assert.equal(res.headers.get('cache-control'), 'no-store', path);
      assert.equal(res.headers.get('hof-bundle'), CORE_SCRIPTS.app, path);
      assert.match(res.headers.get('hof-css') ?? '', /^\/saeckel\/static\/saeckel\.css\?v=/, path);
      assert.match(
        res.headers.get('hof-scripts') ?? '',
        /^\/saeckel\/static\/amount\.js\?v=[0-9a-f]{12} \/saeckel\/static\/calendar\.js\?v=[0-9a-f]{12}$/,
        path,
      );
    }
  });

  test('a pouch: its balance and records as the pages show them, «Покрыть…» below zero', async () => {
    const food = await addPouch(ANNA, 'Продукты');
    await addOperation(ANNA, 'expense', 124050, { from: food }, '2026-10-05', 'овощи');
    const data = (await (await raw(`/saeckel/data/pouches/${food}`, 'anna')).json()) as PouchData;
    assert.equal(data.pane.pouch.name, 'Продукты');
    assert.equal(data.pane.balance, '−1\u00a0240,50\u00a0₽');
    assert.equal(data.pane.debt, true);
    assert.equal(
      data.pane.cover,
      `/saeckel/transfer?to=${food}&amount=${encodeURIComponent('1\u00a0240,50')}&back=${food}`,
    );
    assert.deepEqual(
      data.pane.movements.map(({ kind, note, amount, expense }) => [kind, note, amount, expense]),
      [['Трата', 'овощи', '−1\u00a0240,50\u00a0₽', true]],
    );
    assert.deepEqual(
      data.column.pouches.map(({ id, name, balance, debt, note }) => [
        id,
        name,
        balance,
        debt,
        note,
      ]),
      [[food, 'Продукты', '−1\u00a0240,50\u00a0₽', true, 'в долгу']],
    );
    assert.equal(data.column.treasury, '0,00\u00a0₽');
  });

  test('somebody else’s pouch, a missing one and a wrong id are the same 404', async () => {
    const his = await addPouch(BORIS, 'Борисов');
    for (const id of [his, 999, 'x', '0', '2147483648']) {
      const res = await raw(`/saeckel/data/pouches/${id}`, 'anna');
      assert.equal(res.status, 404, String(id));
      assert.deepEqual(await res.json(), { error: 'not found' }, String(id));
    }
  });

  test('Мешки: the pouches of this user only, the first one open', async () => {
    const food = await addPouch(ANNA, 'Продукты');
    await addPouch(BORIS, 'Борисов');
    const home = await addPouch(ANNA, 'Дом');
    await addPouch(ANNA, 'Старый', true);
    const data = (await (await raw('/saeckel/data/pouches', 'anna')).json()) as PouchesData;
    assert.deepEqual(
      data.column.pouches.map(({ id }) => id),
      [food, home],
    );
    assert.deepEqual(
      data.column.stored.map(({ name }) => name),
      ['Старый'],
    );
    assert.equal(data.first?.pouch.id, food);
    assert.equal(data.first?.cover, null);
  });

  test('Летопись: pages, the filter of this user only, others’ records nowhere', async () => {
    const food = await addPouch(ANNA, 'Продукты');
    const his = await addPouch(BORIS, 'Борисов');
    await pool.query(
      `INSERT INTO operations (user_id, kind, amount, currency, date)
       SELECT 1, 'income', n, 'RUB', '2026-10-05' FROM generate_series(1, 51) n`,
    );
    await addOperation(BORIS, 'income', 100, {}, '2026-10-06', 'чужая');
    const first = (await (await raw('/saeckel/data/history', 'anna')).json()) as HistoryData;
    assert.equal(first.rows.length, 50);
    assert.equal(first.previous, null);
    assert.equal(first.next, '/saeckel/history?page=2');
    assert.ok(first.rows.every((row) => row.note !== 'чужая'));
    const second = (await (
      await raw('/saeckel/data/history?page=2', 'anna')
    ).json()) as HistoryData;
    assert.equal(second.rows.length, 1);
    assert.equal(second.previous, '/saeckel/history?page=1');
    const filtered = await raw(`/saeckel/data/history?pouch=${food}`, 'anna');
    assert.equal(((await filtered.json()) as HistoryData).none, 'По этому мешку записей пока нет.');
    for (const query of [`?pouch=${his}`, '?page=0', '?page=1001', '?page=x']) {
      assert.equal((await raw(`/saeckel/data/history${query}`, 'anna')).status, 404, query);
    }
  });
});

describe('the shells of the views', () => {
  test('the data embedded is the data of the JSON read of the same address', async () => {
    const food = await addPouch(ANNA, 'Продукты');
    await addOperation(ANNA, 'expense', 500, { from: food });
    for (const [page, read] of [
      ['/saeckel/', '/saeckel/data/pouches'],
      [`/saeckel/pouches/${food}`, `/saeckel/data/pouches/${food}`],
      ['/saeckel/history?page=1', '/saeckel/data/history?page=1'],
    ] as const) {
      const shell = await raw(page, 'anna');
      assert.equal(shell.status, 200, page);
      assert.deepEqual(embedded(await shell.text()), await (await raw(read, 'anna')).json(), page);
    }
  });

  test('a hostile name and note stay data: nothing ends the element, the text comes back exact', async () => {
    const hostile = '</script><script>alert(1)</script><!-- «&amp;» "\' \u2028\u2029 -->';
    // A name of at most 50 characters, trimmed (pouches_name_format).
    const name = '</script><!-- «&amp;» "\' \u2028\u2029 -->';
    const id = await addPouch(ANNA, name);
    await addOperation(ANNA, 'expense', 100, { from: id }, '2026-10-05', hostile);
    for (const path of ['/saeckel/', `/saeckel/pouches/${id}`, '/saeckel/history']) {
      const page = await (await raw(path, 'anna')).text();
      const data = /<script type="application\/json" id="hof-data">([\s\S]*?)<\/script>/.exec(
        page,
      )![1]!;
      assert.doesNotMatch(data, /[<>&\u2028\u2029]/, path);
      assert.ok(
        JSON.stringify(embedded(page)).includes(
          JSON.stringify(path === '/saeckel/' ? name : hostile).slice(1, -1),
        ),
        path,
      );
      // One element of data, then the end of the page: nothing was read as markup.
      assert.equal((page.match(/<script/g) ?? []).length, 6, path);
      assert.ok(page.trimEnd().endsWith('</body>\n    </html>'), path);
    }
  });

  test('drawn by the React views, a hostile note is text, never markup', async () => {
    const id = await addPouch(ANNA, 'Продукты');
    const note = '</span><script>alert(1)</script><img src=x onerror=alert(2)> & «»';
    await addOperation(ANNA, 'expense', 100, { from: id }, '2026-10-05', note);
    for (const path of [`/saeckel/pouches/${id}`, '/saeckel/history']) {
      const page = await (await get(path, 'anna')).text();
      assert.ok(page.includes('&lt;/span&gt;&lt;script&gt;alert(1)&lt;/script&gt;'), path);
      assert.ok(!page.includes('<script>alert(1)'), path);
      assert.ok(!page.includes('<img src=x'), path);
    }
  });

  test('embedJson escapes what could end the element or be read as markup', () => {
    const text = embedJson({ a: '</script><!-- & \u2028 \u2029' });
    assert.equal(text, '{"a":"\\u003c/script\\u003e\\u003c!-- \\u0026 \\u2028 \\u2029"}');
    assert.deepEqual(JSON.parse(text), { a: '</script><!-- & \u2028 \u2029' });
  });
});
