// Prototype B of M14 (Issue #168): «Записать трату» of the views — and, the exercise of M14.5,
// «Сохранить» of a record — by the rules for money of the plan of M14. The form goes to its JSON
// (POST /saeckel/data/pouches/:id/expense, /saeckel/data/operations/:id; urlencoded, as the page
// form) once: a synchronous guard of this document lets one money POST go at a time, and none
// while an earlier one has an outcome nobody knows — isPending of useMutation alone would let a
// second press through before React draws again. Nothing is repeated, nothing is held to be sent
// later, no balance is changed before the server has written the record.
//
// What the answer says:
//  - written (201): the data of Säckel are old now; the views ask the server again (moneyWritten);
//  - refused (400): nothing written — the errors of the fields, or the pouch is in the storeroom;
//  - the session is over (401): the cache goes, the browser loads the sign-in;
//  - no such pouch (404): the browser loads the page, the server says so;
//  - no answer, or one not understood: nobody knows whether it was written — the person is told
//    so and asked to look at Летопись first; the form stays shut until another view.
// A record written whose view then fails to come (written, the network gone) is not that: the
// note says it is written, and nothing offers to send it again.

import { useSyncExternalStore } from 'react';
import type {
  ExpenseAnswer,
  ExpenseField,
  RecordAnswer,
  RecordData,
  RecordField,
} from '../saeckel/data.ts';
import { queryClient } from './queries.ts';

// What became of a money POST, whatever form sent it: the answer of the server (`answer` null when
// its body could not be read), or one of the outcomes every form treats alike.
type Answered<T> =
  | { kind: 'answered'; status: number; answer: T | null }
  | { kind: 'session' }
  | { kind: 'missing' }
  | { kind: 'unknown'; why: 'lost' | 'answer' };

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

type Common = Exclude<Answered<never>, { kind: 'answered' }>;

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
  | { kind: 'saved'; back: string }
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
      kind: 'saved',
      back: answer !== null && 'back' in answer ? answer.back : '/saeckel/history',
    };
  }
  if (answer !== null && 'errors' in answer) return { kind: 'refused', errors: answer.errors };
  if (answer !== null && 'record' in answer) return { kind: 'stored', record: answer.record };
  return { kind: 'unknown', why: 'answer' };
}

// What the person is told outside the fields of the form: `from` — the entry of the history the
// form was sent from; the note is drawn by that form while it is shown, above the view otherwise.
export type NoteKind = 'offline' | 'lost' | 'answer' | 'stale' | 'saved';
export type Note = { kind: NoteKind; from: string } | { refusal: string; from: string };

let note: Note | null = null;
// A money POST on its way, and the form shut after an outcome nobody knows or a record written
// whose view did not come: until another view.
let pending = false;
let shut = false;
const listeners = new Set<() => void>();

function set(next: Note | null) {
  note = next;
  for (const listener of listeners) listener();
}

export function useNote(): Note | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => note,
    () => null,
  );
}

// The entry of the history now: React Router keeps its key in history.state.
export const entryNow = (): string => (history.state as { key?: string } | null)?.key ?? 'default';

// Whether a press of «Записать трату» sends the form: called synchronously, in the submit event,
// before anything is drawn again. No network known to the browser: nothing goes, and nothing goes
// by itself when it comes back.
export function mayGo(): boolean {
  if (pending || shut) return false;
  if (navigator.onLine === false) {
    set({ kind: 'offline', from: entryNow() });
    return false;
  }
  pending = true;
  set(null);
  return true;
}

// The note of an outcome nobody knows, or of a record written without its view; the form shut.
export function say(kind: NoteKind, from: string) {
  shut = kind !== 'offline';
  set({ kind, from });
}

export function sayRefusal(refusal: string, from: string) {
  set({ refusal, from });
}

// The money POST has its answer, whatever it is.
// `written`: the record is written and the person is still at its form — the form stays shut
// until the view after it is in place: the old form, still shown while that view comes, would
// send the same record again.
export function ended(written: boolean) {
  pending = false;
  if (written) shut = true;
}

// Another view is in place: what was said belongs to the one before. A POST still on its way keeps
// its guard; its outcome is said where the person is then.
export function viewShown() {
  shut = false;
  set(null);
}
if (typeof document !== 'undefined') document.addEventListener('hof:view', viewShown);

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
