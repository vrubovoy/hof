/// <reference types="node" />
// Prototype B of M14 (M14.5): the data of a view on its way after a write (src/web/expense.ts) —
// plain functions, run by node:test without a browser: the module touches the document only when
// there is one.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { freshAfterWrites, moneyWritten } from './expense.ts';

// A promise and the function that keeps it.
function later() {
  let keep!: () => void;
  const promise = new Promise<void>((resolve) => (keep = resolve));
  return { promise, keep };
}

test('data of a view on its way: asked once when nothing is written meanwhile', async () => {
  let asked = 0;
  await freshAfterWrites(() => {
    asked += 1;
    return Promise.resolve();
  }, Promise.resolve());
  assert.equal(asked, 1);
});

test('a write confirmed after the data came, while the page still turns: asked again', async () => {
  let asked = 0;
  const turn = later();
  const shown = freshAfterWrites(() => {
    asked += 1;
    return Promise.resolve();
  }, turn.promise);
  // The GET of the next view answered; the record written before the turn ended.
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(asked, 1);
  moneyWritten(false);
  turn.keep();
  await shown;
  assert.equal(asked, 2);
});

test('a write confirmed while the data were on their way: asked again', async () => {
  let asked = 0;
  const first = later();
  const shown = freshAfterWrites(() => {
    asked += 1;
    return asked === 1 ? first.promise : Promise.resolve();
  }, Promise.resolve());
  moneyWritten(true);
  first.keep();
  await shown;
  assert.equal(asked, 2);
});
