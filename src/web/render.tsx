// Prototype B of M14: the tests of the views (src/saeckel/test-helpers.ts) draw a view to HTML on
// the server side with react-dom/server — the same components, the data of the shell — so that
// the tests of the pages of M13 read the markup of the React views (Core and Säckel alike). Not in the bundle of the
// browser: the tests bundle this file for Node with esbuild.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router';
import { CourtView } from './court.tsx';
import { viewQuery } from './data.ts';
import type { RecordField } from '../saeckel/data.ts';
import { EntryFields, HistoryView, PouchesView, PouchView, RecordView } from './saeckel.tsx';

export function renderView(url: string, data: unknown): string {
  const address = new URL(url, 'http://hof.test');
  const client = new QueryClient();
  const query = viewQuery(address.pathname, address.search);
  if (query !== null) client.setQueryData(query.key, data);
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[address.pathname + address.search + address.hash]}>
        <Routes>
          <Route path="/" element={<CourtView />} />
          <Route path="/saeckel/" element={<PouchesView />} />
          <Route path="/saeckel/pouches/:id" element={<PouchView />} />
          <Route path="/saeckel/history" element={<HistoryView />} />
          <Route path="/saeckel/operations/:id" element={<RecordView />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

// M15.1: the fields of a money form with the errors of a refusal, as the view draws them after a
// 400 of its JSON — what the refused pages of M13 showed.
export function renderEntryFields(
  values: { amount: string; date: string; note: string },
  errors: Partial<Record<RecordField, string>>,
): string {
  const form = { symbol: '₽', today: '2026-10-05', earliest: '2000-01-01', latest: '2027-10-05' };
  return renderToStaticMarkup(<EntryFields form={form} values={values} errors={errors} />);
}
