// Prototype A of M14 (Issues #165, #166): the copy of Turbo is the file of its release, and the
// glue of drive.js decides which addresses Turbo opens, which stylesheet a view switches on and
// what a form of money sent by Turbo has come to.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { TURBO } from './app.ts';
import { DRIVEN, drives, NOTES, outcome, sheetSwap, writtenTo } from './static/drive.js';

const STATIC = join(import.meta.dirname, 'static');

describe('drive: the copy of Turbo', () => {
  // dist/turbo.es2017-esm.js of the npm package @hotwired/turbo 8.0.23 (npm pack checked its
  // integrity, sha512-GZ7cijxEZ6Ig71u7rD6LHaRv/wcE/hNsc+nEfiWOkLNqUgLOwo5MNGWOy5ZV9ZUDSiQx1no7YxjTNnT4O6//cQ==).
  const SHA256 = 'b9d35d123a07614f55eaaf993f74d687a503ae41ba50ef835aafa18dbb265a13';

  test('is the file of release 8.0.23, unchanged, with its licence beside it', () => {
    const file = readFileSync(join(STATIC, TURBO));
    assert.equal(createHash('sha256').update(file).digest('hex'), SHA256);
    assert.match(file.toString('utf8', 0, 64), /^\/\*!\nTurbo 8\.0\.23\n/);
    assert.equal(TURBO, 'vendor/turbo-8.0.23.js');
    const licence = readFileSync(join(STATIC, 'vendor', 'turbo-LICENSE.txt'), 'utf8');
    assert.match(licence, /Turbo 8\.0\.23/);
    assert.match(licence, /MIT License/);
  });
});

describe('drive: the views Turbo opens in this document', () => {
  const origin = 'https://hof.example';

  test('Двор, Мешки, a pouch, Летопись with its pages and a record of it', () => {
    for (const href of [
      '/',
      '/saeckel/',
      '/saeckel/pouches/1',
      '/saeckel/pouches/42',
      '/saeckel/history',
      '/saeckel/history?page=2',
      'https://hof.example/saeckel/history?pouch=3',
      '/saeckel/operations/5',
      '/saeckel/operations/5?page=2&pouch=3',
    ]) {
      assert.equal(drives(href, origin), true, href);
    }
    assert.equal(DRIVEN.length, 5);
  });

  test('not the pages not moved yet, the sign-in, forms, files or another origin', () => {
    for (const href of [
      '/login',
      '/logout',
      '/account',
      '/admin/users',
      '/saeckel',
      '/saeckel/assign',
      '/saeckel/income',
      '/saeckel/transfer',
      '/saeckel/pouches/0',
      '/saeckel/pouches/1/edit',
      '/saeckel/pouches/1/expense',
      '/saeckel/operations/0',
      '/saeckel/operations/5/delete',
      '/static/hof.css',
      'https://other.example/saeckel/',
      'http://hof.example/saeckel/',
      'javascript:alert(1)',
    ]) {
      assert.equal(drives(href, origin), false, href);
    }
  });
});

describe('drive: the stylesheet of a view', () => {
  const hof = '/static/hof.css?v=aaaaaaaaaaaa';
  const saeckel = '/saeckel/static/saeckel.css?v=bbbbbbbbbbbb';

  test('the one the view names is switched on, every other goes', () => {
    assert.deepEqual(sheetSwap([hof, saeckel], saeckel), { on: saeckel, off: [hof] });
    assert.deepEqual(sheetSwap([saeckel], saeckel), { on: saeckel, off: [] });
  });

  test('a view that names none, or one not there, changes nothing', () => {
    assert.deepEqual(sheetSwap([hof], undefined), { on: null, off: [] });
    assert.deepEqual(sheetSwap([hof], saeckel), { on: null, off: [] });
  });
});

describe('drive: a form of money sent by Turbo (M14.3)', () => {
  const origin = 'https://hof.example';
  const answer = (redirected: boolean, location: string) => ({
    redirected,
    location: new URL(location, origin),
  });

  test('the server answered, whatever it said; else the connection broke or the wait was given up', () => {
    assert.equal(outcome({ fetchResponse: answer(true, '/saeckel/pouches/1') }), 'answered');
    assert.equal(
      outcome({ fetchResponse: answer(false, '/saeckel/pouches/1/expense') }),
      'answered',
    );
    assert.equal(outcome({ error: new TypeError('Failed to fetch') }), 'lost');
    // A visit that took the place of the form: Turbo ends the sending with no result.
    assert.equal(outcome({}), 'left');
  });

  test('written: only a redirect to a view of this document', () => {
    const fresh = '/saeckel/pouches/1?fresh=339';
    assert.equal(
      writtenTo({ success: true, fetchResponse: answer(true, fresh) }, origin),
      `${origin}${fresh}`,
    );
    // A refusal (400), a 404 or a 500 is drawn where the form was: not written.
    assert.equal(
      writtenTo(
        { success: false, fetchResponse: answer(false, '/saeckel/pouches/1/expense') },
        origin,
      ),
      null,
    );
    // The session is over: the redirect to the sign-in, which the browser opens.
    assert.equal(writtenTo({ success: true, fetchResponse: answer(true, '/login') }, origin), null);
    assert.equal(writtenTo({ error: new TypeError('Failed to fetch') }, origin), null);
    assert.equal(writtenTo({}, origin), null);
  });

  test('the notes never say that nothing was written once the form went', () => {
    const text = (what: keyof typeof NOTES) =>
      NOTES[what].map((piece) => (typeof piece === 'string' ? piece : piece[1])).join('');
    assert.match(text('offline'), /ничего не отправлено/);
    for (const what of ['lost', 'left'] as const) {
      assert.match(text(what), /неизвестно, записано ли/);
      assert.doesNotMatch(text(what), /не записан|не отправлен/);
      assert.ok(NOTES[what].some((piece) => typeof piece !== 'string' && piece[0] === 'history'));
    }
  });
});
