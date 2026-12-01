// Prototype B of M14: the way between the views. The address changes at once (a link or Back); the
// view shown stays until the data of the next one has come from the server (with the stylesheet of
// its module) and, after a link with data-fx, the page has turned away or gone through its door —
// the request and the animation run together. Then the next view and its stylesheet come in one
// commit, and the view comes in as a page would. One mechanism for links, Back and Forward; a newer
// move cancels the request of an older one. An error of the data: 401 → the session is over, a full
// load leads to the sign-in; anything else (a new bundle, 404, 500) → the browser loads the address
// itself and draws the page of the server.
//
// The effects are those of fx.js of Hof, outside React, asked for by events of the document:
// hof:leave (the way away of a link, its length back in detail.ms), hof:arrive (the way in),
// hof:stay (the way away given up: another move came first) and hof:view (a view is in place: the
// living courtyard is set up again).
//
// A move given up cancels its query (TanStack Query aborts the request and reverts the query). The
// promise of a fetch cancelled so may still resolve, with the data the query had: whether the view
// changes is decided by `left`, set before the cancel, never by the result.

import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { NavigationType, useLocation, useNavigationType, type Location } from 'react-router';
import { isCancelledError } from '@tanstack/react-query';
import { say, writeCount } from './expense.ts';
import { cancelView, freshView, Outdated, queryClient, SessionOver, viewQuery } from './queries.ts';
import { switchStylesheet } from './styles.ts';

// The link pressed last, read when the address it leads to comes: a plain press on a link of the
// views, caught before React Router takes it.
let pressed: { link: HTMLAnchorElement; at: number } | null = null;
export function listenForPresses() {
  document.addEventListener(
    'click',
    (event) => {
      const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
      if (link instanceof HTMLAnchorElement && event.button === 0) {
        pressed = { link, at: performance.now() };
      }
    },
    { capture: true },
  );
}

interface Leave {
  link: HTMLAnchorElement | null;
  fx: string | null;
  ms: number;
}

// The way away of the link just pressed, done by fx.js; nothing for Back and Forward.
function leave(type: NavigationType): Leave {
  const press = pressed;
  pressed = null;
  const detail: Leave = { link: null, fx: null, ms: 0 };
  if (type !== NavigationType.Push || press === null || performance.now() - press.at > 1000) {
    return detail;
  }
  detail.link = press.link;
  document.dispatchEvent(new CustomEvent('hof:leave', { detail }));
  return detail;
}

function loadByBrowser(location: Location) {
  window.location.assign(location.pathname + location.search + location.hash);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface Shown {
  location: Location;
  fx: string | null;
}

export function useShownLocation(): Location {
  const location = useLocation();
  const type = useNavigationType();
  const [shown, setShown] = useState<Shown>({ location, fx: null });

  useEffect(() => {
    if (location.key === shown.location.key) return;
    const query = viewQuery(location.pathname, location.search);
    if (query === null) {
      loadByBrowser(location);
      return;
    }
    const away = leave(type);
    // M14.5: the way to the record just written (ExpenseForm) or saved (RecordForm): an expense
    // comes with the coins and the pen; if the view does not come, the record is written all the
    // same — said so, the page left as it is. Only forwards: Back to it again is no new record.
    const act = (location.state as { written?: unknown } | null)?.written;
    const written = type === NavigationType.Push && (act === 'expense' || act === 'record');
    // `left`: another move came first (a link, Back); `done`: this view is in place.
    let left = false;
    let done = false;
    // Data asked before a record was written are old: asked again before they are shown.
    const seen = writeCount();
    const data = freshView(query).then((fresh) =>
      writeCount() === seen ? fresh : freshView(query),
    );
    Promise.all([data, sleep(away.ms)]).then(
      () => {
        if (left) return;
        done = true;
        places.set(shown.location.key, window.scrollY);
        setShown({ location, fx: written && act === 'expense' ? 'expense' : away.fx });
      },
      (error: unknown) => {
        if (left || isCancelledError(error)) return;
        if (error instanceof SessionOver) {
          void queryClient.cancelQueries();
          queryClient.clear();
        } else if (written && !(error instanceof Outdated)) {
          return say(act === 'expense' ? 'stale' : 'saved', location.key);
        }
        loadByBrowser(location);
      },
    );
    return () => {
      left = true;
      if (done) return;
      // The request of this move is aborted, and a page turned away or gone through its door for
      // it comes back (hof:stay of fx.js) — the next move turns it away again if it has to.
      void cancelView(query);
      if (away.link !== null) document.dispatchEvent(new CustomEvent('hof:stay'));
    };
  }, [location, type, shown.location.key]);

  // The stylesheet of the view's module, switched in the commit of the view, before its frame.
  useLayoutEffect(() => {
    const query = viewQuery(shown.location.pathname, shown.location.search);
    if (query !== null) switchStylesheet(query.module);
  }, [shown.location]);

  // The view comes in (not the first: the page loaded by the browser came in by fx-head.js) — its
  // classes before its first frame (M14.5: the record of an expense is written in from its first
  // frame) — and fx.js sets up what lives in it.
  const [first] = useState(shown.location.key);
  useLayoutEffect(() => {
    if (shown.location.key !== first) {
      document.dispatchEvent(new CustomEvent('hof:arrive', { detail: { fx: shown.fx } }));
    }
  }, [shown, first]);
  useEffect(() => {
    document.dispatchEvent(new CustomEvent('hof:view'));
  }, [shown]);

  return shown.location;
}

// Where each address of this tab was scrolled to when it was left, by the key of its entry in the
// history: Back and Forward come back to the same place (M13 had it from the back/forward cache).
const places = new Map<string, number>();

// The view of the page the browser loaded is not marked as a view of the way (ViewPlace).
let firstView = true;

// The title, the scroll and the focus of a view that has just been put in place; the mark
// hof:view of the measurement, taken away at once so that marks do not pile up in one document
// (M14.2, the journal of Turbo, item 16).
export function ViewPlace({ title, children }: { title: string; children: ReactNode }) {
  const location = useLocation();
  const type = useNavigationType();
  useEffect(() => {
    document.title = title;
  }, [title]);
  useEffect(() => {
    const place = type === NavigationType.Pop ? places.get(location.key) : undefined;
    if (place !== undefined) window.scrollTo(0, place);
    else if (location.hash === '') window.scrollTo(0, 0);
    else document.getElementById(location.hash.slice(1))?.scrollIntoView();
    // The contract of the measurement (M14.1): a view drawn without a new document says so; the
    // first view of a document is the document's own, which says so with its load.
    if (firstView) firstView = false;
    else {
      performance.mark('hof:view');
      performance.clearMarks('hof:view');
    }
  }, [location.key, location.hash, type]);
  return children;
}
