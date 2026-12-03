// The money forms of the views (M14.6): one guard for all of them, so that a new form does not need
// its own. Two rules:
//  - one money POST at a time in this document, whatever form sends it;
//  - each form shown keeps its own state for as long as it is shown (an instance of its
//    component): once its record is written, or its outcome is unknown, it never sends again. The
//    address does not decide that: it changes as soon as a link or Back is pressed, while the old
//    view — and its form — stay on the screen until the data of the next one have come (way.tsx).
//    A form drawn for the next view is a new instance, open.
// The address decides one thing only: whether the person is still where the form was sent from
// (here) — then the way leads to what was written; otherwise the move they began goes on.

import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { moneyWritten, type Common } from './expense.ts';
import { queryClient } from './queries.ts';

export type FormState = 'open' | 'sending' | 'shut';
export type Outcome = 'written' | 'refused' | 'unknown';

// The state of a form shown after an outcome: written or unknown — shut for good; refused (the
// errors of its fields, or nothing written for another reason) — open again.
export function after(state: FormState, outcome: Outcome): FormState {
  if (state !== 'sending') return state;
  return outcome === 'refused' ? 'open' : 'shut';
}

// One POST at a time in the document: taken at the press, given back when the answer has come,
// whatever became of the form meanwhile.
let flying = false;

// A press: whether the form sends. Synchronous, in the submit event, before anything is drawn
// again — isPending of useMutation is a state of drawing, and a second press before React draws
// would pass. No network known to the browser: nothing goes, and nothing goes by itself later.
export function press(state: FormState): 'send' | 'held' | 'offline' {
  if (state !== 'open' || flying) return 'held';
  if (navigator.onLine === false) return 'offline';
  flying = true;
  return 'send';
}

export function landed() {
  flying = false;
}

// The entry of the history now: React Router keeps its key in history.state.
export const entryNow = (): string => (history.state as { key?: string } | null)?.key ?? 'default';

// What the person is told. At the form while it is shown; otherwise above the view of an entry of
// the history (LeftNote): the form is gone or going — the person went elsewhere before the answer,
// the pouch went into the storeroom and its view has no form, the record is written but the view
// after it did not come (way.tsx).
export type NoteKind = 'offline' | 'lost' | 'answer' | 'stale' | 'saved';
export type Note = { kind: NoteKind } | { refusal: string };
let left: { note: Note; entry: string } | null = null;
const listeners = new Set<() => void>();

export function sayAbove(note: Note, entry: string) {
  left = { note, entry };
  for (const listener of listeners) listener();
}

export function useLeftNote(): { note: Note; entry: string } | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => left,
    () => null,
  );
}

// The session is over, or the pouch or the record is not this person's: the browser loads the
// page, the server leads to the sign-in or says that there is no such thing.
function loadAgain() {
  void queryClient.cancelQueries();
  queryClient.clear();
  window.location.reload();
}

// The form as the page form sends it: text fields and lists only, every value a string.
function formBody(form: HTMLFormElement): URLSearchParams {
  const body = new URLSearchParams();
  for (const [name, value] of new FormData(form)) {
    if (typeof value === 'string') body.append(name, value);
  }
  return body;
}

type Answer =
  | { kind: 'written' }
  | { kind: 'refused'; errors: Partial<Record<string, string>> }
  | { kind: 'stored' }
  | Common;

// A money form of a view. `send` posts it and reads the answer; `written` leads on when the record
// is written; `stored` takes the refusal of a pouch in the storeroom, which only the form can read.
// The guard, the notes, the writes counted, 401 and 404 are here, the same for every form.
export function useServerForm<A extends Answer>({
  send,
  written,
  stored,
}: {
  send: (body: URLSearchParams) => Promise<A>;
  written: (answer: Extract<A, { kind: 'written' }>, here: boolean) => void;
  stored: (answer: Extract<A, { kind: 'stored' }>, here: boolean, from: string) => void;
}) {
  const state = useRef<FormState>('open');
  const shown = useRef(false);
  const [shut, setShut] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);

  const end = (outcome: Outcome) => {
    state.current = after(state.current, outcome);
    if (shown.current) setShut(state.current === 'shut');
  };
  const unknown = (why: 'lost' | 'answer', here: boolean) => {
    end('unknown');
    if (here) setNote({ kind: why });
    else sayAbove({ kind: why }, entryNow());
  };

  const mutation = useMutation({
    mutationFn: ({ body }: { body: URLSearchParams; from: string }) => send(body),
    // Here, not at mutate: the outcome is acted on also when the form is gone.
    onSuccess: (answer, { from }) => {
      landed();
      const here = shown.current && entryNow() === from;
      if (answer.kind === 'written') {
        end('written');
        moneyWritten(here);
        return written(answer as Extract<A, { kind: 'written' }>, here);
      }
      if (answer.kind === 'unknown') return unknown(answer.why, here);
      if (answer.kind === 'session' || answer.kind === 'missing') return loadAgain();
      end('refused');
      if (answer.kind === 'stored') stored(answer as Extract<A, { kind: 'stored' }>, here, from);
    },
    // `send` reads every answer itself; a throw is a fault of the page, and nobody knows then
    // whether the POST went.
    onError: (_error, { from }) => {
      landed();
      unknown('answer', shown.current && entryNow() === from);
    },
  });
  const errors = mutation.data?.kind === 'refused' ? mutation.data.errors : null;

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const go = press(state.current);
    if (go === 'offline') return setNote({ kind: 'offline' });
    if (go === 'held') return;
    state.current = 'sending';
    setNote(null);
    mutation.mutate({ body: formBody(event.currentTarget), from: entryNow() });
  };
  return { submit, shut, note, errors };
}
