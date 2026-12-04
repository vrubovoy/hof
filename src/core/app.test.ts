// Founding the court, signing in and out, the shell of the signed-in and the courtyard, my
// chambers, «Приближённые», the gates (ARCHITECTURE.md §4.1–4.4, §4.6, §4.8) and the look of the
// pages drawn so far (§4.9, §6), through the whole application: the common checks of main.ts, the
// first-run gate and the Core routes. Database: hof_test as hof_core; the first-run state is the
// real one, its key read from the log.

import type { CourtData } from './data.ts';
import { drawn } from '../draw.ts';
import assert from 'node:assert/strict';
import { createHook } from 'node:async_hooks';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, beforeEach, describe, test, type TestContext } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { html } from 'hono/html';
import { Pool } from 'pg';
import { createApp, newDummyPasswordHash } from '../main.ts';
import { migrate } from '../migrate.ts';
import { coreStatic, keyName } from './app.ts';
import { startFirstRun } from './gate-key.ts';
import { hashPassword, verifyPassword } from './password.ts';
import { createSession, hashSessionToken, newSessionToken, sessionCookie } from './sessions.ts';
import { LINK_FX, soundFiles } from './static/fx.js';

const password = process.env.HOF_CORE_DB_PASSWORD;
assert.ok(password, 'HOF_CORE_DB_PASSWORD is not set: create .env from .env.example');
const pool = new Pool({ database: 'hof_test', user: 'hof_core', password });
// Säckel is mounted in createApp, but no route of Core asks its pool for anything.
const unusedSaeckelPool = new Pool();
const SAECKEL_SETTINGS = { currency: 'RUB', timeZone: 'Europe/Moscow' };
// The address of a file of Core with its version, as the pages name it.
const asset = coreStatic.url;
// The version in an address of a static file.
const VERSION = String.raw`\?v=[0-9a-f]{12}`;

before(() => migrate(pool, join(import.meta.dirname, 'migrations')));
beforeEach(() => pool.query('TRUNCATE sessions, users RESTART IDENTITY'));
after(() => pool.end());

const HOST = 'localhost:3000';
const ORIGIN = 'http://localhost:3000';
const FORM = 'application/x-www-form-urlencoded';
const PASSWORD = 'correct horse battery staple';
const NEW_PASSWORD = 'a brand new password for the court';
const COOKIE =
  /^__Host-hof=([A-Za-z0-9_-]{43}); Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=2592000$/;
// Copied from ARCHITECTURE.md §4.2 on purpose: the test must not share the value with the code.
const CLEARED_COOKIE = '__Host-hof=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0';

// Made once: every Argon2 takes tens of milliseconds.
const DUMMY_HASH = await newDummyPasswordHash();
const PASSWORD_HASH = await hashPassword(PASSWORD);

type App = ReturnType<typeof createApp>;

// A fresh process: first-run state from the database, the gate key read from the log line,
// every later log line collected in `lines`.
async function boot(t: TestContext) {
  const lines: string[] = [];
  t.mock.method(console, 'log', (line: string) => lines.push(line));
  const firstRun = await startFirstRun(pool);
  const key = /^info gate_key key=(\S+)$/.exec(lines[0] ?? '')?.[1] ?? '';
  return {
    app: createApp(pool, unusedSaeckelPool, SAECKEL_SETTINGS, firstRun, DUMMY_HASH),
    key,
    lines,
  };
}

// Prototype B of M14: the courtyard answers with a shell; drawn as the browser shows it
// (src/draw.ts).
async function get(app: App, path: string, headers: Record<string, string> = {}) {
  return drawn(path, await app.request(path, { headers: { host: HOST, ...headers } }));
}

function post(app: App, path: string, fields: Record<string, string>, headers = {}) {
  return app.request(path, {
    method: 'POST',
    headers: { host: HOST, origin: ORIGIN, 'content-type': FORM, ...headers },
    body: new URLSearchParams(fields).toString(),
  });
}

function setupFields(key: string, username = 'owner') {
  return { code: key, username, password: PASSWORD, password2: PASSWORD };
}

// A form error under its field: the field drawn as an error, the message right in it, the input
// pointing at its hint (if the field has one) and the message, and no other field marked. M13.9:
// the field refused has the focus (autofocus), and no other one.
function assertFieldError(page: string, field: string, hint: string, message: string) {
  assert.ok(page.includes(`<p id="${field}-error" class="err-text">${message}</p>`), message);
  assert.match(page, new RegExp(`<div class="field err">\\s*<label for="${field}">`), field);
  const ids = [hint, `${field}-error`].filter(Boolean).join(' ');
  assert.match(
    page,
    new RegExp(`name="${field}"[^>]*aria-invalid="true" aria-describedby="${ids}"`),
  );
  assert.equal((page.match(/aria-invalid/g) ?? []).length, 1);
  assert.equal((page.match(/class="field err"/g) ?? []).length, 1);
  assert.match(page, new RegExp(`name="${field}"[^>]*\\sautofocus[\\s/>]`), `${field} focused`);
  assert.equal((page.match(/\sautofocus[\s/>]/g) ?? []).length, 1);
}

// The first element of a page that starts with `open`, up to its closing tag `close`; the
// elements cut out this way have no element of the same kind inside.
function part(page: string, open: string, close: string): string {
  const start = page.indexOf(open);
  assert.ok(start >= 0, `no ${open}`);
  return page.slice(start, page.indexOf(close, start) + close.length);
}

// The links of a piece of a page as "address name": the aria-label, or else the text with the
// spaces squeezed.
function linksIn(piece: string): string[] {
  return [...piece.matchAll(/<a\s([^>]*)>([\s\S]*?)<\/a\s*>/g)].map(([, attributes, body]) => {
    const href = /href="([^"]*)"/.exec(attributes!)?.[1];
    const label = /aria-label="([^"]*)"/.exec(attributes!)?.[1];
    const text = body!
      .replace(/<[^>]*>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return `${href} ${label ?? text}`;
  });
}

// The text of a piece of a page as it is read: no tags, the spaces squeezed.
function plain(piece: string): string {
  return piece
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// The markup with the spaces squeezed and none left next to a tag.
function squeeze(piece: string): string {
  return piece.replace(/\s+/g, ' ').replace(/ ?> ?/g, '>').replace(/ </g, '<');
}

// The key board of «Приближённые», one entry a person: "picture | text | address of the card".
function keysIn(page: string): string[] {
  return [...page.matchAll(/<li class="key" id="user-\d+">([\s\S]*?)<\/li>/g)].map(([, key]) =>
    [
      new RegExp(`src="/static/img/(key-tag|hook-empty)\\.webp${VERSION}"\\s+alt=""`).exec(
        key!,
      )?.[1],
      plain(key!),
      /href="([^"]*)"/.exec(key!)?.[1],
    ]
      .filter(Boolean)
      .join(' | '),
  );
}

async function count(table: 'users' | 'sessions'): Promise<number> {
  const { rows } = await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`);
  return rows[0]!.n;
}

// Founds the court and returns the app with the administrator's session cookie.
async function found(t: TestContext) {
  const booted = await boot(t);
  const res = await post(booted.app, '/setup', setupFields(booted.key));
  const token = COOKIE.exec(res.headers.get('set-cookie') ?? '')?.[1];
  assert.ok(token, 'founding gave no session cookie');
  return { ...booted, token, cookie: `__Host-hof=${token}` };
}

async function hashOf(userId: number): Promise<string> {
  const { rows } = await pool.query<{ password_hash: string }>(
    'SELECT password_hash FROM users WHERE id = $1',
    [userId],
  );
  return rows[0]!.password_hash;
}

function passwordFields(current: string, password: string) {
  return { current, password, password2: password };
}

function changePassword(app: App, cookie: string, fields: Record<string, string>, headers = {}) {
  return post(app, '/account/password', fields, { cookie, ...headers });
}

// A user written straight into the table, without «Принять ко двору»: quicker, and only the
// tests of that page depend on it.
async function addUser(username: string, passwordHash = PASSWORD_HASH, disabled = false) {
  const { rows } = await pool.query<{ id: number }>(
    'INSERT INTO users (username, password_hash, is_disabled) VALUES ($1, $2, $3) RETURNING id',
    [username, passwordHash, disabled],
  );
  return rows[0]!.id;
}

// A session row written straight into the table; returns its cookie token.
async function addSession(userId: number, expired = false): Promise<string> {
  const token = newSessionToken();
  await pool.query(
    "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + $3 * interval '1 day')",
    [hashSessionToken(token), userId, expired ? -1 : 30],
  );
  return token;
}

// The sessions as their cookie tokens, out of the given ones (rows of other tokens count too).
async function sessionTokens(...tokens: string[]): Promise<{ known: string[]; other: number }> {
  const { rows } = await pool.query<{ token_hash: Buffer }>('SELECT token_hash FROM sessions');
  const hashes = rows.map((row) => row.token_hash.toString('hex'));
  const known = tokens.filter((token) => hashes.includes(hashSessionToken(token).toString('hex')));
  return { known, other: hashes.length - known.length };
}

function signIn(app: App, username: string, typed: string, headers = {}, next = '') {
  return post(app, '/login', { username, password: typed, next }, headers);
}

// Resolves once `count` queries of hof_test wait for locks held by other transactions.
async function waitForLock(count = 1): Promise<void> {
  for (let i = 0; i < 200; i++) {
    const { rows } = await pool.query<{ waiting: number }>(
      "SELECT count(*)::int AS waiting FROM pg_stat_activity WHERE datname = 'hof_test' AND wait_event_type = 'Lock'",
    );
    if (rows[0]!.waiting >= count) return;
    await sleep(10);
  }
  assert.fail('no query started waiting for the lock');
}

// Counts the Argon2 computations started from now until stop(). node:crypto starts each one as
// an async resource of type ARGON2REQUEST; tests run one at a time, so every one of them belongs
// to the request under test. This shows which requests pay for Argon2, and when, without
// measuring time.
function argon2Counter() {
  let started = 0;
  const hook = createHook({
    init(_id, type) {
      if (type === 'ARGON2REQUEST') started += 1;
    },
  }).enable();
  return { started: () => started, stop: () => void hook.disable() };
}

// The Argon2 computations started while `action` runs.
async function countArgon2<T>(
  action: () => T | Promise<T>,
): Promise<{ result: T; argon2: number }> {
  const counter = argon2Counter();
  try {
    const result = await action();
    return { result, argon2: counter.started() };
  } finally {
    counter.stop();
  }
}

describe('before founding', () => {
  test('the common checks come before the setup logic', async (t) => {
    const { app, key } = await boot(t);
    const fields = setupFields(key);
    const body = new URLSearchParams(fields).toString();
    const noOrigin = await app.request('/setup', {
      method: 'POST',
      headers: { host: HOST, 'content-type': FORM },
      body,
    });
    assert.equal(noOrigin.status, 403);
    assert.equal((await post(app, '/setup', fields, { 'content-type': 'text/plain' })).status, 415);
    const big = await post(app, '/setup', { ...fields, padding: 'x'.repeat(16 * 1024) });
    assert.equal(big.status, 413);
    assert.equal(await count('users'), 0);
  });

  test('every path but /setup leads to /setup', async (t) => {
    const { app } = await boot(t);
    for (const path of ['/', '/login', '/saeckel/x', '/nope']) {
      const res = await get(app, path);
      assert.equal(res.status, 303, path);
      assert.equal(res.headers.get('location'), '/setup', path);
    }
    const res = await post(app, '/x', { a: '1' });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/setup');
  });

  test('GET /setup shows the form', async (t) => {
    const { app } = await boot(t);
    const res = await get(app, '/setup');
    assert.equal(res.status, 200);
    const page = await res.text();
    for (const text of [
      'Основание двора',
      '<form method="post" action="/setup" data-fx="setup">',
      'Ключ от ворот',
      'name="code"',
      'name="username"',
      'name="password"',
      'name="password2"',
      'Не короче 15 символов.',
      'Основать двор',
    ]) {
      assert.ok(page.includes(text), text);
    }
    // The texts of SetupMobile for the phone and a low window: the key hint in its short form; the
    // hints of the login and the password only for a screen reader, still named by
    // aria-describedby.
    assert.ok(page.includes('<code>docker compose logs hof</code>'));
    assert.ok(page.includes('<span class="text-short">Код из лога сервера</span>'));
    for (const hint of ['username-hint', 'password-hint']) {
      assert.ok(page.includes(`<p id="${hint}" class="hint hint-full">`), hint);
      assert.match(page, new RegExp(`aria-describedby="${hint}"`), hint);
    }
  });

  test('a wrong key: 400, a warning without the typed value, nothing written', async (t) => {
    const { app, key, lines } = await boot(t);
    const wrongKey = 'ABCDE-FGHJK-MNPQR-STVWX';
    // The password is too short as well: the answer is about the key, so nothing after the key
    // check ran — Argon2 included.
    const res = await post(app, '/setup', { ...setupFields(wrongKey), password: 'short' });
    assert.equal(res.status, 400);
    const page = await res.text();
    assertFieldError(page, 'code', 'code-hint', 'Ключ от ворот не подходит.');
    assert.deepEqual(lines.slice(1), ['warn gate_key_rejected ip=-']);
    assert.ok(!page.includes(wrongKey) && !page.includes(key));
    assert.equal(await count('users'), 0);
  });

  test('the key may be typed in lower case, with spaces instead of hyphens', async (t) => {
    const { app, key } = await boot(t);
    const typed = ` ${key.toLowerCase().replaceAll('-', ' ')} `;
    const res = await post(app, '/setup', setupFields(typed));
    assert.equal(res.status, 303);
    assert.equal(await count('users'), 1);
  });

  const LOGIN_ERROR =
    'Логин: латиница, цифры, точка, дефис и подчёркивание, до 32 символов, первый символ — буква или цифра.';
  const fieldErrors: [string, Partial<Record<string, string>>, string, string, string][] = [
    ['login of a wrong form', { username: '-anna' }, 'username', 'username-hint', LOGIN_ERROR],
    ['login with a space', { username: 'an na' }, 'username', 'username-hint', LOGIN_ERROR],
    [
      'password shorter than 15',
      { password: 'a'.repeat(14), password2: 'a'.repeat(14) },
      'password',
      'password-hint',
      'Пароль — от 15 до 256 символов.',
    ],
    [
      'passwords that differ',
      { password2: PASSWORD + '!' },
      'password2',
      'password-hint',
      'Пароли не совпадают.',
    ],
  ];
  for (const [name, change, field, hint, message] of fieldErrors) {
    test(`${name}: 400, the login kept, key and passwords not shown, nothing written`, async (t) => {
      const { app, key } = await boot(t);
      const fields = { ...setupFields(key), ...change } as Record<string, string>;
      const res = await post(app, '/setup', fields);
      assert.equal(res.status, 400);
      const page = await res.text();
      assertFieldError(page, field, hint, message);
      assert.ok(page.includes(`value="${fields.username}"`));
      for (const secret of [key, key.replaceAll('-', ''), fields.password!, fields.password2!]) {
        assert.ok(!page.includes(secret), `page shows ${secret}`);
      }
      assert.equal(await count('users'), 0);
      // Nothing was founded: the same key still works.
      assert.equal((await post(app, '/setup', setupFields(key))).status, 303);
      assert.equal(await count('users'), 1);
    });
  }
});

describe('founding', () => {
  test('one administrator, one session, the cookie, the courtyard', async (t) => {
    const { app, key, lines } = await boot(t);
    const res = await post(app, '/setup', setupFields(key, ' Owner '));
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/');
    const setCookie = res.headers.get('set-cookie') ?? '';
    const token = COOKIE.exec(setCookie)?.[1];
    assert.ok(token, setCookie);
    assert.equal(setCookie, sessionCookie(token));

    const users = await pool.query('SELECT id, username, is_admin, is_disabled FROM users');
    assert.deepEqual(users.rows, [
      { id: 1, username: 'owner', is_admin: true, is_disabled: false },
    ]);
    const sessions = await pool.query<{ token_hash: Buffer; user_id: number }>(
      'SELECT token_hash, user_id FROM sessions',
    );
    assert.deepEqual(sessions.rows, [{ token_hash: hashSessionToken(token), user_id: 1 }]);
    assert.ok(lines.includes('info court_founded user_id=1 username=owner ip=-'));

    const courtyard = await get(app, '/', { cookie: `__Host-hof=${token}` });
    assert.equal(courtyard.status, 200);
    const page = await courtyard.text();
    for (const text of ['Двор', 'Службы двора', 'owner']) assert.ok(page.includes(text), text);
  });

  test('a repeat typed in another Unicode form is the same password', async (t) => {
    const { app, key } = await boot(t);
    const nfc = 'пароль для двора ёлка и чай'.normalize('NFC');
    const nfd = nfc.normalize('NFD');
    assert.notEqual(nfc, nfd);
    const res = await post(app, '/setup', { ...setupFields(key), password: nfc, password2: nfd });
    assert.equal(res.status, 303);
    assert.match(res.headers.get('set-cookie') ?? '', COOKIE);
    assert.equal(await count('users'), 1);
  });

  test('a failed transaction leaves no user, no session, and the key still works', async (t) => {
    const { app, key } = await boot(t);
    try {
      await pool.query('ALTER TABLE sessions RENAME TO sessions_away');
      const res = await post(app, '/setup', setupFields(key));
      assert.equal(res.status, 500);
      assert.equal(res.headers.get('set-cookie'), null);
    } finally {
      await pool.query('ALTER TABLE IF EXISTS sessions_away RENAME TO sessions');
    }
    assert.equal(await count('users'), 0);
    assert.equal(await count('sessions'), 0);
    const again = await post(app, '/setup', setupFields(key));
    assert.equal(again.status, 303);
    assert.match(again.headers.get('set-cookie') ?? '', COOKIE);
  });

  test('two submissions at once: one administrator, one session, one cookie', async (t) => {
    const { app, key } = await boot(t);
    const answers = await Promise.all([
      post(app, '/setup', setupFields(key, 'first')),
      post(app, '/setup', setupFields(key, 'second')),
    ]);
    assert.deepEqual(
      answers.map((res) => [res.status, res.headers.get('location')]),
      [
        [303, '/'],
        [303, '/'],
      ],
    );
    assert.equal(answers.filter((res) => res.headers.get('set-cookie') !== null).length, 1);
    assert.equal(await count('users'), 1);
    assert.equal(await count('sessions'), 1);
  });

  test('the loser of the race: unique index → ROLLBACK, 303 /, no cookie, no session', async (t) => {
    const { app, key } = await boot(t);
    // Another founding is in progress and holds the administrator row, not yet committed.
    const rival = await pool.connect();
    try {
      await rival.query('BEGIN');
      await rival.query(
        "INSERT INTO users (username, password_hash, is_admin) VALUES ('rival', 'hash', true)",
      );
      // This submission passes every check, then waits on the unique index.
      const pending = post(app, '/setup', setupFields(key));
      await waitForLock();
      await rival.query('COMMIT');
      const res = await pending;
      assert.equal(res.status, 303);
      assert.equal(res.headers.get('location'), '/');
      assert.equal(res.headers.get('set-cookie'), null);
    } finally {
      rival.release();
    }
    const users = await pool.query<{ username: string }>('SELECT username FROM users');
    assert.deepEqual(users.rows, [{ username: 'rival' }]);
    assert.equal(await count('sessions'), 0);
  });
});

describe('after founding', () => {
  test('GET /setup is 404; POST /setup goes to / without checks or writes', async (t) => {
    const { app, key } = await found(t);
    assert.equal((await get(app, '/setup')).status, 404);
    for (const fields of [{ code: 'garbage' }, setupFields(key, 'second')]) {
      const res = await post(app, '/setup', fields);
      assert.equal(res.status, 303);
      assert.equal(res.headers.get('location'), '/');
      assert.equal(res.headers.get('set-cookie'), null);
    }
    assert.equal(await count('users'), 1);
    assert.equal(await count('sessions'), 1);
  });

  test('/ needs a session: GET keeps the address in next, POST goes to /login', async (t) => {
    const { app, cookie } = await found(t);
    const getRes = await get(app, '/?a=1');
    assert.equal(getRes.status, 303);
    assert.equal(getRes.headers.get('location'), '/login?next=%2F%3Fa%3D1');
    const headRes = await app.request('/', { method: 'HEAD', headers: { host: HOST } });
    assert.equal(headRes.headers.get('location'), '/login?next=%2F');
    const postRes = await post(app, '/', { a: '1' });
    assert.equal(postRes.status, 303);
    assert.equal(postRes.headers.get('location'), '/login');
    assert.equal((await get(app, '/', { cookie })).status, 200);
    const malformed = await get(app, '/', { cookie: '__Host-hof=not-a-token' });
    assert.equal(malformed.headers.get('location'), '/login?next=%2F');
  });

  test('an expired session is no session', async (t) => {
    const { app, cookie } = await found(t);
    await pool.query("UPDATE sessions SET expires_at = now() - interval '1 second'");
    const res = await get(app, '/', { cookie });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/login?next=%2F');
  });

  test('the common 404 page: unknown paths with or without a session, GET /logout, GET /setup', async (t) => {
    const { app, cookie } = await found(t);
    for (const [name, res] of [
      ['GET /nope', await get(app, '/nope')],
      ['POST /nope', await post(app, '/nope', { a: '1' })],
      ['GET /nope with a session', await get(app, '/nope', { cookie })],
      ['GET /logout', await get(app, '/logout')],
      ['GET /logout with a session', await get(app, '/logout', { cookie })],
      ['GET /setup after founding', await get(app, '/setup')],
      ['GET /account/password with a session', await get(app, '/account/password', { cookie })],
    ] as const) {
      assert.equal(res.status, 404, name);
      assert.equal(res.headers.get('cache-control'), 'no-store', name);
      const page = await res.text();
      assert.ok(page.includes('<h1 class="title t-1">Такой тропы во дворе нет</h1>'), name);
      assert.ok(page.includes('<a class="btn btn-blue" href="/" data-fx="door">Во двор</a>'), name);
    }
  });
});

describe('sign-in page', () => {
  test('GET /login: the form, with next only if it is safe', async (t) => {
    const { app } = await found(t);
    const res = await get(app, `/login?next=${encodeURIComponent('/saeckel/history?page=2')}`);
    assert.equal(res.status, 200);
    const page = await res.text();
    for (const text of [
      'С возвращением во двор!',
      '<form method="post" action="/login" data-fx="login">',
      '<input type="hidden" name="next" value="/saeckel/history?page=2" />',
      'name="username"',
      'name="password"',
      'Войти во двор',
      'Нет ключа или забыли пароль? <span>Обратитесь к хозяину двора.</span>',
    ]) {
      assert.ok(page.includes(text), text);
    }
    assert.match(page, /name="username"[^>]*autocapitalize="none"/);
    assert.ok(!page.includes('Неверный логин или пароль'));
    const unsafe = await get(app, `/login?next=${encodeURIComponent('//evil.example')}`);
    assert.ok((await unsafe.text()).includes('name="next" value="/"'));
  });

  // The one rule (§4.6), seen through GET /login with a live session, which goes straight on.
  const accepted = ['/', '/account', '/saeckel/history?page=2', '/%2F%2Fx', '/' + 'a'.repeat(511)];
  const rejected = [
    '//evil.example',
    '/\\evil.example',
    'https://evil.example',
    'javascript:alert(1)',
    'evil',
    '',
    '/a b',
    '/a\tb',
    '/a\x7fb',
    '/ä',
    '/a\\b',
    '/' + 'a'.repeat(512),
  ];
  test('next: a local path of printable ASCII up to 512 characters, anything else is /', async (t) => {
    const { app, cookie } = await found(t);
    const cases: [string, string][] = [
      ...accepted.map((next): [string, string] => [next, next]),
      ...rejected.map((next): [string, string] => [next, '/']),
    ];
    for (const [next, expected] of cases) {
      const res = await get(app, `/login?next=${encodeURIComponent(next)}`, { cookie });
      assert.equal(res.status, 303, JSON.stringify(next));
      assert.equal(res.headers.get('location'), expected, JSON.stringify(next));
    }
    const without = await get(app, '/login', { cookie });
    assert.equal(without.headers.get('location'), '/');
  });

  // M11.6: the server no longer knows why a session is gone, so the page names no reason.
  test('a cookie without a live session: «Сеанс завершён», the cookie cleared', async (t) => {
    const { app, cookie: owner } = await found(t);
    const anna = await addUser('anna');
    const expired = await addSession(anna, true);
    const signedOut = await addSession(anna);
    await post(app, '/logout', {}, { cookie: `__Host-hof=${signedOut}` });
    // «Забрать ключ» while her page is open: her next request goes to the sign-in.
    const revoked = await addSession(anna);
    assert.equal(
      (await post(app, `/admin/users/${anna}/disable`, {}, { cookie: owner })).status,
      303,
    );
    const away = await get(app, '/saeckel/', { cookie: `__Host-hof=${revoked}` });
    assert.equal(away.headers.get('location'), '/login?next=%2Fsaeckel%2F');
    for (const token of [revoked, expired, signedOut, 'not-a-token']) {
      const res = await get(app, '/login?next=%2Fsaeckel%2F', { cookie: `__Host-hof=${token}` });
      assert.equal(res.status, 200, token);
      assert.equal(res.headers.get('set-cookie'), CLEARED_COOKIE, token);
      const page = await res.text();
      assert.ok(page.includes('<p class="note">Сеанс завершён. Войдите снова.</p>'), token);
      assert.ok(page.includes('name="next" value="/saeckel/"'), token);
      for (const said of ['login-error', 'забран', 'Неверный'])
        assert.ok(!page.includes(said), said);
    }
    // Without the cookie the page is the usual one.
    const usual = await get(app, '/login');
    assert.equal(usual.headers.get('set-cookie'), null);
    assert.ok(!(await usual.text()).includes('Сеанс завершён'));
  });

  test('with that note next still goes through the one rule', async (t) => {
    const { app } = await found(t);
    for (const next of rejected) {
      const res = await get(app, `/login?next=${encodeURIComponent(next)}`, {
        cookie: '__Host-hof=not-a-token',
      });
      const page = await res.text();
      assert.ok(page.includes('Сеанс завершён'), JSON.stringify(next));
      assert.ok(page.includes('name="next" value="/"'), JSON.stringify(next));
    }
  });

  test('the way back from a protected page leads there after sign-in', async (t) => {
    const { app } = await found(t);
    const away = await get(app, '/?a=1');
    const location = away.headers.get('location') ?? '';
    assert.equal(location, '/login?next=%2F%3Fa%3D1');
    const page = await (await get(app, location)).text();
    assert.ok(page.includes('name="next" value="/?a=1"'));
    const res = await signIn(app, 'owner', PASSWORD, {}, '/?a=1');
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/?a=1');
  });
});

describe('sign-in', () => {
  test('a new session, the cookie, the log line, then on to next', async (t) => {
    const { app, token, lines } = await found(t);
    const { result: res, argon2 } = await countArgon2(() =>
      signIn(app, ' Owner ', PASSWORD, { 'x-real-ip': '203.0.113.7' }, '/x?y=1'),
    );
    assert.equal(argon2, 1);
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/x?y=1');
    const setCookie = res.headers.get('set-cookie') ?? '';
    const fresh = COOKIE.exec(setCookie)?.[1];
    assert.ok(fresh, setCookie);
    assert.notEqual(fresh, token);
    // The session from founding was in another "browser": it stays.
    assert.deepEqual(await sessionTokens(token, fresh), { known: [token, fresh], other: 0 });
    assert.equal(lines.at(-1), 'info login user_id=1 username=owner ip=203.0.113.7');
    assert.equal((await get(app, '/', { cookie: `__Host-hof=${fresh}` })).status, 200);
  });

  test('POST takes next through the same rule', async (t) => {
    const { app } = await found(t);
    for (const [next, expected] of [
      ['//evil.example', '/'],
      ['/\\evil.example', '/'],
      ['/account', '/account'],
    ]) {
      const res = await signIn(app, 'owner', PASSWORD, {}, next);
      assert.equal(res.headers.get('location'), expected, next);
    }
  });

  test('a password typed in another Unicode form is the same password', async (t) => {
    const { app } = await found(t);
    const nfc = 'пароль для двора ёлка и чай'.normalize('NFC');
    await addUser('anna', await hashPassword(nfc));
    const res = await signIn(app, 'anna', nfc.normalize('NFD'));
    assert.equal(res.status, 303);
    assert.match(res.headers.get('set-cookie') ?? '', COOKIE);
  });

  test('a successful sign-in deletes expired sessions and this browser’s old one only', async (t) => {
    const { app, token: ownerSession } = await found(t);
    const anna = await addUser('anna');
    const browser = await addSession(anna);
    const phone = await addSession(anna);
    const annaExpired = await addSession(anna, true);
    const ownerExpired = await addSession(1, true);
    const res = await signIn(app, 'anna', PASSWORD, { cookie: `__Host-hof=${browser}` });
    assert.equal(res.status, 303);
    const fresh = COOKIE.exec(res.headers.get('set-cookie') ?? '')?.[1];
    assert.ok(fresh);
    const all = [ownerSession, browser, phone, annaExpired, ownerExpired, fresh];
    assert.deepEqual(await sessionTokens(...all), {
      known: [ownerSession, phone, fresh],
      other: 0,
    });
  });

  test('a failed transaction: 500, no session, no cookie', async (t) => {
    const { app } = await found(t);
    try {
      await pool.query('ALTER TABLE sessions RENAME TO sessions_away');
      const res = await signIn(app, 'owner', PASSWORD);
      assert.equal(res.status, 500);
      assert.equal(res.headers.get('set-cookie'), null);
    } finally {
      await pool.query('ALTER TABLE IF EXISTS sessions_away RENAME TO sessions');
    }
    assert.equal(await count('sessions'), 1);
  });
});

describe('refused sign-in', () => {
  // owner (1) from founding; anna (2) may enter; bors (3) is disabled; vera (4) has a stored
  // hash that cannot be read. All four-letter logins, so the pages differ in nothing else.
  async function court(t: TestContext) {
    const founded = await found(t);
    await addUser('anna');
    await addUser('bors', PASSWORD_HASH, true);
    await addUser('vera', 'not an argon2 hash');
    return founded;
  }

  const long = 'x'.repeat(257);
  const cases: [string, string, string, string, number][] = [
    // name, login, password, log line, Argon2 computations
    [
      'wrong password',
      'anna',
      'a wrong password, long enough',
      'warn login_failed user_id=2 username=anna ip=- reason=wrong_password',
      1,
    ],
    ['unknown login', 'nemo', PASSWORD, 'warn login_failed reason=unknown_user ip=-', 1],
    ['login of the wrong form', '-nemo', PASSWORD, 'warn login_failed reason=unknown_user ip=-', 0],
    [
      'password over 256, known login',
      'anna',
      long,
      'warn login_failed user_id=2 username=anna ip=- reason=wrong_password',
      0,
    ],
    [
      'password over 256, unknown login',
      'nemo',
      long,
      'warn login_failed reason=unknown_user ip=-',
      0,
    ],
    [
      'disabled user, wrong password',
      'bors',
      'a wrong password, long enough',
      'warn login_failed user_id=3 username=bors ip=- reason=wrong_password',
      1,
    ],
    [
      'disabled user, password over 256',
      'bors',
      long,
      'warn login_failed user_id=3 username=bors ip=- reason=wrong_password',
      0,
    ],
    ['unreadable stored hash', 'vera', PASSWORD, 'error password_hash_unreadable user_id=4', 1],
  ];
  for (const [name, username, typed, logLine, expectedArgon2] of cases) {
    test(`${name}: 400, the common error, nothing written, ${expectedArgon2} Argon2`, async (t) => {
      const { app, lines } = await court(t);
      const before = await pool.query('SELECT * FROM users ORDER BY id');
      const logged = lines.length;
      const { result: res, argon2 } = await countArgon2(() => signIn(app, username, typed));
      assert.equal(argon2, expectedArgon2);
      assert.equal(res.status, 400);
      assert.equal(res.headers.get('set-cookie'), null);
      const page = await res.text();
      assert.ok(
        page.includes('<p id="login-error" class="note note-error">Неверный логин или пароль.</p>'),
      );
      for (const field of ['username', 'password']) {
        assert.match(page, new RegExp(`name="${field}"[^>]*aria-describedby="login-error"`), field);
      }
      assert.ok(page.includes(`value="${username}"`));
      assert.ok(!page.includes(typed));
      assert.deepEqual(lines.slice(logged), [logLine]);
      assert.equal(await count('sessions'), 1);
      assert.deepEqual((await pool.query('SELECT * FROM users ORDER BY id')).rows, before.rows);
    });
  }

  test('unknown login, wrong password, disabled with a wrong one, unreadable: one and the same answer', async (t) => {
    const { app } = await court(t);
    const answers = await Promise.all(
      [
        ['anna', 'a wrong password, long enough'],
        ['nemo', PASSWORD],
        ['bors', 'a wrong password, long enough'],
        ['vera', PASSWORD],
      ].map(async ([username, typed]) => {
        const res = await signIn(app, username!, typed!);
        return {
          status: res.status,
          headers: [...res.headers].sort(),
          page: (await res.text()).replace(`value="${username}"`, 'value="…"'),
        };
      }),
    );
    for (const answer of answers.slice(1)) assert.deepEqual(answer, answers[0]);
  });

  // M11.6: only the right password learns that the key was taken away.
  test('disabled user, right password: 400, the key taken away, nothing written, 1 Argon2', async (t) => {
    const { app, lines } = await court(t);
    const before = await pool.query('SELECT * FROM users ORDER BY id');
    const { result: res, argon2 } = await countArgon2(() => signIn(app, 'bors', PASSWORD));
    assert.equal(argon2, 1);
    assert.equal(res.status, 400);
    assert.equal(res.headers.get('set-cookie'), null);
    const page = await res.text();
    assert.ok(
      page.includes(
        '<p id="login-error" class="note note-error">Ключ от двора забран. Чтобы вернуться, обратитесь к хозяину двора.</p>',
      ),
    );
    assert.ok(!page.includes('Неверный логин или пароль'));
    for (const field of ['username', 'password']) {
      assert.match(page, new RegExp(`name="${field}"[^>]*aria-describedby="login-error"`), field);
    }
    assert.ok(!page.includes(PASSWORD));
    assert.equal(lines.at(-1), 'warn login_failed user_id=3 username=bors ip=- reason=disabled');
    assert.equal(await count('sessions'), 1);
    assert.deepEqual((await pool.query('SELECT * FROM users ORDER BY id')).rows, before.rows);
  });

  test('the unknown login is not written to the log', async (t) => {
    const { app, lines } = await court(t);
    const typed = 'my.secret.pass';
    await signIn(app, typed, PASSWORD);
    assert.ok(!lines.join('\n').includes(typed));
    assert.equal(lines.at(-1), 'warn login_failed reason=unknown_user ip=-');
  });
});

describe('dummy password hash', () => {
  test('the Argon2 counter sees one computation per hash', async () => {
    assert.equal((await countArgon2(() => hashPassword(PASSWORD))).argon2, 1);
  });

  test('the profile of a real hash, and no password matches it', async () => {
    const phc = /^\$argon2id\$v=19\$(m=\d+,t=\d+,p=\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/;
    const dummy = phc.exec(await newDummyPasswordHash());
    const real = phc.exec(await hashPassword(PASSWORD));
    assert.ok(dummy && real);
    assert.equal(dummy[1], 'm=19456,t=2,p=1');
    assert.equal(dummy[1], real[1]);
    assert.equal(Buffer.from(dummy[2]!, 'base64').length, 16);
    assert.equal(Buffer.from(dummy[3]!, 'base64').length, 32);
    for (const typed of [PASSWORD, '', 'x'.repeat(256)]) {
      assert.equal(await verifyPassword(typed, DUMMY_HASH), 'wrong');
    }
    assert.notEqual(await newDummyPasswordHash(), DUMMY_HASH);
  });
});

describe('sign-in racing a password reset or a disable', () => {
  // The rival changes anna's row and holds the lock; sign-in has already checked the old
  // password with Argon2 and waits on FOR UPDATE until the rival commits.
  async function race(t: TestContext, change: string, message: string) {
    const { app, token: ownerSession, lines } = await found(t);
    const anna = await addUser('anna');
    const browser = await addSession(anna);
    const expired = await addSession(anna, true);
    const rival = await pool.connect();
    try {
      await rival.query('BEGIN');
      await rival.query(change, [anna]);
      const pending = signIn(app, 'anna', PASSWORD, { cookie: `__Host-hof=${browser}` });
      await waitForLock();
      await rival.query('COMMIT');
      const res = await pending;
      assert.equal(res.status, 400);
      assert.equal(res.headers.get('set-cookie'), null);
      assert.ok((await res.text()).includes(message));
    } finally {
      rival.release();
    }
    // ROLLBACK: neither the expired session nor this browser's old one was deleted, and no new
    // session was made.
    assert.deepEqual(await sessionTokens(ownerSession, browser, expired), {
      known: [ownerSession, browser, expired],
      other: 0,
    });
    return lines;
  }

  test('the password changed: 400, nothing deleted, no session', async (t) => {
    const otherHash = await hashPassword('another password for anna');
    const lines = await race(
      t,
      `UPDATE users SET password_hash = '${otherHash}' WHERE id = $1`,
      'Неверный логин или пароль.',
    );
    assert.equal(
      lines.at(-1),
      'warn login_failed user_id=2 username=anna ip=- reason=password_changed',
    );
  });

  // M11.6: the password was right, so the page says that the key was taken away.
  test('the user was disabled: 400, the key taken away, nothing deleted, no session', async (t) => {
    const lines = await race(
      t,
      'UPDATE users SET is_disabled = true WHERE id = $1',
      'Ключ от двора забран. Чтобы вернуться, обратитесь к хозяину двора.',
    );
    assert.equal(lines.at(-1), 'warn login_failed user_id=2 username=anna ip=- reason=disabled');
  });
});

describe('GET /session (M11.6)', () => {
  async function sessionRows() {
    const { rows } = await pool.query<{ token_hash: Buffer; user_id: number; expires_at: Date }>(
      'SELECT token_hash, user_id, expires_at FROM sessions ORDER BY token_hash',
    );
    return rows;
  }

  test('a live session: 204, no body, no-store; nothing written, the session not extended', async (t) => {
    const { app, cookie } = await found(t);
    const before = await sessionRows();
    for (const method of ['GET', 'HEAD']) {
      const res = await app.request('/session?next=%2F%2Fevil.example', {
        method,
        headers: { host: HOST, cookie },
      });
      assert.equal(res.status, 204, method);
      assert.equal(res.headers.get('cache-control'), 'no-store', method);
      assert.equal(res.headers.get('set-cookie'), null, method);
      assert.equal(res.headers.get('location'), null, method);
      assert.equal(await res.text(), '', method);
    }
    assert.deepEqual(await sessionRows(), before);
  });

  test('expired, signed out, key taken away, none: 401, no-store, the cookie left for /login', async (t) => {
    const { app, cookie: owner } = await found(t);
    const anna = await addUser('anna');
    const expired = await addSession(anna, true);
    const signedOut = await addSession(anna);
    await post(app, '/logout', {}, { cookie: `__Host-hof=${signedOut}` });
    const revoked = await addSession(anna);
    await post(app, `/admin/users/${anna}/disable`, {}, { cookie: owner });
    const before = await sessionRows();
    const asked: Record<string, string>[] = [
      { cookie: `__Host-hof=${expired}` },
      { cookie: `__Host-hof=${signedOut}` },
      { cookie: `__Host-hof=${revoked}` },
      { cookie: '__Host-hof=not-a-token' },
      {},
    ];
    for (const headers of asked) {
      const res = await get(app, '/session', headers);
      assert.equal(res.status, 401, JSON.stringify(headers));
      assert.equal(res.headers.get('cache-control'), 'no-store');
      assert.equal(res.headers.get('set-cookie'), null);
      assert.equal(res.headers.get('location'), null);
      assert.equal(await res.text(), '');
    }
    assert.deepEqual(await sessionRows(), before);
  });
});

describe('sign-out', () => {
  test('the courtyard has the way out', async (t) => {
    const { app, cookie } = await found(t);
    const page = await (await get(app, '/', { cookie })).text();
    assert.ok(
      page.includes('<form method="post" action="/logout" data-fx="logout" data-door="gate">'),
    );
    assert.ok(page.includes('Покинуть двор'));
  });

  test('ends the session of this browser only and clears the cookie', async (t) => {
    const { app, token, cookie } = await found(t);
    const phone = await addSession(1);
    const res = await post(app, '/logout', {}, { cookie });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/login');
    assert.equal(res.headers.get('set-cookie'), CLEARED_COOKIE);
    assert.deepEqual(await sessionTokens(token, phone), { known: [phone], other: 0 });
    const after = await get(app, '/', { cookie });
    assert.equal(after.headers.get('location'), '/login?next=%2F');
    assert.equal((await get(app, '/', { cookie: `__Host-hof=${phone}` })).status, 200);
  });

  test('needs no session: the same answer without one, nothing deleted', async (t) => {
    const { app } = await found(t);
    for (const headers of [
      {},
      { cookie: '__Host-hof=not-a-token' },
      { cookie: `__Host-hof=${newSessionToken()}` },
    ]) {
      const res = await post(app, '/logout', {}, headers);
      assert.equal(res.status, 303);
      assert.equal(res.headers.get('location'), '/login');
      assert.equal(res.headers.get('set-cookie'), CLEARED_COOKIE);
    }
    assert.equal(await count('sessions'), 1);
  });

  // Chrome keeps the page left by the way out for Back, and restores the page the sign-in led to
  // although its cookie is deleted. The sign-in page, once it has come, asks the browser to forget
  // the pages it kept (Clear-Site-Data: "cache") — never its storage, where the settings of
  // «Звуки и движение» are.
  test('the sign-in page makes the browser forget the pages it kept, not its storage', async (t) => {
    const { app, cookie } = await found(t);
    const forget = '<link rel="stylesheet" href="/forget.css" />';
    assert.ok((await (await get(app, '/login')).text()).includes(forget));
    const refused = await post(app, '/login', { username: 'nobody', password: 'not the password' });
    assert.equal(refused.status, 400);
    assert.ok((await refused.text()).includes(forget));
    for (const path of ['/', '/account']) {
      assert.ok(!(await (await get(app, path, { cookie })).text()).includes('/forget.css'), path);
    }
    for (const headers of [{}, { cookie }] as Record<string, string>[]) {
      const res = await get(app, '/forget.css', headers);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('clear-site-data'), '"cache"');
      assert.equal(res.headers.get('cache-control'), 'no-store');
      assert.equal(res.headers.get('content-type'), 'text/css; charset=utf-8');
      assert.equal(await res.text(), '');
    }
  });

  test('needs Origin like every POST', async (t) => {
    const { app, cookie } = await found(t);
    const res = await app.request('/logout', {
      method: 'POST',
      headers: { host: HOST, 'content-type': FORM, cookie },
    });
    assert.equal(res.status, 403);
    assert.equal(await count('sessions'), 1);
  });
});

describe('my chambers', () => {
  test('need a session: GET keeps the way back, POST goes to /login', async (t) => {
    const { app } = await found(t);
    const page = await get(app, '/account');
    assert.equal(page.status, 303);
    assert.equal(page.headers.get('location'), '/login?next=%2Faccount');
    const change = await post(app, '/account/password', passwordFields(PASSWORD, NEW_PASSWORD));
    assert.equal(change.status, 303);
    assert.equal(change.headers.get('location'), '/login');
    assert.equal(change.headers.get('set-cookie'), null);
    assert.equal(await verifyPassword(PASSWORD, await hashOf(1)), 'valid');
  });

  test('the administrator: login · хозяин двора, the form, the way out and back', async (t) => {
    const { app, cookie } = await found(t);
    const res = await get(app, '/account', { cookie });
    assert.equal(res.status, 200);
    const page = await res.text();
    assert.ok(linksIn(part(page, '<nav class="banner"', '</nav>')).includes('/ Двор'));
    for (const text of [
      '<h1 class="ribbon ribbon-md"><span>Мои покои</span></h1>',
      '<span class="muted">owner · хозяин двора</span>',
      '<form class="framed chambers-password" method="post" action="/account/password">',
      '<h2 class="title t-3">Сменить пароль</h2>',
      '<label for="current">Текущий пароль</label>',
      'name="current"',
      '<label for="password">Новый пароль</label>',
      'name="password"',
      '<label for="password2">Ещё раз</label>',
      'name="password2"',
      'Не короче 15 символов. На других устройствах вы выйдете со двора.',
      '<button type="submit" class="btn btn-blue">Сменить пароль</button>',
      '<form class="chambers-out" method="post" action="/logout" data-fx="logout" data-door="gate">',
      '<button type="submit" class="btn" aria-describedby="logout-hint">',
      'на этом устройстве; всё во дворе останется на месте',
    ]) {
      assert.ok(squeeze(page).includes(text), text);
    }
    assert.match(page, /name="current"\s+type="password"\s+autocomplete="current-password"/);
    assert.match(page, /name="password2?"\s+type="password"\s+autocomplete="new-password"/);
    assert.ok(!page.includes('Пароль сменён.'));
    // «Звуки и движение» between the password and the way out, hidden until fx.js shows it.
    const settings = page.indexOf('<section id="fx-settings" class="framed fx-settings" hidden>');
    assert.ok(settings > page.indexOf('action="/account/password"'));
    assert.ok(settings < page.indexOf('action="/logout"', page.indexOf('chambers-password')));
  });

  test('anyone else: only the login', async (t) => {
    const { app } = await found(t);
    const anna = await addSession(await addUser('anna'));
    const page = await (await get(app, '/account', { cookie: `__Host-hof=${anna}` })).text();
    assert.ok(squeeze(page).includes('<span class="muted">anna</span>'));
    assert.ok(!page.includes('хозяин двора'));
  });

  test('done=password shows the message; any other done is ignored', async (t) => {
    const { app, cookie } = await found(t);
    const done = await (await get(app, '/account?done=password', { cookie })).text();
    assert.ok(done.includes('<p class="note">Пароль сменён.</p>'));
    for (const path of ['/account?done=x', '/account?done=Password', '/account?created=1']) {
      const page = await (await get(app, path, { cookie })).text();
      assert.ok(!page.includes('Пароль сменён.'), path);
    }
  });

  test('the courtyard leads to my chambers', async (t) => {
    const { app, cookie } = await found(t);
    const page = await (await get(app, '/', { cookie })).text();
    assert.ok(
      linksIn(part(page, '<nav class="banner"', '</nav>')).includes(
        '/account Мои покои owner · хозяин',
      ),
    );
  });
});

describe('change of my password', () => {
  test('new hash, every old session ended, a new one for this browser', async (t) => {
    const { app, token, cookie, lines } = await found(t);
    const phone = await addSession(1);
    const anna = await addSession(await addUser('anna'));
    const { result: res, argon2 } = await countArgon2(() =>
      changePassword(app, cookie, passwordFields(PASSWORD, NEW_PASSWORD), {
        'x-real-ip': '203.0.113.7',
      }),
    );
    // One to check the current password, one to hash the new one.
    assert.equal(argon2, 2);
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/account?done=password');
    const fresh = COOKIE.exec(res.headers.get('set-cookie') ?? '')?.[1];
    assert.ok(fresh);
    assert.notEqual(fresh, token);
    assert.deepEqual(await sessionTokens(token, phone, anna, fresh), {
      known: [anna, fresh],
      other: 0,
    });
    assert.equal(lines.at(-1), 'info password_changed user_id=1 username=owner ip=203.0.113.7');

    // This browser stays in with the new session; the old ones are gone.
    assert.equal((await get(app, '/account', { cookie: `__Host-hof=${fresh}` })).status, 200);
    for (const old of [token, phone]) {
      const res = await get(app, '/account', { cookie: `__Host-hof=${old}` });
      assert.equal(res.headers.get('location'), '/login?next=%2Faccount');
    }
    assert.equal((await get(app, '/', { cookie: `__Host-hof=${anna}` })).status, 200);

    // The old password no longer opens the gate, the new one does.
    assert.equal(await verifyPassword(PASSWORD, await hashOf(1)), 'wrong');
    assert.equal(await verifyPassword(NEW_PASSWORD, await hashOf(1)), 'valid');
    assert.equal((await signIn(app, 'owner', PASSWORD)).status, 400);
    assert.equal((await signIn(app, 'owner', NEW_PASSWORD)).status, 303);
  });

  test('a repeat typed in another Unicode form is the same password', async (t) => {
    const { app, cookie } = await found(t);
    const nfc = 'новый пароль: ёлка, йогурт и чай'.normalize('NFC');
    const res = await changePassword(app, cookie, {
      current: PASSWORD,
      password: nfc,
      password2: nfc.normalize('NFD'),
    });
    assert.equal(res.status, 303);
    assert.equal(await verifyPassword(nfc, await hashOf(1)), 'valid');
  });

  const refusals: [string, Record<string, string>, string, string, number][] = [
    // name, fields, field with the error, message, Argon2 computations
    [
      'wrong current password',
      passwordFields('a wrong password, long enough', NEW_PASSWORD),
      'current',
      'Текущий пароль не подходит.',
      1,
    ],
    [
      'current password over 256',
      passwordFields('x'.repeat(257), NEW_PASSWORD),
      'current',
      'Текущий пароль не подходит.',
      0,
    ],
    [
      'new password shorter than 15',
      passwordFields(PASSWORD, 'a'.repeat(14)),
      'password',
      'Пароль — от 15 до 256 символов.',
      0,
    ],
    [
      'new password over 256',
      passwordFields(PASSWORD, 'a'.repeat(257)),
      'password',
      'Пароль — от 15 до 256 символов.',
      0,
    ],
    [
      'repeat does not match',
      { current: PASSWORD, password: NEW_PASSWORD, password2: NEW_PASSWORD + '!' },
      'password2',
      'Пароли не совпадают.',
      0,
    ],
  ];
  for (const [name, fields, field, message, expectedArgon2] of refusals) {
    test(`${name}: 400 at «${field}», no password shown, nothing changed`, async (t) => {
      const { app, token, cookie } = await found(t);
      const phone = await addSession(1);
      const before = await hashOf(1);
      const { result: res, argon2 } = await countArgon2(() => changePassword(app, cookie, fields));
      assert.equal(argon2, expectedArgon2);
      assert.equal(res.status, 400);
      assert.equal(res.headers.get('set-cookie'), null);
      const page = await res.text();
      assertFieldError(page, field, field === 'current' ? '' : 'password-hint', message);
      for (const typed of Object.values(fields)) {
        assert.ok(!page.includes(typed), `page shows ${typed}`);
      }
      assert.equal(await hashOf(1), before);
      assert.deepEqual(await sessionTokens(token, phone), { known: [token, phone], other: 0 });
    });
  }

  test('an unreadable current hash: the same 400, the event in the log without the hash', async (t) => {
    const { app, token, cookie, lines } = await found(t);
    await pool.query("UPDATE users SET password_hash = 'not an argon2 hash' WHERE id = 1");
    const logged = lines.length;
    const { result: res, argon2 } = await countArgon2(() =>
      changePassword(app, cookie, passwordFields(PASSWORD, NEW_PASSWORD)),
    );
    // The stored string is refused before Argon2, and no new hash is made.
    assert.equal(argon2, 0);
    assert.equal(res.status, 400);
    assert.ok(
      (await res.text()).includes(
        '<p id="current-error" class="err-text">Текущий пароль не подходит.</p>',
      ),
    );
    assert.deepEqual(lines.slice(logged), ['error password_hash_unreadable user_id=1']);
    assert.equal(await hashOf(1), 'not an argon2 hash');
    assert.deepEqual(await sessionTokens(token), { known: [token], other: 0 });
  });

  test('a failed transaction keeps the old hash and the old sessions', async (t) => {
    const { app, token, cookie } = await found(t);
    const phone = await addSession(1);
    // New sessions cannot be written: the transaction fails after the new hash is written and
    // the old sessions are deleted, before COMMIT.
    await pool.query('ALTER TABLE sessions ADD CONSTRAINT no_new_sessions CHECK (false) NOT VALID');
    try {
      const res = await changePassword(app, cookie, passwordFields(PASSWORD, NEW_PASSWORD));
      assert.equal(res.status, 500);
      assert.equal(res.headers.get('set-cookie'), null);
    } finally {
      await pool.query('ALTER TABLE sessions DROP CONSTRAINT IF EXISTS no_new_sessions');
    }
    assert.equal(await verifyPassword(PASSWORD, await hashOf(1)), 'valid');
    assert.deepEqual(await sessionTokens(token, phone), { known: [token, phone], other: 0 });
    assert.equal((await get(app, '/account', { cookie })).status, 200);
  });
});

describe('change of my password racing a reset or a disable', () => {
  // The rival changes the row and holds the lock; the change has already checked the current
  // password and made the new hash, and waits on FOR UPDATE until the rival commits.
  async function race(t: TestContext, change: string) {
    const { app, token: ownerSession } = await found(t);
    const anna = await addUser('anna');
    const browser = await addSession(anna);
    const phone = await addSession(anna);
    const rival = await pool.connect();
    const counter = argon2Counter();
    try {
      await rival.query('BEGIN');
      await rival.query(change, [anna]);
      const pending = changePassword(
        app,
        `__Host-hof=${browser}`,
        passwordFields(PASSWORD, NEW_PASSWORD),
      );
      await waitForLock();
      // Both Argon2 computations are done before the transaction waits for the row.
      assert.equal(counter.started(), 2);
      await rival.query('COMMIT');
      const res = await pending;
      assert.equal(counter.started(), 2);
      assert.equal(res.status, 303);
      assert.equal(res.headers.get('location'), '/login');
      assert.equal(res.headers.get('set-cookie'), null);
    } finally {
      counter.stop();
      rival.release();
    }
    // ROLLBACK: the sessions are not this request's to delete, and no new one was made.
    assert.deepEqual(await sessionTokens(ownerSession, browser, phone), {
      known: [ownerSession, browser, phone],
      other: 0,
    });
    return anna;
  }

  test('the hash changed: /login, the rival’s hash stays', async (t) => {
    const otherHash = await hashPassword('another password for anna');
    const anna = await race(t, `UPDATE users SET password_hash = '${otherHash}' WHERE id = $1`);
    assert.equal(await hashOf(anna), otherHash);
  });

  test('the user was disabled: /login, the password unchanged', async (t) => {
    const anna = await race(t, 'UPDATE users SET is_disabled = true WHERE id = $1');
    assert.equal(await hashOf(anna), PASSWORD_HASH);
  });
});

describe('log audit, M2–M3', () => {
  test('setup, sign-in, failed sign-in, password change, sign-out: no secret in any line', async (t) => {
    const { app, key, lines } = await boot(t);
    const secrets: string[] = [];
    const remember = (...values: string[]) => secrets.push(...values);
    const tokenOf = (res: Response) => {
      const token = COOKIE.exec(res.headers.get('set-cookie') ?? '')?.[1];
      assert.ok(token, 'no session cookie');
      remember(token, hashSessionToken(token).toString('hex'));
      return token;
    };
    // A stored hash and its parts: the whole PHC string, the salt, the hash.
    const rememberHash = async () => {
      const phc = await hashOf(1);
      remember(phc, ...phc.split('$').slice(-2));
    };

    // The gate key: the right one, a wrong one, both as typed and without hyphens.
    const wrongKey = 'ZZZZZ-ZZZZZ-ZZZZZ-ZZZZZ';
    remember(key, key.replaceAll('-', ''), wrongKey, wrongKey.replaceAll('-', ''));
    // Logins that look like secrets: people type passwords into the login field.
    const unknownLogins = ['s3cr3t.typed-as-login', 'My Secret Pass Phrase'];
    const typed = ['too short', 'any password at all', 'a wrong password, long enough'];
    remember(PASSWORD, NEW_PASSWORD, ...unknownLogins, ...typed);

    // Setup: a wrong key, a short password, then the founding.
    await post(app, '/setup', setupFields(wrongKey));
    await post(app, '/setup', { ...setupFields(key), password: typed[0]!, password2: typed[0]! });
    const founded = tokenOf(await post(app, '/setup', setupFields(key)));
    await rememberHash();
    // Sign-in: unknown logins, a wrong password, then a success replacing the founding session.
    for (const login of unknownLogins) await signIn(app, login, typed[1]!);
    await signIn(app, 'owner', typed[2]!);
    const signedIn = tokenOf(
      await signIn(app, 'owner', PASSWORD, { cookie: `__Host-hof=${founded}` }),
    );
    // Password change, then sign-out.
    const changed = tokenOf(
      await changePassword(app, `__Host-hof=${signedIn}`, passwordFields(PASSWORD, NEW_PASSWORD)),
    );
    await rememberHash();
    await post(app, '/logout', {}, { cookie: `__Host-hof=${changed}` });

    // The key appears in one place only: the line that announces it at startup.
    assert.equal(lines[0], `info gate_key key=${key}`);
    // Every other line, exactly: identifiers of the existing user are allowed, nothing else.
    assert.deepEqual(lines.slice(1), [
      'warn gate_key_rejected ip=-',
      'info court_founded user_id=1 username=owner ip=-',
      'warn login_failed reason=unknown_user ip=-',
      'warn login_failed reason=unknown_user ip=-',
      'warn login_failed user_id=1 username=owner ip=- reason=wrong_password',
      'info login user_id=1 username=owner ip=-',
      'info password_changed user_id=1 username=owner ip=-',
    ]);
    for (const line of lines.slice(1)) {
      for (const secret of secrets) {
        assert.ok(!line.includes(secret), `log line «${line}» contains ${secret}`);
      }
      assert.ok(!line.includes('$argon2id'), line);
    }
  });
});

// «Приближённые» (M4): what the administrator types for a new user.
function newUserFields(username: string, initial = NEW_PASSWORD) {
  return { username, password: initial };
}

function acceptUser(app: App, cookie: string, fields: Record<string, string>, headers = {}) {
  return post(app, '/admin/users', fields, { cookie, ...headers });
}

async function userRow(username: string) {
  const { rows } = await pool.query<{
    id: number;
    password_hash: string;
    is_admin: boolean;
    is_disabled: boolean;
  }>('SELECT id, password_hash, is_admin, is_disabled FROM users WHERE username = $1', [username]);
  return rows;
}

const FORBIDDEN_H1 = '<h1 class="title t-1">Сюда только хозяину</h1>';
const NOT_FOUND_H1 = '<h1 class="title t-1">Такой тропы во дворе нет</h1>';

describe('the pages of the administrator: who gets in', () => {
  test('no session: GET and HEAD keep the way back, POST goes to /login, nobody is added', async (t) => {
    const { app, lines } = await found(t);
    const disabled = await addSession(await addUser('anna', PASSWORD_HASH, true));
    const logged = lines.length;
    for (const cookie of [
      undefined,
      '__Host-hof=not-a-token',
      `__Host-hof=${newSessionToken()}`,
      `__Host-hof=${disabled}`,
    ]) {
      const headers: Record<string, string> = cookie === undefined ? {} : { cookie };
      const name = cookie ?? 'no cookie';
      const page = await get(app, '/admin/users?created=2', headers);
      assert.equal(page.status, 303, name);
      assert.equal(page.headers.get('location'), '/login?next=%2Fadmin%2Fusers%3Fcreated%3D2');
      const head = await app.request('/admin/users', {
        method: 'HEAD',
        headers: { host: HOST, ...headers },
      });
      assert.equal(head.status, 303, name);
      assert.equal(head.headers.get('location'), '/login?next=%2Fadmin%2Fusers');
      const { result: accept, argon2 } = await countArgon2(() =>
        post(app, '/admin/users', newUserFields('boris'), headers),
      );
      assert.equal(argon2, 0, name);
      assert.equal(accept.status, 303, name);
      assert.equal(accept.headers.get('location'), '/login', name);
    }
    assert.equal(await count('users'), 2);
    assert.deepEqual(lines.slice(logged), []);
  });

  test('a user who is not the administrator: 403 on GET, HEAD and POST, nothing written, no Argon2', async (t) => {
    const { app, lines } = await found(t);
    const anna = `__Host-hof=${await addSession(await addUser('anna'))}`;
    const logged = lines.length;
    const page = await get(app, '/admin/users', { cookie: anna });
    assert.equal(page.status, 403);
    const head = await app.request('/admin/users', {
      method: 'HEAD',
      headers: { host: HOST, cookie: anna },
    });
    assert.equal(head.status, 403);
    assert.equal(await head.text(), '');
    for (const fields of [newUserFields('boris'), newUserFields('', ''), { anything: 'else' }]) {
      const { result: res, argon2 } = await countArgon2(() => acceptUser(app, anna, fields));
      assert.equal(argon2, 0);
      assert.equal(res.status, 403);
      assert.ok((await res.text()).includes(FORBIDDEN_H1));
    }
    assert.equal(await count('users'), 2);
    assert.deepEqual(await userRow('boris'), []);
    // Neither the refusal nor the form is written to the log.
    assert.deepEqual(lines.slice(logged), []);
  });

  test('the 403 page: its texts, the common headers, nothing from the request', async (t) => {
    const { app } = await found(t);
    const anna = `__Host-hof=${await addSession(await addUser('anna'))}`;
    const plain = await get(app, '/admin/users', { cookie: anna });
    const loaded = await get(
      app,
      '/admin/users?created=2&next=%3Cscript%3Ealert(1)%3C%2Fscript%3E',
      {
        cookie: anna,
        'x-real-ip': '203.0.113.7',
      },
    );
    for (const res of [plain, loaded]) {
      assert.equal(res.status, 403);
      assert.match(res.headers.get('content-type') ?? '', /^text\/html/);
      assert.equal(res.headers.get('cache-control'), 'no-store');
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
      assert.match(res.headers.get('content-security-policy') ?? '', /^default-src 'none'/);
    }
    const page = await plain.text();
    for (const text of [
      '<title>Сюда только хозяину</title>',
      FORBIDDEN_H1,
      '<p class="muted">Это место двора открыто только хозяину. Если нужно, попросите его.</p>',
      '<a class="btn btn-blue" href="/" data-fx="door">Во двор</a>',
    ]) {
      assert.ok(page.includes(text), text);
    }
    // The same page whatever the request carried: no login, no query, no address.
    assert.equal(await loaded.text(), page);
    // The page names its own two scripts (§6); the one of the query never reaches it.
    for (const absent of ['anna', 'alert', '<script>', 'created', '203.0.113.7', 'admin']) {
      assert.ok(!page.includes(absent), absent);
    }
  });

  test('the administrator gets in', async (t) => {
    const { app, cookie } = await found(t);
    assert.equal((await get(app, '/admin/users', { cookie })).status, 200);
    const head = await app.request('/admin/users', {
      method: 'HEAD',
      headers: { host: HOST, cookie },
    });
    assert.equal(head.status, 200);
  });

  test('any other /admin/… address: the common 404 for a guest, a user and the administrator', async (t) => {
    const { app, cookie } = await found(t);
    const anna = `__Host-hof=${await addSession(await addUser('anna'))}`;
    for (const [who, headers] of [
      ['guest', {}],
      ['user', { cookie: anna }],
      ['administrator', { cookie }],
    ] as const) {
      for (const path of ['/admin', '/admin/', '/admin/users/', '/admin/foo', '/admin/users/x/y']) {
        for (const res of [
          await get(app, path, headers),
          await post(app, path, newUserFields('boris'), headers),
        ]) {
          const name = `${who} ${path}`;
          assert.equal(res.status, 404, name);
          assert.ok((await res.text()).includes(NOT_FOUND_H1), name);
        }
      }
    }
    assert.equal(await count('users'), 2);
  });

  test('the way to Приближённые: from the courtyard and my chambers, for the administrator only', async (t) => {
    const { app, cookie } = await found(t);
    const anna = `__Host-hof=${await addSession(await addUser('anna'))}`;
    for (const path of ['/', '/account']) {
      const own = await (await get(app, path, { cookie })).text();
      const banner = linksIn(part(own, '<nav class="banner"', '</nav>'));
      assert.ok(banner.includes('/admin/users Приближённые'), path);
      const other = await (await get(app, path, { cookie: anna })).text();
      assert.ok(!other.includes('Приближённые'), path);
      assert.ok(!other.includes('/admin/users'), path);
    }
  });
});

describe('Приближённые', () => {
  test('only the administrator: the empty state and the form', async (t) => {
    const { app, cookie } = await found(t);
    const res = await get(app, '/admin/users', { cookie });
    assert.equal(res.status, 200);
    const page = await res.text();
    for (const text of [
      '<title>Hof — приближённые</title>',
      '<nav class="banner" aria-label="Hof">',
      '<h1 class="ribbon ribbon-md"><span>Приближённые</span></h1>',
      '<h2 class="title t-2">Пока у двора только хозяин</h2>',
      '<form class="framed residents-new" method="post" action="/admin/users">',
      '<h2 class="title t-3">Принять ко двору</h2>',
      '<label for="username">Логин</label>',
      '<label for="password">Начальный пароль</label>',
      '<button type="submit" class="btn btn-blue">Принять</button>',
    ]) {
      assert.ok(page.includes(text), text);
    }
    assert.ok(
      squeeze(page).includes(
        `<img class="vignette" src="${asset('img/empty-residents.webp')}" alt="" draggable="false" />`,
      ),
    );
    for (const text of [
      'На ключнице один ключ — ваш. Примите ко двору семью или друзей: у каждого будет свой ключ и свои мешки.',
      'Пароль виден, чтобы его можно было передать. Человек сменит его в своих покоях.',
    ]) {
      assert.ok(plain(page).includes(text), text);
    }
    // Both fields are plain text without autofill; the password is shown while it is typed.
    assert.match(page, /name="username"\s+type="text"\s+autocomplete="off"/);
    assert.match(page, /name="password"\s+type="text"\s+autocomplete="off"/);
    assert.ok(!page.includes('<a class="link-plain'), 'no card to open');
    // The empty board instead of the list.
    assert.ok(!page.includes('class="keys"'));
    assert.deepEqual(keysIn(page), []);
    assert.ok(!page.includes('хозяин, это вы'));
  });

  test('everyone: the administrator first and without a link, the others by login', async (t) => {
    const { app, cookie } = await found(t);
    await addUser('zoe');
    await addUser('anna', PASSWORD_HASH, true);
    await addUser('boris');
    const page = await (await get(app, '/admin/users', { cookie })).text();
    // A key with its tag, or the empty hook of a person without the key; each person has a way
    // to their card, the administrator has none.
    assert.ok(page.includes('<ul class="keys" aria-label="Ключница">'));
    assert.deepEqual(keysIn(page), [
      'key-tag | owner хозяин, это вы',
      'hook-empty | anna Ключ взят Открыть › | /admin/users/3',
      'key-tag | boris С ключом Открыть › | /admin/users/4',
      'key-tag | zoe С ключом Открыть › | /admin/users/2',
    ]);
    assert.ok(
      squeeze(page).includes(
        '<a class="link-plain small" href="/admin/users/3" data-fx="flip-fwd" data-keep>Открыть ›</a>',
      ),
    );
    assert.ok(!page.includes('href="/admin/users/1"'));
    assert.ok(!page.includes('Пока у двора только хозяин'));
  });

  // M13.10: a login on its key wraps after «_», «.», «-», not before its last letter; the text of
  // the element is the login, character for character.
  test('M13.10: a login may wrap after its separators, its text the login itself', async (t) => {
    const { app, cookie } = await found(t);
    const logins = {
      tomato_executor: 'tomato_<wbr />executor',
      aleksandrkonstantinovichvolkonsk: 'aleksandrkonstantinovichvolkonsk',
      ab: 'ab',
      'anna-maria.van_der_berg': 'anna-<wbr />maria.<wbr />van_<wbr />der_<wbr />berg',
      x__y: 'x__<wbr />y',
      'a.-_b': 'a.-_<wbr />b',
      z_: 'z_',
    };
    for (const login of Object.keys(logins)) await addUser(login);
    const page = await (await get(app, '/admin/users', { cookie })).text();
    const names = [...page.matchAll(/<li class="key"[^>]*>[\s\S]*?<b>([\s\S]*?)<\/b>/g)].map(
      ([, name]) => name!,
    );
    for (const [login, drawn] of Object.entries(logins)) {
      assert.ok(names.includes(drawn), login);
      assert.equal(drawn.replaceAll('<wbr />', ''), login, 'nothing added, nothing lost');
    }
    assert.ok(
      names.every((name) => !/[\u00AD\u200B\s]/.test(name.replaceAll('<wbr />', ''))),
      'no soft hyphen, no zero-width space, no space',
    );
    // Only the key board: the card of the person keeps the login whole.
    const card = await (await get(app, '/admin/users/2', { cookie })).text();
    assert.ok(card.includes('tomato_executor') && !card.includes('<wbr'));
  });

  test('M13.10: each part of a login on a key is escaped as text', async () => {
    const drawn = String(await html`${keyName('<i>&"x\'_y.<b>')}`);
    assert.equal(drawn, '&lt;i&gt;&amp;&quot;x&#39;_<wbr />y.<wbr />&lt;b&gt;');
  });
});

describe('Принять ко двору', () => {
  test('a new user: 303 with created, an enabled ordinary row, the password works, the log line', async (t) => {
    const { app, token, cookie, lines } = await found(t);
    const { result: res, argon2 } = await countArgon2(() =>
      acceptUser(app, cookie, newUserFields(' Anna '), { 'x-real-ip': '203.0.113.7' }),
    );
    assert.equal(argon2, 1);
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/admin/users?created=2');
    assert.equal(res.headers.get('set-cookie'), null);
    assert.equal(
      lines.at(-1),
      'info user_created user_id=2 username=anna admin_id=1 ip=203.0.113.7',
    );

    const [row] = await userRow('anna');
    assert.ok(row);
    assert.equal(row.id, 2);
    assert.equal(row.is_admin, false);
    assert.equal(row.is_disabled, false);
    assert.equal(await verifyPassword(NEW_PASSWORD, row.password_hash), 'valid');
    assert.ok(!lines.at(-1)!.includes(NEW_PASSWORD));
    assert.ok(!lines.at(-1)!.includes(row.password_hash.split('$').at(-1)!));
    // The administrator stays signed in with the same session.
    assert.deepEqual(await sessionTokens(token), { known: [token], other: 0 });

    const page = await (await get(app, '/admin/users?created=2', { cookie })).text();
    assert.ok(
      squeeze(page).includes(
        '<p class="note">Ключ для anna готов. Передайте логин и начальный пароль лично.</p>',
      ),
    );
    assert.ok(keysIn(page).includes('key-tag | anna С ключом Открыть › | /admin/users/2'));
    assert.ok(!page.includes(NEW_PASSWORD));

    // The new person signs in with the initial password.
    const signedIn = await signIn(app, 'anna', NEW_PASSWORD);
    assert.equal(signedIn.status, 303);
    assert.equal(signedIn.headers.get('location'), '/');
  });

  test('created: only the plain id of an ordinary user in the list, anything else is ignored', async (t) => {
    const { app, cookie } = await found(t);
    await addUser('anna');
    const message = 'готов. Передайте логин и начальный пароль лично.';
    const shown = await (await get(app, '/admin/users?created=2', { cookie })).text();
    assert.ok(shown.includes(`Ключ для anna ${message}`));
    for (const created of ['1', '3', '02', '2.0', ' 2', '2 ', '-2', 'abc', '', '2147483648']) {
      const path = `/admin/users?created=${encodeURIComponent(created)}`;
      const page = await (await get(app, path, { cookie })).text();
      assert.ok(!page.includes(message), JSON.stringify(created));
    }
    const other = await (await get(app, '/admin/users?done=password', { cookie })).text();
    assert.ok(!other.includes(message));
  });

  const refusals: [string, Record<string, string>, 'username' | 'password', string, number][] = [
    // name, fields, field with the error, message, Argon2 computations
    [
      'a login of the wrong form',
      newUserFields('<b>anna</b>'),
      'username',
      'Логин: латиница, цифры, точка, дефис и подчёркивание, до 32 символов, первый символ — буква или цифра.',
      0,
    ],
    [
      'no login',
      newUserFields(''),
      'username',
      'Логин: латиница, цифры, точка, дефис и подчёркивание, до 32 символов, первый символ — буква или цифра.',
      0,
    ],
    [
      'a password shorter than 15',
      newUserFields('boris', 'a'.repeat(14)),
      'password',
      'Пароль — от 15 до 256 символов.',
      0,
    ],
    [
      'a password over 256',
      newUserFields('boris', 'a'.repeat(257)),
      'password',
      'Пароль — от 15 до 256 символов.',
      0,
    ],
    ['a taken login', newUserFields('anna'), 'username', 'Логин занят.', 1],
    ['a taken login in capitals', newUserFields(' ANNA '), 'username', 'Логин занят.', 1],
    ['the login of the administrator', newUserFields('owner'), 'username', 'Логин занят.', 1],
  ];
  for (const [name, fields, field, message, expectedArgon2] of refusals) {
    test(`${name}: 400 at «${field}», the login kept, no password shown, nobody added`, async (t) => {
      const { app, cookie, lines } = await found(t);
      await addUser('anna');
      const logged = lines.length;
      const { result: res, argon2 } = await countArgon2(() => acceptUser(app, cookie, fields));
      assert.equal(argon2, expectedArgon2);
      assert.equal(res.status, 400);
      const page = await res.text();
      assertFieldError(page, field, field === 'password' ? 'password-hint' : '', message);
      // The login as typed, escaped; the password never.
      const escaped = fields.username!.replaceAll('<', '&lt;').replaceAll('>', '&gt;');
      assert.ok(page.includes(`value="${escaped}"`), escaped);
      assert.ok(!page.includes(fields.password!), 'page shows the password');
      assert.ok(!page.includes('class="note"'), 'no message of a new key');
      // The same page: the list is there.
      assert.deepEqual(keysIn(page), [
        'key-tag | owner хозяин, это вы',
        'key-tag | anna С ключом Открыть › | /admin/users/2',
      ]);
      assert.equal(await count('users'), 2);
      assert.deepEqual(lines.slice(logged), []);
    });
  }

  test('one login from two places at once: the second INSERT waits, then «Логин занят.»', async (t) => {
    const { app, cookie } = await found(t);
    const rival = await pool.connect();
    try {
      await rival.query('BEGIN');
      await rival.query('INSERT INTO users (username, password_hash) VALUES ($1, $2)', [
        'anna',
        PASSWORD_HASH,
      ]);
      const pending = acceptUser(app, cookie, newUserFields('anna'));
      await waitForLock();
      // It is the INSERT that waits: on the unique index, for the rival's transaction.
      const { rows } = await pool.query<{ query: string }>(
        "SELECT query FROM pg_stat_activity WHERE datname = 'hof_test' AND wait_event_type = 'Lock'",
      );
      assert.equal(rows.length, 1);
      assert.match(rows[0]!.query, /^INSERT INTO users \(username, password_hash\)/);
      await rival.query('COMMIT');
      const res = await pending;
      assert.equal(res.status, 400);
      assert.ok(
        (await res.text()).includes('<p id="username-error" class="err-text">Логин занят.</p>'),
      );
    } finally {
      rival.release();
    }
    const rows = await userRow('anna');
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.password_hash, PASSWORD_HASH);
  });

  test('any other refusal of the database is unexpected: 500, not «Логин занят.»', async (t) => {
    const { app, cookie, lines } = await found(t);
    for (const [name, add, drop] of [
      [
        'another unique index',
        'CREATE UNIQUE INDEX users_one_row ON users ((true))',
        'DROP INDEX IF EXISTS users_one_row',
      ],
      [
        'a check',
        'ALTER TABLE users ADD CONSTRAINT no_new_users CHECK (false) NOT VALID',
        'ALTER TABLE users DROP CONSTRAINT IF EXISTS no_new_users',
      ],
    ] as const) {
      await pool.query(add);
      try {
        const logged = lines.length;
        const res = await acceptUser(app, cookie, newUserFields('anna'));
        assert.equal(res.status, 500, name);
        const page = await res.text();
        assert.ok(page.includes('Во дворе что-то стряслось'), name);
        assert.ok(!page.includes('Логин занят.'), name);
        assert.equal(lines.length, logged + 1, name);
        assert.match(
          lines.at(-1)!,
          /^error unexpected_error method=POST path=\/admin\/users /,
          name,
        );
      } finally {
        await pool.query(drop);
      }
    }
    assert.equal(await count('users'), 1);
  });
});

// The card of a person (M4.2): the reset form, sent as the administrator types it.
function resetFor(
  app: App,
  cookie: string,
  id: number | string,
  typed: string,
  headers: Record<string, string> = {},
) {
  return post(app, `/admin/users/${id}/password`, { password: typed }, { cookie, ...headers });
}

// The query of hof_test that waits for a lock, once there is one.
async function waitingQuery(): Promise<string> {
  await waitForLock();
  const { rows } = await pool.query<{ query: string }>(
    "SELECT query FROM pg_stat_activity WHERE datname = 'hof_test' AND wait_event_type = 'Lock'",
  );
  assert.equal(rows.length, 1);
  return rows[0]!.query;
}

// Compared with the page squeezed (squeeze).
const RESET_MESSAGE = '<p class="note">Пароль для anna сброшен. Передайте новый пароль лично.</p>';

describe('the card of a person: who gets in', () => {
  test('no session: GET keeps the way back, POST goes to /login, nothing changed, no Argon2', async (t) => {
    const { app } = await found(t);
    const anna = await addUser('anna');
    const annaSession = await addSession(anna);
    // A wrong :id is still the address of a known route: the session is asked for first.
    for (const path of [
      '/admin/users/2',
      '/admin/users/1',
      '/admin/users/abc',
      '/admin/users/99',
    ]) {
      const res = await get(app, path);
      assert.equal(res.status, 303, path);
      assert.equal(res.headers.get('location'), `/login?next=${encodeURIComponent(path)}`);
    }
    for (const id of ['2', 'abc']) {
      const { result: res, argon2 } = await countArgon2(() =>
        post(app, `/admin/users/${id}/password`, { password: NEW_PASSWORD }),
      );
      assert.equal(argon2, 0, id);
      assert.equal(res.status, 303, id);
      assert.equal(res.headers.get('location'), '/login', id);
    }
    assert.equal(await hashOf(anna), PASSWORD_HASH);
    // anna's session and the administrator's from the founding.
    assert.deepEqual(await sessionTokens(annaSession), { known: [annaSession], other: 1 });
  });

  test('a user who is not the administrator: one and the same 403 for any id, no Argon2', async (t) => {
    const { app } = await found(t);
    const anna = await addUser('anna');
    const annaSession = await addSession(anna);
    const boris = `__Host-hof=${await addSession(await addUser('boris'))}`;
    const forbidden = await (await get(app, '/admin/users', { cookie: boris })).text();
    assert.ok(forbidden.includes(FORBIDDEN_H1));
    // anna, boris himself, the administrator, nobody, and ids of the wrong form: the answer does
    // not tell which of them exists.
    for (const id of ['2', '3', '1', '99', '0', '01', 'abc', '2147483648']) {
      const page = await get(app, `/admin/users/${id}`, { cookie: boris });
      assert.equal(page.status, 403, id);
      assert.equal(await page.text(), forbidden, id);
      const { result: reset, argon2 } = await countArgon2(() =>
        resetFor(app, boris, id, NEW_PASSWORD),
      );
      assert.equal(argon2, 0, id);
      assert.equal(reset.status, 403, id);
      assert.equal(await reset.text(), forbidden, id);
    }
    assert.equal(await hashOf(anna), PASSWORD_HASH);
    assert.deepEqual(await sessionTokens(annaSession), { known: [annaSession], other: 2 });
  });

  test('other addresses around a card: the common 404 for a guest, a user and the administrator', async (t) => {
    const { app, cookie } = await found(t);
    await addUser('anna');
    const boris = `__Host-hof=${await addSession(await addUser('boris'))}`;
    for (const [who, headers] of [
      ['guest', {}],
      ['user', { cookie: boris }],
      ['administrator', { cookie }],
    ] as const) {
      for (const path of ['/admin/users/2/', '/admin/users/2/foo', '/admin/users/2/password/x']) {
        for (const res of [
          await get(app, path, headers),
          await post(app, path, { password: NEW_PASSWORD }, headers),
        ]) {
          assert.equal(res.status, 404, `${who} ${path}`);
          assert.ok((await res.text()).includes(NOT_FOUND_H1), `${who} ${path}`);
        }
      }
    }
    // The administrator on a known address with a method it does not have.
    for (const res of [
      await get(app, '/admin/users/2/password', { cookie }),
      await post(app, '/admin/users/2', { password: NEW_PASSWORD }, { cookie }),
    ]) {
      assert.equal(res.status, 404);
    }
    assert.equal(await hashOf(2), PASSWORD_HASH);
  });
});

describe('the card of a person', () => {
  test('the person, their key, the reset form, the way back', async (t) => {
    const { app, cookie } = await found(t);
    await addUser('anna');
    const res = await get(app, '/admin/users/2', { cookie });
    assert.equal(res.status, 200);
    const page = await res.text();
    for (const text of [
      '<title>Hof — anna</title>',
      '<nav class="banner" aria-label="Hof">',
      '<h1 class="title t-1">anna</h1>',
      '<span class="badge">С ключом</span>',
      '<h2 class="title t-3">Сбросить пароль</h2>',
      'action="/admin/users/2/password"',
      '<label for="password">Новый начальный пароль</label>',
      '<button type="submit" class="btn btn-blue">Сбросить пароль</button>',
    ]) {
      assert.ok(page.includes(text), text);
    }
    assert.ok(
      squeeze(page).includes(
        `<span class="card-key"><img src="${asset('img/key-tag.webp')}" alt="" draggable="false" /></span>`,
      ),
    );
    assert.ok(
      squeeze(page).includes(
        '<a class="back" href="/admin/users#user-2" data-fx="flip-back" data-keep><span>Приближённые</span></a>',
      ),
    );
    assert.ok(
      plain(page).includes(
        'anna выйдет со двора на всех устройствах. Передайте новый пароль лично.',
      ),
    );
    // Plain text without autofill: the administrator sees what is typed. No repeat field.
    assert.match(page, /name="password"\s+type="text"\s+autocomplete="off"/);
    assert.equal((page.match(/<input/g) ?? []).length, 1);
    assert.ok(!page.includes('сброшен'));
  });

  test('a disabled person: «Ключ взят»', async (t) => {
    const { app, cookie } = await found(t);
    await addUser('anna', PASSWORD_HASH, true);
    const page = await (await get(app, '/admin/users/2', { cookie })).text();
    assert.ok(page.includes('<span class="badge">Ключ взят</span>'));
    assert.ok(
      squeeze(page).includes(
        `<img src="${asset('img/hook-empty.webp')}" alt="" draggable="false" />`,
      ),
    );
    assert.ok(!page.includes('С ключом'));
    assert.ok(!page.includes('key-tag'));
  });

  test('done=password shows the message; any other done is ignored', async (t) => {
    const { app, cookie } = await found(t);
    await addUser('anna');
    const done = await (await get(app, '/admin/users/2?done=password', { cookie })).text();
    assert.ok(squeeze(done).includes(RESET_MESSAGE));
    for (const query of ['?done=x', '?done=Password', '?created=2', '']) {
      const page = await (await get(app, `/admin/users/2${query}`, { cookie })).text();
      assert.ok(!page.includes('сброшен'), query);
    }
  });

  test('a wrong id, nobody, or the administrator: the common 404, no Argon2, nothing changed', async (t) => {
    const { app, cookie } = await found(t);
    const anna = await addUser('anna');
    const annaSession = await addSession(anna);
    const owner = await hashOf(1);
    for (const id of [
      '0',
      '-1',
      '01',
      '02',
      '2.0',
      '+2',
      '0x2',
      'abc',
      '%20',
      '2147483648',
      '9999999999',
      '99999999999',
      '2147483647',
      '99',
      '1',
    ]) {
      const page = await get(app, `/admin/users/${id}`, { cookie });
      assert.equal(page.status, 404, id);
      assert.ok((await page.text()).includes(NOT_FOUND_H1), id);
      const { result: reset, argon2 } = await countArgon2(() =>
        resetFor(app, cookie, id, NEW_PASSWORD),
      );
      assert.equal(reset.status, 404, id);
      assert.equal(argon2, 0, id);
    }
    assert.equal(await hashOf(anna), PASSWORD_HASH);
    assert.equal(await hashOf(1), owner);
    assert.deepEqual(await sessionTokens(annaSession), { known: [annaSession], other: 1 });
  });

  test('a login is escaped wherever it is shown', async (t) => {
    const { app, cookie } = await found(t);
    const login = '<i>x</i>&amp;';
    // The CHECK on users.username lets no markup in; it is dropped for this test only.
    await pool.query('ALTER TABLE users DROP CONSTRAINT users_username_format');
    try {
      const id = await addUser(login);
      for (const res of [
        await get(app, `/admin/users/${id}`, { cookie }),
        await get(app, `/admin/users/${id}?done=password`, { cookie }),
        await resetFor(app, cookie, id, 'too short'),
        await get(app, '/admin/users', { cookie }),
      ]) {
        const page = await res.text();
        assert.ok(page.includes('&lt;i&gt;x&lt;/i&gt;&amp;amp;'), page);
        assert.ok(!page.includes('<i>'), page);
      }
    } finally {
      await pool.query("DELETE FROM users WHERE username !~ '^[a-z0-9][a-z0-9._-]{0,31}$'");
      await pool.query(
        "ALTER TABLE users ADD CONSTRAINT users_username_format CHECK (username ~ '^[a-z0-9][a-z0-9._-]{0,31}$')",
      );
    }
  });
});

describe('reset of a password by the administrator', () => {
  test('a new hash, every session of the person ended and no new one, the others stay', async (t) => {
    const { app, token: ownerSession, cookie, lines } = await found(t);
    const anna = await addUser('anna');
    const boris = await addUser('boris');
    const annaBrowser = await addSession(anna);
    const annaPhone = await addSession(anna);
    const borisSession = await addSession(boris);
    const logged = lines.length;

    const { result: res, argon2 } = await countArgon2(() =>
      resetFor(app, cookie, anna, NEW_PASSWORD, { 'x-real-ip': '203.0.113.7' }),
    );
    assert.equal(argon2, 1);
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/admin/users/2?done=password');
    assert.equal(res.headers.get('set-cookie'), null);
    assert.deepEqual(lines.slice(logged), [
      'info password_reset user_id=2 username=anna by=admin admin_id=1 ip=203.0.113.7',
    ]);

    // Both sessions of anna are gone and none was made for her; the administrator and boris
    // keep theirs.
    assert.deepEqual(await sessionTokens(ownerSession, annaBrowser, annaPhone, borisSession), {
      known: [ownerSession, borisSession],
      other: 0,
    });
    for (const old of [annaBrowser, annaPhone]) {
      const away = await get(app, '/', { cookie: `__Host-hof=${old}` });
      assert.equal(away.headers.get('location'), '/login?next=%2F');
    }
    assert.equal((await get(app, '/', { cookie: `__Host-hof=${borisSession}` })).status, 200);
    assert.equal((await get(app, '/admin/users', { cookie })).status, 200);

    // The new password opens the gate, the old one does not; nothing else of anna changed.
    const [row] = await userRow('anna');
    assert.ok(row);
    assert.equal(row.is_disabled, false);
    assert.equal(row.is_admin, false);
    assert.equal(await verifyPassword(NEW_PASSWORD, row.password_hash), 'valid');
    assert.equal(await verifyPassword(PASSWORD, row.password_hash), 'wrong');
    assert.equal(await hashOf(boris), PASSWORD_HASH);

    // After the redirect: the message, once more only as a page.
    const page = await (await get(app, res.headers.get('location')!, { cookie })).text();
    assert.ok(squeeze(page).includes(RESET_MESSAGE));
    assert.equal(await hashOf(anna), row.password_hash);

    assert.equal((await signIn(app, 'anna', PASSWORD)).status, 400);
    assert.equal((await signIn(app, 'anna', NEW_PASSWORD)).status, 303);

    // No password and no hash in the answers or in any log line.
    const secrets = [NEW_PASSWORD, row.password_hash, ...row.password_hash.split('$').slice(-2)];
    for (const text of [await res.text(), res.headers.get('location')!, page, ...lines]) {
      for (const secret of secrets) assert.ok(!text.includes(secret), `«${text}» has ${secret}`);
    }
  });

  test('a disabled person gets the new password, stays disabled, has no session', async (t) => {
    const { app, cookie, lines } = await found(t);
    const anna = await addUser('anna', PASSWORD_HASH, true);
    // A row a disabled user should not have; the reset ends it all the same.
    const stale = await addSession(anna);
    const res = await resetFor(app, cookie, anna, NEW_PASSWORD);
    assert.equal(res.status, 303);
    const [row] = await userRow('anna');
    assert.ok(row);
    assert.equal(row.is_disabled, true);
    assert.equal(await verifyPassword(NEW_PASSWORD, row.password_hash), 'valid');
    assert.deepEqual(await sessionTokens(stale), { known: [], other: 1 });
    // The new password alone does not let a disabled person in.
    assert.equal((await signIn(app, 'anna', NEW_PASSWORD)).status, 400);
    assert.equal(lines.at(-1), 'warn login_failed user_id=2 username=anna ip=- reason=disabled');
  });

  const refusals: [string, Record<string, string>][] = [
    ['a password shorter than 15', { password: 'a'.repeat(14) }],
    ['a password over 256', { password: 'b'.repeat(257) }],
    ['no password field', {}],
  ];
  for (const [name, fields] of refusals) {
    test(`${name}: 400 on the card, no password shown, nothing changed, no Argon2`, async (t) => {
      const { app, cookie, lines } = await found(t);
      const anna = await addUser('anna');
      const annaSession = await addSession(anna);
      const logged = lines.length;
      const { result: res, argon2 } = await countArgon2(() =>
        post(app, '/admin/users/2/password', fields, { cookie }),
      );
      assert.equal(argon2, 0);
      assert.equal(res.status, 400);
      const page = await res.text();
      assert.ok(page.includes('<h1 class="title t-1">anna</h1>'));
      assertFieldError(page, 'password', 'password-hint', 'Пароль — от 15 до 256 символов.');
      if (fields.password !== undefined) assert.ok(!page.includes(fields.password));
      assert.ok(!page.includes('сброшен'));
      assert.equal(await hashOf(anna), PASSWORD_HASH);
      assert.deepEqual(await sessionTokens(annaSession), { known: [annaSession], other: 1 });
      assert.deepEqual(lines.slice(logged), []);
    });
  }

  test('the transaction fails after UPDATE: 500, the old hash and sessions stay, no log line', async (t) => {
    const { app, cookie, lines } = await found(t);
    const anna = await addUser('anna');
    const annaSession = await addSession(anna);
    // DELETE FROM sessions is refused by the database, after UPDATE users went through. Sessions
    // are still read, so the session of the administrator works.
    await pool.query(
      "CREATE FUNCTION refuse_for_test() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'refused for the test'; END $$",
    );
    await pool.query(
      'CREATE TRIGGER sessions_no_delete BEFORE DELETE ON sessions FOR EACH STATEMENT EXECUTE FUNCTION refuse_for_test()',
    );
    try {
      const res = await resetFor(app, cookie, anna, NEW_PASSWORD);
      assert.equal(res.status, 500);
      const page = await res.text();
      assert.ok(page.includes('Во дворе что-то стряслось'));
      assert.ok(!page.includes(NEW_PASSWORD));
    } finally {
      await pool.query('DROP TRIGGER IF EXISTS sessions_no_delete ON sessions');
      await pool.query('DROP FUNCTION IF EXISTS refuse_for_test()');
    }
    assert.equal(await hashOf(anna), PASSWORD_HASH);
    assert.deepEqual(await sessionTokens(annaSession), { known: [annaSession], other: 1 });
    assert.match(
      lines.at(-1)!,
      /^error unexpected_error method=POST path=\/admin\/users\/2\/password error="refused for the test" /,
    );
    assert.ok(!lines.some((line) => line.includes('password_reset')));
    assert.ok(!lines.some((line) => line.includes(NEW_PASSWORD)));
  });
});

describe('reset by the administrator racing a sign-in', () => {
  test('the sign-in is halfway: the reset waits on UPDATE, then ends the new session', async (t) => {
    const { app, token: ownerSession, cookie } = await found(t);
    const anna = await addUser('anna');
    // POST /login in the middle of its transaction: the row locked with FOR UPDATE, its new
    // session written, no COMMIT yet.
    const signingIn = await pool.connect();
    let annaToken: string;
    try {
      await signingIn.query('BEGIN');
      await signingIn.query(
        'SELECT password_hash, is_disabled FROM users WHERE id = $1 FOR UPDATE',
        [anna],
      );
      annaToken = await createSession(signingIn, anna);
      const pending = resetFor(app, cookie, anna, NEW_PASSWORD);
      // The reset waits for the row before it deletes anything.
      assert.match(await waitingQuery(), /^UPDATE users SET password_hash/);
      await signingIn.query('COMMIT');
      const res = await pending;
      assert.equal(res.status, 303);
    } finally {
      signingIn.release();
    }
    // The session of that sign-in did not outlive the reset.
    assert.deepEqual(await sessionTokens(ownerSession, annaToken), {
      known: [ownerSession],
      other: 0,
    });
    const away = await get(app, '/', { cookie: `__Host-hof=${annaToken}` });
    assert.equal(away.headers.get('location'), '/login?next=%2F');
    assert.equal(await verifyPassword(NEW_PASSWORD, await hashOf(anna)), 'valid');
  });

  test('the reset goes first: a sign-in with the old password waits behind it, then fails', async (t) => {
    const { app, token: ownerSession, cookie, lines } = await found(t);
    const anna = await addUser('anna');
    // Something holds the row, so both line up for it: the reset first, then the sign-in, which
    // has already checked the old password with Argon2.
    const holder = await pool.connect();
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [anna]);
      const reset = resetFor(app, cookie, anna, NEW_PASSWORD);
      await waitForLock(1);
      const login = signIn(app, 'anna', PASSWORD);
      await waitForLock(2);
      await holder.query('COMMIT');
      assert.equal((await reset).status, 303);
      const refused = await login;
      assert.equal(refused.status, 400);
      assert.equal(refused.headers.get('set-cookie'), null);
    } finally {
      holder.release();
    }
    assert.ok(
      lines.includes('warn login_failed user_id=2 username=anna ip=- reason=password_changed'),
    );
    assert.deepEqual(await sessionTokens(ownerSession), { known: [ownerSession], other: 0 });
    assert.equal((await signIn(app, 'anna', NEW_PASSWORD)).status, 303);
  });
});

// The key of a person (M4.3): «Забрать ключ» and «Вернуть ключ» from the card.
function keyAction(
  app: App,
  cookie: string,
  id: number | string,
  action: 'disable' | 'enable',
  headers: Record<string, string> = {},
) {
  return post(app, `/admin/users/${id}/${action}`, {}, { cookie, ...headers });
}

async function isDisabled(userId: number): Promise<boolean> {
  const { rows } = await pool.query<{ is_disabled: boolean }>(
    'SELECT is_disabled FROM users WHERE id = $1',
    [userId],
  );
  return rows[0]!.is_disabled;
}

// After a request: every client is back in the pool, no connection was left inside a
// transaction, and nobody holds the row of the user.
async function assertNothingHeld(userId: number): Promise<void> {
  assert.equal(pool.totalCount - pool.idleCount, 0, 'a client was not released');
  const { rows } = await pool.query<{ open: number }>(
    "SELECT count(*)::int AS open FROM pg_stat_activity WHERE datname = 'hof_test' AND state LIKE 'idle in transaction%'",
  );
  assert.equal(rows[0]!.open, 0, 'a transaction was left open');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE NOWAIT', [userId]);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
}

describe('the key of a person: who gets in', () => {
  test('no session: POST disable and enable go to /login, nothing changed, no log line', async (t) => {
    const { app, lines } = await found(t);
    const anna = await addUser('anna');
    const annaSession = await addSession(anna);
    const boris = await addUser('boris', PASSWORD_HASH, true);
    const logged = lines.length;
    for (const path of [
      '/admin/users/2/disable',
      '/admin/users/3/enable',
      '/admin/users/abc/disable',
      '/admin/users/1/disable',
    ]) {
      const { result: res, argon2 } = await countArgon2(() => post(app, path, {}));
      assert.equal(argon2, 0, path);
      assert.equal(res.status, 303, path);
      assert.equal(res.headers.get('location'), '/login', path);
    }
    assert.equal(await isDisabled(anna), false);
    assert.equal(await isDisabled(boris), true);
    assert.deepEqual(await sessionTokens(annaSession), { known: [annaSession], other: 1 });
    assert.deepEqual(lines.slice(logged), []);
  });

  test('a user who is not the administrator: the same 403 for any id, nothing changed', async (t) => {
    const { app, lines } = await found(t);
    const anna = await addUser('anna');
    const annaSession = await addSession(anna);
    const carl = await addUser('carl', PASSWORD_HASH, true);
    const boris = `__Host-hof=${await addSession(await addUser('boris'))}`;
    const forbidden = await (await get(app, '/admin/users', { cookie: boris })).text();
    assert.ok(forbidden.includes(FORBIDDEN_H1));
    const logged = lines.length;
    for (const id of ['2', '3', '4', '1', '99', '0', 'abc']) {
      for (const action of ['disable', 'enable'] as const) {
        const { result: res, argon2 } = await countArgon2(() => keyAction(app, boris, id, action));
        assert.equal(argon2, 0, `${action} ${id}`);
        assert.equal(res.status, 403, `${action} ${id}`);
        assert.equal(await res.text(), forbidden, `${action} ${id}`);
      }
    }
    assert.equal(await isDisabled(anna), false);
    assert.equal(await isDisabled(carl), true);
    assert.equal(await isDisabled(1), false);
    // anna's, boris's and the administrator's sessions all stay.
    assert.deepEqual(await sessionTokens(annaSession), { known: [annaSession], other: 2 });
    assert.deepEqual(lines.slice(logged), []);
  });

  test('other addresses: the common 404 for a guest, a user and the administrator', async (t) => {
    const { app, cookie } = await found(t);
    const anna = await addUser('anna');
    const boris = `__Host-hof=${await addSession(await addUser('boris'))}`;
    for (const [who, headers] of [
      ['guest', {}],
      ['user', { cookie: boris }],
      ['administrator', { cookie }],
    ] as const) {
      for (const path of [
        '/admin/users/2/disable/',
        '/admin/users/2/enable/',
        '/admin/users/2/disable/x',
        '/admin/users/2/foo',
        '/admin/foo',
      ]) {
        const res = await post(app, path, {}, headers);
        assert.equal(res.status, 404, `${who} ${path}`);
        assert.ok((await res.text()).includes(NOT_FOUND_H1), `${who} ${path}`);
      }
    }
    // The administrator on a known address with a method it does not have.
    for (const path of ['/admin/users/2/disable', '/admin/users/2/enable']) {
      assert.equal((await get(app, path, { cookie })).status, 404, path);
    }
    assert.equal(await isDisabled(anna), false);
  });

  test('a wrong id, nobody, or the administrator: 404 on both, nothing changed', async (t) => {
    const { app, token: ownerSession, cookie, lines } = await found(t);
    const anna = await addUser('anna');
    const annaSession = await addSession(anna);
    const logged = lines.length;
    for (const id of ['0', '-1', '01', '2.0', 'abc', '2147483648', '2147483647', '99', '1']) {
      for (const action of ['disable', 'enable'] as const) {
        const res = await keyAction(app, cookie, id, action);
        assert.equal(res.status, 404, `${action} ${id}`);
        assert.ok((await res.text()).includes(NOT_FOUND_H1), `${action} ${id}`);
      }
    }
    // The administrator keeps the key and the session; anna is untouched.
    assert.equal(await isDisabled(1), false);
    assert.equal(await isDisabled(anna), false);
    assert.deepEqual(await sessionTokens(ownerSession, annaSession), {
      known: [ownerSession, annaSession],
      other: 0,
    });
    assert.deepEqual(lines.slice(logged), []);
    await assertNothingHeld(1);
  });
});

describe('Забрать ключ', () => {
  test('disabled at once: every session of the person ended, nobody else touched', async (t) => {
    const { app, token: ownerSession, cookie, lines } = await found(t);
    const anna = await addUser('anna');
    const boris = await addUser('boris');
    const annaBrowser = await addSession(anna);
    const annaPhone = await addSession(anna);
    const borisSession = await addSession(boris);
    const logged = lines.length;

    const { result: res, argon2 } = await countArgon2(() =>
      keyAction(app, cookie, anna, 'disable', { 'x-real-ip': '203.0.113.7' }),
    );
    assert.equal(argon2, 0);
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/admin/users/2');
    assert.equal(res.headers.get('set-cookie'), null);
    assert.deepEqual(lines.slice(logged), [
      'info user_disabled user_id=2 username=anna admin_id=1 ip=203.0.113.7',
    ]);

    assert.equal(await isDisabled(anna), true);
    assert.equal(await hashOf(anna), PASSWORD_HASH);
    assert.equal(await isDisabled(boris), false);
    assert.deepEqual(await sessionTokens(ownerSession, annaBrowser, annaPhone, borisSession), {
      known: [ownerSession, borisSession],
      other: 0,
    });
    await assertNothingHeld(anna);

    // anna is out at her next click, and her right password does not let her in again: it is
    // told that the key was taken away (M11.6).
    for (const old of [annaBrowser, annaPhone]) {
      const away = await get(app, '/', { cookie: `__Host-hof=${old}` });
      assert.equal(away.headers.get('location'), '/login?next=%2F');
    }
    const refused = await signIn(app, 'anna', PASSWORD);
    assert.equal(refused.status, 400);
    assert.ok(
      (await refused.text()).includes(
        'Ключ от двора забран. Чтобы вернуться, обратитесь к хозяину двора.',
      ),
    );
    assert.equal(lines.at(-1), 'warn login_failed user_id=2 username=anna ip=- reason=disabled');

    // The card after the redirect, and the list.
    const card = await (await get(app, '/admin/users/2', { cookie })).text();
    assert.ok(card.includes('<span class="badge">Ключ взят</span>'));
    assert.ok(card.includes('action="/admin/users/2/enable"'));
    const list = await (await get(app, '/admin/users', { cookie })).text();
    assert.ok(keysIn(list).includes('hook-empty | anna Ключ взят Открыть › | /admin/users/2'));
  });

  test('again for a person already disabled: UPDATE and DELETE again, 303, a new log line', async (t) => {
    const { app, cookie, lines } = await found(t);
    const anna = await addUser('anna', PASSWORD_HASH, true);
    // A session a disabled person should not have, written straight into the table: the repeat
    // must end it all the same, not stop at «already disabled».
    const stale = await addSession(anna);
    for (const round of [1, 2]) {
      const res = await keyAction(app, cookie, anna, 'disable');
      assert.equal(res.status, 303, `round ${round}`);
      assert.equal(res.headers.get('location'), '/admin/users/2');
      assert.equal(lines.at(-1), 'info user_disabled user_id=2 username=anna admin_id=1 ip=-');
    }
    assert.equal(lines.filter((line) => line.startsWith('info user_disabled')).length, 2);
    assert.equal(await isDisabled(anna), true);
    assert.deepEqual(await sessionTokens(stale), { known: [], other: 1 });
  });

  // The database refuses one step of the transaction; nothing of it stays. Each case: [where,
  // how to make it fail, how to undo that].
  const failures: [string, string, string][] = [
    [
      'at DELETE, after UPDATE',
      'CREATE TRIGGER sessions_no_delete BEFORE DELETE ON sessions FOR EACH STATEMENT EXECUTE FUNCTION refuse_for_test()',
      'DROP TRIGGER IF EXISTS sessions_no_delete ON sessions',
    ],
    [
      // A deferred trigger runs at COMMIT, after UPDATE and DELETE went through.
      'at COMMIT, after UPDATE and DELETE',
      'CREATE CONSTRAINT TRIGGER users_refuse_at_commit AFTER UPDATE ON users DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION refuse_for_test()',
      'DROP TRIGGER IF EXISTS users_refuse_at_commit ON users',
    ],
  ];
  for (const [where, breakIt, repair] of failures) {
    test(`a failure ${where}: 500, ROLLBACK, the session stays, no log line`, async (t) => {
      const { app, cookie, lines } = await found(t);
      const anna = await addUser('anna');
      const annaSession = await addSession(anna);
      const logged = lines.length;
      await pool.query(
        "CREATE FUNCTION refuse_for_test() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'refused for the test'; END $$",
      );
      await pool.query(breakIt);
      try {
        const res = await keyAction(app, cookie, anna, 'disable');
        assert.equal(res.status, 500);
        assert.ok((await res.text()).includes('Во дворе что-то стряслось'));
        // The client is back, outside any transaction, and the row is free.
        await assertNothingHeld(anna);
      } finally {
        await pool.query(repair);
        await pool.query('DROP FUNCTION IF EXISTS refuse_for_test()');
      }
      assert.equal(await isDisabled(anna), false);
      assert.deepEqual(await sessionTokens(annaSession), { known: [annaSession], other: 1 });
      assert.equal(lines.length, logged + 1);
      assert.match(
        lines.at(-1)!,
        /^error unexpected_error method=POST path=\/admin\/users\/2\/disable error="refused for the test" /,
      );
      // And the same request goes through once the database lets it.
      assert.equal((await keyAction(app, cookie, anna, 'disable')).status, 303);
      assert.equal(await isDisabled(anna), true);
    });
  }
});

describe('Вернуть ключ', () => {
  test('the person may sign in again with the same password; no session comes back', async (t) => {
    const { app, token: ownerSession, cookie, lines } = await found(t);
    const anna = await addUser('anna');
    const before = await addSession(anna);
    assert.equal((await keyAction(app, cookie, anna, 'disable')).status, 303);
    const logged = lines.length;

    const { result: res, argon2 } = await countArgon2(() =>
      keyAction(app, cookie, anna, 'enable', { 'x-real-ip': '203.0.113.7' }),
    );
    assert.equal(argon2, 0);
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/admin/users/2');
    assert.equal(res.headers.get('set-cookie'), null);
    assert.deepEqual(lines.slice(logged), [
      'info user_enabled user_id=2 username=anna admin_id=1 ip=203.0.113.7',
    ]);
    assert.equal(await isDisabled(anna), false);
    assert.equal(await hashOf(anna), PASSWORD_HASH);
    // No session was made, and the one from before the key was taken stays gone.
    assert.deepEqual(await sessionTokens(ownerSession, before), {
      known: [ownerSession],
      other: 0,
    });
    const away = await get(app, '/', { cookie: `__Host-hof=${before}` });
    assert.equal(away.headers.get('location'), '/login?next=%2F');

    // She signs in herself, with the password she had.
    assert.equal((await signIn(app, 'anna', PASSWORD)).status, 303);
    const card = await (await get(app, '/admin/users/2', { cookie })).text();
    assert.ok(card.includes('<span class="badge">С ключом</span>'));
    assert.ok(card.includes('action="/admin/users/2/disable"'));
  });

  test('again for a person who has the key: 303, a new log line, the sessions untouched', async (t) => {
    const { app, cookie, lines } = await found(t);
    const anna = await addUser('anna');
    const annaSession = await addSession(anna);
    for (const round of [1, 2]) {
      const res = await keyAction(app, cookie, anna, 'enable');
      assert.equal(res.status, 303, `round ${round}`);
      assert.equal(lines.at(-1), 'info user_enabled user_id=2 username=anna admin_id=1 ip=-');
    }
    assert.equal(await isDisabled(anna), false);
    assert.deepEqual(await sessionTokens(annaSession), { known: [annaSession], other: 1 });
  });
});

describe('the card: the key of the court', () => {
  test('with the key: «С ключом», the text, «Забрать ключ»; the reset and the way back stay', async (t) => {
    const { app, cookie } = await found(t);
    await addUser('anna');
    const res = await get(app, '/admin/users/2', { cookie });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.match(res.headers.get('content-security-policy') ?? '', /^default-src 'none'/);
    const page = squeeze(await res.text());
    for (const text of [
      '<a class="back" href="/admin/users#user-2" data-fx="flip-back" data-keep><span>Приближённые</span></a>',
      '<span class="badge">С ключом</span>',
      'action="/admin/users/2/password"',
      // The frame is the form: its heading, its text and one button, nothing else to send.
      '<form class="framed card-frame" method="post" action="/admin/users/2/disable" data-fx="key"><h2 class="title t-3">Ключ от двора</h2><p class="card-text">',
      '</p><button type="submit" class="btn btn-danger">Забрать ключ</button></form>',
    ]) {
      assert.ok(page.includes(text), text);
    }
    assert.ok(
      plain(page).includes(
        'У anna есть ключ от двора. Если забрать ключ, вход закроется сразу, а мешки и записи останутся. Вернуть ключ можно в любой момент.',
      ),
    );
    assert.ok(!page.includes('Вернуть ключ</button>'));
    assert.ok(!page.includes('/enable'));
  });

  test('without the key: «Ключ взят», the text, «Вернуть ключ»; the reset stays', async (t) => {
    const { app, cookie } = await found(t);
    await addUser('anna', PASSWORD_HASH, true);
    const page = squeeze(await (await get(app, '/admin/users/2', { cookie })).text());
    for (const text of [
      '<span class="badge">Ключ взят</span>',
      'action="/admin/users/2/password"',
      '<form class="framed card-frame" method="post" action="/admin/users/2/enable"><h2 class="title t-3">Ключ от двора</h2><p class="card-text">',
      '</p><button type="submit" class="btn btn-blue">Вернуть ключ</button></form>',
    ]) {
      assert.ok(page.includes(text), text);
    }
    assert.ok(
      plain(page).includes(
        'Ключ у anna забран: вход закрыт, мешки и записи на месте. Если вернуть ключ, anna войдёт со своим паролем.',
      ),
    );
    assert.ok(!page.includes('Забрать ключ</button>'));
    assert.ok(!page.includes('/disable'));
  });
});

describe('the key racing a sign-in or a reset', () => {
  test('the sign-in goes first: disable waits on UPDATE, then ends the new session', async (t) => {
    const { app, token: ownerSession, cookie } = await found(t);
    const anna = await addUser('anna');
    // POST /login in the middle of its transaction: the row locked with FOR UPDATE, its new
    // session written, no COMMIT yet.
    const signingIn = await pool.connect();
    let annaToken: string;
    try {
      await signingIn.query('BEGIN');
      await signingIn.query(
        'SELECT password_hash, is_disabled FROM users WHERE id = $1 FOR UPDATE',
        [anna],
      );
      annaToken = await createSession(signingIn, anna);
      const pending = keyAction(app, cookie, anna, 'disable');
      // The disable waits for the row before it deletes anything.
      assert.match(await waitingQuery(), /^UPDATE users SET is_disabled = true/);
      await signingIn.query('COMMIT');
      assert.equal((await pending).status, 303);
    } finally {
      signingIn.release();
    }
    assert.equal(await isDisabled(anna), true);
    assert.deepEqual(await sessionTokens(ownerSession, annaToken), {
      known: [ownerSession],
      other: 0,
    });
    // Giving the key back brings that session back neither.
    assert.equal((await keyAction(app, cookie, anna, 'enable')).status, 303);
    assert.deepEqual(await sessionTokens(ownerSession, annaToken), {
      known: [ownerSession],
      other: 0,
    });
    const away = await get(app, '/', { cookie: `__Host-hof=${annaToken}` });
    assert.equal(away.headers.get('location'), '/login?next=%2F');
  });

  test('the disable goes first: a sign-in with the right password waits behind it, then fails', async (t) => {
    const { app, token: ownerSession, cookie, lines } = await found(t);
    const anna = await addUser('anna');
    // Something holds the row, so both line up for it: the disable first, then the sign-in,
    // which has already checked the password with Argon2.
    const holder = await pool.connect();
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [anna]);
      const disable = keyAction(app, cookie, anna, 'disable');
      await waitForLock(1);
      const login = signIn(app, 'anna', PASSWORD);
      await waitForLock(2);
      await holder.query('COMMIT');
      assert.equal((await disable).status, 303);
      const refused = await login;
      assert.equal(refused.status, 400);
      assert.equal(refused.headers.get('set-cookie'), null);
      assert.ok(
        (await refused.text()).includes(
          'Ключ от двора забран. Чтобы вернуться, обратитесь к хозяину двора.',
        ),
      );
    } finally {
      holder.release();
    }
    assert.ok(lines.includes('warn login_failed user_id=2 username=anna ip=- reason=disabled'));
    assert.equal(await isDisabled(anna), true);
    assert.deepEqual(await sessionTokens(ownerSession), { known: [ownerSession], other: 0 });
  });

  // A disable and a reset of one person wait for the same row, in the order they came, behind a
  // sign-in that holds it. Whichever goes first, the person ends disabled, with the new hash and
  // without a session.
  for (const order of [
    ['disable', 'reset'],
    ['reset', 'disable'],
  ] as const) {
    test(`${order[0]} and then ${order[1]}, both waiting: disabled, the new hash, no session`, async (t) => {
      const { app, token: ownerSession, cookie } = await found(t);
      const anna = await addUser('anna');
      const signingIn = await pool.connect();
      let annaToken: string;
      try {
        await signingIn.query('BEGIN');
        await signingIn.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [anna]);
        annaToken = await createSession(signingIn, anna);
        const run = (step: 'disable' | 'reset') =>
          step === 'disable'
            ? keyAction(app, cookie, anna, 'disable')
            : resetFor(app, cookie, anna, NEW_PASSWORD);
        const first = run(order[0]);
        await waitForLock(1);
        const second = run(order[1]);
        await waitForLock(2);
        await signingIn.query('COMMIT');
        assert.equal((await first).status, 303);
        assert.equal((await second).status, 303);
      } finally {
        signingIn.release();
      }
      assert.equal(await isDisabled(anna), true);
      assert.equal(await verifyPassword(NEW_PASSWORD, await hashOf(anna)), 'valid');
      assert.deepEqual(await sessionTokens(ownerSession, annaToken), {
        known: [ownerSession],
        other: 0,
      });
      // The new password alone does not let a disabled person in.
      assert.equal((await signIn(app, 'anna', NEW_PASSWORD)).status, 400);
    });
  }
});

describe('log audit, M4', () => {
  test('accept, reset, take and give back the key: the exact lines, no secret in any', async (t) => {
    const { app, token: ownerToken, cookie, lines } = await found(t);
    const initial = 'the initial password of anna';
    const fresh = 'a fresh password after the reset';
    const secrets = [PASSWORD, initial, fresh, 'too short', ownerToken];
    const rememberToken = (res: Response) => {
      const token = COOKIE.exec(res.headers.get('set-cookie') ?? '')?.[1];
      assert.ok(token, 'no session cookie');
      secrets.push(token, hashSessionToken(token).toString('hex'));
      return token;
    };
    const rememberHash = async () => {
      const phc = await hashOf(2);
      secrets.push(phc, ...phc.split('$').slice(-2));
    };
    secrets.push(hashSessionToken(ownerToken).toString('hex'));
    const logged = lines.length;

    // Refused forms write nothing; neither do the refusals of a user who is not the
    // administrator.
    await acceptUser(app, cookie, newUserFields('anna', 'too short'));
    await acceptUser(app, cookie, newUserFields('anna', initial));
    await rememberHash();
    const anna = `__Host-hof=${rememberToken(await signIn(app, 'anna', initial))}`;
    await keyAction(app, anna, 1, 'disable');
    await resetFor(app, anna, 2, fresh);
    await resetFor(app, cookie, 2, 'too short');
    await resetFor(app, cookie, 2, fresh);
    await rememberHash();
    await keyAction(app, cookie, 2, 'disable');
    await keyAction(app, cookie, 2, 'enable');
    rememberToken(await signIn(app, 'anna', fresh));

    assert.deepEqual(lines.slice(logged), [
      'info user_created user_id=2 username=anna admin_id=1 ip=-',
      'info login user_id=2 username=anna ip=-',
      'info password_reset user_id=2 username=anna by=admin admin_id=1 ip=-',
      'info user_disabled user_id=2 username=anna admin_id=1 ip=-',
      'info user_enabled user_id=2 username=anna admin_id=1 ip=-',
      'info login user_id=2 username=anna ip=-',
    ]);
    for (const line of lines.slice(logged)) {
      for (const secret of secrets) {
        assert.ok(!line.includes(secret), `log line «${line}» contains ${secret}`);
      }
      assert.ok(!line.includes('$argon2id'), line);
    }
  });
});

// §4.9 and §6: the pages Core already draws in the look of Hof, and its CSS. No style attribute,
// no script, nothing from another site; every file they name is served from /static/, and every
// file of the static folder is named by them (the licence of the font aside). The next pages of
// M8 join the list as they are drawn.
// Prototype B of M14 (Issue #167): the JSON read of the courtyard for its React view, and the
// data the shell of / embeds.
describe('the courtyard as data', () => {
  const raw = (app: App, path: string, headers: Record<string, string> = {}) =>
    app.request(path, { headers: { host: HOST, ...headers } });

  test('without a session: 401, no-store, never the redirect a page gets', async (t) => {
    const { app } = await found(t);
    const res = await raw(app, '/data/court');
    assert.equal(res.status, 401);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(res.headers.get('location'), null);
    assert.deepEqual(await res.json(), { error: 'session' });
  });

  test('the administrator alone; anyone else: who, the services, the bundle and the stylesheet', async (t) => {
    const { app, cookie } = await found(t);
    const owner = await raw(app, '/data/court', { cookie });
    assert.equal(owner.status, 200);
    assert.equal(owner.headers.get('cache-control'), 'no-store');
    assert.equal(owner.headers.get('hof-bundle'), coreStatic.url('build/app.js'));
    assert.equal(owner.headers.get('hof-css'), coreStatic.url('hof.css'));
    const data = (await owner.json()) as CourtData;
    assert.deepEqual(data.user, { label: 'owner · хозяин', isAdmin: true });
    assert.equal(data.alone, true);
    assert.deepEqual(
      data.services.map(({ name, path }) => [name, path]),
      [['Säckel', '/saeckel/']],
    );
    const anna = `__Host-hof=${await addSession(await addUser('anna'))}`;
    const hers = (await (await raw(app, '/data/court', { cookie: anna })).json()) as CourtData;
    assert.deepEqual(hers.user, { label: 'anna', isAdmin: false });
    assert.equal(hers.alone, false);
    const again = (await (await raw(app, '/data/court', { cookie })).json()) as CourtData;
    assert.equal(again.alone, false);
  });

  test('the shell of / embeds the data of /data/court', async (t) => {
    const { app, cookie } = await found(t);
    const page = await (await raw(app, '/', { cookie })).text();
    const data = /<script type="application\/json" id="hof-data">([^<]*)<\/script>/.exec(page);
    assert.ok(data !== null);
    assert.deepEqual(
      JSON.parse(data[1]!),
      await (await raw(app, '/data/court', { cookie })).json(),
    );
  });

  // M14.6 (Q28): the bundle draws the banner, so its cloth and roll are asked for at once — on a
  // computer only, where the banner is.
  test('the shell of / preloads the cloth and the roll of the banner on a computer', async (t) => {
    const { app, cookie } = await found(t);
    const page = await (await raw(app, '/', { cookie })).text();
    for (const file of ['img/menu-banner.webp', 'img/banner-roll.webp']) {
      const link = new RegExp(
        `<link\\s+rel="preload"\\s+as="image"\\s+href="${coreStatic.url(file).replace(/[.?]/g, '\\$&')}"\\s+media="\\(min-width: 1024px\\)"\\s*/>`,
      );
      assert.match(page, link, file);
    }
  });
});

describe('the shell and the courtyard', () => {
  // The links of each part of a page: the banner, the bar of the phone, the signs on the map and
  // the signs in the list under it.
  function places(page: string) {
    const signs = (open: string, close: string) =>
      page.includes(open) ? linksIn(part(page, open, close)) : [];
    return {
      banner: linksIn(part(page, '<nav class="banner" aria-label="Hof">', '</nav>')),
      bar: linksIn(part(page, '<header class="m-top">', '</header>')),
      map: signs('<div class="court-inner" data-reveal>', '</div>'),
      list: signs('<nav class="court-places" aria-label="Места двора">', '</nav>'),
    };
  }

  // The links marked as the current place, as "class address".
  function current(page: string): string[] {
    return [...page.matchAll(/<a\s[^>]*aria-current="page"[^>]*>/g)].map(
      ([tag]) => `${/class="([^"]*)"/.exec(tag)?.[1]} ${/href="([^"]*)"/.exec(tag)?.[1]}`,
    );
  }

  const NOTE = 'Пока во дворе только вы';

  test('the administrator: every place in the banner, the bar, on the map and in the list', async (t) => {
    const { app, cookie } = await found(t);
    const res = await get(app, '/', { cookie });
    assert.equal(res.status, 200);
    const page = await res.text();
    assert.deepEqual(places(page), {
      banner: [
        '/ Hof Ваш личный двор',
        '/ Двор',
        '/saeckel/ Säckel',
        '/admin/users Приближённые',
        '/account Мои покои owner · хозяин',
      ],
      bar: ['/ Hof', '/account Мои покои'],
      map: ['/admin/users Приближённые', '/saeckel/ Säckel', '/account Мои покои'],
      list: ['/saeckel/ Säckel', '/admin/users Приближённые', '/account Мои покои'],
    });
    assert.ok(page.includes('<div class="nav-label">Службы двора</div>'));
    assert.ok(page.includes('<div class="nav-label">Хозяйство</div>'));
    assert.ok(page.includes('<h1 class="ribbon court-title"><span>Добрый день!</span></h1>'));
    assert.equal((page.match(/<h1[\s>]/g) ?? []).length, 1);
  });

  test('anyone else: the same places without Приближённые, nowhere on the page', async (t) => {
    const { app } = await found(t);
    const anna = `__Host-hof=${await addSession(await addUser('anna'))}`;
    const page = await (await get(app, '/', { cookie: anna })).text();
    assert.deepEqual(places(page), {
      banner: ['/ Hof Ваш личный двор', '/ Двор', '/saeckel/ Säckel', '/account Мои покои anna'],
      bar: ['/ Hof', '/account Мои покои'],
      map: ['/saeckel/ Säckel', '/account Мои покои'],
      list: ['/saeckel/ Säckel', '/account Мои покои'],
    });
    for (const text of ['Приближённые', '/admin/users', 'Хозяйство', 'хозяин', NOTE]) {
      assert.ok(!page.includes(text), text);
    }
    assert.equal((page.match(/<h1[\s>]/g) ?? []).length, 1);
  });

  test('the current place, the bar and the way out on every page of the shell', async (t) => {
    const { app, cookie } = await found(t);
    const annaId = await addUser('anna');
    const anna = `__Host-hof=${await addSession(annaId)}`;
    for (const [who, path, expected] of [
      [cookie, '/', ['nav /']],
      [cookie, '/account', ['nav /account', 'm-chambers /account']],
      [cookie, '/admin/users', ['nav /admin/users']],
      [cookie, `/admin/users/${annaId}`, ['nav /admin/users']],
      [anna, '/', ['nav /']],
      [anna, '/account', ['nav /account', 'm-chambers /account']],
    ] as const) {
      const res = await get(app, path, { cookie: who });
      assert.equal(res.status, 200, path);
      const page = await res.text();
      assert.deepEqual(current(page), expected, path);
      assert.deepEqual(places(page).bar, ['/ Hof', '/account Мои покои'], path);
      assert.match(
        part(page, '<nav class="banner"', '</nav>'),
        new RegExp(
          String.raw`<form method="post" action="/logout" data-fx="logout" data-door="gate">\s*<button type="submit" class="nav"><span class="frames"\s*><img src="/static/img/emblem-door-closed-small\.webp${VERSION}" alt="" draggable="false" /><img\s+src="/static/img/emblem-door-small\.webp${VERSION}"\s+alt=""\s+draggable="false"\s*/></span>Покинуть двор</button>\s*</form>`,
        ),
        path,
      );
      assert.equal((page.match(/<h1[\s>]/g) ?? []).length, 1, path);
    }
  });

  test('Säckel in the banner with the emblem from its own static files', async (t) => {
    const { app, cookie } = await found(t);
    const page = await (await get(app, '/', { cookie })).text();
    assert.match(
      part(page, '<nav class="banner"', '</nav>'),
      new RegExp(
        String.raw`<a\s+class="nav"\s+href="/saeckel/"\s+data-fx="door" data-door="treasury"\s*>\s*<img src="/saeckel/static/img/emblem-saeckel-small\.webp${VERSION}" alt="" draggable="false" />Säckel\s*</a>`,
      ),
    );
    const emblem = await get(app, '/saeckel/static/img/emblem-saeckel-small.webp');
    assert.equal(emblem.status, 200);
    assert.equal(emblem.headers.get('content-type'), 'image/webp');
  });

  test('«Пока во дворе только вы»: for the administrator while nobody else belongs to the court', async (t) => {
    const { app, cookie } = await found(t);
    const alone = await (await get(app, '/', { cookie })).text();
    assert.ok(alone.includes(`<h2 class="title t-3">${NOTE}</h2>`));
    assert.ok(
      alone.includes(
        '<a class="btn" href="/admin/users" data-fx="door" data-door="gatehouse">Принять ко двору</a>',
      ),
    );

    // A person without the key still belongs to the court.
    const boris = await addUser('boris', PASSWORD_HASH, true);
    assert.ok(!(await (await get(app, '/', { cookie })).text()).includes(NOTE));
    const anna = `__Host-hof=${await addSession(await addUser('anna'))}`;
    assert.ok(!(await (await get(app, '/', { cookie })).text()).includes(NOTE));
    assert.ok(!(await (await get(app, '/', { cookie: anna })).text()).includes(NOTE));
    assert.ok(boris > 0);
  });

  test('the note costs one EXISTS, for the administrator only', async (t) => {
    const { app, cookie } = await found(t);
    const anna = `__Host-hof=${await addSession(await addUser('anna'))}`;
    const query = t.mock.method(pool, 'query');
    const exists = () =>
      query.mock.calls.filter((call) => String(call.arguments[0]).includes('EXISTS')).length;
    await get(app, '/', { cookie: anna });
    assert.equal(exists(), 0);
    await get(app, '/', { cookie });
    assert.equal(exists(), 1);
    for (const path of ['/account', '/admin/users']) await get(app, path, { cookie });
    assert.equal(exists(), 1);
  });
});

describe('the error pages', () => {
  // 403 for a person on the pages of the administrator, 404 for an unknown address, 500 when the
  // database refuses during GET and during POST.
  async function errorPages(t: TestContext) {
    const { app, cookie } = await found(t);
    const anna = `__Host-hof=${await addSession(await addUser('anna'))}`;
    const forbidden = await get(app, '/admin/users', { cookie: anna });
    const notFound = await get(app, '/nope', { cookie });
    const failing = t.mock.method(pool, 'query', () =>
      Promise.reject(new Error('the database is gone')),
    );
    const afterGet = await get(app, '/', { cookie });
    const afterPost = await post(app, '/logout', {}, { cookie });
    failing.mock.restore();
    assert.deepEqual(
      [forbidden.status, notFound.status, afterGet.status, afterPost.status],
      [403, 404, 500, 500],
    );
    return Promise.all([forbidden, notFound, afterGet, afterPost].map((res) => res.text()));
  }

  test('the picture of the place, the mark to the courtyard, one h1, the text, the blots', async (t) => {
    const [forbidden, notFound, afterGet, afterPost] = await errorPages(t);
    for (const [page, scene, alt, title, text] of [
      [
        forbidden,
        'error-403',
        'Тяжёлая дверь с висячим замком',
        'Сюда только хозяину',
        'Это место двора открыто только хозяину. Если нужно, попросите его.',
      ],
      [
        notFound,
        'error-404',
        'Заросшая тропинка упирается в глухую стену, увитую плющом',
        'Такой тропы во дворе нет',
        'Возможно, ссылка устарела или в адресе опечатка.',
      ],
      ...[afterGet, afterPost].map((page) => [
        page,
        'error-500',
        'Опрокинутая бочка, по двору раскатились яблоки, кот разглядывает беспорядок',
        'Во дворе что-то стряслось',
        'Мы уже прибираемся. Попробуйте ещё раз через минуту — записанное раньше на месте.',
      ]),
    ] as const) {
      assert.ok(page!.includes(`<title>${title}</title>`), title);
      assert.match(
        page!,
        new RegExp(`src="/static/img/${scene}\\.webp${VERSION}"[^>]*alt="${alt}"`),
        title,
      );
      assert.ok(page!.includes(`${asset(`img/${scene}@2x.webp`)} 3072w`), title);
      assert.ok(page!.includes('<a class="logo" href="/" data-fx="door">'), title);
      assert.ok(page!.includes(`<h1 class="title t-1">${title}</h1>`), title);
      assert.equal((page!.match(/<h1[\s>]/g) ?? []).length, 1, title);
      assert.ok(page!.includes(`<p class="muted">${text}</p>`), title);
      // Every picture but the scene says nothing: the mark, the sprig, the blots.
      const silent = [...page!.matchAll(/<img\s[^>]*>/g)].filter(
        ([tag]) => !tag.includes(`${scene}.webp`),
      );
      assert.ok(silent.length >= 4, title);
      for (const [tag] of silent) assert.match(tag, /alt=""/, title);
    }
  });

  test('«Попробовать ещё раз» only after GET; otherwise the one way to the courtyard', async (t) => {
    const [forbidden, notFound, afterGet, afterPost] = await errorPages(t);
    assert.ok(
      squeeze(afterGet!).includes(
        '<div class="error-actions"><a class="btn btn-blue" href="">Попробовать ещё раз</a><a class="link" href="/" data-fx="door">Во двор</a></div>',
      ),
    );
    for (const page of [forbidden, notFound, afterPost]) {
      assert.ok(
        squeeze(page!).includes(
          '<div class="error-actions"><a class="btn btn-blue" href="/" data-fx="door">Во двор</a></div>',
        ),
      );
      assert.ok(!page!.includes('Попробовать ещё раз'));
    }
    // Nothing of the failure reaches the page.
    for (const page of [afterGet, afterPost]) {
      for (const detail of ['the database is gone', 'Error', 'logout', 'anna', 'owner']) {
        assert.ok(!page!.includes(detail), detail);
      }
    }
  });
});

describe('the look of Hof: pages, CSS and static files', () => {
  const STATIC = join(import.meta.dirname, 'static');

  // §6: every page has the two scripts of the effects in <head> — the one before the first
  // paint, then the module — and no other script, no inline code and no handler attribute.
  // Prototype B of M14: the shell of the courtyard names the bundle of the React views too, and
  // carries the data of its view (src/embed.ts), which is no script to run.
  function assertScripts(page: string, name: string) {
    const scripts = [...page.matchAll(/<script\b[^>]*>[\s\S]*?<\/script>/g)].map((m) => m[0]);
    const shell = page.includes('<script type="application/json" id="hof-data">');
    assert.deepEqual(
      scripts.filter((script) => !script.startsWith('<script type="application/json"')),
      [
        `<script src="${asset('fx-head.js')}"></script>`,
        `<script type="module" src="${asset('fx.js')}"></script>`,
        ...(shell ? [`<script type="module" src="${asset('build/app.js')}"></script>`] : []),
      ],
      name,
    );
    assert.equal((page.match(/<script/g) ?? []).length, shell ? 4 : 2, name);
    assert.ok(page.indexOf('<script type="module"') < page.indexOf('</head>'), name);
    assert.doesNotMatch(page, /\son[a-z]+=/i, name);
  }

  // Every file of the static folder, by its address after /static/.
  function folderFiles(dir = STATIC, prefix = ''): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory()
        ? folderFiles(join(dir, entry.name), `${prefix}${entry.name}/`)
        : [`${prefix}${entry.name}`],
    );
  }

  // The files an HTML page names: src, the href of <link> and every candidate of a srcset.
  function pageFiles(page: string): string[] {
    const named = [
      ...page.matchAll(/\ssrc="([^"]*)"/g),
      ...page.matchAll(/<link\s[^>]*href="([^"]*)"/g),
    ].map((match) => match[1]!);
    for (const [, set] of page.matchAll(/\ssrcset="([^"]*)"/g)) {
      named.push(...set!.split(',').map((candidate) => candidate.trim().split(/\s+/)[0]!));
    }
    return named;
  }

  // The addresses a page leads to: its links and its forms.
  function pageLinks(page: string): string[] {
    return [
      ...page.matchAll(/<a\s[^>]*href="([^"]*)"/g),
      ...page.matchAll(/<form\s[^>]*action="([^"]*)"/g),
    ].map((match) => match[1]!);
  }

  // The addresses the CSS names in url(…), resolved against the CSS itself.
  function cssReferences(css: string): string[] {
    return [...css.matchAll(/url\(([^)]*)\)/g)].map(
      (match) => new URL(match[1]!, 'http://hof.test/static/hof.css').pathname,
    );
  }

  // Each drawn page in each of its states — the gates with the form and every refusal, the
  // courtyard of the administrator alone and with a person, of a person, my chambers,
  // «Приближённые» empty and with people and the card with the key and without it, each with its
  // message and its refusal, and the error pages 403, 404 and 500 — and the app, founded by then.
  async function drawnPages(t: TestContext) {
    const { app, key } = await boot(t);
    const pages: [string, Response][] = [
      ['GET /setup', await get(app, '/setup')],
      ['wrong key', await post(app, '/setup', { ...setupFields('ABCDE-FGHJK-MNPQR-STVWX') })],
      ['wrong login', await post(app, '/setup', { ...setupFields(key), username: '-x' })],
      ['short password', await post(app, '/setup', { ...setupFields(key), password: 'short' })],
      ['other repeat', await post(app, '/setup', { ...setupFields(key), password2: 'other' })],
    ];
    const founded = await post(app, '/setup', setupFields(key));
    assert.equal(founded.status, 303);
    const owner = { cookie: `__Host-hof=${COOKIE.exec(founded.headers.get('set-cookie')!)![1]}` };
    pages.push(
      ['GET /login', await get(app, '/login?next=%2Faccount')],
      ['refused sign-in', await signIn(app, 'owner', 'a wrong password')],
      ['courtyard, alone', await get(app, '/', owner)],
      ['Приближённые, empty', await get(app, '/admin/users', owner)],
      ['wrong new login', await post(app, '/admin/users', newUserFields('-x'), owner)],
    );
    const annaId = await addUser('anna');
    const borisId = await addUser('boris', PASSWORD_HASH, true);
    const anna = { cookie: `__Host-hof=${await addSession(annaId)}` };
    const card = `/admin/users/${annaId}`;
    pages.push(
      ['courtyard', await get(app, '/', owner)],
      ['my chambers', await get(app, '/account', owner)],
      ['password changed', await get(app, '/account?done=password', owner)],
      ['short new password', await changePassword(app, owner.cookie, passwordFields('x', 'short'))],
      ['Приближённые', await get(app, '/admin/users', owner)],
      ['a key made', await get(app, `/admin/users?created=${annaId}`, owner)],
      [
        'short initial password',
        await post(app, '/admin/users', newUserFields('clara', 'short'), owner),
      ],
      ['the card of anna', await get(app, card, owner)],
      ['password reset', await get(app, `${card}?done=password`, owner)],
      ['short reset', await post(app, `${card}/password`, { password: 'short' }, owner)],
      ['the card of boris, no key', await get(app, `/admin/users/${borisId}`, owner)],
      ['courtyard of anna', await get(app, '/', anna)],
      ['chambers of anna', await get(app, '/account', anna)],
      ['403', await get(app, '/admin/users', anna)],
      ['404', await get(app, '/nope', owner)],
    );
    // 500: the database refuses the session lookup and the sign-out.
    const failing = t.mock.method(pool, 'query', () => Promise.reject(new Error('gone')));
    pages.push(
      ['500 after GET', await get(app, '/', owner)],
      ['500 after POST', await post(app, '/logout', {}, owner)],
    );
    failing.mock.restore();
    const texts = await Promise.all(
      pages.map(async ([name, res]) => [name, await res.text()] as const),
    );
    return { app, pages: texts };
  }

  test('pages: one h1, no style attribute, only the scripts of the effects, no other site; every named file is served', async (t) => {
    const { app, pages } = await drawnPages(t);
    for (const [name, page] of pages) {
      assert.equal((page.match(/<h1[\s>]/g) ?? []).length, 1, name);
      assert.doesNotMatch(page, /\sstyle=/, name);
      assertScripts(page, name);
      assert.doesNotMatch(page, /https?:\/\//, name);
      for (const address of pageFiles(page)) {
        // The one address that is not a file: the empty stylesheet of the sign-in page, which
        // makes the browser forget the pages it kept (sign-out). Every file with its version,
        // kept by the browser without asking.
        const res = await get(app, address);
        assert.equal(res.status, 200, `${name}: ${address}`);
        if (address === '/forget.css') continue;
        assert.match(
          address,
          new RegExp(`^/(saeckel/)?static/[^?]+${VERSION}$`),
          `${name}: ${address}`,
        );
        assert.equal(
          res.headers.get('cache-control'),
          'public, max-age=31536000, immutable',
          `${name}: ${address}`,
        );
      }
      // Local paths only; "" is the same address, «Попробовать ещё раз» of the 500 page after GET.
      for (const address of pageLinks(page)) {
        assert.match(address, /^(\/(?![/\\])|$)/, `${name}: ${address}`);
      }
    }
  });

  // M12.3: a picture is not selected with the text around it and not dragged away by the mouse;
  // text, fields and saving a picture by its menu stay as they were.
  test('M12.3: every picture of every page is not dragged', async (t) => {
    const { pages } = await drawnPages(t);
    for (const [name, page] of pages) {
      const pictures = [...page.matchAll(/<img\b[^>]*>/g)].map(([tag]) => tag);
      assert.ok(pictures.length > 0, name);
      for (const tag of pictures) assert.match(tag, /\sdraggable="false"[\s/>]/, `${name}: ${tag}`);
    }
  });

  test('M12.3: hof.css keeps pictures out of a selection, never a field or text', async (t) => {
    const { app } = await found(t);
    const css = (await (await get(app, '/static/hof.css')).text()).replace(/\/\*[\s\S]*?\*\//g, '');
    const unselectable = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, , body]) => /(^|[\s;])user-select:\s*none/.test(body!))
      .map(([, selector]) => selector!.trim());
    assert.deepEqual(unselectable, ['img', '.blot']);
    assert.match(
      css,
      /\nimg \{\s*-webkit-user-select: none;\s*user-select: none;\s*-webkit-user-drag: none;\s*\}/,
    );
    // Saving a picture by its menu or a long press is not taken away.
    assert.doesNotMatch(css, /touch-callout/);
  });

  // M12.5: the picture of the first screen is asked for before the rest of the page. The error
  // pages and the founding of the court are M12.6.
  test('M12.5: one picture of the first screen asked for first, on the pages with a scene', async (t) => {
    const { pages } = await drawnPages(t);
    const first: [RegExp, string][] = [
      [/^(GET \/login|refused sign-in)$/, 'login-desktop-v2'],
      [/^courtyard/, 'scene-courtyard-map'],
      [
        /^(my chambers|password changed|short new password|chambers of anna)$/,
        'scene-chambers-panel',
      ],
      [
        /^(Приближённые|wrong new login|a key made|short initial password)/,
        'scene-residents-panel',
      ],
    ];
    for (const [name, page] of pages) {
      const high = [...page.matchAll(/<img\b[^>]*\sfetchpriority="high"[^>]*>/g)].map(
        ([tag]) => tag,
      );
      const scene = first.find(([pattern]) => pattern.test(name))?.[1];
      assert.equal(high.length, scene === undefined ? 0 : 1, name);
      if (scene !== undefined)
        assert.match(high[0]!, new RegExp(`\\ssrc="[^"]*/${scene}\\.webp`), name);
    }
  });

  // The width and the height of a lossy WebP from the header of its frame.
  function webpSize(file: string) {
    const data = readFileSync(join(import.meta.dirname, 'static', 'img', file));
    assert.equal(data.toString('latin1', 12, 16), 'VP8 ', file);
    return { width: data.readUInt16LE(26) & 0x3fff, height: data.readUInt16LE(28) & 0x3fff };
  }

  test('M12.5: from 320 px the phone band of a room is a picture of its own, at least 300 KB lighter', async (t) => {
    const { pages } = await drawnPages(t);
    const page = (name: string) => pages.find(([n]) => n === name)![1];
    const bytes = (file: string) => statSync(join(import.meta.dirname, 'static', 'img', file)).size;
    for (const [name, room] of [
      ['my chambers', 'chambers'],
      ['Приближённые', 'residents'],
    ] as const) {
      const { width } = webpSize(`scene-${room}-panel.webp`);
      const source = new RegExp(
        String.raw`<picture>\s*<source\s+media="\(min-width: 320px\) and \(max-width: 1023\.98px\)"\s+` +
          String.raw`srcset="\s*[^"\s]*/scene-${room}-band\.webp\S*\s+${width}w,\s*` +
          String.raw`[^"\s]*/scene-${room}-band@2x\.webp\S*\s+${2 * width}w\s*"\s+sizes="100vw"\s*/>\s*<img\s`,
      );
      assert.match(page(name), source, name);
      // Of the size of its panel, so that the browser draws it as the panel.
      for (const density of ['', '@2x']) {
        const band = `scene-${room}-band${density}.webp`;
        const panel = `scene-${room}-panel${density}.webp`;
        assert.deepEqual(webpSize(band), webpSize(panel), band);
      }
      // A phone of 2x and 3x takes @2x.
      assert.ok(
        bytes(`scene-${room}-panel@2x.webp`) - bytes(`scene-${room}-band@2x.webp`) >= 300 * 1024,
        room,
      );
    }
  });

  // The canvas of any WebP, with or without transparency (VP8 or VP8X).
  function webpCanvas(file: string) {
    const data = readFileSync(join(import.meta.dirname, 'static', 'img', file));
    if (data.toString('latin1', 12, 16) !== 'VP8X') return webpSize(file);
    return { width: data.readUIntLE(24, 3) + 1, height: data.readUIntLE(27, 3) + 1 };
  }

  // M12.6: the picture of an error page and of the founding is paper on the right, where the text
  // lies on a computer; on a phone each has a frame of its own, drawn to both edges, 780 px and
  // the full width of its master. The pose of the cat of 500 has the size its frame names.
  test('M12.6: the error pages and the founding have frames of their own on the phone', async (t) => {
    const { app, pages } = await drawnPages(t);
    const page = (name: string) => pages.find(([n]) => n === name)![1];
    for (const [name, scene] of [
      ['403', 'error-403'],
      ['404', 'error-404'],
      ['500 after GET', 'error-500'],
      ['500 after POST', 'error-500'],
      ['GET /setup', 'scene-setup'],
    ] as const) {
      assert.equal(webpSize(`${scene}-mobile@2x.webp`).width, 780, scene);
      const full = webpSize(`${scene}-mobile@3x.webp`).width;
      assert.ok(full > 780, scene);
      const source = new RegExp(
        String.raw`<picture>\s*<source\s+media="\(max-width: 1023\.98px\)"\s+` +
          String.raw`srcset="\s*[^"\s]*/${scene}-mobile@2x\.webp\S*\s+780w,\s*` +
          String.raw`[^"\s]*/${scene}-mobile@3x\.webp\S*\s+${full}w\s*"\s+sizes="100vw"\s*/>\s*` +
          String.raw`<img\s[^>]*/${scene}\.webp[^>]*\ssizes="100vw"`,
      );
      assert.match(page(name), source, name);
    }
    const css = await (await get(app, '/static/hof.css')).text();
    const cat = /\n\.cat-500 \{([^}]*)\}/.exec(css)![1]!;
    const size = (name: string) => Number(new RegExp(`--${name}: (\\d+);`).exec(cat)![1]);
    assert.deepEqual(webpCanvas('pose-500.webp'), { width: size('pw'), height: size('ph') });
    assert.deepEqual(webpCanvas('pose-500@2x.webp'), {
      width: 2 * size('pw'),
      height: 2 * size('ph'),
    });
  });

  test('hof.css: nothing from another site; every url() is a served file with its version', async (t) => {
    const { app } = await found(t);
    const css = await (await get(app, '/static/hof.css')).text();
    assert.doesNotMatch(css, /https?:\/\/|@import/);
    const named = [...css.matchAll(/url\(([^)]*)\)/g)].map((match) => match[1]!);
    assert.ok(named.length > 0);
    for (const address of named) {
      assert.match(address, new RegExp(`^(img|fonts)/[^?]+${VERSION}$`), address);
      const res = await get(app, new URL(address, 'http://hof.test/static/hof.css').href);
      assert.equal(res.status, 200, address);
      assert.equal(
        res.headers.get('cache-control'),
        'public, max-age=31536000, immutable',
        address,
      );
    }
  });

  // §6: «Звуки и движение» only in my chambers, hidden until fx.js shows it; the settings of the
  // device are not a form and add no field to any form.
  test('«Звуки и движение»: only in my chambers, hidden, not a form, every control named', async (t) => {
    const { pages } = await drawnPages(t);
    const chambers = ['my chambers', 'password changed', 'short new password', 'chambers of anna'];
    for (const [name, page] of pages) {
      const blocks = page.match(/<section id="fx-settings"[\s\S]*?<\/section>/g) ?? [];
      if (!chambers.includes(name)) {
        assert.equal(blocks.length, 0, name);
        continue;
      }
      assert.equal(blocks.length, 1, name);
      const [block = ''] = blocks;
      assert.match(block, /^<section id="fx-settings" class="framed fx-settings" hidden>/, name);
      assert.match(block, /<h2 class="title t-3">Звуки и движение<\/h2>/, name);
      assert.doesNotMatch(block, /<form|<button|\sname=/, name);
      // Not inside a form either: the block stands between the two forms of the page.
      const before = page.slice(0, page.indexOf('<section id="fx-settings"'));
      assert.equal(before.split('<form').length, before.split('</form>').length, name);
      const boxes = [
        ...block.matchAll(
          /<label class="check"\s*><input type="checkbox" data-setting="(\w+)" \/>/g,
        ),
      ];
      assert.deepEqual(
        boxes.map((match) => match[1]),
        ['anim', 'sound', 'music'],
        name,
      );
      const sliders = [...block.matchAll(/<input\s[^>]*type="range"[^>]*>/g)].map((m) => m[0]);
      assert.equal(sliders.length, 2, name);
      assert.match(
        sliders[0]!,
        /data-setting="soundVol"[\s\S]*aria-label="Громкость звуков"/,
        name,
      );
      assert.match(
        sliders[1]!,
        /data-setting="musicVol"[\s\S]*aria-label="Громкость музыки"/,
        name,
      );
      assert.equal((block.match(/<input\s/g) ?? []).length, 5, name);
    }
  });

  test('every file of the static folder is served and named, the licences aside', async (t) => {
    const { app, pages } = await drawnPages(t);
    const css = await (await get(app, '/static/hof.css')).text();
    const named = new Set([
      '/static/hof.css',
      ...cssReferences(css),
      ...pages.flatMap(([, page]) =>
        pageFiles(page).map((address) => new URL(address, 'http://hof.test').pathname),
      ),
      // Sounds and music are asked for by fx.js, not by a page.
      ...soundFiles(),
    ]);
    for (const file of folderFiles()) {
      assert.equal((await get(app, `/static/${file}`)).status, 200, file);
      // The licences of the packages in the bundle of the React views (prototype B of M14) too.
      if (file === 'fonts/OFL.txt' || file === 'sounds/LICENSE.txt') continue;
      if (file === 'build/app.js.LEGAL.txt') continue;
      assert.ok(named.has(`/static/${file}`), `nothing names ${file}`);
    }
  });

  // M10.2: links stay <a href>, forms <form method="post">; data-fx and data-keep only tell fx.js
  // how the page goes to the next one. Each way of a piece of a page as "tag address fx[ keep]".
  function ways(piece: string): string[] {
    return [...piece.matchAll(/<(a|form)\s([^>]*)>/g)].flatMap(([, tag, attributes]) => {
      const fx = /data-fx="([^"]*)"/.exec(attributes!)?.[1];
      if (fx === undefined) return [];
      const address = /(?:href|action)="([^"]*)"/.exec(attributes!)?.[1];
      return [
        `${tag} ${address} ${fx}${/\sdata-keep(?=\s|$)/.test(` ${attributes}`) ? ' keep' : ''}`,
      ];
    });
  }

  test('M10.2: every data-fx is one fx.js knows; none on the current page; data-keep only between pages with the banner', async (t) => {
    const { pages } = await drawnPages(t);
    // The pages of the shell: the courtyard, Приближённые and a card, Мои покои.
    // M13.9: the way back of a card leads to the key of its person on the board.
    const withBanner = /^\/(admin\/users(\/\d+|#user-\d+)?|account)?$/;
    let links = 0;
    for (const [name, page] of pages) {
      for (const [tag, attributes] of [...page.matchAll(/<(a|form)\s([^>]*)>/g)].map((m) => [
        m[1]!,
        m[2]!,
      ])) {
        const fx = /data-fx="([^"]*)"/.exec(attributes!)?.[1];
        const keep = /\sdata-keep(?=\s|$)/.test(` ${attributes}`);
        const address = /(?:href|action)="([^"]*)"/.exec(attributes!)?.[1];
        if (tag === 'form') {
          // The acts of forms: «Покинуть двор» on every form that signs out (M10.2), the sign-in,
          // the founding and «Забрать ключ» (M10.4).
          const act =
            address === '/logout'
              ? 'logout'
              : address === '/login'
                ? 'login'
                : address === '/setup'
                  ? 'setup'
                  : /^\/admin\/users\/\d+\/disable$/.test(address!)
                    ? 'key'
                    : undefined;
          assert.equal(fx, act, `${name}: ${address}`);
          assert.equal(keep, false, name);
          continue;
        }
        if (fx === undefined) continue;
        links += 1;
        assert.ok(LINK_FX.includes(fx), `${name}: ${address} ${fx}`);
        assert.doesNotMatch(attributes!, /aria-current/, `${name}: ${address}`);
        if (keep) {
          assert.ok(page.includes('<nav class="banner"'), `${name}: ${address}`);
          assert.match(address!, withBanner, `${name}: ${address}`);
          assert.match(fx, /^(left|right|flip-fwd|flip-back)$/, `${name}: ${address}`);
        }
      }
    }
    assert.ok(links > 50, String(links));
  });

  // M12.11: the banner and the bar go into a place as its door on the courtyard map does — the
  // door named as on the map; the courtyard has none, the way to it goes into the dark. Each link
  // as "address fx[ door][ keep]".
  function doors(piece: string): string[] {
    return [...piece.matchAll(/<a\s([^>]*)>/g)].flatMap(([, attributes]) => {
      const fx = /data-fx="([^"]*)"/.exec(attributes!)?.[1];
      if (fx === undefined) return [];
      const href = /href="([^"]*)"/.exec(attributes!)![1];
      const door = /data-door="([^"]*)"/.exec(attributes!)?.[1];
      const keep = /\sdata-keep(?=\s|$)/.test(` ${attributes}`);
      return [`${href} ${fx}${door === undefined ? '' : ` ${door}`}${keep ? ' keep' : ''}`];
    });
  }

  test('M12.11: the banner and the bar go through the doors of the places, for each place and each role', async (t) => {
    const { pages } = await drawnPages(t);
    const of = (name: string) => pages.find(([page]) => page === name)![1];
    const banner = (page: string) =>
      doors(part(page, '<nav class="banner" aria-label="Hof">', '</nav>'));
    const bar = (page: string) => doors(part(page, '<header class="m-top">', '</header>'));
    const saeckel = '/saeckel/ door treasury';
    const users = '/admin/users door gatehouse';
    const chambers = '/account door tower';
    for (const [name, inBanner, inBar] of [
      ['courtyard', [saeckel, users, chambers], [chambers]],
      ['Приближённые', ['/ door', saeckel, chambers], ['/ door', chambers]],
      ['the card of anna', ['/ door', saeckel, chambers], ['/ door', chambers]],
      ['my chambers', ['/ door', saeckel, users], ['/ door']],
      ['courtyard of anna', [saeckel, chambers], [chambers]],
      ['chambers of anna', ['/ door', saeckel], ['/ door']],
    ] as const) {
      assert.deepEqual(banner(of(name)), inBanner, name);
      assert.deepEqual(bar(of(name)), inBar, name);
      assert.ok(part(of(name), '<nav class="banner"', '</nav>').includes('data-fx="logout"'), name);
    }
    // The doors named are the doors of the same places on the courtyard map.
    const map = doors(
      part(of('courtyard'), '<div class="court-map">', '<nav class="court-places"'),
    );
    for (const way of [saeckel, users, chambers]) assert.ok(map.includes(way), way);
  });

  test('M10.2: «Принять ко двору», «Открыть ›», the hand, the error pages; the names stay', async (t) => {
    const { pages } = await drawnPages(t);
    const of = (name: string) => pages.find(([page]) => page === name)![1];
    // The doors of the courtyard aside (M10.3); «Принять ко двору» goes through the door of
    // Приближённые as well (M12.11). M12.15: «Выход» over the gate and under the map.
    const main = (page: string) =>
      ways(part(page, '<main', '</main>')).filter((way) => !way.endsWith(' door'));
    assert.deepEqual(doors(part(of('courtyard, alone'), '<aside class="court-alone', '</aside>')), [
      '/admin/users door gatehouse',
    ]);
    const exits = ['form /logout logout', 'form /logout logout'];
    assert.deepEqual(main(of('courtyard, alone')), exits);
    assert.deepEqual(main(of('courtyard')), exits);
    const keys = main(of('Приближённые'));
    assert.equal(keys.length, (of('Приближённые').match(/>Открыть ›</g) ?? []).length);
    for (const key of keys) assert.match(key, /^a \/admin\/users\/\d+ flip-fwd keep$/);
    // «Забрать ключ» there is the act of a form (M10.4).
    assert.deepEqual(
      main(of('the card of anna')).filter((way) => !way.startsWith('form ')),
      ['a /admin/users#user-2 flip-back keep'],
    );
    assert.ok(linksIn(of('the card of anna')).includes('/admin/users#user-2 Приближённые'));
    // The way to the courtyard from an error page goes into the dark (M12.11).
    const errorWays = (page: string) => ways(part(page, '<div class="error-paper">', '</main>'));
    for (const name of ['403', '404', '500 after POST']) {
      assert.deepEqual(errorWays(of(name)), ['a / door', 'a / door'], name);
      assert.deepEqual(
        linksIn(part(of(name), '<div class="error-paper">', '</main>')),
        ['/ Hof Ваш личный двор', '/ Во двор'],
        name,
      );
    }
    // «Попробовать ещё раз» opens the same address again: an ordinary link.
    assert.deepEqual(errorWays(of('500 after GET')), ['a / door', 'a / door']);
  });

  test('M10.2: the door of «Покинуть двор» is two pictures without a name; the button keeps its name', async (t) => {
    const { pages } = await drawnPages(t);
    const DOOR = `<span class="frames"><img src="${asset('img/emblem-door-closed-small.webp')}" alt="" draggable="false" /><img src="${asset('img/emblem-door-small.webp')}" alt="" draggable="false" /></span>Покинуть двор`;
    for (const name of ['courtyard', 'my chambers', 'chambers of anna']) {
      const page = pages.find(([page]) => page === name)![1];
      // M12.15: «Выход» of the courtyard aside.
      const forms = [...page.matchAll(/<form [^>]*action="\/logout"[^>]*>[\s\S]*?<\/form>/g)]
        .map(([form]) => form)
        .filter((form) => !form.includes('Выход'));
      assert.equal(forms.length, name.includes('chambers') ? 2 : 1, name);
      for (const form of forms) {
        assert.ok(squeeze(form).includes(DOOR), name);
        assert.equal(
          /<button[^>]*>([\s\S]*?)<\/button>/
            .exec(form)![1]!
            .replace(/<[^>]*>/g, '')
            .trim(),
          'Покинуть двор',
          name,
        );
      }
    }
  });

  // M10.3: the living courtyard. The layers of the map and the doors on it are pictures without a
  // name, a link or a stop of Tab; the places keep their links and names, and the door of each is
  // a piece of its link on a computer and a picture only on the phone.
  test('M10.3: the layers and the doors of the courtyard; the places as before', async (t) => {
    const { pages } = await drawnPages(t);
    const DOORS: Record<string, string> = {
      '/admin/users': 'gatehouse',
      '/saeckel/': 'treasury',
      '/account': 'tower',
    };
    const LAYERS = [
      'fx-fountain',
      'fx-banner fx-gate-l',
      'fx-banner fx-gate-r',
      'fx-banner fx-tower',
      'fx-smoke',
      'fx-leaves fx-olive',
      'fx-leaves fx-bush-l',
      'fx-leaves fx-bush-r',
      'fx-leaves fx-tree',
      'fx-birds',
    ];
    const courts = [];
    for (const [name, page] of pages) {
      if (!page.includes('<div class="court-map">')) {
        assert.doesNotMatch(page, /class="(fx|door) |class="(place|court-doors)"/, name);
        continue;
      }
      courts.push(name);
      const map = part(page, '<div class="court-map">', '<nav class="court-places"');
      assert.doesNotMatch(map, /\stabindex=|\sstyle=/, name);
      const layers = [...map.matchAll(/<span class="fx ([^"]*)"([^>]*)>/g)];
      assert.deepEqual(
        layers.map(([, names, rest]) => `${names}${rest}`),
        LAYERS.map((names) => `${names} aria-hidden="true"`),
        name,
      );
      assert.equal(map.match(/<i><\/i>/g)?.length, 6, `${name}: three puffs, three birds`);
      // The only links of the map are the places: the sign and the door in one link.
      const places = [...map.matchAll(/<a\s([^>]*)>([\s\S]*?)<\/a\s*>/g)];
      assert.equal(places.length, (map.match(/<a\s/g) ?? []).length, name);
      const doors = places.map(([, attributes, body]) => {
        const href = /href="([^"]*)"/.exec(attributes!)![1]!;
        const door = DOORS[href]!;
        assert.equal(
          attributes!.trim(),
          `class="place" href="${href}" data-fx="door" data-door="${door}"`,
          `${name}: ${href}`,
        );
        // M12.15: Приближённые on a plate.
        const on = door === 'gatehouse' ? 'plate' : 'sign';
        assert.match(
          body!,
          new RegExp(
            `^<span class="${on} at-${door}"><span>[^<]+</span></span\\s*><span class="door door-${door}" aria-hidden="true"></span>$`,
          ),
          `${name}: ${href}`,
        );
        return door;
      });
      // On the phone the doors on the map are pictures; the signs under the map open them.
      const phone = part(map, '<span class="court-doors" aria-hidden="true">', '</span></span>');
      assert.doesNotMatch(phone, /<a\s/, name);
      assert.deepEqual(
        [...phone.matchAll(/<span class="door door-(\w+)" aria-hidden="true"><\/span>/g)].map(
          (match) => match[1],
        ),
        [...doors, 'gate'],
        name,
      );
      const list = part(page, '<nav class="court-places"', '</nav>');
      for (const [, attributes] of list.matchAll(/<a\s([^>]*)>/g)) {
        const href = /href="([^"]*)"/.exec(attributes!)![1]!;
        assert.match(
          attributes!.trim(),
          new RegExp(
            `^class="sign sign-sm" href="${href}" data-fx="door" data-door="${DOORS[href]}"$`,
          ),
          `${name}: ${href}`,
        );
      }
      // The gatehouse is the way of the administrator only.
      assert.equal(page.includes('gatehouse'), name !== 'courtyard of anna', name);
    }
    assert.deepEqual(courts, ['courtyard, alone', 'courtyard', 'courtyard of anna']);
  });

  // M12.14: on a computer a sign and its door are one link, the door after the sign; the open
  // door covered the lower edge of the sign of Säckel (16 of its 56 px in a window of 1024). The
  // sign hangs on the wall in front of its door: it is drawn above it, the door keeps no order.
  test('M12.14: on a computer a sign is drawn in front of its open door', async (t) => {
    const { app } = await drawnPages(t);
    const css = (await (await get(app, '/static/hof.css')).text()).replace(/\/\*[\s\S]*?\*\//g, '');
    // M12.15: and so is the plate.
    const rule = /\n {2}\.place > :is\(\.sign, \.plate\) \{\s*z-index: 1;\s*\}/.exec(css);
    assert.ok(rule, 'the rule of the sign');
    const media = css.lastIndexOf('@media', rule.index);
    assert.match(css.slice(media, media + 40), /^@media \(min-width: 1024px\) \{/);
    for (const door of ['door', 'door-gatehouse', 'door-treasury', 'door-tower', 'door-gate']) {
      const body = new RegExp(`\\n\\.${door} \\{([^}]*)\\}`).exec(css)![1]!;
      assert.doesNotMatch(body, /z-index/, door);
    }
  });

  // M12.15: «Выход» over the gate is the form of the way out, for everyone signed in: on a
  // computer its sign is the button and the open gate is the door the page goes out through
  // (fx.js); on the phone it is the last sign under the map. Приближённые hangs on a plate over
  // the window of the gatehouse. Every form of the way out names the gate and has no field: the
  // POST fx.js sends by fetch is as empty as the one of the form (§6).
  test('M12.15: «Выход» over the gate and last under the map, for everyone; Приближённые on a plate', async (t) => {
    const { pages } = await drawnPages(t);
    const of = (name: string) => pages.find(([page]) => page === name)![1];
    const EXIT = '<form method="post" action="/logout" data-fx="logout" data-door="gate">';
    for (const [name, owner] of [
      ['courtyard', true],
      ['courtyard, alone', true],
      ['courtyard of anna', false],
    ] as const) {
      const page = of(name);
      const map = squeeze(
        part(page, '<div class="court-inner" data-reveal>', '<nav class="court-places"'),
      );
      // M12.7: one button — the sign and the gate, with its door (the passage) inside.
      assert.ok(
        map.includes(
          `<form class="place-form" method="post" action="/logout" data-fx="logout" data-door="gate"><button type="submit" class="place"><span class="sign at-gate"><span>Выход</span></span><span class="gate-way" aria-hidden="true"></span><span class="door door-gate" aria-hidden="true"></span></button></form>`,
        ),
        name,
      );
      assert.equal((map.match(/<button[\s>]/g) ?? []).length, 1, name);
      assert.equal((map.match(/action="\/logout"/g) ?? []).length, 1, name);
      // The gate is the last door on the map of the phone.
      assert.match(
        part(page, '<span class="court-doors" aria-hidden="true">', '</span></span>'),
        /<span class="door door-gate" aria-hidden="true"><\/span><\/span>$/,
        name,
      );
      // Under the map: the places, then «Выход» last.
      const list = squeeze(part(page, '<nav class="court-places"', '</nav>'));
      assert.ok(
        list.endsWith(
          `${EXIT}<button type="submit" class="sign sign-sm"><span>Выход</span></button></form></nav>`,
        ),
        name,
      );
      assert.deepEqual(
        [...list.matchAll(/<span>([^<]+)<\/span>/g)].map((m) => m[1]),
        owner ? ['Säckel', 'Приближённые', 'Мои покои', 'Выход'] : ['Säckel', 'Мои покои', 'Выход'],
        name,
      );
      // Приближённые on a plate in its place on the map, the administrator's only.
      assert.equal(
        map.includes(
          '<a class="place" href="/admin/users" data-fx="door" data-door="gatehouse"><span class="plate at-gatehouse"><span>Приближённые</span></span><span class="door door-gatehouse" aria-hidden="true"></span></a>',
        ),
        owner,
        name,
      );
      assert.equal(map.includes('class="plate'), owner, name);
    }
    // Every form of the way out, on every page: the gate named, no field, a button without a name.
    let forms = 0;
    for (const [name, page] of pages) {
      for (const [form] of page.matchAll(/<form [^>]*action="\/logout"[^>]*>[\s\S]*?<\/form>/g)) {
        forms += 1;
        assert.match(form, /data-fx="logout" data-door="gate">/, name);
        assert.doesNotMatch(form, /<(input|select|textarea)[\s>]|\sname=/, name);
      }
    }
    assert.ok(forms > 10, String(forms));
  });

  // M12.15: the plate is the board of the sign without its bar and chains, kept as a finished
  // file of its own (design/README.md); it hangs over the window, 2 px over it. The sign of the
  // treasury moves right only where the plate is and reaches down past its bottom (narrower than
  // 1551 px).
  // M12.15: «Выход» is a button, and a browser puts the text of a button in the middle of the
  // room under its top padding, where a sign has it at the top (it stood 3–4,5 px lower). The
  // padding at the bottom leaves only the line, as much as the sign itself has left.
  test('M12.15: the text of «Выход» stands where a sign has it', async (t) => {
    const { app } = await drawnPages(t);
    const css = (await (await get(app, '/static/hof.css')).text()).replace(/\/\*[\s\S]*?\*\//g, '');
    const rule = (selector: string) =>
      new RegExp(`\\n${selector.replace(/\./g, '\\.')} \\{([^}]*)\\}`).exec(css)![1]!;
    const px = (body: string, name: string) =>
      Number(new RegExp(`\\n\\s*${name}: (\\d+)px`).exec(body)![1]);
    const sign = rule('.sign');
    const small = rule('.sign-sm');
    const top = Number(/\n\s*padding: (\d+)px/.exec(sign)![1]);
    const room = px(sign, 'height') - top - px(sign, 'line-height');
    const roomSmall = px(small, 'height') - px(small, 'padding-top') - px(small, 'line-height');
    assert.deepEqual([room, roomSmall], [9, 8]);
    assert.match(
      rule('button.sign'),
      new RegExp(`padding-bottom: calc\\(${room}em / ${px(sign, 'font-size')}\\);`),
    );
    assert.match(
      rule('button.sign-sm'),
      new RegExp(`padding-bottom: calc\\(${roomSmall}em / ${px(small, 'font-size')}\\);`),
    );
  });

  // M12.7: «Выход» goes out from its sign and from the gate as drawn — both leaves and the passage
  // under the arch, rounded as the arch, not a box over the map; one button, one stop of Tab, the
  // focus on the sign. The door of the gate is still the passage, where the page goes out; the
  // sign swings for the pointer and the focus on the button as for a link of another place. The
  // plate does not move: under the pointer and in the focus it only darkens.
  test('M12.7: the gate goes out as its sign does; the plate darkens and stays', async (t) => {
    const { app } = await drawnPages(t);
    const css = (await (await get(app, '/static/hof.css')).text()).replace(/\/\*[\s\S]*?\*\//g, '');
    const rule = (selector: string) => {
      const found = new RegExp(
        `\\n *${selector.replace(/[.()[\]:*>+~]/g, '\\$&')} \\{([^}]*)\\}`,
      ).exec(css);
      assert.ok(found, selector);
      return found[1]!;
    };
    assert.match(rule('.place-form'), /^\s*display: contents;\s*$/);
    const button = rule('button.place');
    for (const reset of [
      'margin: 0;',
      'padding: 0;',
      'border: 0;',
      'background: none;',
      'appearance: none;',
      'font: inherit;',
      'cursor: pointer;',
    ]) {
      assert.ok(button.includes(reset), reset);
    }
    // The place is the whole map without a press of its own; what is inside it takes the press.
    assert.match(rule('.place'), /inset: 0;[^}]*pointer-events: none;/);
    assert.match(rule('.place > *'), /pointer-events: auto;/);
    const map = (body: string) =>
      ['left', 'top', 'width', 'height'].map(
        (side) => new RegExp(`${side}: calc\\(100% \\* (\\d+) / (1536|1024)\\);`).exec(body)?.[1],
      );
    const way = rule('.gate-way');
    assert.deepEqual(map(way), ['129', '385', '164', '255']);
    assert.match(way, /position: absolute;/);
    assert.match(way, /border-radius: 50% 50% 0 0 \/ 27% 27% 0 0;/);
    const door = rule('.door-gate');
    assert.deepEqual(map(door), ['175', '440', '70', '120'], 'the zoom goes into the passage');
    assert.match(door, /pointer-events: none;/);
    assert.ok(css.includes('.fx-on .place:is(:hover, :focus-visible) .sign {'));
    assert.ok(!css.includes(':has(:focus-visible)'));
    assert.match(rule('.place:focus-visible :is(.sign, .plate)'), /filter: brightness\(0\.82\);/);
    assert.match(rule('.place:hover .plate'), /^\s*filter: brightness\(0\.82\);\s*$/);
    for (const [selector] of css.matchAll(/[^{}]*\.plate[^{}]*(?=\{)/g)) {
      const body = css.slice(css.indexOf('{', css.indexOf(selector)) + 1);
      assert.doesNotMatch(
        body.slice(0, body.indexOf('}')),
        /animation|transform|scale|rotate/,
        selector,
      );
    }
  });

  // M13.10: the picture of a room (Приближённые, Мои покои) goes with the page, as the banner
  // does: nothing stays still while the rest scrolls. Its last 120 px pass into the paper.
  test('M13.10: the picture of a room goes with the page, its foot fading into the paper', async (t) => {
    const { app } = await drawnPages(t);
    const css = (await (await get(app, '/static/hof.css')).text()).replace(/\/\*[\s\S]*?\*\//g, '');
    const rules = [...css.matchAll(/([^{}]*\.room-scene[^{}]*)\{([^}]*)\}/g)];
    assert.ok(rules.length >= 4);
    for (const [, , body] of rules) assert.doesNotMatch(body!, /sticky|fixed/);
    const computer =
      /@media \(min-width: 1024px\) \{\s*\.room-scene \{([^}]*)\}\s*\.room-scene img \{([^}]*)\}/.exec(
        css,
      );
    assert.ok(computer, 'the picture of a room on a computer');
    // Positioned: the frame of the cat of my chambers is laid over the picture.
    assert.match(computer[1]!, /^\s*position: relative;\s*height: 100vh;\s*$/);
    const fade = 'linear-gradient(to bottom, #000 calc(100% - 120px), transparent)';
    assert.ok(
      computer[2]!.includes(`-webkit-mask-image: ${fade};`) &&
        computer[2]!.includes(`  mask-image: ${fade};`),
    );
  });

  // M12.7: the banner of a computer is one thing and goes with the page: as high as its items,
  // not lower than the window, the start of its row — never stretched by a long page beside it,
  // nothing scrolled inside it. Its small text is larger and more opaque, all of it with a soft
  // shadow, a little denser on the light plate; the focus on the current place keeps 4.5:1.
  test('M12.7: the banner goes with the page; its text reads on the folds', async (t) => {
    const { app } = await drawnPages(t);
    const css = (await (await get(app, '/static/hof.css')).text()).replace(/\/\*[\s\S]*?\*\//g, '');
    const banners = [...css.matchAll(/\n *\.banner \{([^}]*)\}/g)].map(([, body]) => body!);
    for (const body of banners) {
      assert.doesNotMatch(body, /sticky|overflow|\s(height: 100vh|top:)/, body);
    }
    const computer =
      /@media \(min-width: 1024px\) \{\s*\.shell \{[^}]*\}[^}]*?\.banner \{([^}]*)\}/.exec(css);
    assert.ok(computer, 'the banner of a computer');
    assert.match(computer[1]!, /position: relative;/);
    assert.match(computer[1]!, /align-self: start;/);
    assert.match(computer[1]!, /min-height: 100vh;/);
    const rule = (selector: string) =>
      new RegExp(`\\n${selector.replace(/[.()[\]:'=]/g, '\\$&')} \\{([^}]*)\\}`).exec(css)![1]!;
    assert.match(rule('.banner'), /text-shadow: 0 1px 2px rgb\(6 14 38 \/ 0\.6\);/);
    // Under the text, the colour of the middle of the cloth: read while the cloth has not come.
    assert.match(rule('.banner'), /background: padding-box #0a3a78;/);
    assert.match(rule('.nav'), /text-shadow: inherit;/, 'the button «Покинуть двор» as well');
    assert.match(rule('.nav-label'), /font-size: 12px;[^}]*color: rgb\(251 247 238 \/ 0\.94\);/);
    assert.match(rule('.banner .logo small'), /color: rgb\(251 247 238 \/ 0\.94\);/);
    assert.match(rule('.nav-who .small'), /opacity: 0\.92;/);
    assert.match(
      rule(".nav:is(:hover, :focus-visible, [aria-current='page'])"),
      /text-shadow:\s*0 1px 2px rgb\(6 14 38 \/ 0\.8\),\s*0 0 4px rgb\(6 14 38 \/ 0\.4\);/,
    );
    assert.match(rule(".nav[aria-current='page']"), /background: rgb\(251 247 238 \/ 0\.16\);/);
    assert.match(
      rule(".nav[aria-current='page']:focus-visible"),
      /background: rgb\(251 247 238 \/ 0\.22\);/,
    );
  });

  // M12.7: the unrolling after the sign-in keeps its 1.2 s and the swing its 0.9 s, the swing at
  // about a fifth of its angles (a heavy cloth; its tail hardly leaves the window). The cloth, the roll and its shade are drawn from the same two numbers, so the
  // cut of the cloth never runs ahead of the roll; they stand over the veil, and wait at their
  // start, without the roll and its shade, while fx-head.js waits for the images.
  test('M12.7: the banner unrolls whole, over the veil, from one clock', async (t) => {
    const { app } = await drawnPages(t);
    const css = (await (await get(app, '/static/hof.css')).text()).replace(/\/\*[\s\S]*?\*\//g, '');
    const block = (start: string) => {
      const at = css.indexOf(start);
      assert.ok(at >= 0, start);
      return css.slice(at, css.indexOf('\n}', at));
    };
    for (const name of ['--unroll', '--fall']) {
      assert.match(
        block(`@property ${name} {`),
        /syntax: '<number>';\s*inherits: false;\s*initial-value: 1;/,
      );
    }
    const unroll = block('@keyframes fx-unroll {');
    assert.deepEqual(
      [...unroll.matchAll(/\n {4}([a-z-]+):/g)].map(([, name]) => name).sort(),
      [
        '--fall',
        '--fall',
        '--fall',
        '--unroll',
        '--unroll',
        '--unroll',
        'animation-timing-function',
        'animation-timing-function',
      ].sort(),
      'only the two numbers move',
    );
    assert.ok(!css.includes('@keyframes fx-roll'));
    assert.deepEqual(
      [...block('@keyframes fx-settle {').matchAll(/rotateX\(([-\d.]+)deg\)/g)].map(([, a]) => a),
      ['1.5', '-0.6', '0.2'],
    );
    const media = block(
      '@media (prefers-reduced-motion: no-preference) and (min-width: 1024px) {\n  .unroll .banner {',
    );
    assert.match(
      media,
      /\.unroll \.banner \{[^}]*z-index: 51;[^}]*clip-path: inset\([^;]*var\(--unroll\)[^;]*var\(--fall\)[^;]*;[^}]*fx-unroll 1\.2s both,\s*fx-settle 0\.9s ease-out 1\.2s;/,
    );
    assert.match(
      media,
      /\.unroll \.shell::after \{[^}]*z-index: 52;[^}]*top: calc\(40px \+ \(100vh - 114px\) \* var\(--unroll\)\);[^}]*animation: fx-unroll 1\.2s both;/,
    );
    assert.match(
      media,
      /\.unroll-wait \.banner,\s*\.unroll-wait \.shell::before,\s*\.unroll-wait \.shell::after \{\s*animation-play-state: paused;\s*\}/,
    );
    assert.match(
      media,
      /\.unroll-wait \.shell::before,\s*\.unroll-wait \.shell::after \{\s*visibility: hidden;\s*\}/,
    );
    // The veil of the arrival is under them.
    assert.match(css, /body::after \{[^}]*z-index: 50;/);
  });

  // M12.7: Приближённые on a computer (f7): the key board on the left drawn whole, without
  // dissolving on the left, only its last 24 px into the paper; the column of the keys starts over
  // those 24 px and is not narrower than 568 px, so the form stays on one line. The blot the keys
  // reached is 30 px further right. The phone is as it was.
  test('M12.7: Приближённые — the key board whole, no key on a half-seen board', async (t) => {
    const { app } = await drawnPages(t);
    const css = (await (await get(app, '/static/hof.css')).text()).replace(/\/\*[\s\S]*?\*\//g, '');
    const at = css.indexOf('\n  .residents {\n    display: grid;');
    assert.ok(at > 0);
    const media = css.slice(css.lastIndexOf('@media', at), css.indexOf('\n}', at));
    assert.match(media, /^@media \(min-width: 1024px\) \{/);
    assert.match(media, /grid-template-columns: minmax\(0, 420px\) minmax\(568px, 1fr\);/);
    const fade = 'linear-gradient(to right, #000 calc(100% - 24px), transparent)';
    assert.ok(
      media.includes(`-webkit-mask-image: ${fade};`) && media.includes(`  mask-image: ${fade};`),
    );
    assert.match(
      media,
      /\.residents-main \{[^}]*margin-left: -24px;[^}]*padding: 34px 24px 30px 0;/,
    );
    assert.match(media, /\.blot-residents-splatter-b \{\s*right: 64px;\s*top: 250px;/);
    // M13.10: the ribbon and the keys only after the fading 24 px.
    assert.match(media, /\.residents-main \.ribbon \{\s*margin-left: 24px;\s*\}/);
    assert.match(media, /\.keys \{\s*padding-left: 24px;\s*\}/);
    assert.doesNotMatch(media, /13\.33%|64\.29%|-60px/);
  });

  // M12.16: a big picture of the first screen waits on the paper until its image has come and is
  // then shown whole (fx-head.js). What waits is the scene around the picture of the page and
  // nothing else — no blot, emblem or frame; its first image is that picture. The CSS hides it
  // only under .reveal, which only fx-head.js sets: without the script every picture is seen.
  test('M12.16: only the big picture of the first screen waits, and only under .reveal', async (t) => {
    const { app, pages } = await drawnPages(t);
    let waiting = 0;
    for (const [name, page] of pages) {
      const marks = (page.match(/\sdata-reveal(?=[\s>])/g) ?? []).length;
      const scene =
        /<div class="(gate-scene|court-inner|chambers-scene room-scene|residents-scene room-scene|error-scene)"( data-reveal)?>/.exec(
          page,
        );
      if (scene === null) {
        assert.equal(marks, 0, name);
        continue;
      }
      assert.equal(marks, 1, name);
      assert.ok(scene[2], `${name}: ${scene[1]}`);
      const first = /<img\b[^>]*\ssrc="([^"]+)"/.exec(page.slice(scene.index))![1]!;
      assert.match(first, /^\/static\/img\/(scene-|login-|error-)/, name);
      waiting += 1;
    }
    assert.ok(waiting >= 20, String(waiting));
    const css = (await (await get(app, '/static/hof.css')).text()).replace(/\/\*[\s\S]*?\*\//g, '');
    const rules = [...css.matchAll(/([^{}]*)\{([^{}]*)\}/g)]
      .filter(([, selector]) => selector!.includes('data-reveal'))
      .map(([, selector, body]) => `${selector!.trim()} {${body!.replace(/\s+/g, ' ')}}`);
    assert.deepEqual(rules, ['.reveal [data-reveal]:not(.shown) { visibility: hidden; }']);
    const at = css.indexOf('.reveal [data-reveal]');
    assert.ok(css.slice(css.lastIndexOf('@media', at), at).includes('\n}\n'), 'not in a @media');
  });

  test('M12.15: the plate over the window; the sign of the treasury moves only for it', async (t) => {
    const { app } = await drawnPages(t);
    const css = (await (await get(app, '/static/hof.css')).text()).replace(/\/\*[\s\S]*?\*\//g, '');
    assert.match(
      css,
      /\n\.plate \{[^}]*border-image: url\(img\/plate-soft\.webp(\?v=\w+)?\) 0 30 fill/,
    );
    const plate = await get(app, '/static/img/plate-soft.webp');
    assert.equal(plate.status, 200);
    assert.equal(plate.headers.get('content-type'), 'image/webp');
    assert.match(
      css,
      /\n {2}\.at-gatehouse \{[^}]*top: calc\(100% \* 476 \/ 1024 - 2px - 1\.7em\);[^}]*font-size: var\(--plate\);/,
    );
    // M13.9: by the width of the map (1263 px, the map of a window of 1551 px), not of the window:
    // the map is smaller in a low window too.
    const moved =
      /\n {2}@container \(max-width: 1262\.98px\) \{\s*\.place\[data-door='gatehouse'\] ~ \.place \.at-treasury \{/.exec(
        css,
      );
    assert.ok(moved, 'the sign of the treasury moves only after the place of the gatehouse');
    const media = css.lastIndexOf('@media (min-width: 1024px)', moved.index);
    assert.ok(media >= 0 && css.indexOf('\n}', media) > moved.index, 'on a computer only');
  });

  // M10.4: a cat is decor for a mouse and a touch (Ж4): a span without a name, a role or a stop of
  // Tab, outside links and forms, on the five pages that draw it; the forms keep their fields.
  test('M10.4: the cats of five pages, outside links and forms; the forms as before', async (t) => {
    const { pages } = await drawnPages(t);
    const CATS: Record<string, string> = {
      'GET /setup': 'setup meow',
      'GET /login': 'login meow',
      'refused sign-in': 'login meow',
      courtyard: 'map meow',
      'courtyard of anna': 'map meow',
      'my chambers': 'chambers purr',
      'chambers of anna': 'chambers purr',
      '500 after GET': '500 meow',
      '500 after POST': '500 meow',
      403: '',
      404: '',
      Приближённые: '',
      'the card of anna': '',
    };
    for (const [name, expected] of Object.entries(CATS)) {
      const page = pages.find(([page]) => page === name)![1];
      const cats = [...page.matchAll(/<span class="cat cat-(\w+)"([^>]*)><\/span>/g)];
      assert.deepEqual(
        cats.map(([, where, rest]) => `${where} ${/data-poke="(\w+)"/.exec(rest!)?.[1]}`),
        expected === '' ? [] : [expected],
        name,
      );
      for (const [tag, , rest] of cats) {
        assert.equal(rest, ` aria-hidden="true" data-poke="${expected.split(' ')[1]}"`, name);
        // Not inside a link or a form: every one opened before it is closed again.
        const before = page.slice(0, page.indexOf(tag));
        for (const [open, close] of [
          [/<a[\s>]/g, /<\/a[\s>]/g],
          [/<form[\s>]/g, /<\/form[\s>]/g],
          [/<button[\s>]/g, /<\/button[\s>]/g],
          [/<label[\s>]/g, /<\/label[\s>]/g],
        ] as const) {
          assert.equal(
            (before.match(open) ?? []).length,
            (before.match(close) ?? []).length,
            `${name}: ${String(open)}`,
          );
        }
      }
      assert.doesNotMatch(page, /class="cat[^"]*"[^>]*tabindex/, name);
    }
    // The gate of the founding is a picture without a name; the forms keep their fields.
    const setup = pages.find(([page]) => page === 'GET /setup')![1];
    assert.match(setup, /<span class="gate-open" aria-hidden="true"><\/span>/);
    const fields = (page: string, action: string) =>
      [...part(page, `action="${action}"`, '</form>').matchAll(/\sname="(\w+)"/g)].map((m) => m[1]);
    assert.deepEqual(fields(setup, '/setup'), ['code', 'username', 'password', 'password2']);
    const login = pages.find(([page]) => page === 'GET /login')![1];
    assert.deepEqual(fields(login, '/login'), ['next', 'username', 'password']);
    const card = pages.find(([page]) => page === 'the card of anna')![1];
    assert.match(
      card,
      /<form\s+class="framed card-frame"\s+method="post"\s+action="\/admin\/users\/\d+\/disable"\s+data-fx="key"\s*>/,
    );
    assert.match(
      card,
      new RegExp(
        String.raw`<span class="card-key"\s*><img\s+src="/static/img/key-tag\.webp${VERSION}"\s+alt=""\s+draggable="false"\s*/></span>`,
      ),
    );
    const disable = /action="(\/admin\/users\/\d+\/disable)"/.exec(card)![1]!;
    assert.deepEqual(fields(card, disable), []);
  });

  // M10.6: in a window of 1024–1350 px the picture of «Мои покои» is cut by cover and its cat lies
  // in the part cut off; the frame of the cats clips as the picture does, so the page does not grow
  // sideways (it did by 160 px at 1024).
  // M10.6: the seal stamped on a note ends as the seal of the rule itself: kept by the animation it
  // was drawn by the compositor with another edge, and the page after the effect was not the page
  // without it.
  test('M10.6: the seal of a note is stamped, then the seal of the rule', async (t) => {
    const { app } = await drawnPages(t);
    const css = await (await get(app, '/static/hof.css')).text();
    assert.match(css, /\.fx-on \.note::before \{\s*animation: stamp 0\.45s [^;]* backwards;/);
    assert.match(
      css,
      /@keyframes stamp \{[^}]*\}\s*to \{\s*transform: scale\(1\) rotate\(-9deg\);/,
    );
    assert.match(/\n\.note::before \{([^}]*)\}/.exec(css)![1]!, /transform: rotate\(-9deg\);/);
  });

  // M13.8: cat-on (fx.js, a device that has not chosen «Анимации» yet) shows the poses of the
  // cats and nothing else; like fx-on, only where the system does not ask for less motion.
  test('M13.8: cat-on moves the cats alone, never with less motion', async (t) => {
    const { app } = await drawnPages(t);
    const css = await (await get(app, '/static/hof.css')).text();
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .map(([, selector]) => selector!.replace(/\/\*[\s\S]*?\*\//g, '').trim())
      .filter((selector) => selector.includes('cat-on'));
    assert.ok(rules.length >= 8);
    for (const selector of rules) {
      assert.match(selector, /^:is\(\.fx-on, \.cat-on\) \.cat(-[a-z0-9]+|\.meow)?::before$/);
    }
    for (const at of [...css.matchAll(/\.cat-on\b/g)].map((match) => match.index)) {
      assert.ok(
        css
          .slice(css.lastIndexOf('@media', at), at)
          .startsWith('@media (prefers-reduced-motion: no-preference)'),
      );
    }
  });

  // M13.9: a page opens where it is needed — a refused field in sight with its error under it, the
  // key of a card a quarter of the window down when its way back leads to it.
  test('M13.9: a refused field and a key of the way back are scrolled to with some air', async (t) => {
    const { app } = await drawnPages(t);
    const css = await (await get(app, '/static/hof.css')).text();
    assert.match(css, /\n\[aria-invalid='true'\] \{\s*scroll-margin: 24px 0 80px;\s*\}/);
    assert.match(css, /\n\.key \{\s*scroll-margin-top: 25vh;\s*\}/);
  });

  // M13.9 B: the short pages fit the window. Home: the frame of the map no higher than the window
  // over the note, its signs sized by the map; the note one line without the plate of the Master.
  // On a low phone the scenes of the sign-in, the founding and the errors are lower (the cat of the
  // sign-in with its scene), the mark of the sign-in in a line. «Мои покои» in a low window of a
  // computer: «Покинуть двор» in the line of the ribbon, the frames closer, the texts short.
  test('M13.9: Home, the sign-in, the founding, the errors and «Мои покои» fit a low window', async (t) => {
    const { app } = await drawnPages(t);
    const css = (await (await get(app, '/static/hof.css')).text()).replace(/\/\*[\s\S]*?\*\//g, '');
    const block = (start: string) => {
      const at = css.indexOf(start);
      assert.ok(at >= 0, start);
      let depth = 0;
      for (let i = css.indexOf('{', at); i < css.length; i += 1) {
        if (css[i] === '{') depth += 1;
        if (css[i] === '}' && --depth === 0) return css.slice(at, i + 1);
      }
      return '';
    };
    // Home on a computer.
    assert.ok(!css.includes('100vw - 288px'), 'the signs sized by the map, not the window');
    assert.match(css, /\.court \{\s*min-height: 100vh;\s*container-type: inline-size;\s*\}/);
    assert.match(
      css,
      /\.court-map \{\s*container-type: inline-size;\s*width: min\(100cqw, max\(600px, \(100vh - 180px\) \* 1152 \/ 610\)\);\s*aspect-ratio: 1152 \/ 610;/,
    );
    assert.match(css, /#000 calc\(100% - min\(48px, 100cqw - 100%\)\),/);
    assert.match(css, /font-size: clamp\(16px, 100cqw \* 21 \/ 1152, 21px\);/);
    assert.match(css, /--plate: clamp\(15px, 100cqw \* 17 \/ 1152, 17px\);/);
    assert.match(
      css,
      /\.court-below:not\(:has\(\.court-alone\)\) \{\s*grid-template-columns: minmax\(0, 1fr\);\s*\}/,
    );
    assert.match(
      css,
      /\.court:has\(\.court-alone\) \.court-map \{\s*width: min\(100cqw, max\(600px, \(100vh - 240px\) \* 1152 \/ 610\)\);\s*\}/,
    );
    // A low phone.
    const lowPhone = [...css.matchAll(/@media \(max-height: 780px\) \{/g)].map((m) =>
      block(css.slice(m.index)),
    );
    const low = lowPhone.join('\n');
    assert.match(low, /\.court \{\s*padding-bottom: 36px;\s*\}/);
    assert.match(low, /\.gate-login \.logo \{\s*flex-direction: row;/);
    assert.match(low, /\.gate-login \.gate-scene img \{\s*height: min\(100vw, 36svh\);/);
    assert.match(low, /\.gate-login \.cat-frame \{\s*height: min\(100vw, 36svh\);\s*\}/);
    assert.match(low, /\.gate-setup \.gate-scene \{\s*height: min\(70\.26vw, 36svh\);\s*\}/);
    assert.match(low, /\.error-scene \{\s*height: min\(100vw, 36svh\);\s*\}/);
    for (const m of css.matchAll(/@media \(max-height: 780px\)/g)) {
      const outer = css.lastIndexOf('@media', m.index - 1);
      assert.ok(css.slice(outer).startsWith('@media (max-width: 1023.98px)'), 'only on the phone');
    }
    // «Мои покои» in a low window of a computer.
    const chambers = block('@media (min-width: 1024px) and (max-height: 939.98px)');
    assert.match(chambers, /\.chambers-out \{\s*grid-column: 2;\s*grid-row: 1;/);
    assert.match(chambers, /\.chambers-out p,\s*\.chambers-out \.frames \{\s*display: none;\s*\}/);
    assert.match(chambers, /\.fx-settings \.text-full \{\s*display: none;\s*\}/);
  });

  test('M10.6: the frame of the cats clips them, as the picture does', async (t) => {
    const { app } = await drawnPages(t);
    const css = await (await get(app, '/static/hof.css')).text();
    const frame = /\n\.cat-frame \{([^}]*)\}/.exec(css)![1]!;
    assert.match(frame, /\boverflow: clip;/);
    assert.match(frame, /\bposition: absolute;/);
    assert.match(frame, /\binset: 0;/);
  });

  // M12.10: a gust steps through the 8 frames of a crown in Firefox as well. Its steps belong to
  // the animation, as for the water and the banners: given in a keyframe that does not name
  // background-position, Firefox did not step the strip but slid it through the layer.
  test('M12.10: a gust steps through its frames, the steps on the animation', async (t) => {
    const { app } = await drawnPages(t);
    const css = await (await get(app, '/static/hof.css')).text();
    assert.match(
      css,
      /\.fx-on \.fx-leaves\.gust \{\s*animation: fx-gust 2s steps\(8, jump-none\);\s*\}/,
    );
    const gust = /@keyframes fx-gust \{([\s\S]*?)\n\}/.exec(css)![1]!;
    assert.doesNotMatch(gust, /animation-timing-function/);
    assert.match(gust, /to \{[^}]*background-position: 100% 0;/);
  });

  // M12.9: on a phone held upright a frame of the leaves is drawn smaller than in its master, so the
  // four crowns take the strip of the master as it is — half the width and the height of the strip
  // twice as large, the same 8 frames — after the rules of the 2x, so that it wins there. Wider
  // screens keep the 2x; the water and the banners are the same on every screen.
  test('M12.9: a narrow phone takes the strips of the leaves at 1x, every other screen the 2x', async (t) => {
    const { app } = await drawnPages(t);
    const css = (await (await get(app, '/static/hof.css')).text()).replace(/\/\*[\s\S]*?\*\//g, '');
    const block =
      /@media \(prefers-reduced-motion: no-preference\) and \(max-width: 599\.98px\) \{([\s\S]*?)\n\}/.exec(
        css,
      )!;
    const narrow = block[1]!;
    const wide = css.slice(0, block.index);
    for (const crown of ['olive', 'bush-l', 'bush-r', 'tree']) {
      const full = webpCanvas(`fx-leaves-${crown}.webp`);
      const small = webpCanvas(`fx-leaves-${crown}-mobile.webp`);
      assert.deepEqual(small, { width: full.width / 2, height: full.height / 2 }, crown);
      assert.equal(small.width % 8, 0, crown);
      const rule = (file: string) =>
        new RegExp(
          String.raw`\.fx-on \.fx-${crown}\.wake \{\s*background-image: url\([^)]*/${file}\.webp[^)]*\);\s*\}`,
        );
      assert.match(narrow, rule(`fx-leaves-${crown}-mobile`), crown);
      assert.match(wide, rule(`fx-leaves-${crown}`), crown);
    }
    assert.equal([...narrow.matchAll(/background-image/g)].length, 4);
    assert.doesNotMatch(narrow, /fx-banner|fx-fountain|animation/);
  });

  // M12.11: a slide (a page of the book) moves away at once and slows down to its stop, the next
  // page starts and stops softly — in the CSS of Hof and of Säckel; before, the page away stood
  // still at full speed while the next page loaded. Säckel goes to the courtyard into the dark.
  test('M12.11: the slides stop softly; Säckel goes to the courtyard into the dark', async (t) => {
    const { app } = await drawnPages(t);
    for (const address of ['/static/hof.css', '/saeckel/static/saeckel.css']) {
      const css = await (await get(app, address)).text();
      for (const [name, easing] of [
        ['out-left', 'ease-out'],
        ['out-right', 'ease-out'],
        ['in-right', 'ease-in-out'],
        ['in-left', 'ease-in-out'],
      ] as const) {
        const uses = [...css.matchAll(new RegExp(`animation: ${name} ([^;]*);`, 'g'))];
        assert.ok(uses.length > 0, `${address}: ${name}`);
        for (const [, use] of uses)
          assert.match(use!, new RegExp(`\\b${easing}\\b`), `${address}: ${use}`);
      }
    }
    const saeckel = await (await get(app, '/saeckel/static/saeckel.css')).text();
    assert.match(saeckel, /\.go-dark body::after \{\s*animation: veil-in 0\.5s ease-in forwards;/);
    assert.match(saeckel, /@keyframes veil-in \{\s*to \{\s*opacity: 1;/);
  });
});
