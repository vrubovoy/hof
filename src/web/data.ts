// The data of the views — one QueryClient, by the rules for money (ARCHITECTURE.md 13.5): nothing
// optimistic, nothing kept between visits (no persist), no retries, requests even when the browser
// thinks it is offline, data always asked again before a view is shown, and asked again when a
// record was written while they came (the epoch of writes, below).

import { QueryClient, queryOptions } from '@tanstack/react-query';
import { loadStylesheet, type Module } from './styles.ts';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false, networkMode: 'always', staleTime: 0, refetchOnWindowFocus: false },
    mutations: { retry: false, networkMode: 'always' },
  },
});

// The session is over (401): what is in memory goes, and the browser loads the address itself —
// the server leads it to the sign-in.
export class SessionOver extends Error {}
// The server serves another bundle than this page runs (a new version is out): the browser loads
// the next page whole, with the new bundle.
export class Outdated extends Error {}

const ownBundle = () =>
  document.querySelector('script[src*="/build/app.js"]')?.getAttribute('src') ?? null;

// The JSON of a view. Its answer names the stylesheet of the module the view belongs to
// (Hof-Css) and the scripts of its forms (Hof-Scripts); they are loaded — the stylesheet switched
// off — before the data is given to the view, so that the view comes with them.
async function readJson(url: string, module: Module, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  const bundle = response.headers.get('Hof-Bundle');
  if (bundle !== null && bundle !== ownBundle()) throw new Outdated();
  if (response.status === 401) throw new SessionOver();
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  const css = response.headers.get('Hof-Css');
  // The scripts of the module (Hof-Scripts): a module of the same address runs once per document,
  // so one the shell named already is not run again.
  const scripts = (response.headers.get('Hof-Scripts') ?? '').split(' ').filter(Boolean);
  const [data] = await Promise.all([
    response.json() as Promise<unknown>,
    css === null ? null : loadStylesheet(module, css),
    ...scripts.map((script) => import(/* the address of a static file of the server */ script)),
  ]);
  return data;
}

// A view of the way: the key of its data in the cache, where the JSON comes from, and the module
// whose stylesheet it is drawn with.
export interface ViewQuery {
  key: readonly unknown[];
  url: string;
  module: Module;
}

// The address of a page → the query of its view; null for an address the views do not have
// (the browser opens it itself).
export function viewQuery(pathname: string, search: string): ViewQuery | null {
  if (pathname === '/') return { key: ['court'], url: '/data/court', module: 'core' };
  if (pathname === '/saeckel/') {
    return { key: ['pouches'], url: '/saeckel/data/pouches', module: 'saeckel' };
  }
  const pouch = /^\/saeckel\/pouches\/(\d+)$/.exec(pathname);
  if (pouch) {
    const url = `/saeckel/data/pouches/${pouch[1]}`;
    return { key: ['pouch', pouch[1]], url, module: 'saeckel' };
  }
  // M14.5, the exercise: a record of Летопись, with the place it was opened from.
  const record = /^\/saeckel\/operations\/(\d+)$/.exec(pathname);
  if (record) {
    const url = `/saeckel/data/operations/${record[1]}${search}`;
    return { key: ['record', record[1], search], url, module: 'saeckel' };
  }
  if (pathname === '/saeckel/history') {
    const url = `/saeckel/data/history${search}`;
    return { key: ['history', search], url, module: 'saeckel' };
  }
  return null;
}

// The query of a view: its key, and how its data come — readJson with the signal of TanStack
// Query, which aborts the request when the query is cancelled (cancelView).
export function viewOptions(query: ViewQuery) {
  return queryOptions({
    queryKey: query.key,
    queryFn: ({ signal }) => readJson(query.url, query.module, signal),
  });
}

// Fresh data of a view, from the server, whatever the cache holds: fetchQuery with staleTime 0
// asks every time (ensureQueryData would give what is cached).
export function freshView(query: ViewQuery) {
  return queryClient.fetchQuery({ ...viewOptions(query), staleTime: 0 });
}

// The person went elsewhere before the data came: the request is aborted and the query goes back
// to the state it had (TanStack Query reverts a cancelled fetch), so a later fetchQuery of the same
// key starts a new request instead of joining the cancelled one.
export function cancelView(query: ViewQuery) {
  return queryClient.cancelQueries({ queryKey: query.key, exact: true });
}

// A record written: every view of Säckel is old now. The view shown is asked again at once when the
// person is no longer at the form (they went elsewhere while it was sent); otherwise the way to
// the record written asks for its view. Views on their way count the writes (freshAfterWrites).
let writes = 0;

// The data of a view on its way (`ask`) and what is waited for beside them (the page turning
// away): data asked before a record was written — while they came, or while the page still turned
// after they had come — are asked again, until none was written meanwhile; only then is the view
// shown.
export async function freshAfterWrites(ask: () => Promise<unknown>, wait: Promise<unknown>) {
  let seen = writes;
  await Promise.all([ask(), wait]);
  while (writes !== seen) {
    seen = writes;
    await ask();
  }
}

export function moneyWritten(stillHere: boolean) {
  writes += 1;
  void queryClient.invalidateQueries({
    predicate: (query) => query.queryKey[0] !== 'court',
    refetchType: stillHere ? 'none' : 'active',
  });
}
