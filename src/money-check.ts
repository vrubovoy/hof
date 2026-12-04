// The money forms of the views in a real browser (M14.6, docs/OPERATIONS.md, «Проверка денежных
// форм»): every case of R1–R3 and around them, for «Записать трату» and «Сохранить» of a record.
// Headless Chrome over its DevTools protocol: POSTs counted by the Network domain, answers held,
// broken or answered instead of the server by the Fetch domain; records and balances read from
// PostgreSQL. Run by hand, never by `npm run check`: it needs Chrome, a running local server and
// the local database with the test court of the measurement (src/measure.ts). It refuses any
// other origin or database.
//
//   node --env-file=.env src/money-check.ts [--origin http://localhost:3000] [--chrome <path>]
//                                            [--only <case>,…]
//
// Every record it writes has its note and is deleted by the route of the app at the end; a pouch
// it puts into the storeroom is put back.

import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { Pool } from 'pg';
import { CHROME_FLAGS } from './measure.ts';

const LOGIN = 'measure';
const MEMBER = 'measure-member';
// The test court of the measurement: local data only (src/measure.ts).
const PASSWORD = 'measure-local-only-password';
const NOTE = 'Проверка денег';
const DEV_PORT = '5433';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

class Refusal extends Error {}

// --- The browser ------------------------------------------------------------------------------

interface Paused {
  requestId: string;
  request: { url: string; method: string };
  responseStatusCode?: number;
  resourceType: string;
}
type Rule = (paused: Paused) => 'go' | 'hold' | 'fail' | 'fail500';

interface Tab {
  send: <T = unknown>(method: string, params?: object) => Promise<T>;
  run: <T = unknown>(expression: string) => Promise<T>;
  posts: string[];
  rule: Rule;
  held: Paused[];
}

async function startChrome(path: string) {
  const profile = mkdtempSync(join(tmpdir(), 'hof-money-'));
  const chrome = spawn(
    path,
    [...CHROME_FLAGS, `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank'],
    {
      stdio: 'ignore',
    },
  );
  chrome.once('error', () => {});
  const exited = new Promise((resolve) => chrome.once('exit', resolve));
  let port: string | undefined;
  for (let i = 0; i < 100 && port === undefined; i += 1) {
    await sleep(100);
    try {
      port = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0];
    } catch {
      // Not written yet.
    }
  }
  // The profile goes once Chrome has let go of it.
  const close = async () => {
    chrome.kill();
    await exited;
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  };
  if (port === undefined) {
    await close();
    throw new Refusal(`Chrome не запустился: ${path} (--chrome).`);
  }
  return { port, close };
}

async function openTab(port: string, origin: string): Promise<Tab> {
  const target = (await (
    await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })
  ).json()) as { webSocketDebuggerUrl: string };
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve) => socket.addEventListener('open', resolve, { once: true }));
  let id = 0;
  const waiting = new Map<number, (value: unknown) => void>();
  const tab: Tab = {
    send: <T>(method: string, params: object = {}) =>
      new Promise<T>((resolve) => {
        id += 1;
        waiting.set(id, resolve as (value: unknown) => void);
        socket.send(JSON.stringify({ id, method, params }));
      }),
    run: async <T>(expression: string) => {
      const answer = await tab.send<{
        result?: { value: unknown };
        exceptionDetails?: { exception?: { description?: string } };
      }>('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (answer.exceptionDetails !== undefined) {
        throw new Error(answer.exceptionDetails.exception?.description ?? expression);
      }
      return answer.result?.value as T;
    },
    posts: [],
    rule: () => 'go',
    held: [],
  };
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(String(event.data)) as {
      id?: number;
      result?: unknown;
      error?: unknown;
      method?: string;
      params?: Record<string, unknown>;
    };
    if (message.id !== undefined && waiting.has(message.id)) {
      waiting.get(message.id)!(message.result ?? message.error);
      waiting.delete(message.id);
    }
    if (message.method === 'Network.requestWillBeSent') {
      const request = message.params!.request as { url: string; method: string };
      if (request.method === 'POST') tab.posts.push(request.url.replace(origin, ''));
    }
    if (message.method === 'Fetch.requestPaused') {
      const paused = message.params as unknown as Paused;
      const what = tab.rule(paused);
      if (what === 'hold') tab.held.push(paused);
      else if (what === 'fail') {
        void tab.send('Fetch.failRequest', {
          requestId: paused.requestId,
          errorReason: 'ConnectionReset',
        });
      } else if (what === 'fail500') {
        void tab.send('Fetch.fulfillRequest', {
          requestId: paused.requestId,
          responseCode: 500,
          body: Buffer.from('Internal Server Error').toString('base64'),
        });
      } else void release(tab, paused);
    }
  });
  await tab.send('Page.enable');
  await tab.send('Runtime.enable');
  await tab.send('Network.enable');
  await tab.send('Fetch.enable', {
    patterns: [
      { urlPattern: '*/saeckel/data/*', requestStage: 'Request' },
      { urlPattern: '*/saeckel/data/*', requestStage: 'Response' },
    ],
  });
  return tab;
}

const release = (tab: Tab, paused: Paused) =>
  paused.responseStatusCode === undefined
    ? tab.send('Fetch.continueRequest', { requestId: paused.requestId })
    : tab.send('Fetch.continueResponse', { requestId: paused.requestId });

async function releaseAll(tab: Tab) {
  const held = tab.held;
  tab.held = [];
  for (const paused of held) await release(tab, paused);
}

// The condition true in the page, or false after `ms`.
async function until(tab: Tab, condition: string, ms = 5000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (
      await tab.run<boolean>(
        `(() => { try { return !!(${condition}); } catch { return false; } })()`,
      )
    ) {
      return true;
    }
    await sleep(50);
  }
  return false;
}

async function untilHeld(tab: Tab, test: (paused: Paused) => boolean, ms = 5000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const index = tab.held.findIndex(test);
    if (index >= 0) return tab.held.splice(index, 1)[0]!;
    await sleep(20);
  }
  throw new Error('ничего не задержано');
}

// --- The cases ----------------------------------------------------------------------------------

interface Context {
  origin: string;
  tab: Tab;
  port: string;
  core: Pool;
  saeckel: Pool;
  userId: number;
  pouch: number;
}

const isPost = (paused: Paused) => paused.request.method === 'POST';
const isView = (paused: Paused) => !isPost(paused) && paused.responseStatusCode === undefined;
const answered = (paused: Paused) => paused.responseStatusCode !== undefined;
const money = (tab: Tab) =>
  tab.posts.filter((post) => /\/expense$|\/operations\/\d+$/.test(post)).length;

const FORM = 'document.querySelector("form.expense")';
const STATE = `({
  doc: window.__doc ?? 'NEW',
  path: location.pathname + location.search,
  form: !!${FORM},
  shut: ${FORM}?.querySelector('button[type=submit]').disabled ?? null,
  note: document.querySelector('[data-unsure]')?.dataset.unsure ?? null,
  refusal: document.querySelector('#refusal')?.textContent ?? null,
})`;
interface State {
  doc: string;
  path: string;
  form: boolean;
  shut: boolean | null;
  note: string | null;
  refusal: string | null;
}

async function mine(context: Context) {
  const { rows } = await context.saeckel.query<{ count: string }>(
    'SELECT count(*) FROM saeckel.operations WHERE user_id = $1 AND note LIKE $2',
    [context.userId, `${NOTE}%`],
  );
  return Number(rows[0]!.count);
}

// Every balance the view shows against PostgreSQL, in cents: the pouches of the column, the
// treasury, the pane of an open pouch. The names of the ones that differ.
async function uiDiffersFromSql(context: Context) {
  const shown = await context.tab.run<Record<string, number | null>>(`(() => {
    const cents = (t) => t == null ? null : Math.round(Number(t.replace(/[^0-9,−-]/g, '').replace('−', '-').replace(',', '.')) * 100);
    const out = {};
    for (const a of document.querySelectorAll('.sk-list a.pouch')) out[a.getAttribute('href')] = cents(a.querySelector('.bal')?.textContent);
    const treasury = document.querySelector('.treasury .money');
    if (treasury) out.treasury = cents(treasury.textContent);
    const pane = document.querySelector('.pouch-pane .balance .money');
    const open = location.pathname.match(/^\\/saeckel\\/pouches\\/(\\d+)$/);
    if (pane && open) out['/saeckel/pouches/' + open[1] + ' pane'] = cents(pane.textContent);
    return out;
  })()`);
  const { rows } = await context.saeckel.query<{ id: number; balance: string }>(
    `SELECT p.id, coalesce((SELECT sum(CASE WHEN o.to_pouch_id = p.id THEN o.amount ELSE -o.amount END)
       FROM saeckel.operations o WHERE o.user_id = $1 AND (o.from_pouch_id = p.id OR o.to_pouch_id = p.id)), 0) AS balance
       FROM saeckel.pouches p WHERE p.user_id = $1`,
    [context.userId],
  );
  const truth = new Map(rows.map((row) => [`/saeckel/pouches/${row.id}`, Number(row.balance)]));
  const treasury = await context.saeckel.query<{ sum: string }>(
    `SELECT coalesce(sum(CASE WHEN kind = 'income' THEN amount ELSE -amount END), 0) AS sum
       FROM saeckel.operations WHERE user_id = $1 AND kind IN ('income', 'assign')`,
    [context.userId],
  );
  truth.set('treasury', Number(treasury.rows[0]!.sum));
  const keys = Object.keys(shown);
  if (keys.length === 0) return ['ни одного остатка на виде'];
  return keys.filter((key) => truth.get(key.replace(' pane', '')) !== shown[key]);
}

async function open(context: Context, path: string, anim = false) {
  const { tab } = context;
  tab.rule = () => 'go';
  await releaseAll(tab);
  await tab.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });
  await tab.run(
    `localStorage.setItem('hof.fx', '${JSON.stringify({ anim, sound: false, music: false })}')`,
  );
  await tab.send('Page.navigate', { url: context.origin + path });
  await sleep(300);
  await until(
    tab,
    `document.readyState === 'complete' && document.querySelector('#app')?.childElementCount`,
  );
  await sleep(anim ? 1500 : 300);
  await tab.run(`window.__doc = 'kept'`);
  tab.posts = [];
}

async function signIn(context: Context, tab: Tab, who: string) {
  await tab.send('Page.navigate', { url: `${context.origin}/login` });
  await until(tab, `document.querySelector('form[action^="/login"]')`);
  await tab.run(
    `(() => { const f = document.querySelector('form[action^="/login"]'); f.username.value = '${who}'; f.password.value = '${PASSWORD}'; f.querySelector('button[type=submit]').click(); })()`,
  );
  if (!(await until(tab, `location.pathname === '/'`, 10000))) {
    throw new Refusal(`Вход «${who}» не удался: тестовый двор замера есть? (src/measure.ts)`);
  }
}

const fill = (amount = '9,99') =>
  `(() => { const f = ${FORM}; f.querySelector('#amount').value = '${amount}'; f.querySelector('#note').value = '${NOTE}'; return f; })()`;
const press = `(() => { ${FORM}.querySelector('button[type=submit]').click(); })()`;
const pressRecord = `(() => { document.querySelector('button[form=record]').click(); })()`;
const toPouches = `document.querySelector('a.sk-back, nav.tabs a[href="/saeckel/"]').click()`;

interface Result {
  ok: boolean;
  facts: string;
}
type Case = (context: Context) => Promise<Result>;

// A pouch page entered from Мешки, so that Back leads there.
async function pouchFromPouches(context: Context, anim = false) {
  await open(context, '/saeckel/', anim);
  await context.tab.run(
    `document.querySelector('.sk-list a.pouch[href="/saeckel/pouches/${context.pouch}"]').click()`,
  );
  await until(context.tab, `location.pathname === '/saeckel/pouches/${context.pouch}' && ${FORM}`);
  await sleep(anim ? 1500 : 300);
  context.tab.posts = [];
}

// One expense sent once more by the form still shown after its 201, while the next view is held.
// `move`: what the person did between the press and the answer.
function resent(move: 'link' | 'back' | 'none' | 'return', anim: boolean): Case {
  return async (context) => {
    const { tab } = context;
    await pouchFromPouches(context, anim);
    const before = await mine(context);
    if (move === 'none') {
      // R1: the GET of the view of the record held once the 201 has come.
      let written = false;
      tab.rule = (paused) => {
        if (isPost(paused)) {
          if (answered(paused)) written = true;
          return 'go';
        }
        return written && isView(paused) ? 'hold' : 'go';
      };
      await tab.run(fill());
      await tab.run(press);
      await untilHeld(tab, isView).then((held) => tab.held.push(held));
    } else {
      tab.rule = (paused) => (isPost(paused) && !answered(paused) ? 'hold' : 'go');
      await tab.run(fill());
      await tab.run(press);
      const post = await untilHeld(tab, isPost);
      tab.rule = (paused) => (isView(paused) ? 'hold' : 'go');
      await tab.run(move === 'back' ? 'history.back()' : toPouches);
      await sleep(300);
      if (move === 'return') {
        // The move given up before its data came: back where the form was sent from.
        await tab.run('history.back()');
        await sleep(300);
      }
      await release(tab, post);
    }
    await sleep(1000);
    const middle = await tab.run<State>(STATE);
    await tab.run(fill());
    await tab.run(press);
    await sleep(1000);
    tab.rule = () => 'go';
    await releaseAll(tab);
    await sleep(anim ? 2500 : 1500);
    const end = await tab.run<State>(STATE);
    const written = (await mine(context)) - before;
    const differ = await uiDiffersFromSql(context);
    const ok =
      money(tab) === 1 &&
      written === 1 &&
      differ.length === 0 &&
      (move !== 'return' || end.path.includes('?fresh='));
    return {
      ok,
      facts: `POST ${money(tab)}, записей ${written}; форма после 201: ${middle.form ? (middle.shut ? 'заперта' : 'ОТКРЫТА') : 'нет'}; конец ${end.path}; остатки ${differ.length === 0 ? '= SQL' : `≠ SQL: ${differ.join(', ')}`}`,
    };
  };
}

const CASES: Record<string, Case> = {
  async double(context) {
    const { tab } = context;
    await pouchFromPouches(context);
    const before = await mine(context);
    await tab.run(
      `(() => { const f = ${fill()}; const b = f.querySelector('button[type=submit]'); b.click(); b.click(); f.requestSubmit(); })()`,
    );
    await sleep(2000);
    const written = (await mine(context)) - before;
    return {
      ok: money(tab) === 1 && written === 1,
      facts: `POST ${money(tab)}, записей ${written}`,
    };
  },

  async offline(context) {
    const { tab } = context;
    await pouchFromPouches(context);
    await tab.send('Network.emulateNetworkConditions', {
      offline: true,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });
    await tab.run(fill());
    await tab.run(press);
    await sleep(500);
    const state = await tab.run<State>(STATE);
    await tab.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });
    await sleep(3000);
    return {
      ok: money(tab) === 0 && state.note === 'offline' && state.shut === false,
      facts: `POST ${money(tab)} (и 3 с после сети); записка ${state.note}; кнопка ${state.shut ? 'выключена' : 'включена'}`,
    };
  },

  async lost(context) {
    const { tab } = context;
    await pouchFromPouches(context);
    const before = await mine(context);
    tab.rule = (paused) => (isPost(paused) && answered(paused) ? 'fail' : 'go');
    await tab.run(fill());
    await tab.run(press);
    await until(tab, `document.querySelector('[data-unsure]')`);
    tab.rule = () => 'go';
    await tab.run(press);
    await sleep(1000);
    const state = await tab.run<State>(STATE);
    const written = (await mine(context)) - before;
    return {
      ok: money(tab) === 1 && written === 1 && state.note === 'lost' && state.shut === true,
      facts: `POST ${money(tab)} (с повторным нажатием), записей ${written}; записка ${state.note}; кнопка ${state.shut ? 'выключена' : 'включена'}`,
    };
  },

  async answer500(context) {
    const { tab } = context;
    await pouchFromPouches(context);
    const before = await mine(context);
    tab.rule = (paused) => (isPost(paused) && !answered(paused) ? 'fail500' : 'go');
    await tab.run(fill());
    await tab.run(press);
    await until(tab, `document.querySelector('[data-unsure]')`);
    await tab.run(press);
    await sleep(500);
    const state = await tab.run<State>(STATE);
    const written = (await mine(context)) - before;
    return {
      ok: money(tab) === 1 && written === 0 && state.note === 'answer' && state.shut === true,
      facts: `500 вместо сервера: POST ${money(tab)}, записей ${written}; записка ${state.note}; кнопка ${state.shut ? 'выключена' : 'включена'}`,
    };
  },

  async viewFailed(context) {
    const { tab } = context;
    await pouchFromPouches(context);
    const before = await mine(context);
    let written = false;
    tab.rule = (paused) => {
      if (isPost(paused)) {
        if (answered(paused)) written = true;
        return 'go';
      }
      return written && isView(paused) ? 'fail' : 'go';
    };
    await tab.run(fill());
    await tab.run(press);
    await until(tab, `document.querySelector('[data-unsure]')`);
    tab.rule = () => 'go';
    await tab.run(press);
    await sleep(800);
    const state = await tab.run<State>(STATE);
    const count = (await mine(context)) - before;
    return {
      ok: money(tab) === 1 && count === 1 && state.note === 'stale' && state.shut === true,
      facts: `GET вида после 201 оборван: POST ${money(tab)}, записей ${count}; записка ${state.note}; форма ${state.shut ? 'заперта' : 'ОТКРЫТА'}`,
    };
  },

  resentBeforeView: resent('none', false),
  resentAfterLink: resent('link', false),
  resentAfterBack: resent('back', false),
  resentAfterLinkAnimated: resent('link', true),
  resentAfterReturn: resent('return', false),

  async sentDuringMove(context) {
    const { tab } = context;
    await pouchFromPouches(context);
    const before = await mine(context);
    tab.rule = (paused) =>
      isView(paused) && paused.request.url.includes('/data/history') ? 'hold' : 'go';
    await tab.run(`document.querySelector('nav.tabs a[href="/saeckel/history"]').click()`);
    await sleep(300);
    await tab.run(
      `(() => { const f = ${fill()}; const b = f.querySelector('button[type=submit]'); b.click(); b.click(); })()`,
    );
    await sleep(1500);
    tab.rule = () => 'go';
    await releaseAll(tab);
    await sleep(2000);
    const written = (await mine(context)) - before;
    const differ = await uiDiffersFromSql(context);
    return {
      ok: money(tab) === 1 && written === 1 && differ.length === 0,
      facts: `POST ${money(tab)}, записей ${written}; остатки ${differ.length === 0 ? '= SQL' : `≠ SQL: ${differ.join(', ')}`}`,
    };
  },

  async writtenDuringTurn(context) {
    const { tab } = context;
    await pouchFromPouches(context, true);
    const before = await mine(context);
    tab.rule = (paused) => (isPost(paused) && !answered(paused) ? 'hold' : 'go');
    await tab.run(fill());
    await tab.run(press);
    const post = await untilHeld(tab, isPost);
    // Every balance Мешки show, from their first frame.
    await tab.run(
      `(() => { window.__seen = []; new MutationObserver(() => { if (!document.title.endsWith('мешки')) return; const bal = document.querySelector('.sk-list a.pouch[href="/saeckel/pouches/${context.pouch}"] .bal')?.textContent; if (bal && window.__seen.at(-1) !== bal) window.__seen.push(bal); }).observe(document.body, { subtree: true, childList: true, characterData: true }); ${toPouches}; })()`,
    );
    await sleep(150);
    await release(tab, post);
    await sleep(2500);
    const seen = await tab.run<string[]>('window.__seen');
    const written = (await mine(context)) - before;
    const differ = await uiDiffersFromSql(context);
    return {
      ok: money(tab) === 1 && written === 1 && seen.length === 1 && differ.length === 0,
      facts: `POST отпущен во время перелистывания: записей ${written}; остатков мешка на Мешках за всё время: ${seen.length} (${seen.join(' → ')}); остатки ${differ.length === 0 ? '= SQL' : `≠ SQL: ${differ.join(', ')}`}`,
    };
  },

  async formGoneWritten(context) {
    const { tab } = context;
    await pouchFromPouches(context);
    const before = await mine(context);
    tab.rule = (paused) => (isPost(paused) && !answered(paused) ? 'hold' : 'go');
    await tab.run(fill());
    await tab.run(press);
    const post = await untilHeld(tab, isPost);
    await tab.run(toPouches);
    await until(tab, `location.pathname === '/saeckel/' && document.title.endsWith('мешки')`);
    await sleep(500);
    tab.rule = () => 'go';
    await release(tab, post);
    await sleep(1500);
    const differ = await uiDiffersFromSql(context);
    // The POST of the document given back: the form of a pouch sends again.
    await tab.run(
      `document.querySelector('.sk-list a.pouch[href="/saeckel/pouches/${context.pouch}"]').click()`,
    );
    await until(tab, `location.pathname === '/saeckel/pouches/${context.pouch}' && ${FORM}`);
    await sleep(300);
    await tab.run(fill());
    await tab.run(press);
    await sleep(1500);
    const written = (await mine(context)) - before;
    return {
      ok: money(tab) === 2 && written === 2 && differ.length === 0,
      facts: `форма снята до ответа: Мешки ${differ.length === 0 ? '= SQL' : `≠ SQL: ${differ.join(', ')}`}; затем новая трата прошла: POST ${money(tab)}, записей ${written}`,
    };
  },

  async formGoneUnknown(context) {
    const { tab } = context;
    await pouchFromPouches(context);
    const before = await mine(context);
    tab.rule = (paused) => (isPost(paused) && answered(paused) ? 'hold' : 'go');
    await tab.run(fill());
    await tab.run(press);
    const post = await untilHeld(tab, isPost);
    tab.rule = () => 'go';
    await tab.run(toPouches);
    await until(tab, `location.pathname === '/saeckel/'`);
    await sleep(800);
    await tab.send('Fetch.failRequest', {
      requestId: post.requestId,
      errorReason: 'ConnectionReset',
    });
    await sleep(800);
    const state = await tab.run<State>(STATE);
    const written = (await mine(context)) - before;
    return {
      ok: written === 1 && state.note === 'lost' && state.path === '/saeckel/',
      facts: `записано, ответ оборван после ухода на Мешки: записей ${written}; над Мешками записка ${state.note}`,
    };
  },

  async storeroom(context) {
    const { tab, saeckel } = context;
    await pouchFromPouches(context);
    const before = await mine(context);
    await saeckel.query('UPDATE saeckel.pouches SET is_archived = true WHERE id = $1', [
      context.pouch,
    ]);
    try {
      await tab.run(fill());
      await tab.run(press);
      await until(tab, `document.querySelector('#refusal')`);
      await sleep(800);
      const state = await tab.run<State>(STATE);
      const written = (await mine(context)) - before;
      return {
        ok: money(tab) === 1 && written === 0 && state.refusal !== null && !state.form,
        facts: `мешок в Кладовой: POST ${money(tab)}, записей ${written}; «${state.refusal ?? 'нет записки'}»; форма ${state.form ? 'ОСТАЛАСЬ' : 'убрана'}`,
      };
    } finally {
      await saeckel.query('UPDATE saeckel.pouches SET is_archived = false WHERE id = $1', [
        context.pouch,
      ]);
    }
  },

  async sessionOver(context) {
    const { tab, core } = context;
    await pouchFromPouches(context);
    const before = await mine(context);
    await core.query('DELETE FROM core.sessions WHERE user_id = $1', [context.userId]);
    await tab.run(fill());
    await tab.run(press);
    const signIn = await until(tab, `location.pathname === '/login'`, 8000);
    const written = (await mine(context)) - before;
    await signInAgain(context);
    return {
      ok: signIn && written === 0,
      facts: `сессия удалена: вход ${signIn ? 'открыт' : 'НЕ открыт'}, записей ${written}`,
    };
  },

  async otherPerson(context) {
    const { tab } = context;
    await pouchFromPouches(context);
    const before = await mine(context);
    const other = await openTab(context.port, context.origin);
    await other.send('Page.navigate', { url: `${context.origin}/` });
    await sleep(1000);
    await other.run(
      `fetch('/logout', { method: 'POST', body: new URLSearchParams() }).then((r) => r.status)`,
    );
    await signIn(context, other, MEMBER);
    await tab.run(fill());
    await tab.run(press);
    await sleep(2500);
    const text = await tab.run<string>('document.body.innerText');
    const written = (await mine(context)) - before;
    await signInAgain(context);
    const missing = text.includes('Такой тропы');
    return {
      ok: missing && written === 0,
      facts: `вошёл другой: ${missing ? '«Такой тропы во дворе нет»' : 'НЕТ страницы 404'}, записей ${written}`,
    };
  },

  async recordResent(context) {
    const { tab } = context;
    const id = await newRecord(context);
    await open(context, '/saeckel/history');
    await tab.run(`document.querySelector('a[href^="/saeckel/operations/${id}"]').click()`);
    await until(tab, `document.querySelector('button[form=record]')`);
    tab.posts = [];
    let saved = false;
    tab.rule = (paused) => {
      if (isPost(paused)) {
        if (answered(paused)) saved = true;
        return 'go';
      }
      return saved && isView(paused) ? 'hold' : 'go';
    };
    await tab.run(`document.querySelector('#amount').value = '19,99'`);
    await tab.run(pressRecord);
    await untilHeld(tab, isView).then((held) => tab.held.push(held));
    await tab.run(`document.querySelector('#amount').value = '29,99'`);
    await tab.run(pressRecord);
    await sleep(1000);
    tab.rule = () => 'go';
    await releaseAll(tab);
    await sleep(1500);
    const { rows } = await context.saeckel.query<{ amount: string }>(
      'SELECT amount FROM saeckel.operations WHERE id = $1',
      [id],
    );
    return {
      ok: money(tab) === 1 && rows[0]?.amount === '1999',
      facts: `«Сохранить» снова до Летописи: POST ${money(tab)}, сумма в SQL ${rows[0]?.amount}`,
    };
  },

  async recordResentAfterLink(context) {
    const { tab } = context;
    const id = await newRecord(context);
    await open(context, '/saeckel/history');
    await tab.run(`document.querySelector('a[href^="/saeckel/operations/${id}"]').click()`);
    await until(tab, `document.querySelector('button[form=record]')`);
    tab.posts = [];
    tab.rule = (paused) => (isPost(paused) && !answered(paused) ? 'hold' : 'go');
    await tab.run(`document.querySelector('#amount').value = '19,99'`);
    await tab.run(pressRecord);
    const post = await untilHeld(tab, isPost);
    tab.rule = (paused) => (isView(paused) ? 'hold' : 'go');
    await tab.run(`document.querySelector('nav.tabs a[href="/saeckel/"]').click()`);
    await sleep(300);
    await release(tab, post);
    await sleep(1000);
    const shown = await tab.run<boolean>(`!!document.querySelector('button[form=record]')`);
    await tab.run(`document.querySelector('#amount').value = '29,99'`);
    await tab.run(pressRecord);
    await sleep(1000);
    tab.rule = () => 'go';
    await releaseAll(tab);
    await sleep(1500);
    const { rows } = await context.saeckel.query<{ amount: string }>(
      'SELECT amount FROM saeckel.operations WHERE id = $1',
      [id],
    );
    return {
      ok: money(tab) === 1 && rows[0]?.amount === '1999',
      facts: `200 после ухода на Мешки, форма записи ${shown ? 'ещё на экране' : 'уже снята'}, нажата снова: POST ${money(tab)}, сумма в SQL ${rows[0]?.amount}`,
    };
  },

  async uiIsSql(context) {
    const { tab } = context;
    const facts: string[] = [];
    const check = async (where: string) => {
      const differ = await uiDiffersFromSql(context);
      facts.push(`${where} ${differ.length === 0 ? '=' : `≠ (${differ.join(', ')})`}`);
      return differ.length === 0;
    };
    let ok = true;
    await pouchFromPouches(context);
    await tab.run(fill());
    await tab.run(press);
    await until(tab, `location.search.includes('fresh=')`);
    await sleep(500);
    ok = (await check('после траты')) && ok;
    await tab.run(toPouches);
    await until(tab, `location.pathname === '/saeckel/'`);
    await sleep(800);
    ok = (await check('Мешки')) && ok;
    await tab.run('history.back()');
    await sleep(1500);
    ok = (await check('«Назад»')) && ok;
    const other = await openTab(context.port, context.origin);
    await other.send('Page.navigate', {
      url: `${context.origin}/saeckel/pouches/${context.pouch}`,
    });
    await until(other, FORM);
    await sleep(300);
    await other.run(fill());
    await other.run(press);
    await sleep(1500);
    await tab.run(toPouches);
    await sleep(1500);
    ok = (await check('Мешки после другой вкладки')) && ok;
    await tab.run('history.back()');
    await sleep(1500);
    ok = (await check('«Назад»')) && ok;
    await tab.run('history.forward()');
    await sleep(1500);
    ok = (await check('«Вперёд»')) && ok;
    return { ok, facts: `остатки и SQL: ${facts.join('; ')}` };
  },
};

// A record of the check, written by the JSON of the expense, for the cases of «Сохранить».
async function newRecord(context: Context) {
  await open(context, `/saeckel/pouches/${context.pouch}`);
  const id = await context.tab.run<number>(
    `fetch('/saeckel/data/pouches/${context.pouch}/expense', { method: 'POST', body: new URLSearchParams({ amount: '9,99', date: ${FORM}.querySelector('#date').value, note: '${NOTE}' }), headers: { Accept: 'application/json' } }).then((r) => r.json()).then((a) => a.id)`,
  );
  return id;
}

async function signInAgain(context: Context) {
  context.tab.rule = () => 'go';
  await releaseAll(context.tab);
  await context.tab
    .run(`fetch('/logout', { method: 'POST', body: new URLSearchParams() }).then((r) => r.status)`)
    .catch(() => 0);
  await signIn(context, context.tab, LOGIN);
}

async function deleteMine(context: Context) {
  const { rows } = await context.saeckel.query<{ id: number }>(
    'SELECT id FROM saeckel.operations WHERE user_id = $1 AND note LIKE $2',
    [context.userId, `${NOTE}%`],
  );
  context.tab.rule = () => 'go';
  await releaseAll(context.tab);
  await context.tab.send('Page.navigate', { url: `${context.origin}/saeckel/` });
  await sleep(1000);
  for (const { id } of rows) {
    await context.tab.run(
      `fetch('/saeckel/operations/${id}/delete', { method: 'POST', body: new URLSearchParams() }).then((r) => r.status)`,
    );
  }
  return rows.length;
}

// --- The run ------------------------------------------------------------------------------------

async function main() {
  const { values } = parseArgs({
    options: {
      origin: { type: 'string', default: 'http://localhost:3000' },
      chrome: {
        type: 'string',
        default: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      },
      only: { type: 'string' },
    },
  });
  const origin = values.origin;
  if (!['localhost', '127.0.0.1'].includes(new URL(origin).hostname)) {
    throw new Refusal(`${origin}: только локальный сервер разработки.`);
  }
  if (
    !['', 'localhost', '127.0.0.1'].includes(process.env.PGHOST ?? '') ||
    process.env.PGPORT !== DEV_PORT
  ) {
    throw new Refusal(`Только локальная база разработки (PGPORT=${DEV_PORT}, compose.dev.yaml).`);
  }
  const pool = (user: string, password: string | undefined) =>
    new Pool({ database: 'hof', user, password, max: 2 });
  const core = pool('hof_core', process.env.HOF_CORE_DB_PASSWORD);
  const saeckel = pool('hof_saeckel', process.env.HOF_SAECKEL_DB_PASSWORD);
  const user = await core.query<{ id: number }>('SELECT id FROM core.users WHERE username = $1', [
    LOGIN,
  ]);
  if (user.rows.length === 0)
    throw new Refusal('В базе нет тестового двора замера (src/measure.ts).');
  const userId = user.rows[0]!.id;
  const pouch = await saeckel.query<{ id: number }>(
    'SELECT id FROM saeckel.pouches WHERE user_id = $1 AND NOT is_archived ORDER BY id LIMIT 1',
    [userId],
  );
  const total = async () =>
    Number(
      (await saeckel.query<{ count: string }>('SELECT count(*) FROM saeckel.operations')).rows[0]!
        .count,
    );
  const chrome = await startChrome(values.chrome);
  const failed: string[] = [];
  try {
    const tab = await openTab(chrome.port, origin);
    const context: Context = {
      origin,
      tab,
      port: chrome.port,
      core,
      saeckel,
      userId,
      pouch: pouch.rows[0]!.id,
    };
    await signIn(context, tab, LOGIN);
    const left = await deleteMine(context);
    if (left > 0) process.stdout.write(`удалено ${left} записей прошлой проверки\n`);
    const start = await total();
    const names = values.only?.split(',') ?? Object.keys(CASES);
    for (const name of names) {
      const run = CASES[name];
      if (run === undefined)
        throw new Refusal(`Нет случая «${name}»: ${Object.keys(CASES).join(', ')}.`);
      let result: Result;
      try {
        result = await run(context);
      } catch (error) {
        result = {
          ok: false,
          facts: `сбой: ${error instanceof Error ? error.message : String(error)}`,
        };
        await signInAgain(context).catch(() => {});
      }
      if (!result.ok) failed.push(name);
      process.stdout.write(`${result.ok ? '✔' : '✖'} ${name}: ${result.facts}\n`);
    }
    const deleted = await deleteMine(context);
    const end = await total();
    process.stdout.write(
      `удалено ${deleted} записей проверки; записей в базе: было ${start}, стало ${end}\n`,
    );
    if (end !== start) failed.push('cleanup');
  } finally {
    await chrome.close();
    await core.end();
    await saeckel.end();
  }
  if (failed.length > 0) throw new Refusal(`Не прошли: ${failed.join(', ')}.`);
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    process.stderr.write(
      `${error instanceof Refusal ? error.message : error instanceof Error ? error.stack : String(error)}\n`,
    );
    process.exit(1);
  }
}
