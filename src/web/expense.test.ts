/// <reference types="node" />
// Prototype B of M14 (M14.5): the guard of the money forms of the views and the data of a view on
// its way after a write (src/web/expense.ts) — plain functions, run by node:test without a browser:
// the module touches the document only when there is one.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ended, freshAfterWrites, mayGo, moneyWritten, say, viewShown } from './expense.ts';

// The entry of the history the notes are said for (React Router keeps its key in history.state).
Object.assign(globalThis, { history: { state: { key: 'entry' } } });

test('one money POST at a time: a second press while it goes is held', () => {
  viewShown();
  assert.equal(mayGo(), true);
  assert.equal(mayGo(), false);
  assert.equal(mayGo(), false);
  ended(false);
  // Refused (400): the form is fixed and sent again.
  assert.equal(mayGo(), true);
  ended(false);
});

test('written, the person at its form: the old form stays shut until the next view', () => {
  viewShown();
  assert.equal(mayGo(), true);
  ended(true);
  // 201 (or 200 of a record) has come, the view after it has not: the old form is still shown.
  assert.equal(mayGo(), false);
  assert.equal(mayGo(), false);
  viewShown();
  assert.equal(mayGo(), true);
  ended(false);
});

test('an outcome nobody knows shuts the form until another view', () => {
  viewShown();
  assert.equal(mayGo(), true);
  ended(false);
  say('lost', 'entry');
  assert.equal(mayGo(), false);
  viewShown();
  assert.equal(mayGo(), true);
  ended(false);
});

test('no network known to the browser: nothing goes, nothing is held to go later', () => {
  viewShown();
  const online = Object.getOwnPropertyDescriptor(globalThis.navigator, 'onLine');
  Object.defineProperty(globalThis.navigator, 'onLine', { value: false, configurable: true });
  try {
    assert.equal(mayGo(), false);
  } finally {
    if (online === undefined) Reflect.deleteProperty(globalThis.navigator, 'onLine');
    else Object.defineProperty(globalThis.navigator, 'onLine', online);
  }
  // The network back: the next press goes, the one before did not wait for it.
  assert.equal(mayGo(), true);
  ended(false);
});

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
