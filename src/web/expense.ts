// Prototype B of M14 (Issue #168): «Записать трату» of the views, by the rules for money of the
// plan of M14. The form goes to POST /saeckel/data/pouches/:id/expense (urlencoded, as the page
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
import type { ExpenseAnswer, ExpenseField } from '../saeckel/data.ts';
import { queryClient } from './queries.ts';

export type Sent =
  | { kind: 'written'; id: number | null }
  | { kind: 'refused'; errors: Partial<Record<ExpenseField, string>> }
  | { kind: 'stored'; refusal: string }
  | { kind: 'session' }
  | { kind: 'missing' }
  | { kind: 'unknown'; why: 'lost' | 'answer' };

// The answer of the server, read; never thrown — every outcome is one of Sent. The request is not
// aborted by anything: an aborted money POST is one nobody knows the outcome of.
export async function sendExpense(pouchId: number, body: URLSearchParams): Promise<Sent> {
  let response: Response;
  try {
    response = await fetch(`/saeckel/data/pouches/${pouchId}/expense`, {
      method: 'POST',
      body,
      headers: { Accept: 'application/json' },
    });
  } catch {
    return { kind: 'unknown', why: 'lost' };
  }
  if (response.status === 401) return { kind: 'session' };
  if (response.status === 404) return { kind: 'missing' };
  if (response.status !== 201 && response.status !== 400) return { kind: 'unknown', why: 'answer' };
  let answer: ExpenseAnswer;
  try {
    answer = (await response.json()) as ExpenseAnswer;
  } catch {
    // 201 is the server's word that the record is written, whatever became of the rest.
    return response.status === 201
      ? { kind: 'written', id: null }
      : { kind: 'unknown', why: 'lost' };
  }
  if (response.status === 201 && 'id' in answer) return { kind: 'written', id: answer.id };
  if (response.status === 400 && 'errors' in answer) {
    return { kind: 'refused', errors: answer.errors };
  }
  if (response.status === 400 && 'refusal' in answer) {
    return { kind: 'stored', refusal: answer.refusal };
  }
  return { kind: 'unknown', why: 'answer' };
}

// What the person is told outside the fields of the form: `from` — the entry of the history the
// form was sent from; the note is drawn by that form while it is shown, above the view otherwise.
export type NoteKind = 'offline' | 'lost' | 'answer' | 'stale';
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
export function ended() {
  pending = false;
}

// Another view is in place: what was said belongs to the one before. A POST still on its way keeps
// its guard; its outcome is said where the person is then.
if (typeof document !== 'undefined') {
  document.addEventListener('hof:view', () => {
    shut = false;
    set(null);
  });
}

// A record written: every view of Säckel is old now. The view shown is asked again at once when the
// person is no longer at the form (they went elsewhere while it was sent); otherwise the way to
// the record written asks for its view. Views on their way count the writes (writeCount): data
// asked before a write are asked again before they are shown.
let writes = 0;
export const writeCount = () => writes;
export function moneyWritten(stillHere: boolean) {
  writes += 1;
  void queryClient.invalidateQueries({
    predicate: (query) => query.queryKey[0] !== 'court',
    refetchType: stillHere ? 'none' : 'active',
  });
}
