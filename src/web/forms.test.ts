/// <reference types="node" />
// M14.6: the guard of the money forms of the views (src/web/forms.ts) — its rules as plain
// functions, run by node:test without a browser. A form shown is a state of its own (`FormState`);
// the document lets one POST go at a time (press / landed). The cases are those of R1–R3: the
// address of the page has no part in them.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { after, landed, press, type FormState } from './forms.ts';

// A form sent: pressed, the POST let go, the answer come.
function sent(state: FormState): FormState {
  assert.equal(press(state), 'send');
  return 'sending';
}

test('a second press while the POST goes is held, by the same form and by any other', () => {
  const form = sent('open');
  assert.equal(press('open'), 'held');
  assert.equal(press('open'), 'held');
  landed();
  assert.equal(after(form, 'refused'), 'open');
});

test('written: the form shown stays shut for good, the answer landed or not (R1, R3)', () => {
  let form = sent('open');
  form = after(form, 'written');
  landed();
  assert.equal(form, 'shut');
  // Pressed again while the next view has not come — whatever the address is by now.
  assert.equal(press(form), 'held');
  assert.equal(press(form), 'held');
  // An answer that comes late changes nothing.
  assert.equal(after(form, 'refused'), 'shut');
});

test('the form of the next view is a new one, open', () => {
  const old = after(sent('open'), 'written');
  landed();
  assert.equal(press(old), 'held');
  const next: FormState = 'open';
  assert.equal(press(next), 'send');
  landed();
});

test('an outcome nobody knows shuts the form for good', () => {
  const form = after(sent('open'), 'unknown');
  landed();
  assert.equal(form, 'shut');
  assert.equal(press(form), 'held');
});

test('refused (400, the storeroom): the form is open again for the fixed fields', () => {
  const form = after(sent('open'), 'refused');
  landed();
  assert.equal(form, 'open');
  assert.equal(press(form), 'send');
  landed();
});

test('a form gone before its answer: the next form may send once the answer has come', () => {
  sent('open');
  // The person went elsewhere; the new view's form is pressed while the old POST is on its way.
  assert.equal(press('open'), 'held');
  landed();
  assert.equal(press('open'), 'send');
  landed();
});

test('no network known to the browser: nothing goes, nothing is held to go later', () => {
  const online = Object.getOwnPropertyDescriptor(globalThis.navigator, 'onLine');
  Object.defineProperty(globalThis.navigator, 'onLine', { value: false, configurable: true });
  try {
    assert.equal(press('open'), 'offline');
  } finally {
    if (online === undefined) Reflect.deleteProperty(globalThis.navigator, 'onLine');
    else Object.defineProperty(globalThis.navigator, 'onLine', online);
  }
  // The press did not take the POST of the document: the next press goes.
  assert.equal(press('open'), 'send');
  landed();
});

test('an outcome for a form not sending changes nothing', () => {
  assert.equal(after('open', 'written'), 'open');
  assert.equal(after('shut', 'refused'), 'shut');
});
