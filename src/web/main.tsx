// Prototype B of M14 (Issue #167): the React views of the way through the court in one document —
// Двор, Мешки, a pouch and Летопись — React 19, React Router 7 in its declarative mode, TanStack
// Query 5, bundled by src/build.ts. The server draws the shell of a view address with the data of
// that view embedded (src/embed.ts); from then on the views ask the JSON reads of Core and
// Säckel. Any other address — forms, records, Мои покои, the sign-in — the browser opens itself.

import { QueryClientProvider } from '@tanstack/react-query';
import { Component, StrictMode, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router';
import { CourtView } from './court.tsx';
import { freshView, queryClient, viewQuery } from './queries.ts';
import { HistoryView, LeftNote, PouchesView, PouchView, RecordView } from './saeckel.tsx';
import { listenForPresses, useShownLocation } from './way.tsx';

function embedded<T>(id: string): T {
  return JSON.parse(document.getElementById(id)!.textContent) as T;
}

// A view that fails to draw: the browser loads the address itself, and the server draws its page
// or its error page (500 «Попробовать ещё раз»). Nothing half drawn stays.
class FullLoadOnError extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    window.location.reload();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function Views() {
  const shown = useShownLocation();
  return (
    <>
      <LeftNote shown={shown.key} />
      <Routes location={shown}>
        <Route path="/" element={<CourtView />} />
        <Route path="/saeckel/" element={<PouchesView />} />
        <Route path="/saeckel/pouches/:id" element={<PouchView />} />
        <Route path="/saeckel/history" element={<HistoryView />} />
        <Route path="/saeckel/operations/:id" element={<RecordView />} />
      </Routes>
    </>
  );
}

listenForPresses();
// The views put the scroll back themselves on Back and Forward (way.tsx), not the browser.
history.scrollRestoration = 'manual';
const query = viewQuery(location.pathname, location.search);
if (query !== null) queryClient.setQueryData(query.key, embedded<unknown>('hof-data'));

const app = document.getElementById('app')!;

// A page put into the back/forward cache of the browser (another page loaded after it — a form, a
// record) comes back as it was left, its data perhaps old: the view is hidden when the page goes,
// and shown again when its data has come fresh from the server. Without them — the session over,
// an error — the browser loads the address itself.
addEventListener('pagehide', (event) => {
  if (event.persisted) app.hidden = true;
});
addEventListener('pageshow', (event) => {
  if (!event.persisted) return;
  const shown = viewQuery(location.pathname, location.search);
  if (shown === null) return location.reload();
  freshView(shown).then(
    () => (app.hidden = false),
    () => location.reload(),
  );
});

// The first view is drawn at once, while the module runs — before DOMContentLoaded — so that its
// pictures are part of the load of the document, as those of a page of the server are (the
// measurement of M14 takes the load as the moment the page is ready).
const root = createRoot(app);
flushSync(() => {
  root.render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <FullLoadOnError>
            <Views />
          </FullLoadOnError>
        </BrowserRouter>
      </QueryClientProvider>
    </StrictMode>,
  );
});
