// Prototype B of M14 (Issue #168): the money POSTs of the views — «Записать трату» of a pouch and,
// the exercise of M14.5, «Сохранить» of a record — to their JSON (POST
// /saeckel/data/pouches/:id/expense, /saeckel/data/operations/:id; urlencoded, as the page form).
// Nothing is repeated, nothing is held to be sent later, no balance is changed before the server
// has written the record. The guard that sends each form once is forms.ts (M14.6).
//
// What the answer says:
//  - written (201, 200 of a record): the data of Säckel are old now; the views ask again;
//  - refused (400): nothing written — the errors of the fields, or the pouch is in the storeroom;
//  - the session is over (401): the cache goes, the browser loads the sign-in;
//  - no such pouch or record (404): the browser loads the page, the server says so;
//  - no answer, or one not understood: nobody knows whether it was written.

import type {
  ExpenseAnswer,
  ExpenseField,
  RecordAnswer,
  RecordData,
  RecordField,
} from '../saeckel/data.ts';
import { queryClient } from './queries.ts';

// The outcomes every money form treats alike (forms.ts).
export type Common =
  { kind: 'session' } | { kind: 'missing' } | { kind: 'unknown'; why: 'lost' | 'answer' };

type Answered<T> = { kind: 'answered'; status: number; answer: T | null } | Common;

// The form sent, the answer read; never thrown. The request is not aborted by anything: an
// aborted money POST is one nobody knows the outcome of.
async function sendMoney<T>(url: string, body: URLSearchParams, statuses: number[]) {
  let response: Response;
  try {
    response = await fetch(url, { method: 'POST', body, headers: { Accept: 'application/json' } });
  } catch {
    return { kind: 'unknown', why: 'lost' } as Answered<T>;
  }
  if (response.status === 401) return { kind: 'session' } as Answered<T>;
  if (response.status === 404) return { kind: 'missing' } as Answered<T>;
  if (!statuses.includes(response.status)) return { kind: 'unknown', why: 'answer' } as Answered<T>;
  let answer: T | null = null;
  try {
    answer = (await response.json()) as T;
  } catch {
    // The status alone is the server's word; what it means is the form's to say.
  }
  return { kind: 'answered', status: response.status, answer } as Answered<T>;
}

export type Sent =
  | { kind: 'written'; id: number | null }
  | { kind: 'refused'; errors: Partial<Record<ExpenseField, string>> }
  | { kind: 'stored'; refusal: string }
  | Common;

// «Записать трату»: 201 is the server's word that the record is written, whatever became of the
// rest of the answer; a 400 not read is an outcome nobody knows.
export async function sendExpense(pouchId: number, body: URLSearchParams): Promise<Sent> {
  const sent = await sendMoney<ExpenseAnswer>(
    `/saeckel/data/pouches/${pouchId}/expense`,
    body,
    [201, 400],
  );
  if (sent.kind !== 'answered') return sent;
  const { status, answer } = sent;
  if (status === 201)
    return { kind: 'written', id: answer !== null && 'id' in answer ? answer.id : null };
  if (answer !== null && 'errors' in answer) return { kind: 'refused', errors: answer.errors };
  if (answer !== null && 'refusal' in answer) return { kind: 'stored', refusal: answer.refusal };
  return { kind: 'unknown', why: 'answer' };
}

export type Saved =
  | { kind: 'written'; back: string }
  | { kind: 'refused'; errors: Partial<Record<RecordField, string>> }
  | { kind: 'stored'; record: RecordData }
  | Common;

// «Сохранить» of a record (M14.5, the exercise): 200 — saved; 400 — the errors, or the record to
// read now.
export async function sendRecord(id: number, body: URLSearchParams): Promise<Saved> {
  const sent = await sendMoney<RecordAnswer>(`/saeckel/data/operations/${id}`, body, [200, 400]);
  if (sent.kind !== 'answered') return sent;
  const { status, answer } = sent;
  if (status === 200) {
    return {
      kind: 'written',
      back: answer !== null && 'back' in answer ? answer.back : '/saeckel/history',
    };
  }
  if (answer !== null && 'errors' in answer) return { kind: 'refused', errors: answer.errors };
  if (answer !== null && 'record' in answer) return { kind: 'stored', record: answer.record };
  return { kind: 'unknown', why: 'answer' };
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
